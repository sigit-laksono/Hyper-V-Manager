import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { PUBLIC_DIR, VERSION } from './config.js';
import {
  ROLES,
  verifyPassword,
  validatePassword,
  validateUsername,
  generatePassword,
  hashPassword,
  credentialVersion,
} from './auth.js';
import { cleanError, httpStatusForError } from './manager.js';

const COOKIE_NAME = 'hv_session';
const DUMMY_HASH = hashPassword('dummy-password-for-timing-equalization');
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILS = 8;
const LOGIN_USER_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_USER_FAILS = 10;
const LOGIN_FAILS_MAX_ENTRIES = 1000;
const LOGIN_USER_FAILS_MAX_ENTRIES = 1000;
const MAX_BODY_BYTES = 256 * 1024;

export const SSE_RETRY_MS = 5000;
export const SSE_HEARTBEAT_MS = 20000;
export const SSE_BACKPRESSURE_MAX_BYTES = 1024 * 1024;

export const LOGIN_RATE_LIMITS = Object.freeze({
  windowMs: LOGIN_WINDOW_MS,
  maxFailsPerIp: LOGIN_MAX_FAILS,
  userWindowMs: LOGIN_USER_WINDOW_MS,
  maxFailsPerUser: LOGIN_MAX_USER_FAILS,
  maxIpEntries: LOGIN_FAILS_MAX_ENTRIES,
  maxUserEntries: LOGIN_USER_FAILS_MAX_ENTRIES,
});

// Username yang tidak mungkin valid tidak perlu disimpan sebagai key rate limit.
// IP limiter tetap memproses semua kegagalan, sehingga ini bukan jalan pintas
// untuk melewati pembatasan percobaan login.
export function loginUsernameRateKey(username) {
  const value = String(username ?? '').trim();
  return validateUsername(value) ? value.toLowerCase() : null;
}

export function recentFailures(map, key, now, windowMs) {
  const arr = (map.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length) map.set(key, arr);
  else map.delete(key);
  return arr;
}

export function recordFailure(map, key, now, windowMs, maxEntries) {
  const arr = (map.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  map.delete(key);
  map.set(key, arr);
  while (maxEntries > 0 && map.size > maxEntries) {
    map.delete(map.keys().next().value);
  }
  if (maxEntries <= 0) map.clear();
  return arr;
}

export function pruneFailureMap(map, now, windowMs, maxEntries) {
  for (const [key, arr] of map) {
    const fresh = (arr || []).filter((t) => now - t < windowMs);
    if (fresh.length) map.set(key, fresh);
    else map.delete(key);
  }
  while (maxEntries > 0 && map.size > maxEntries) {
    map.delete(map.keys().next().value);
  }
  if (maxEntries <= 0) map.clear();
  return map;
}

function normalizeIp(ip) {
  let value = String(ip || '').trim();
  if (value.toLowerCase().startsWith('::ffff:')) value = value.slice(7);
  if (value === '::1') value = '127.0.0.1';
  return value;
}

function ipv4ToInt(ip) {
  const parts = normalizeIp(ip).split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    value = value * 256 + n;
  }
  return value >>> 0;
}

function matchesProxyEntry(ip, entry) {
  const clean = String(entry || '').trim();
  if (!clean) return false;
  if (clean.includes('/')) {
    const [base, bitsRaw] = clean.split('/');
    const bits = Number.parseInt(bitsRaw, 10);
    if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
    const ipInt = ipv4ToInt(ip);
    const baseInt = ipv4ToInt(base);
    if (ipInt === null || baseInt === null) return false;
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (ipInt & mask) === (baseInt & mask);
  }
  return normalizeIp(ip) === normalizeIp(clean);
}

function isTrustedProxy(ip, trustedProxies) {
  if (!Array.isArray(trustedProxies) || trustedProxies.length === 0) return false;
  return trustedProxies.some((entry) => matchesProxyEntry(ip, entry));
}

export function resolveClientIp(req, config = {}) {
  const socketIp = normalizeIp(req.socket?.remoteAddress || '');
  if (!config.trustProxy) return socketIp;
  const trusted = Array.isArray(config.trustedProxies)
    ? config.trustedProxies.map((entry) => String(entry || '').trim()).filter(Boolean)
    : [];
  if (trusted.length > 0 && !isTrustedProxy(socketIp, trusted)) return socketIp;
  const xff = req.headers?.['x-forwarded-for'];
  if (!xff) return socketIp;
  const chain = (Array.isArray(xff) ? xff.join(',') : String(xff))
    .split(',')
    .map((part) => normalizeIp(part))
    .filter(Boolean);
  if (chain.length === 0) return socketIp;
  // Tanpa trustedProxies, trustProxy berarti seluruh rantai dipercaya (legacy):
  // ambil entri paling kiri. Dengan trustedProxies, telusuri dari kanan dan
  // lewati hop proxy tepercaya sehingga XFF palsu dari klien tidak dipakai.
  if (trusted.length === 0) return chain[0];
  for (let i = chain.length - 1; i >= 0; i--) {
    if (!isTrustedProxy(chain[i], trusted)) return chain[i];
  }
  return chain[0] || socketIp;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

// Kompresi aset statis: on-the-fly saat request pertama lalu di-cache di memori
// (key: path + mtimeMs + size, LRU terbatas). Dipilih agar build tetap sederhana
// dan tidak menambah file .br/.gz di dist/.
const brotliCompress = promisify(zlib.brotliCompress);
const gzipCompress = promisify(zlib.gzip);
const COMPRESSIBLE_EXTENSIONS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt']);
const COMPRESSION_MIN_BYTES = 1024;
const COMPRESSED_CACHE_MAX_ENTRIES = 50;
const BROTLI_OPTIONS = { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } };
const GZIP_OPTIONS = { level: 6 };

// Mengembalikan encoding yang didukung klien dengan q > 0 (termasuk wildcard).
export function parseAcceptedEncodings(header) {
  const accepted = new Map();
  if (!header) return accepted;
  for (const part of String(header).split(',')) {
    const [rawName, ...params] = part.trim().split(';');
    const name = rawName.trim().toLowerCase();
    if (!name) continue;
    let q = 1;
    for (const param of params) {
      const [rawKey, rawValue] = param.split('=');
      if (rawKey && rawKey.trim().toLowerCase() === 'q') {
        const parsed = Number.parseFloat(String(rawValue ?? '').trim());
        q = Number.isFinite(parsed) ? parsed : 0;
      }
    }
    accepted.set(name, q);
  }
  return accepted;
}

export function selectEncoding(header) {
  const accepted = parseAcceptedEncodings(header);
  const wildcard = accepted.get('*') ?? 0;
  const brQ = accepted.has('br') ? accepted.get('br') : wildcard;
  const gzipQ = accepted.has('gzip') ? accepted.get('gzip') : wildcard;
  if (brQ > 0 && brQ >= gzipQ) return 'br';
  if (gzipQ > 0) return 'gzip';
  return 'identity';
}

const STATIC_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  res.end(body);
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    let done = false;
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        done = true;
        reject(new HttpError(413, 'Request body is too large.'));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new HttpError(400, 'Request body must be a JSON object.'));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new HttpError(400, 'Request body contains invalid JSON.'));
      }
    });
    req.on('error', () => {
      if (done) return;
      done = true;
      reject(new HttpError(400, "Couldn't read the request body."));
    });
  });
}

function decodeParam(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new HttpError(400, 'Invalid URL parameter.');
  }
}

function publicUser(user) {
  return { username: user.username, role: user.role, createdAt: user.createdAt };
}

function generateValidPassword(username) {
  for (let i = 0; i < 10; i++) {
    const password = generatePassword(14);
    try {
      validatePassword(password, username);
      return password;
    } catch {}
  }
  return generatePassword(16);
}

export function createRequestHandler({
  config,
  users,
  sessions,
  audit,
  manager,
  publicDir = PUBLIC_DIR,
  heartbeatMs = SSE_HEARTBEAT_MS,
  sseMaxBufferBytes = SSE_BACKPRESSURE_MAX_BYTES,
}) {
  const sseClients = new Set();
  let clientSeq = 0;
  let lastPresenceKey = '';
  const loginFails = new Map();
  const loginUserFails = new Map();
  const compressedCache = new Map();
  const isMultiHost = typeof manager?.managerFor === 'function';
  const defaultHostId = isMultiHost
    ? manager.getDefaultHostId?.() || manager.defaultHostId || 'local'
    : 'local';

  const listHosts = () => {
    if (isMultiHost) return manager.getHosts();
    const state = manager.getState?.() || {};
    return [
      {
        id: defaultHostId,
        name: 'Local Hyper-V',
        type: 'local',
        isDefault: true,
        computerName: state.host?.computerName || '',
        agentOk: Boolean(state.agentOk),
        agentError: state.agentError ?? null,
        vmCount: Array.isArray(state.vms) ? state.vms.length : 0,
        updatedAt: state.updatedAt ?? null,
        version: VERSION,
      },
    ];
  };

  const managerForHost = (hostId) => {
    if (isMultiHost) {
      return manager.managerFor(hostId == null || hostId === '' ? defaultHostId : hostId);
    }
    if (hostId != null && hostId !== '' && hostId !== defaultHostId) {
      throw new HttpError(404, `Host '${hostId}' not found.`, { code: 'NOT_FOUND' });
    }
    return manager;
  };

  // ---- real-time fan-out -------------------------------------------------
  const syncDemand = () => {
    if (typeof manager.setDemand === 'function') manager.setDemand(sseClients.size);
  };

  const isBackpressured = (client) => {
    const length = Number(client?.res?.writableLength);
    return Number.isFinite(length) && length > sseMaxBufferBytes;
  };

  const dropSseClient = (client) => {
    if (!sseClients.delete(client)) return false;
    try {
      if (typeof client.res.destroy === 'function') client.res.destroy();
      else if (typeof client.res.end === 'function') client.res.end();
    } catch {}
    syncDemand();
    return true;
  };

  const writeSse = (client, payload) => {
    if (!sseClients.has(client)) return false;
    if (isBackpressured(client)) {
      dropSseClient(client);
      return false;
    }
    try {
      client.res.write(payload);
      if (isBackpressured(client)) {
        dropSseClient(client);
        return false;
      }
      return true;
    } catch {
      dropSseClient(client);
      return false;
    }
  };

  function broadcast(event, data, options = {}) {
    if (sseClients.size === 0) return;
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    let removed = 0;
    for (const client of [...sseClients]) {
      if (!sseClients.has(client)) continue;
      if (client.hostFilter && options.scoped !== false) {
        const eventHostId = data?.hostId ?? null;
        if ((event === 'state' || event === 'vm-event' || event === 'job') && eventHostId !== client.hostFilter) continue;
        if (
          event === 'activity' &&
          data?.host != null &&
          String(data.host) !== client.hostFilter
        ) {
          continue;
        }
      }
      if (!writeSse(client, payload)) removed += 1;
    }
    if (removed > 0) broadcastPresence();
  }

  function buildPresence() {
    const map = new Map();
    let removed = 0;
    for (const client of [...sseClients]) {
      const resolved = validateSessionToken(client.token);
      if (!resolved) {
        const fresh = users.find(client.username);
        const reason = fresh ? 'kredensial' : 'dihapus';
        try {
          client.res.write(`event: expired\ndata: ${JSON.stringify({ reason })}\n\n`);
          client.res.end();
        } catch {}
        if (sseClients.delete(client)) removed += 1;
        continue;
      }
      client.role = resolved.user.role;
      map.set(resolved.user.username.toLowerCase(), {
        username: resolved.user.username,
        role: resolved.user.role,
      });
    }
    if (removed > 0) syncDemand();
    const list = [...map.values()].sort((a, b) => a.username.localeCompare(b.username));
    return { online: list.length, connections: sseClients.size, users: list };
  }

  function broadcastPresence() {
    const presence = buildPresence();
    const key = JSON.stringify(presence);
    if (key === lastPresenceKey) return;
    lastPresenceKey = key;
    broadcast('presence', presence);
  }

  manager.on('state', (state) => broadcast('state', state));
  manager.on('vmChanged', (payload) => {
    if (payload && typeof payload === 'object' && payload.hostId) {
      broadcast('vm-event', payload);
    } else {
      broadcast('vm-event', { vmName: payload });
    }
  });
  manager.on('job', (job) => {
    if (job && typeof job === 'object') broadcast('job', job);
  });
  audit.on('entry', (entry) => broadcast('activity', entry));

  // ---- helpers -----------------------------------------------------------
  const getClientIp = (req) => resolveClientIp(req, config);

  const validateSessionToken = (token) => {
    if (!token) return null;
    const sess = sessions.get(token);
    if (!sess) return null;
    const freshUser = users.find(sess.username);
    if (!freshUser) {
      sessions.destroy(token);
      return null;
    }
    if (sess.authStamp != null && sess.authStamp !== credentialVersion(freshUser)) {
      sessions.destroy(token);
      return null;
    }
    return { session: sess, user: freshUser };
  };

  const getSession = (req) => {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[COOKIE_NAME];
    if (!token) return null;
    const resolved = validateSessionToken(token);
    if (!resolved) {
      closeSseForToken(token, 'kredensial');
      return null;
    }
    return { token, username: resolved.user.username, role: resolved.user.role };
  };

  const requireAuth = (req) => {
    const session = getSession(req);
    if (!session) throw new HttpError(401, 'Please sign in first.');
    return session;
  };

  const requireAdmin = (req) => {
    const session = requireAuth(req);
    if (session.role !== 'admin') {
      throw new HttpError(403, 'Access denied: your role is read-only.');
    }
    return session;
  };

  const checkCsrf = (req) => {
    if (req.headers['x-requested-with'] !== 'hyperv-web') {
      throw new HttpError(403, 'Request rejected: security header is missing.');
    }
    const origin = req.headers.origin;
    if (origin) {
      let originHost;
      try {
        originHost = new URL(origin).host;
      } catch {
        throw new HttpError(403, 'Request rejected: invalid origin.');
      }
      if (originHost !== req.headers.host) {
        throw new HttpError(403, 'Request rejected: origin mismatch.');
      }
    }
  };

  const setSessionCookie = (res, token) => {
    const maxAge = Math.floor((config.sessionTtlHours * 3600));
    const parts = [
      `${COOKIE_NAME}=${token}`,
      'HttpOnly',
      'SameSite=Lax',
      'Path=/',
      `Max-Age=${maxAge}`,
    ];
    if (config.cookieSecure) parts.push('Secure');
    res.setHeader('Set-Cookie', parts.join('; '));
  };

  const clearSessionCookie = (res) => {
    const parts = [`${COOKIE_NAME}=`, 'HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=0'];
    if (config.cookieSecure) parts.push('Secure');
    res.setHeader('Set-Cookie', parts.join('; '));
  };

  function closeSseForToken(token, reason) {
    let closed = false;
    for (const client of [...sseClients]) {
      if (client.token !== token) continue;
      try {
        client.res.write(`event: expired\ndata: ${JSON.stringify({ reason })}\n\n`);
        client.res.end();
      } catch {}
      sseClients.delete(client);
      closed = true;
    }
    if (closed) {
      syncDemand();
      broadcastPresence();
    }
  }

  function closeSseForUser(username, { exceptToken = null, reason = 'kredensial' } = {}) {
    const key = String(username || '').toLowerCase();
    let closed = false;
    for (const client of [...sseClients]) {
      if (exceptToken && client.token === exceptToken) continue;
      if (String(client.username || '').toLowerCase() !== key) continue;
      try {
        client.res.write(`event: expired\ndata: ${JSON.stringify({ reason })}\n\n`);
        client.res.end();
      } catch {}
      sseClients.delete(client);
      closed = true;
    }
    if (closed) {
      syncDemand();
      broadcastPresence();
    }
    return closed;
  }

  const auditUserAction = (req, session, { action, target, detail = null, result = 'ok', message = '' }) => {
    audit.add({
      user: session?.username || '-',
      role: session?.role || '-',
      action,
      target: target || '-',
      detail,
      result,
      message,
      ip: getClientIp(req),
    });
  };

  // ---- static files ------------------------------------------------------
  function getCompressedBuffer(filePath, stat, encoding) {
    const key = `${filePath}:${stat.mtimeMs}:${stat.size}`;
    let entry = compressedCache.get(key);
    if (entry) {
      compressedCache.delete(key);
      compressedCache.set(key, entry);
    } else {
      entry = {};
      compressedCache.set(key, entry);
      while (compressedCache.size > COMPRESSED_CACHE_MAX_ENTRIES) {
        compressedCache.delete(compressedCache.keys().next().value);
      }
    }
    if (!entry[encoding]) {
      entry[encoding] = (async () => {
        const raw = await fs.promises.readFile(filePath);
        if (encoding === 'br') return brotliCompress(raw, BROTLI_OPTIONS);
        return gzipCompress(raw, GZIP_OPTIONS);
      })().catch((err) => {
        if (compressedCache.get(key) === entry) compressedCache.delete(key);
        throw err;
      });
    }
    return entry[encoding];
  }

  async function serveStatic(req, res, pathname) {
    let rel = pathname;
    if (rel === '/') rel = '/index.html';
    let decoded;
    try {
      decoded = decodeURIComponent(rel);
    } catch {
      throw new HttpError(400, 'Invalid URL.');
    }
    if (decoded.includes('\0')) throw new HttpError(400, 'Invalid URL.');
    const filePath = path.normalize(path.join(publicDir, decoded));
    if (filePath !== publicDir && !filePath.startsWith(publicDir + path.sep)) {
      throw new HttpError(403, 'Access denied.');
    }
    let stat;
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      throw new HttpError(404, 'Page not found.');
    }
    if (!stat.isFile()) throw new HttpError(404, 'Page not found.');
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME_TYPES[ext] || 'application/octet-stream';
    // Aset hasil build Vite di /assets/ memakai hash di nama file -> aman di-cache lama.
    const isHashedAsset = decoded.startsWith('/assets/');
    const compressible = COMPRESSIBLE_EXTENSIONS.has(ext) && stat.size > COMPRESSION_MIN_BYTES;
    const encoding = compressible ? selectEncoding(req.headers['accept-encoding']) : 'identity';
    const headers = {
      'Content-Type': type,
      'Cache-Control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
      ...(COMPRESSIBLE_EXTENSIONS.has(ext) ? { Vary: 'Accept-Encoding' } : {}),
      ...STATIC_SECURITY_HEADERS,
    };

    if (encoding !== 'identity') {
      let compressed;
      try {
        compressed = await getCompressedBuffer(filePath, stat, encoding);
      } catch {
        // Fallback aman ke file mentah bila pembacaan/kompresi gagal.
        compressed = null;
      }
      if (compressed) {
        headers['Content-Encoding'] = encoding;
        headers['Content-Length'] = compressed.length;
        res.writeHead(200, headers);
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        res.end(compressed);
        return;
      }
    }

    headers['Content-Length'] = stat.size;
    if (req.method === 'HEAD') {
      res.writeHead(200, headers);
      res.end();
      return;
    }

    // Tunggu stream siap sebelum mengirim header agar error file tidak menghasilkan 200 rusak.
    const stream = fs.createReadStream(filePath);
    stream.once('open', () => {
      if (res.writableEnded || res.destroyed) {
        stream.destroy();
        return;
      }
      res.writeHead(200, headers);
      stream.pipe(res);
    });
    stream.on('error', () => {
      if (!res.headersSent && !res.writableEnded) {
        try {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Page not found.');
        } catch {}
      } else {
        try {
          res.destroy();
        } catch {}
      }
    });
    res.on('close', () => {
      if (!stream.destroyed) stream.destroy();
    });
  }

  // ---- SSE endpoint ------------------------------------------------------
  function handleEvents(req, res, { hostId = null } = {}) {
    const session = requireAuth(req);
    const scopedHostId = hostId != null && hostId !== '' ? String(hostId) : null;
    if (scopedHostId) managerForHost(scopedHostId);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...STATIC_SECURITY_HEADERS,
    });
    if (typeof res.flushHeaders === 'function') res.flushHeaders();
    try {
      res.write(`retry: ${SSE_RETRY_MS}\n\n`);
    } catch {}

    const client = {
      id: ++clientSeq,
      res,
      token: session.token,
      username: session.username,
      role: session.role,
      hostFilter: scopedHostId,
    };
    sseClients.add(client);
    syncDemand();

    const send = (event, data) => {
      if (!sseClients.has(client)) return;
      if (isBackpressured(client)) {
        dropSseClient(client);
        return;
      }
      try {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        if (isBackpressured(client)) dropSseClient(client);
      } catch {
        dropSseClient(client);
      }
    };
    if (scopedHostId) {
      send('state', managerForHost(scopedHostId).getState());
    } else if (isMultiHost) {
      for (const state of manager.getAllStates ? manager.getAllStates() : []) send('state', state);
      if (!manager.getAllStates) send('state', manager.getState());
    } else {
      send('state', manager.getState());
    }
    const jobs = typeof manager.getJobs === 'function' ? manager.getJobs(scopedHostId) : [];
    send('jobs', { jobs });
    send('presence', buildPresence());
    broadcastPresence();

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      if (sseClients.delete(client)) {
        syncDemand();
        broadcastPresence();
      }
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
  }

  // ---- route handler -----------------------------------------------------
  async function route(req, res, url, pathname) {
    const method = (req.method || 'GET').toUpperCase();

    // ----- API -----
    if (pathname.startsWith('/api/')) {
      if (method !== 'GET' && method !== 'HEAD') checkCsrf(req);

      if (pathname === '/api/hosts' && method === 'GET') {
        requireAuth(req);
        sendJson(res, 200, { hosts: listHosts(), defaultHostId });
        return;
      }

      let hostId = null;
      if (pathname.startsWith('/api/hosts/')) {
        const rest = pathname.slice('/api/hosts/'.length);
        const slash = rest.indexOf('/');
        if (slash <= 0) throw new HttpError(404, 'API endpoint not found.');
        hostId = decodeParam(rest.slice(0, slash));
        pathname = `/api${rest.slice(slash)}`;
      }
      const mgr = managerForHost(hostId);

      if (pathname === '/api/login' && method === 'POST') {
        const ip = getClientIp(req);
        const now = Date.now();
        const fails = recentFailures(loginFails, ip, now, LOGIN_WINDOW_MS);
        if (fails.length >= LOGIN_MAX_FAILS) {
          const waitMin = Math.max(1, Math.ceil((fails[0] + LOGIN_WINDOW_MS - now) / 60000));
          throw new HttpError(429, `Too many failed sign-in attempts. Try again in ${waitMin} min.`);
        }
        const body = await readJsonBody(req);
        const username = String(body.username ?? '').trim();
        const password = String(body.password ?? '');
        if (!username || !password) throw new HttpError(400, 'Username and password are required.');
        const usernameKey = loginUsernameRateKey(username);
        const userFails = usernameKey
          ? recentFailures(loginUserFails, usernameKey, now, LOGIN_USER_WINDOW_MS)
          : [];
        if (userFails.length >= LOGIN_MAX_USER_FAILS) {
          const waitMin = Math.max(1, Math.ceil((userFails[0] + LOGIN_USER_WINDOW_MS - now) / 60000));
          throw new HttpError(429, `Too many failed sign-in attempts. Try again in ${waitMin} min.`);
        }

        const user = users.find(username);
        const passwordOk = verifyPassword(password, user ? user.passwordHash : DUMMY_HASH);
        if (!user || !passwordOk) {
          recordFailure(loginFails, ip, now, LOGIN_WINDOW_MS, LOGIN_FAILS_MAX_ENTRIES);
          if (usernameKey) {
            recordFailure(
              loginUserFails,
              usernameKey,
              now,
              LOGIN_USER_WINDOW_MS,
              LOGIN_USER_FAILS_MAX_ENTRIES,
            );
          }
          audit.add({
            user: username.slice(0, 64),
            role: 'guest',
            action: 'auth.login_failed',
            target: username.slice(0, 64),
            result: 'error',
            message: 'Incorrect username or password.',
            ip,
          });
          throw new HttpError(401, 'Incorrect username or password.');
        }
        loginFails.delete(ip);
        if (usernameKey) loginUserFails.delete(usernameKey);
        const session = sessions.create(user);
        setSessionCookie(res, session.token);
        audit.add({
          user: user.username,
          role: user.role,
          action: 'auth.login',
          target: user.username,
          result: 'ok',
          message: 'Signed in.',
          ip,
        });
        sendJson(res, 200, { user: { username: user.username, role: user.role }, version: VERSION });
        return;
      }

      if (pathname === '/api/logout' && method === 'POST') {
        const ip = getClientIp(req);
        const session = getSession(req);
        if (session) {
          sessions.destroy(session.token);
          closeSseForToken(session.token, 'logout');
          audit.add({
            user: session.username,
            role: session.role,
            action: 'auth.logout',
            target: session.username,
            result: 'ok',
            message: 'Signed out.',
            ip,
          });
        }
        clearSessionCookie(res);
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === '/api/me' && method === 'GET') {
        const session = requireAuth(req);
        sendJson(res, 200, {
          user: { username: session.username, role: session.role },
          version: VERSION,
          config: {
            pollIntervalMs: config.pollIntervalMs,
            sessionTtlHours: config.sessionTtlHours,
          },
        });
        return;
      }

      if (pathname === '/api/me/password' && method === 'POST') {
        const session = requireAuth(req);
        const now = Date.now();
        const failKey = `pwchange:${session.username.toLowerCase()}`;
        const fails = recentFailures(loginUserFails, failKey, now, LOGIN_USER_WINDOW_MS);
        if (fails.length >= LOGIN_MAX_USER_FAILS) {
          const waitMin = Math.max(1, Math.ceil((fails[0] + LOGIN_USER_WINDOW_MS - now) / 60000));
          throw new HttpError(429, `Too many failed password change attempts. Try again in ${waitMin} min.`);
        }
        const body = await readJsonBody(req);
        const currentPassword = String(body.currentPassword ?? '');
        const newPassword = String(body.newPassword ?? '');
        if (!currentPassword || !newPassword) {
          throw new HttpError(400, 'Current password and new password are required.', {
            code: 'INVALID_INPUT',
          });
        }
        const user = users.find(session.username);
        if (!user) throw new HttpError(401, 'Please sign in first.');
        if (!verifyPassword(currentPassword, user.passwordHash)) {
          recordFailure(
            loginUserFails,
            failKey,
            now,
            LOGIN_USER_WINDOW_MS,
            LOGIN_USER_FAILS_MAX_ENTRIES,
          );
          auditUserAction(req, session, {
            action: 'auth.password_change',
            target: session.username,
            result: 'error',
            message: 'Current password is incorrect.',
          });
          throw new HttpError(400, 'Current password is incorrect.', { code: 'INVALID_INPUT' });
        }
        try {
          validatePassword(newPassword, user.username);
        } catch (err) {
          auditUserAction(req, session, {
            action: 'auth.password_change',
            target: session.username,
            result: 'error',
            message: err.message,
          });
          throw new HttpError(400, err.message, { code: 'INVALID_INPUT' });
        }
        users.setPassword(user.username, newPassword);
        const updated = users.find(user.username);
        sessions.updateAuth(session.token, updated);
        sessions.destroyForUser(user.username, session.token);
        closeSseForUser(user.username, { exceptToken: session.token, reason: 'kredensial' });
        loginUserFails.delete(failKey);
        auditUserAction(req, session, {
          action: 'auth.password_change',
          target: user.username,
          message: 'Password changed; other sessions were signed out.',
        });
        sendJson(res, 200, {
          ok: true,
          message: 'Password changed. Other sessions were signed out.',
        });
        return;
      }

      if (pathname === '/api/users' && method === 'GET') {
        requireAdmin(req);
        sendJson(res, 200, { users: users.list() });
        return;
      }

      if (pathname === '/api/users' && method === 'POST') {
        const session = requireAdmin(req);
        const body = await readJsonBody(req);
        const username = String(body.username ?? '').trim();
        try {
          const role = String(body.role ?? '').trim();
          const rawPassword = body.password;
          if (rawPassword !== undefined && rawPassword !== null && typeof rawPassword !== 'string') {
            throw new HttpError(400, 'Invalid password.', { code: 'INVALID_INPUT' });
          }
          const generated = !rawPassword;
          const password = generated ? generateValidPassword(username) : rawPassword;
          const user = users.add(username, role, password);
          auditUserAction(req, session, {
            action: 'user.add',
            target: user.username,
            detail: user.role,
            message: `User '${user.username}' (${user.role}) was added.`,
          });
          sendJson(res, 201, generated ? { user, generatedPassword: password } : { user });
        } catch (err) {
          auditUserAction(req, session, {
            action: 'user.add',
            target: username,
            result: 'error',
            message: err.message,
          });
          throw err;
        }
        return;
      }

      const userMatch = pathname.match(/^\/api\/users\/([^/]+)$/);
      if (userMatch && method === 'PATCH') {
        const session = requireAdmin(req);
        const username = decodeParam(userMatch[1]);
        const body = await readJsonBody(req);
        const hasRole = Object.prototype.hasOwnProperty.call(body, 'role') && body.role !== undefined;
        const hasPasswordField =
          Object.prototype.hasOwnProperty.call(body, 'password') && body.password !== undefined;
        const wantsReset = hasPasswordField || body.resetPassword === true;
        const auditAction = hasRole ? 'user.role' : 'user.password_reset';
        try {
          if (!hasRole && !wantsReset) {
            throw new HttpError(400, 'No changes were requested.', { code: 'INVALID_INPUT' });
          }
          const target = users.find(username);
          if (!target) {
            throw new HttpError(404, `User '${username}' not found.`, {
              code: 'NOT_FOUND',
            });
          }
          let role = null;
          if (hasRole) {
            role = String(body.role ?? '').trim();
            if (!ROLES.includes(role)) {
              throw new HttpError(400, `Role must be one of: ${ROLES.join(', ')}.`, {
                code: 'INVALID_INPUT',
              });
            }
          }
          let explicitPassword = null;
          let generateReset = false;
          if (wantsReset) {
            const raw = body.password;
            if (typeof raw === 'string' && raw.length > 0) {
              try {
                validatePassword(raw, target.username);
              } catch (err) {
                throw new HttpError(400, err.message, { code: 'INVALID_INPUT' });
              }
              explicitPassword = raw;
            } else if (raw !== undefined && raw !== null && typeof raw !== 'string') {
              throw new HttpError(400, 'Invalid password.', { code: 'INVALID_INPUT' });
            } else {
              generateReset = true;
            }
          }
          let generatedPassword = null;
          if (hasRole) {
            const oldRole = target.role;
            users.setRole(target.username, role);
            auditUserAction(req, session, {
              action: 'user.role',
              target: target.username,
              detail: `${oldRole} -> ${role}`,
              message: `Role of '${target.username}' changed from ${oldRole} to ${role}.`,
            });
          }
          if (wantsReset) {
            const newPassword = generateReset
              ? generateValidPassword(target.username)
              : explicitPassword;
            users.setPassword(target.username, newPassword);
            sessions.destroyForUser(target.username);
            closeSseForUser(target.username, { reason: 'kredensial' });
            if (generateReset) generatedPassword = newPassword;
            auditUserAction(req, session, {
              action: 'user.password_reset',
              target: target.username,
              detail: generateReset ? 'random password' : null,
              message: `Password for '${target.username}' was reset; all sessions were signed out.`,
            });
          }
          if (hasRole) broadcastPresence();
          const fresh = users.find(target.username);
          const payload = { user: publicUser(fresh) };
          if (generatedPassword) payload.generatedPassword = generatedPassword;
          sendJson(res, 200, payload);
        } catch (err) {
          auditUserAction(req, session, {
            action: auditAction,
            target: username,
            result: 'error',
            message: err.message,
          });
          throw err;
        }
        return;
      }

      if (userMatch && method === 'DELETE') {
        const session = requireAdmin(req);
        const username = decodeParam(userMatch[1]);
        try {
          const target = users.find(username);
          if (!target) {
            throw new HttpError(404, `User '${username}' not found.`, {
              code: 'NOT_FOUND',
            });
          }
          users.remove(target.username);
          sessions.destroyForUser(target.username);
          closeSseForUser(target.username, { reason: 'dihapus' });
          if (session.username.toLowerCase() === target.username.toLowerCase()) {
            clearSessionCookie(res);
          }
          broadcastPresence();
          auditUserAction(req, session, {
            action: 'user.remove',
            target: target.username,
            message: `User '${target.username}' was deleted.`,
          });
          sendJson(res, 200, { ok: true, message: `User '${target.username}' was deleted.` });
        } catch (err) {
          auditUserAction(req, session, {
            action: 'user.remove',
            target: username,
            result: 'error',
            message: err.message,
          });
          throw err;
        }
        return;
      }

      if (pathname === '/api/settings/storage' && method === 'GET') {
        requireAdmin(req);
        const settings = await mgr.getStorageSettings();
        sendJson(res, 200, { settings });
        return;
      }

      if (pathname === '/api/settings/storage' && method === 'PUT') {
        const session = requireAdmin(req);
        const body = await readJsonBody(req);
        const result = await mgr.updateStorageSettings(body, session, getClientIp(req));
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/storage/locations' && method === 'GET') {
        requireAdmin(req);
        sendJson(res, 200, await mgr.listStorageLocations());
        return;
      }

      if (pathname === '/api/storage/locations' && method === 'POST') {
        const session = requireAdmin(req);
        const body = await readJsonBody(req);
        const result = await mgr.addStorageLocation(body, session, getClientIp(req));
        sendJson(res, 201, result);
        return;
      }

      const storageLocationMatch = pathname.match(/^\/api\/storage\/locations\/([^/]+)$/);
      if (storageLocationMatch && method === 'DELETE') {
        const session = requireAdmin(req);
        const result = await mgr.removeStorageLocation(
          decodeParam(storageLocationMatch[1]),
          session,
          getClientIp(req),
        );
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/images' && method === 'GET') {
        requireAdmin(req);
        const catalog = await mgr.getImages(url.searchParams.get('location') || '');
        sendJson(res, 200, catalog);
        return;
      }

      if (pathname === '/api/images/replicate' && method === 'POST') {
        const session = requireAdmin(req);
        const body = await readJsonBody(req);
        const job = await mgr.startReplicateImage(body, session, getClientIp(req));
        sendJson(res, 202, { job });
        return;
      }

      if (pathname === '/api/state' && method === 'GET') {
        requireAuth(req);
        sendJson(res, 200, { ...mgr.getState(), presence: buildPresence() });
        return;
      }

      if (pathname === '/api/metrics' && method === 'GET') {
        requireAuth(req);
        const metrics = mgr.getMetrics(url.searchParams.get('range'));
        sendJson(res, 200, metrics);
        return;
      }

      const metricsMatch = pathname.match(/^\/api\/vms\/([^/]+)\/metrics$/);
      if (metricsMatch && method === 'GET') {
        requireAuth(req);
        const vmName = decodeParam(metricsMatch[1]);
        const metrics = mgr.getMetrics(url.searchParams.get('range'), { vmName });
        sendJson(res, 200, metrics);
        return;
      }

      if (pathname === '/api/activity' && method === 'GET') {
        requireAuth(req);
        const filterHost = hostId || url.searchParams.get('host') || null;
        sendJson(res, 200, {
          entries: audit.list(url.searchParams.get('limit') || 100, { host: filterHost }),
        });
        return;
      }

      if (pathname === '/api/events' && method === 'GET') {
        handleEvents(req, res, { hostId });
        return;
      }

      if (pathname === '/api/switches' && method === 'GET') {
        requireAuth(req);
        const switches = await mgr.getSwitches();
        const hostNetworkSuggestion =
          typeof mgr.getHostNetworkSuggestion === 'function'
            ? mgr.getHostNetworkSuggestion()
            : null;
        sendJson(res, 200, {
          switches,
          ...(hostNetworkSuggestion ? { hostNetworkSuggestion } : {}),
        });
        return;
      }

      if (pathname === '/api/netadapters' && method === 'GET') {
        requireAuth(req);
        const adapters = await mgr.getNetAdapters();
        sendJson(res, 200, { adapters });
        return;
      }

      if (pathname === '/api/switches' && method === 'POST') {
        const session = requireAdmin(req);
        const body = await readJsonBody(req);
        const result = await mgr.createSwitch(body, session, getClientIp(req));
        sendJson(res, 201, result);
        return;
      }

      const hostNetworkMatch = pathname.match(/^\/api\/switches\/([^/]+)\/host-network$/);
      if (hostNetworkMatch && method === 'PUT') {
        const session = requireAdmin(req);
        const switchName = decodeParam(hostNetworkMatch[1]);
        const body = await readJsonBody(req);
        const result = await mgr.updateSwitchHostNetwork(
          switchName,
          body,
          session,
          getClientIp(req),
        );
        sendJson(res, 200, result);
        return;
      }

      const switchMatch = pathname.match(/^\/api\/switches\/([^/]+)$/);
      if (switchMatch && method === 'PATCH') {
        const session = requireAdmin(req);
        const switchName = decodeParam(switchMatch[1]);
        const body = await readJsonBody(req);
        const result = await mgr.updateSwitch(switchName, body, session, getClientIp(req));
        sendJson(res, 200, result);
        return;
      }

      if (switchMatch && method === 'DELETE') {
        const session = requireAdmin(req);
        const switchName = decodeParam(switchMatch[1]);
        const result = await mgr.deleteSwitch(switchName, session, getClientIp(req));
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/vms/jobs' && method === 'GET') {
        requireAuth(req);
        const jobs = typeof mgr.getJobs === 'function' ? mgr.getJobs() : [];
        sendJson(res, 200, { jobs });
        return;
      }

      if (pathname === '/api/vms/jobs' && method === 'POST') {
        const session = requireAdmin(req);
        const body = await readJsonBody(req);
        if (typeof mgr.startCreateVm !== 'function') {
          throw new HttpError(501, 'Background VM creation is not supported by this server.');
        }
        const job = mgr.startCreateVm(body, session, getClientIp(req));
        sendJson(res, 202, { job });
        return;
      }

      if (pathname === '/api/vms' && method === 'POST') {
        const session = requireAdmin(req);
        const body = await readJsonBody(req);
        const result = await mgr.createVm(body, session, getClientIp(req));
        sendJson(res, 201, result);
        return;
      }

      let m = pathname.match(/^\/api\/vms\/([^/]+)\/details$/);
      if (m && method === 'GET') {
        requireAuth(req);
        const vmName = decodeParam(m[1]);
        const details = await mgr.getDetails(vmName);
        sendJson(res, 200, { details });
        return;
      }

      m = pathname.match(/^\/api\/vms\/([^/]+)\/config$/);
      if (m && method === 'PATCH') {
        const session = requireAdmin(req);
        const vmName = decodeParam(m[1]);
        const body = await readJsonBody(req);
        const result = await mgr.updateVmConfig(vmName, body, session, getClientIp(req));
        sendJson(res, 200, result);
        return;
      }

      m = pathname.match(/^\/api\/vms\/([^/]+)\/disks\/resize$/);
      if (m && method === 'POST') {
        const session = requireAdmin(req);
        const vmName = decodeParam(m[1]);
        const body = await readJsonBody(req);
        const result = await mgr.resizeDisk(vmName, body, session, getClientIp(req));
        sendJson(res, 200, result);
        return;
      }

      m = pathname.match(/^\/api\/vms\/([^/]+)\/disks\/standalone$/);
      if (m && method === 'POST') {
        const session = requireAdmin(req);
        const vmName = decodeParam(m[1]);
        const body = await readJsonBody(req);
        const result = await mgr.makeDiskStandalone(vmName, body, session, getClientIp(req));
        sendJson(res, 200, result);
        return;
      }

      m = pathname.match(/^\/api\/vms\/([^/]+)\/actions$/);
      if (m && method === 'POST') {
        const session = requireAdmin(req);
        const vmName = decodeParam(m[1]);
        const body = await readJsonBody(req);
        const action = String(body.action ?? '').trim();
        const result = await mgr.performAction(vmName, action, session, getClientIp(req));
        sendJson(res, 200, result);
        return;
      }

      m = pathname.match(/^\/api\/vms\/([^/]+)\/checkpoints$/);
      if (m && method === 'POST') {
        const session = requireAdmin(req);
        const vmName = decodeParam(m[1]);
        const body = await readJsonBody(req);
        const result = await mgr.createCheckpoint(vmName, body.name, session, getClientIp(req));
        sendJson(res, 201, result);
        return;
      }

      m = pathname.match(/^\/api\/vms\/([^/]+)\/checkpoints\/([^/]+)\/restore$/);
      if (m && method === 'POST') {
        const session = requireAdmin(req);
        const vmName = decodeParam(m[1]);
        const checkpointId = decodeParam(m[2]);
        const result = await mgr.applyCheckpoint(vmName, checkpointId, session, getClientIp(req));
        sendJson(res, 200, result);
        return;
      }

      m = pathname.match(/^\/api\/vms\/([^/]+)\/checkpoints\/([^/]+)$/);
      if (m && method === 'DELETE') {
        const session = requireAdmin(req);
        const vmName = decodeParam(m[1]);
        const checkpointId = decodeParam(m[2]);
        const result = await mgr.deleteCheckpoint(vmName, checkpointId, session, getClientIp(req));
        sendJson(res, 200, result);
        return;
      }

      m = pathname.match(/^\/api\/vms\/([^/]+)$/);
      if (m && method === 'DELETE') {
        const session = requireAdmin(req);
        const vmName = decodeParam(m[1]);
        const body = await readJsonBody(req);
        if (Object.prototype.hasOwnProperty.call(body, 'deleteVhds') && typeof body.deleteVhds !== 'boolean') {
          throw new HttpError(400, 'deleteVhds must be a boolean.', { code: 'INVALID_INPUT' });
        }
        const result = await mgr.deleteVm(vmName, body.deleteVhds === true, session, getClientIp(req));
        sendJson(res, 200, result);
        return;
      }

      throw new HttpError(404, 'API endpoint not found.');
    }

    // ----- static / SPA -----
    if (method === 'GET' || method === 'HEAD') {
      await serveStatic(req, res, pathname);
      return;
    }
    throw new HttpError(405, 'Method not allowed.');
  }

  const handler = async (req, res) => {
    let pathname = '/';
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      pathname = url.pathname;
      await route(req, res, url, pathname);
    } catch (err) {
      if (res.writableEnded) return;
      if (res.headersSent) {
        try {
          res.end();
        } catch {}
        return;
      }
      const status = httpStatusForError(err, 500);
      if (status >= 500) {
        console.error(`[server] ${req.method} ${pathname}:`, err?.message || err);
      }
      const payload = { error: cleanError(err) };
      if (err?.lock) payload.lock = err.lock;
      if (err?.code) payload.code = err.code;
      if (err?.indeterminate) payload.indeterminate = true;
      sendJson(res, status, payload);
    }
  };

  const heartbeat = setInterval(() => {
    const now = Date.now();
    let removed = false;
    for (const client of [...sseClients]) {
      const current = validateSessionToken(client.token);
      if (!current) {
        const reason = users.find(client.username) ? 'kredensial' : 'dihapus';
        try {
          client.res.write(`event: expired\ndata: ${JSON.stringify({ reason })}\n\n`);
          client.res.end();
        } catch {}
        if (sseClients.delete(client)) removed = true;
        continue;
      }
      if (!writeSse(client, ': ping\n\n')) removed = true;
    }
    if (removed) syncDemand();
    pruneFailureMap(loginFails, now, LOGIN_WINDOW_MS, LOGIN_FAILS_MAX_ENTRIES);
    pruneFailureMap(loginUserFails, now, LOGIN_USER_WINDOW_MS, LOGIN_USER_FAILS_MAX_ENTRIES);
    sessions.cleanup();
    broadcastPresence();
  }, heartbeatMs);
  if (typeof heartbeat.unref === 'function') heartbeat.unref();

  function close() {
    clearInterval(heartbeat);
    for (const client of [...sseClients]) {
      try {
        client.res.end();
      } catch {}
    }
    sseClients.clear();
    syncDemand();
  }

  return { handler, close };
}
