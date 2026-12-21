import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import {
  validateUsername,
  validatePassword,
  hashPassword,
  verifyPassword,
  credentialVersion,
  UserStore,
  SessionStore,
  ROLES,
} from '../src/auth.js';
import {
  createRequestHandler,
  pruneFailureMap,
  recordFailure,
  resolveClientIp,
  LOGIN_RATE_LIMITS,
} from '../src/app.js';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'hv-task02-'));
}

function makeResponse() {
  const res = new EventEmitter();
  res.statusCode = 0;
  res.headersSent = false;
  res.writableEnded = false;
  res.headers = {};
  res.chunks = [];
  res.writeHead = function writeHead(status, headers = {}) {
    this.statusCode = status;
    this.headersSent = true;
    for (const [key, value] of Object.entries(headers)) {
      this.headers[key.toLowerCase()] = value;
    }
  };
  res.setHeader = function setHeader(key, value) {
    this.headers[key.toLowerCase()] = value;
  };
  res.getHeader = function getHeader(key) {
    return this.headers[key.toLowerCase()];
  };
  res.flushHeaders = function flushHeaders() {};
  res.write = function write(chunk) {
    if (chunk) this.chunks.push(Buffer.from(chunk));
    return true;
  };
  res.end = function end(chunk) {
    if (chunk) this.chunks.push(Buffer.from(chunk));
    this.writableEnded = true;
    this.emit('close');
    return this;
  };
  res.text = function text() {
    return Buffer.concat(this.chunks).toString('utf8');
  };
  res.json = function json() {
    const text = this.text();
    return text ? JSON.parse(text) : null;
  };
  return res;
}

function makeRequest({ method = 'GET', url = '/', headers = {}, body = null, ip = '127.0.0.1' }) {
  const req = Readable.from(body == null ? [] : [Buffer.from(JSON.stringify(body))]);
  req.method = method;
  req.url = url;
  req.headers = { host: 'localhost', ...headers };
  req.socket = { remoteAddress: ip };
  return req;
}

function dispatch(handler, req) {
  const res = makeResponse();
  return new Promise((resolve, reject) => {
    const originalEnd = res.end.bind(res);
    res.end = (chunk) => {
      originalEnd(chunk);
      resolve(res);
    };
    handler(req, res).catch(reject);
  });
}

function createTestApp(store) {
  const manager = new EventEmitter();
  manager.getState = () => ({ vms: [] });
  const audit = Object.assign(new EventEmitter(), { add() {} });
  const sessions = new SessionStore(60 * 60 * 1000);
  const app = createRequestHandler({
    config: {
      trustProxy: false,
      trustedProxies: [],
      sessionTtlHours: 1,
      cookieSecure: false,
      pollIntervalMs: 60000,
    },
    users: store,
    sessions,
    audit,
    manager,
    demo: false,
  });
  return { ...app, sessions, manager };
}

test('validatePassword menolak 7 karakter dan menerima 8 karakter', () => {
  assert.throws(() => validatePassword('1234567'), /minimal 8 karakter/i);
  assert.doesNotThrow(() => validatePassword('12345678'));
  assert.throws(() => validatePassword('a'.repeat(201)), /maksimal 200 karakter/i);
  assert.throws(() => validatePassword('12345678', '12345678'), /tidak boleh sama dengan username/i);
  assert.throws(() => validatePassword('USERNAME1', 'username1'), /tidak boleh sama dengan username/i);
  assert.doesNotThrow(() => validatePassword('Password123', 'admin'));
});

test('UserStore menolak password pendek/sama username dan mencatat passwordChangedAt', () => {
  const dir = makeTempDir();
  try {
    const file = path.join(dir, 'users.json');
    const store = new UserStore(file);
    assert.throws(() => store.add('tester01', 'viewer', '1234567'), /minimal 8 karakter/i);
    assert.throws(() => store.add('tester01', 'viewer', 'Tester01'), /tidak boleh sama dengan username/i);

    store.add('tester01', 'viewer', 'Password123');
    const created = store.find('tester01');
    assert.ok(created.passwordChangedAt);
    const firstVersion = credentialVersion(created);

    store.setPassword('tester01', 'NewPassword456');
    const updated = store.find('tester01');
    assert.ok(updated.passwordChangedAt);
    assert.notEqual(credentialVersion(updated), firstVersion);
    assert.ok(verifyPassword('NewPassword456', updated.passwordHash));
    assert.equal(verifyPassword('Password123', updated.passwordHash), false);
    assert.throws(() => store.setPassword('tester01', '1234567'), /minimal 8 karakter/i);
    assert.throws(() => store.setPassword('tester01', 'Tester01'), /tidak boleh sama dengan username/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('UserStore tetap membaca users.json lama tanpa passwordChangedAt', () => {
  const dir = makeTempDir();
  try {
    const file = path.join(dir, 'users.json');
    const legacy = {
      users: [
        {
          username: 'lama',
          role: 'admin',
          passwordHash: hashPassword('LegacyPass1'),
          createdAt: '2024-01-01T00:00:00.000Z',
        },
      ],
    };
    fs.writeFileSync(file, JSON.stringify(legacy), 'utf8');
    const store = new UserStore(file);
    const user = store.find('lama');
    assert.ok(user);
    assert.equal(user.passwordChangedAt, '2024-01-01T00:00:00.000Z');
    assert.ok(credentialVersion(user));
    assert.ok(verifyPassword('LegacyPass1', user.passwordHash));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('pruneFailureMap membatasi ukuran map dan membuang entri kedaluwarsa', () => {
  const { windowMs, maxIpEntries } = LOGIN_RATE_LIMITS;
  const now = 1_700_000_000_000;
  const map = new Map();
  for (let i = 0; i < 5000; i++) {
    const ip = `10.${Math.floor(i / 65536) % 256}.${Math.floor(i / 256) % 256}.${i % 256}`;
    recordFailure(map, ip, now, windowMs, maxIpEntries);
  }
  assert.equal(map.size, maxIpEntries);
  assert.ok(map.size <= maxIpEntries);

  pruneFailureMap(map, now + windowMs + 1, windowMs, maxIpEntries);
  assert.equal(map.size, 0);
});

test('resolveClientIp memakai trustedProxies dan menolak XFF dari sumber tak tepercaya', () => {
  const proxied = {
    socket: { remoteAddress: '::ffff:10.0.0.5' },
    headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.2' },
  };
  assert.equal(resolveClientIp(proxied, { trustProxy: false }), '10.0.0.5');
  assert.equal(
    resolveClientIp(proxied, { trustProxy: true, trustedProxies: ['10.0.0.0/24'] }),
    '203.0.113.9'
  );

  const spoofed = {
    socket: { remoteAddress: '192.168.1.50' },
    headers: { 'x-forwarded-for': '1.2.3.4' },
  };
  assert.equal(
    resolveClientIp(spoofed, { trustProxy: true, trustedProxies: ['10.0.0.0/24'] }),
    '192.168.1.50'
  );

  const appended = {
    socket: { remoteAddress: '10.0.0.5' },
    headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.9' },
  };
  assert.equal(
    resolveClientIp(appended, { trustProxy: true, trustedProxies: ['10.0.0.0/24'] }),
    '203.0.113.9'
  );
});

test('integration: login, ganti password via store, request berikutnya 401 dan SSE expired', async () => {
  const dir = makeTempDir();
  const appRef = { close() {} };
  try {
    const file = path.join(dir, 'users.json');
    const store = new UserStore(file);
    store.add('admin', 'admin', 'Password123');
    const app = createTestApp(store);
    appRef.close = app.close;

    const loginRes = await dispatch(
      app.handler,
      makeRequest({
        method: 'POST',
        url: '/api/login',
        headers: { 'x-requested-with': 'hyperv-web' },
        body: { username: 'admin', password: 'Password123' },
      })
    );
    assert.equal(loginRes.statusCode, 200);
    const setCookie = loginRes.getHeader('set-cookie');
    assert.ok(setCookie);
    const cookie = setCookie.split(';')[0];

    const meRes = await dispatch(app.handler, makeRequest({ url: '/api/me', headers: { cookie } }));
    assert.equal(meRes.statusCode, 200);
    assert.equal(meRes.json().user.username, 'admin');

    // Buka koneksi SSE dengan sesi yang sama.
    const sseRes = makeResponse();
    const sseReq = makeRequest({ url: '/api/events', headers: { cookie } });
    await app.handler(sseReq, sseRes);
    assert.equal(sseRes.statusCode, 200);
    assert.match(sseRes.getHeader('content-type'), /text\/event-stream/);

    store.setPassword('admin', 'NewPassword456');

    const afterRes = await dispatch(app.handler, makeRequest({ url: '/api/me', headers: { cookie } }));
    assert.equal(afterRes.statusCode, 401);

    // Request di atas sudah menginvalidasi sesi; heartbeat/request berikutnya
    // mengirim event expired ke koneksi SSE yang masih terbuka.
    assert.equal(sseRes.writableEnded, true);
    assert.match(sseRes.text(), /event: expired/);

    // Sesi lama sudah dihapus dari store.
    assert.equal(app.sessions.get(cookie.slice('hv_session='.length)), null);
  } finally {
    appRef.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('hashPassword dan verifyPassword memakai scrypt dengan salt acak', () => {
  const first = hashPassword('Rahasia123');
  const second = hashPassword('Rahasia123');
  assert.match(first, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.notEqual(first, second, 'salt harus acak per hash');
  assert.equal(verifyPassword('Rahasia123', first), true);
  assert.equal(verifyPassword('Rahasia123', second), true);
  assert.equal(verifyPassword('SalahPass1', first), false);
  assert.equal(verifyPassword('', first), false);
  for (const broken of [null, undefined, '', 'plaintext', 'scrypt$zz$zz', 'scrypt$abcd$', 'scrypt$abcd$00']) {
    assert.equal(verifyPassword('Rahasia123', broken), false, `hash rusak harus ditolak: ${broken}`);
  }
});

test('validateUsername hanya menerima 2-32 karakter alfanumerik . _ -', () => {
  for (const ok of ['ab', 'Admin', 'user.name', 'user_name', 'user-name', 'A1'.repeat(16)]) {
    assert.equal(validateUsername(ok), true, `seharusnya valid: ${ok}`);
  }
  for (const bad of ['', 'a', 'a'.repeat(33), 'bad name', 'bad/name', 'user@host', 'üser', null, undefined]) {
    assert.equal(validateUsername(bad), false, `seharusnya tidak valid: ${bad}`);
  }
});

test('UserStore CRUD: tambah, ubah peran, hapus, duplikat, dan proteksi admin terakhir', () => {
  const dir = makeTempDir();
  try {
    const file = path.join(dir, 'users.json');
    const store = new UserStore(file);
    assert.deepEqual(store.list(), []);

    store.add('Admin', 'admin', 'AdminPass123');
    store.add('viewer01', 'viewer', 'ViewerPass123');
    assert.equal(store.list().length, 2);
    assert.ok(store.find('admin'), 'pencarian username tidak peka huruf besar/kecil');
    assert.equal(store.find('VIEWER01').role, 'viewer');
    assert.throws(() => store.add('admin', 'viewer', 'AnotherPass1'), /sudah ada/i);
    assert.throws(() => store.add('bad name', 'viewer', 'AnotherPass1'), /Username harus/);
    assert.throws(() => store.add('operator', 'superadmin', 'AnotherPass1'), /Peran harus/);
    assert.throws(() => store.add('operator', 'viewer', 'short'), /minimal 8 karakter/i);

    // Admin terakhir tidak bisa diturunkan atau dihapus.
    assert.throws(() => store.setRole('Admin', 'viewer'), /admin terakhir/i);
    assert.throws(() => store.remove('Admin'), /admin terakhir/i);
    assert.throws(() => store.setRole('ghost', 'admin'), /tidak ditemukan/i);
    assert.throws(() => store.setRole('viewer01', 'owner'), /Peran harus/);
    assert.throws(() => store.remove('ghost'), /tidak ditemukan/i);

    store.setRole('viewer01', 'admin');
    assert.equal(store.find('viewer01').role, 'admin');
    assert.equal(store.countAdmins(), 2);
    store.setRole('Admin', 'viewer');
    assert.equal(store.find('admin').role, 'viewer');
    assert.equal(store.countAdmins(), 1);

    const reloaded = new UserStore(file);
    assert.equal(reloaded.find('viewer01').role, 'admin');
    assert.equal(reloaded.find('admin').role, 'viewer');
    assert.equal(reloaded.list().length, 2);

    assert.equal(reloaded.remove('admin'), true);
    assert.equal(reloaded.find('admin'), null);
    assert.equal(reloaded.list().length, 1);
    assert.throws(() => reloaded.remove('viewer01'), /admin terakhir/i);
    assert.equal(new UserStore(file).list().length, 1);
    assert.ok(ROLES.includes('admin') && ROLES.includes('viewer'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SessionStore membuat, membaca, menghapus, dan mengedaluwarsakan sesi', () => {
  const user = {
    username: 'admin',
    role: 'admin',
    passwordHash: 'scrypt$aa$bb',
    passwordChangedAt: '2026-01-01T00:00:00.000Z',
  };
  const store = new SessionStore(60_000);
  const session = store.create(user);
  assert.match(session.token, /^[0-9a-f]{64}$/);
  assert.equal(session.username, 'admin');
  assert.equal(session.role, 'admin');
  assert.ok(session.authStamp);
  assert.equal(store.size(), 1);
  assert.equal(store.get(session.token), session);
  assert.equal(store.get('tidak-ada'), null);
  assert.equal(store.get(''), null);

  const second = store.create({ ...user, username: 'Viewer' });
  assert.equal(store.destroyForUser('viewer'), 1);
  assert.equal(store.get(second.token), null);
  assert.equal(store.get(session.token), session);

  assert.equal(store.destroy(session.token), true);
  assert.equal(store.destroy(session.token), false);
  assert.equal(store.size(), 0);

  // TTL 0 -> sesi langsung kedaluwarsa saat dibaca dan dibersihkan.
  const expiredStore = new SessionStore(0);
  const expired = expiredStore.create(user);
  assert.equal(expiredStore.get(expired.token), null);
  assert.equal(expiredStore.size(), 0);

  const cleanupStore = new SessionStore(-1);
  cleanupStore.create(user);
  assert.doesNotThrow(() => cleanupStore.cleanup());
  assert.equal(cleanupStore.size(), 0);
});
