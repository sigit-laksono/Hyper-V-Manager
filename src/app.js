import fs from 'node:fs';
import path from 'node:path';
import { PUBLIC_DIR, VERSION } from './config.js';
import { verifyPassword, hashPassword } from './auth.js';
import { cleanError } from './manager.js';

const COOKIE_NAME = 'hv_session';
const DUMMY_HASH = hashPassword('dummy-password-for-timing-equalization');
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILS = 8;
const MAX_BODY_BYTES = 256 * 1024;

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

const STATIC_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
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
        reject(new HttpError(413, 'Body permintaan terlalu besar.'));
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
          reject(new HttpError(400, 'Body permintaan harus berupa objek JSON.'));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new HttpError(400, 'JSON pada body permintaan tidak valid.'));
      }
    });
    req.on('error', () => {
      if (done) return;
      done = true;
      reject(new HttpError(400, 'Gagal membaca body permintaan.'));
    });
  });
}

function decodeParam(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new HttpError(400, 'Parameter URL tidak valid.');
  }
}

export function createRequestHandler({ config, users, sessions, audit, manager, demo }) {
  const sseClients = new Set();
  let clientSeq = 0;
  let lastPresenceKey = '';
  const loginFails = new Map();

  // ---- real-time fan-out -------------------------------------------------
  function broadcast(event, data) {
    if (sseClients.size === 0) return;
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of [...sseClients]) {
      try {
        client.res.write(payload);
      } catch {
        // koneksi mati; akan dibersihkan oleh handler close
      }
    }
  }

  function buildPresence() {
    const map = new Map();
    for (const client of [...sseClients]) {
      const fresh = users.find(client.username);
      if (!fresh) {
        try {
          client.res.write(`event: expired\ndata: ${JSON.stringify({ reason: 'dihapus' })}\n\n`);
          client.res.end();
        } catch {}
        sseClients.delete(client);
        continue;
      }
      client.role = fresh.role;
      map.set(fresh.username.toLowerCase(), { username: fresh.username, role: fresh.role });
    }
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
  manager.on('vmChanged', (vmName) => broadcast('vm-event', { vmName }));
  audit.on('entry', (entry) => broadcast('activity', entry));

  // ---- helpers -----------------------------------------------------------
  const getClientIp = (req) => {
    if (config.trustProxy) {
      const xff = req.headers['x-forwarded-for'];
      if (xff) {
        const first = String(Array.isArray(xff) ? xff[0] : xff).split(',')[0].trim();
        if (first) return first;
      }
    }
    let ip = req.socket?.remoteAddress || '';
    if (ip.startsWith('::ffff:')) ip = ip.slice(7);
    if (ip === '::1') ip = '127.0.0.1';
    return ip;
  };

  const getSession = (req) => {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[COOKIE_NAME];
    if (!token) return null;
    const sess = sessions.get(token);
    if (!sess) return null;
    const freshUser = users.find(sess.username);
    if (!freshUser) {
      sessions.destroy(token);
      return null;
    }
    return { token, username: freshUser.username, role: freshUser.role };
  };

  const requireAuth = (req) => {
    const session = getSession(req);
    if (!session) throw new HttpError(401, 'Silakan masuk terlebih dahulu.');
    return session;
  };

  const requireAdmin = (req) => {
    const session = requireAuth(req);
    if (session.role !== 'admin') {
      throw new HttpError(403, 'Akses ditolak: peran Anda hanya dapat melihat (read-only).');
    }
    return session;
  };

  const checkCsrf = (req) => {
    if (req.headers['x-requested-with'] !== 'hyperv-web') {
      throw new HttpError(403, 'Permintaan ditolak: header keamanan tidak ditemukan.');
    }
    const origin = req.headers.origin;
    if (origin) {
      let originHost = '';
      try {
        originHost = new URL(origin).host;
      } catch {
        throw new HttpError(403, 'Permintaan ditolak: origin tidak valid.');
      }
      if (originHost !== req.headers.host) {
        throw new HttpError(403, 'Permintaan ditolak: origin tidak sesuai.');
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

  const pruneLoginFails = (ip, now) => {
    const arr = (loginFails.get(ip) || []).filter((t) => now - t < LOGIN_WINDOW_MS);
    if (arr.length) loginFails.set(ip, arr);
    else loginFails.delete(ip);
    return arr;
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
    if (closed) broadcastPresence();
  }

  // ---- static files ------------------------------------------------------
  function serveStatic(req, res, pathname) {
    let rel = pathname;
    if (rel === '/') rel = '/index.html';
    let decoded;
    try {
      decoded = decodeURIComponent(rel);
    } catch {
      throw new HttpError(400, 'URL tidak valid.');
    }
    if (decoded.includes('\0')) throw new HttpError(400, 'URL tidak valid.');
    const filePath = path.normalize(path.join(PUBLIC_DIR, decoded));
    if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
      throw new HttpError(403, 'Akses ditolak.');
    }
    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch {
      throw new HttpError(404, 'Halaman tidak ditemukan.');
    }
    if (!stat.isFile()) throw new HttpError(404, 'Halaman tidak ditemukan.');
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME_TYPES[ext] || 'application/octet-stream';
    // Aset hasil build Vite di /assets/ memakai hash di nama file -> aman di-cache lama.
    const isHashedAsset = decoded.startsWith('/assets/');
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Cache-Control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
      ...STATIC_SECURITY_HEADERS,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      try {
        res.destroy();
      } catch {}
    });
    stream.pipe(res);
  }

  // ---- SSE endpoint ------------------------------------------------------
  function handleEvents(req, res) {
    const session = requireAuth(req);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...STATIC_SECURITY_HEADERS,
    });
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const client = { id: ++clientSeq, res, token: session.token, username: session.username, role: session.role };
    sseClients.add(client);

    const send = (event, data) => {
      try {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      } catch {}
    };
    send('state', manager.getState());
    send('presence', buildPresence());
    broadcastPresence();

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      if (sseClients.delete(client)) broadcastPresence();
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

      if (pathname === '/api/login' && method === 'POST') {
        const ip = getClientIp(req);
        const now = Date.now();
        const fails = pruneLoginFails(ip, now);
        if (fails.length >= LOGIN_MAX_FAILS) {
          const waitMin = Math.max(1, Math.ceil((fails[0] + LOGIN_WINDOW_MS - now) / 60000));
          throw new HttpError(429, `Terlalu banyak percobaan login yang gagal. Coba lagi dalam ${waitMin} menit.`);
        }
        const body = await readJsonBody(req);
        const username = String(body.username ?? '').trim();
        const password = String(body.password ?? '');
        if (!username || !password) throw new HttpError(400, 'Username dan password wajib diisi.');

        const user = users.find(username);
        const passwordOk = verifyPassword(password, user ? user.passwordHash : DUMMY_HASH);
        if (!user || !passwordOk) {
          loginFails.set(ip, [...fails, now]);
          audit.add({
            user: username.slice(0, 64),
            role: 'guest',
            action: 'auth.login_failed',
            target: username.slice(0, 64),
            result: 'error',
            message: 'Username atau password salah.',
            ip,
          });
          throw new HttpError(401, 'Username atau password salah.');
        }
        loginFails.delete(ip);
        const session = sessions.create({ username: user.username, role: user.role });
        setSessionCookie(res, session.token);
        audit.add({
          user: user.username,
          role: user.role,
          action: 'auth.login',
          target: user.username,
          result: 'ok',
          message: 'Berhasil masuk.',
          ip,
        });
        sendJson(res, 200, { user: { username: user.username, role: user.role }, demo: Boolean(demo), version: VERSION });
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
            message: 'Keluar dari aplikasi.',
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
          demo: Boolean(demo),
          version: VERSION,
          config: {
            pollIntervalMs: config.pollIntervalMs,
            sessionTtlHours: config.sessionTtlHours,
          },
        });
        return;
      }

      if (pathname === '/api/state' && method === 'GET') {
        requireAuth(req);
        sendJson(res, 200, { ...manager.getState(), presence: buildPresence() });
        return;
      }

      if (pathname === '/api/activity' && method === 'GET') {
        requireAuth(req);
        sendJson(res, 200, { entries: audit.list(url.searchParams.get('limit') || 100) });
        return;
      }

      if (pathname === '/api/events' && method === 'GET') {
        handleEvents(req, res);
        return;
      }

      if (pathname === '/api/switches' && method === 'GET') {
        requireAuth(req);
        const switches = await manager.getSwitches();
        sendJson(res, 200, { switches });
        return;
      }

      if (pathname === '/api/vms' && method === 'POST') {
        const session = requireAdmin(req);
        const body = await readJsonBody(req);
        const result = await manager.createVm(body, session, getClientIp(req));
        sendJson(res, 201, result);
        return;
      }

      let m = pathname.match(/^\/api\/vms\/([^/]+)\/details$/);
      if (m && method === 'GET') {
        requireAuth(req);
        const vmName = decodeParam(m[1]);
        const details = await manager.getDetails(vmName);
        sendJson(res, 200, { details });
        return;
      }

      m = pathname.match(/^\/api\/vms\/([^/]+)\/actions$/);
      if (m && method === 'POST') {
        const session = requireAdmin(req);
        const vmName = decodeParam(m[1]);
        const body = await readJsonBody(req);
        const action = String(body.action ?? '').trim();
        const result = await manager.performAction(vmName, action, session, getClientIp(req));
        sendJson(res, 200, result);
        return;
      }

      m = pathname.match(/^\/api\/vms\/([^/]+)\/checkpoints$/);
      if (m && method === 'POST') {
        const session = requireAdmin(req);
        const vmName = decodeParam(m[1]);
        const body = await readJsonBody(req);
        const result = await manager.createCheckpoint(vmName, body.name, session, getClientIp(req));
        sendJson(res, 201, result);
        return;
      }

      m = pathname.match(/^\/api\/vms\/([^/]+)\/checkpoints\/([^/]+)\/restore$/);
      if (m && method === 'POST') {
        const session = requireAdmin(req);
        const vmName = decodeParam(m[1]);
        const checkpointId = decodeParam(m[2]);
        const result = await manager.applyCheckpoint(vmName, checkpointId, session, getClientIp(req));
        sendJson(res, 200, result);
        return;
      }

      m = pathname.match(/^\/api\/vms\/([^/]+)\/checkpoints\/([^/]+)$/);
      if (m && method === 'DELETE') {
        const session = requireAdmin(req);
        const vmName = decodeParam(m[1]);
        const checkpointId = decodeParam(m[2]);
        const result = await manager.deleteCheckpoint(vmName, checkpointId, session, getClientIp(req));
        sendJson(res, 200, result);
        return;
      }

      m = pathname.match(/^\/api\/vms\/([^/]+)$/);
      if (m && method === 'DELETE') {
        const session = requireAdmin(req);
        const vmName = decodeParam(m[1]);
        const body = await readJsonBody(req);
        const result = await manager.deleteVm(vmName, Boolean(body.deleteVhds), session, getClientIp(req));
        sendJson(res, 200, result);
        return;
      }

      throw new HttpError(404, 'Endpoint API tidak ditemukan.');
    }

    // ----- static / SPA -----
    if (method === 'GET' || method === 'HEAD') {
      serveStatic(req, res, pathname);
      return;
    }
    throw new HttpError(405, 'Metode tidak diizinkan.');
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
      const status = Number.isInteger(err?.status) ? err.status : 500;
      if (status >= 500) {
        console.error(`[server] ${req.method} ${pathname}:`, err?.message || err);
      }
      const payload = { error: cleanError(err) };
      if (err?.lock) payload.lock = err.lock;
      sendJson(res, status, payload);
    }
  };

  const heartbeat = setInterval(() => {
    for (const client of [...sseClients]) {
      const current = sessions.get(client.token);
      if (!current) {
        try {
          client.res.write(`event: expired\ndata: ${JSON.stringify({ reason: 'expired' })}\n\n`);
          client.res.end();
        } catch {}
        sseClients.delete(client);
        continue;
      }
      try {
        client.res.write(': ping\n\n');
      } catch {}
    }
    sessions.cleanup();
    broadcastPresence();
  }, 20000);
  if (typeof heartbeat.unref === 'function') heartbeat.unref();

  function close() {
    clearInterval(heartbeat);
    for (const client of [...sseClients]) {
      try {
        client.res.end();
      } catch {}
    }
    sseClients.clear();
  }

  return { handler, close };
}
