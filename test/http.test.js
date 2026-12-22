import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequestHandler, LOGIN_RATE_LIMITS, SSE_RETRY_MS } from '../src/app.js';
import { UserStore, SessionStore } from '../src/auth.js';
import { AuditLog } from '../src/audit.js';
import { DemoService } from '../src/demo.js';
import { Manager } from '../src/manager.js';
import { VERSION } from '../src/config.js';
import { makeTempDir, removeTempDir, makeTestConfig, delay } from './helpers.js';

const CSRF = { 'x-requested-with': 'hyperv-web' };

async function startTestServer({ heartbeatMs = 60000 } = {}) {
  const dir = makeTempDir('hv-http-');
  const publicDir = path.join(dir, 'public');
  fs.mkdirSync(publicDir, { recursive: true });
  const indexContent = `<!doctype html><html><body><p>${'konten uji kompresi '.repeat(300)}</p></body></html>`;
  fs.writeFileSync(path.join(publicDir, 'index.html'), indexContent, 'utf8');

  const users = new UserStore(path.join(dir, 'users.json'));
  users.add('admin', 'admin', 'AdminPass123');
  users.add('viewer', 'viewer', 'ViewerPass123');

  const config = makeTestConfig();
  const audit = new AuditLog(path.join(dir, 'audit.log'), {
    maxBytes: config.auditMaxBytes,
    maxFiles: config.auditMaxFiles,
  });
  const sessions = new SessionStore(config.sessionTtlHours * 3600 * 1000);
  const service = new DemoService();
  const manager = new Manager({ service, audit, config, demo: true });
  await manager.poll();

  const app = createRequestHandler({
    config,
    users,
    sessions,
    audit,
    manager,
    demo: true,
    publicDir,
    heartbeatMs,
  });
  const server = http.createServer(app.handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;

  return {
    port,
    dir,
    publicDir,
    indexContent,
    users,
    audit,
    manager,
    async close() {
      app.close();
      manager.stop();
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
      await audit.flush().catch(() => {});
      removeTempDir(dir);
    },
  };
}

function request(port, { method = 'GET', urlPath = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: urlPath,
        method,
        headers: {
          ...(payload ? { 'content-type': 'application/json', 'content-length': payload.length } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks);
          const text = raw.toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {}
          resolve({ status: res.statusCode, headers: res.headers, raw, text, json });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function setCookieHeader(res) {
  const value = res.headers['set-cookie'];
  return Array.isArray(value) ? value.join('\n') : String(value || '');
}

async function login(port, username, password) {
  const res = await request(port, {
    method: 'POST',
    urlPath: '/api/login',
    headers: CSRF,
    body: { username, password },
  });
  const header = setCookieHeader(res);
  const match = header.match(/hv_session=([^;]+)/);
  return { res, cookie: match ? `hv_session=${match[1]}` : null, setCookie: header };
}

function openSse(port, cookie) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/api/events',
        method: 'GET',
        headers: { cookie },
      },
      (res) => {
        let buffer = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buffer += chunk;
        });
        res.on('error', () => {});
        resolve({
          res,
          get text() {
            return buffer;
          },
          close() {
            req.destroy();
            res.destroy();
          },
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function waitUntil(fn, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return;
    await delay(5);
  }
  throw new Error('Timeout menunggu kondisi');
}

test('integration HTTP: login sukses, cookie HttpOnly, dan logout', async () => {
  const ctx = await startTestServer();
  try {
    const { res, cookie, setCookie } = await login(ctx.port, 'admin', 'AdminPass123');
    assert.equal(res.status, 200);
    assert.equal(res.json.user.username, 'admin');
    assert.equal(res.json.user.role, 'admin');
    assert.equal(res.json.demo, true);
    assert.equal(res.json.version, VERSION);
    assert.ok(cookie, 'cookie sesi harus dikirim');
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    assert.match(setCookie, /Path=\//);
    assert.match(setCookie, /Max-Age=3600/);

    const me = await request(ctx.port, { urlPath: '/api/me', headers: { cookie } });
    assert.equal(me.status, 200);
    assert.equal(me.json.user.username, 'admin');
    assert.equal(me.json.version, VERSION);

    const logout = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/logout',
      headers: { ...CSRF, cookie },
    });
    assert.equal(logout.status, 200);
    assert.deepEqual(logout.json, { ok: true });
    assert.match(setCookieHeader(logout), /Max-Age=0/);

    const after = await request(ctx.port, { urlPath: '/api/me', headers: { cookie } });
    assert.equal(after.status, 401);
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: login gagal, CSRF header wajib, dan origin dicek', async () => {
  const ctx = await startTestServer();
  try {
    const bad = await login(ctx.port, 'admin', 'SalahPass123');
    assert.equal(bad.res.status, 401);
    assert.match(bad.res.json.error, /salah/i);
    assert.equal(bad.cookie, null);

    const noCsrf = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/login',
      body: { username: 'admin', password: 'AdminPass123' },
    });
    assert.equal(noCsrf.status, 403);
    assert.match(noCsrf.json.error, /header keamanan/i);

    const { cookie } = await login(ctx.port, 'admin', 'AdminPass123');
    const logoutNoCsrf = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/logout',
      headers: { cookie },
    });
    assert.equal(logoutNoCsrf.status, 403);

    const badOrigin = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/logout',
      headers: { ...CSRF, cookie, origin: 'http://evil.example' },
    });
    assert.equal(badOrigin.status, 403);
    assert.match(badOrigin.json.error, /origin tidak sesuai/i);

    const unauthState = await request(ctx.port, { urlPath: '/api/state' });
    assert.equal(unauthState.status, 401);
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: viewer mendapat 403 pada endpoint admin tetapi bisa membaca data', async () => {
  const ctx = await startTestServer();
  try {
    const { res, cookie } = await login(ctx.port, 'viewer', 'ViewerPass123');
    assert.equal(res.status, 200);
    assert.equal(res.json.user.role, 'viewer');

    const state = await request(ctx.port, { urlPath: '/api/state', headers: { cookie } });
    assert.equal(state.status, 200);
    const activity = await request(ctx.port, { urlPath: '/api/activity', headers: { cookie } });
    assert.equal(activity.status, 200);
    const details = await request(ctx.port, {
      urlPath: '/api/vms/App-Backend-02/details',
      headers: { cookie },
    });
    assert.equal(details.status, 200);

    const create = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/vms',
      headers: { ...CSRF, cookie },
      body: { name: 'X' },
    });
    assert.equal(create.status, 403);
    assert.match(create.json.error, /read-only/i);

    const action = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/vms/App-Backend-02/actions',
      headers: { ...CSRF, cookie },
      body: { action: 'shutdown' },
    });
    assert.equal(action.status, 403);

    const checkpoint = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/vms/App-Backend-02/checkpoints',
      headers: { ...CSRF, cookie },
      body: { name: 'x' },
    });
    assert.equal(checkpoint.status, 403);

    const remove = await request(ctx.port, {
      method: 'DELETE',
      urlPath: '/api/vms/Legacy-ERP',
      headers: { ...CSRF, cookie },
      body: { deleteVhds: false },
    });
    assert.equal(remove.status, 403);
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: GET state, activity, dan details VM memakai DemoService', async () => {
  const ctx = await startTestServer();
  try {
    const { res, cookie } = await login(ctx.port, 'admin', 'AdminPass123');
    assert.equal(res.status, 200);

    const state = await request(ctx.port, { urlPath: '/api/state', headers: { cookie } });
    assert.equal(state.status, 200);
    assert.equal(state.json.demo, true);
    assert.ok(Array.isArray(state.json.vms));
    assert.ok(state.json.vms.some((vm) => vm.name === 'App-Backend-02'));
    assert.match(state.json.host.computerName, /Demo/);
    assert.ok(state.json.updatedAt);
    assert.deepEqual(state.json.presence, { online: 0, connections: 0, users: [] });

    const activity = await request(ctx.port, { urlPath: '/api/activity', headers: { cookie } });
    assert.equal(activity.status, 200);
    assert.ok(Array.isArray(activity.json.entries));
    assert.equal(activity.json.entries[0].action, 'auth.login');
    assert.equal(activity.json.entries[0].result, 'ok');

    const details = await request(ctx.port, {
      urlPath: '/api/vms/App-Backend-02/details',
      headers: { cookie },
    });
    assert.equal(details.status, 200);
    assert.equal(details.json.details.name, 'App-Backend-02');
    assert.equal(details.json.details.disks.length, 1);
    assert.ok(Array.isArray(details.json.details.checkpoints));

    const missing = await request(ctx.port, {
      urlPath: '/api/vms/Tidak-Ada/details',
      headers: { cookie },
    });
    assert.equal(missing.status, 404);
    assert.match(missing.json.error, /tidak ditemukan/i);
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: SSE /api/events mengirim retry, event state, dan presence', async () => {
  const ctx = await startTestServer();
  try {
    const { cookie } = await login(ctx.port, 'admin', 'AdminPass123');
    const sse = await openSse(ctx.port, cookie);
    try {
      assert.equal(sse.res.statusCode, 200);
      assert.match(sse.res.headers['content-type'], /text\/event-stream/);
      assert.match(sse.res.headers['cache-control'], /no-cache/);
      await waitUntil(
        () => /event: state\ndata:/.test(sse.text) && /event: presence\ndata:/.test(sse.text)
      );
      assert.ok(sse.text.includes(`retry: ${SSE_RETRY_MS}\n\n`));
      assert.match(sse.text, /event: state\ndata: \{.*"demo":true/);
      assert.match(sse.text, /event: presence\ndata: \{.*"connections":1/);
      const presenceMatch = sse.text.match(/event: presence\ndata: (\{.*\})\n\n/);
      assert.ok(presenceMatch);
      const presence = JSON.parse(presenceMatch[1]);
      assert.equal(presence.online, 1);
      assert.deepEqual(presence.users, [{ username: 'admin', role: 'admin' }]);
    } finally {
      sse.close();
    }
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: aset statis mengirim header CSP dan kompresi gzip/br', async () => {
  const ctx = await startTestServer();
  try {
    const gzip = await request(ctx.port, {
      urlPath: '/',
      headers: { 'accept-encoding': 'gzip' },
    });
    assert.equal(gzip.status, 200);
    assert.equal(gzip.headers['content-encoding'], 'gzip');
    assert.equal(gzip.headers.vary, 'Accept-Encoding');
    assert.match(gzip.headers['content-security-policy'], /default-src 'self'/);
    assert.match(gzip.headers['content-security-policy'], /frame-ancestors 'none'/);
    assert.equal(gzip.headers['x-frame-options'], 'DENY');
    assert.equal(gzip.headers['x-content-type-options'], 'nosniff');
    assert.equal(gzip.headers['referrer-policy'], 'no-referrer');
    assert.equal(zlib.gunzipSync(gzip.raw).toString('utf8'), ctx.indexContent);

    const identity = await request(ctx.port, { urlPath: '/' });
    assert.equal(identity.status, 200);
    assert.equal(identity.headers['content-encoding'], undefined);
    assert.equal(identity.text, ctx.indexContent);
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: rate limit login mengembalikan 429 setelah batas kegagalan per IP', async () => {
  const ctx = await startTestServer();
  try {
    const max = LOGIN_RATE_LIMITS.maxFailsPerIp;
    for (let i = 0; i < max; i++) {
      const fail = await request(ctx.port, {
        method: 'POST',
        urlPath: '/api/login',
        headers: CSRF,
        body: { username: `tidak-ada-${i}`, password: 'PasswordSalah1' },
      });
      assert.equal(fail.status, 401, `percobaan gagal ke-${i + 1} harus 401`);
    }
    const limited = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/login',
      headers: CSRF,
      body: { username: 'admin', password: 'AdminPass123' },
    });
    assert.equal(limited.status, 429);
    assert.match(limited.json.error, /terlalu banyak percobaan login/i);
  } finally {
    await ctx.close();
  }
});
