import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { createRequestHandler, loginUsernameRateKey, SSE_RETRY_MS } from '../src/app.js';
import { UserError } from '../src/manager.js';

function callAction(actionError) {
  return new Promise((resolve, reject) => {
    const manager = new EventEmitter();
    manager.performAction = async () => {
      throw actionError;
    };
    manager.getState = () => ({});
    const req = Readable.from([Buffer.from(JSON.stringify({ action: 'start' }))]);
    req.method = 'POST';
    req.url = '/api/vms/Vm-1/actions';
    req.headers = {
      cookie: 'hv_session=tok',
      'x-requested-with': 'hyperv-web',
      host: 'localhost',
    };
    req.socket = { remoteAddress: '127.0.0.1' };
    let close = () => {};
    const res = {
      statusCode: 0,
      headersSent: false,
      writableEnded: false,
      chunks: [],
      writeHead(status) {
        this.statusCode = status;
        this.headersSent = true;
      },
      setHeader() {},
      end(chunk) {
        if (chunk) this.chunks.push(Buffer.from(chunk));
        this.writableEnded = true;
        close();
        try {
          const body = JSON.parse(Buffer.concat(this.chunks).toString('utf8'));
          resolve({ status: this.statusCode, body });
        } catch (err) {
          reject(err);
        }
      },
    };

    const created = createRequestHandler({
      config: { trustProxy: false, sessionTtlHours: 1, cookieSecure: false, pollIntervalMs: 60000 },
      users: { find: (name) => (name === 'admin' ? { username: 'admin', role: 'admin' } : null) },
      sessions: {
        get: (token) => (token === 'tok' ? { username: 'admin', role: 'admin' } : null),
        destroy() {},
        cleanup() {},
      },
      audit: Object.assign(new EventEmitter(), { add() {} }),
      manager,
    });
    close = created.close;
    created.handler(req, res).catch((err) => {
      close();
      reject(err);
    });
  });
}

test('handler memetakan AGENT_BUSY ke HTTP 503', async () => {
  const err = Object.assign(new Error('Agent PowerShell sibuk; antrean penuh.'), { code: 'AGENT_BUSY' });
  const res = await callAction(err);
  assert.equal(res.status, 503);
  assert.equal(res.body.code, 'AGENT_BUSY');
  assert.match(res.body.error, /sibuk/i);
});

test('handler menyertakan code dan indeterminate pada payload error', async () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    const err = new UserError('The outcome is unknown; check the VM state before trying again.', 500, {
      code: 'INDETERMINATE',
      indeterminate: true,
    });
    const res = await callAction(err);
    assert.equal(res.status, 500);
    assert.equal(res.body.code, 'INDETERMINATE');
    assert.equal(res.body.indeterminate, true);
    assert.match(res.body.error, /check the VM state/i);
  } finally {
    console.error = originalError;
  }
});

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForCondition(fn, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return;
    await delay(5);
  }
  throw new Error('Timeout menunggu kondisi');
}

function setupLiveServer({ heartbeatMs } = {}) {
  const manager = new EventEmitter();
  const demands = [];
  manager.setDemand = (count) => demands.push(count);
  manager.getState = () => ({ host: {}, vms: [], locks: {}, updatedAt: null, agentOk: true, agentError: null });
  const audit = Object.assign(new EventEmitter(), {
    add() {},
    list() {
      return [];
    },
  });
  const created = createRequestHandler({
    config: { trustProxy: false, sessionTtlHours: 1, cookieSecure: false, pollIntervalMs: 60000 },
    users: { find: (name) => (name === 'admin' ? { username: 'admin', role: 'admin' } : null) },
    sessions: {
      get: (token) => (token === 'tok' ? { username: 'admin', role: 'admin' } : null),
      destroy() {},
      cleanup() {},
    },
    audit,
    manager,
    heartbeatMs,
  });
  const server = http.createServer(created.handler);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        port: server.address().port,
        manager,
        audit,
        demands,
        async close() {
          created.close();
          server.closeAllConnections?.();
          await new Promise((done) => server.close(() => done()));
        },
      });
    });
  });
}

function openSse(port) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/api/events',
        method: 'GET',
        headers: { cookie: 'hv_session=tok' },
      },
      (res) => {
        let buffer = '';
        const waiters = [];
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buffer += chunk;
          for (const check of [...waiters]) check();
        });
        res.on('error', () => {});
        const waitFor = (pattern, timeoutMs = 1500) =>
          new Promise((ok, fail) => {
            const check = () => {
              if (!pattern.test(buffer)) return;
              clearTimeout(timer);
              const idx = waiters.indexOf(check);
              if (idx >= 0) waiters.splice(idx, 1);
              ok(buffer);
            };
            const timer = setTimeout(() => {
              const idx = waiters.indexOf(check);
              if (idx >= 0) waiters.splice(idx, 1);
              fail(new Error(`Timeout menunggu ${pattern}; buffer=${buffer.slice(0, 300)}`));
            }, timeoutMs);
            waiters.push(check);
            check();
          });
        settled = true;
        resolve({
          headers: res.headers,
          waitFor,
          text: () => buffer,
          close() {
            req.destroy();
            res.destroy();
          },
        });
      },
    );
    req.on('error', (err) => {
      if (!settled) reject(err);
    });
    req.end();
  });
}

test('SSE mengirim retry, heartbeat, Permissions-Policy, dan mengatur demand', async () => {
  const ctx = await setupLiveServer({ heartbeatMs: 30 });
  try {
    const first = await openSse(ctx.port);
    await first.waitFor(new RegExp(`retry: ${SSE_RETRY_MS}\\n\\n`));
    assert.equal(SSE_RETRY_MS, 5000);
    assert.equal(first.headers['permissions-policy'], 'camera=(), microphone=(), geolocation=()');
    await first.waitFor(/event: state\ndata:/);
    await first.waitFor(/: ping\n\n/);
    assert.deepEqual(ctx.demands, [1]);

    const second = await openSse(ctx.port);
    await first.waitFor(/"connections":2/);
    await waitForCondition(() => ctx.demands.at(-1) === 2);

    second.close();
    await first.waitFor(/"connections":1/);
    await waitForCondition(() => ctx.demands.at(-1) === 1);

    first.close();
    await waitForCondition(() => ctx.demands.at(-1) === 0);
    assert.deepEqual(ctx.demands, [1, 2, 1, 0]);
  } finally {
    await ctx.close();
  }
});

function createMockSseRequest() {
  const req = new EventEmitter();
  req.method = 'GET';
  req.url = '/api/events';
  req.headers = { cookie: 'hv_session=tok', host: 'localhost' };
  req.socket = { remoteAddress: '127.0.0.1' };
  const res = new EventEmitter();
  res.statusCode = 0;
  res.headersSent = false;
  res.writableEnded = false;
  res.destroyed = false;
  res.writableLength = 0;
  res.chunks = [];
  res.headers = {};
  res.writeHead = (status, headers) => {
    res.statusCode = status;
    res.headers = headers || {};
    res.headersSent = true;
  };
  res.flushHeaders = () => {};
  res.write = (chunk) => {
    res.chunks.push(String(chunk));
    res.writableLength += Buffer.byteLength(String(chunk));
    return true;
  };
  res.end = (chunk) => {
    if (chunk) res.write(chunk);
    res.writableEnded = true;
    res.emit('close');
  };
  res.destroy = () => {
    res.destroyed = true;
    res.emit('close');
  };
  return { req, res };
}

async function connectMockSse() {
  const manager = new EventEmitter();
  const demands = [];
  manager.setDemand = (count) => demands.push(count);
  manager.getState = () => ({ vms: [] });
  const audit = Object.assign(new EventEmitter(), {
    add() {},
    list() {
      return [];
    },
  });
  const created = createRequestHandler({
    config: { trustProxy: false, sessionTtlHours: 1, cookieSecure: false, pollIntervalMs: 60000 },
    users: { find: (name) => (name === 'admin' ? { username: 'admin', role: 'admin' } : null) },
    sessions: {
      get: (token) => (token === 'tok' ? { username: 'admin', role: 'admin' } : null),
      destroy() {},
      cleanup() {},
    },
    audit,
    manager,
  });
  const { req, res } = createMockSseRequest();
  await created.handler(req, res);
  return { manager, audit, demands, created, req, res };
}

test('klien SSE yang melewati ambang writableLength diputus saat broadcast', async () => {
  const ctx = await connectMockSse();
  try {
    assert.deepEqual(ctx.demands, [1]);
    const chunksBefore = ctx.res.chunks.length;
    ctx.res.writableLength = 2 * 1024 * 1024;
    ctx.manager.emit('state', { vms: [{ name: 'Vm-1' }] });
    assert.equal(ctx.res.destroyed, true);
    assert.equal(ctx.res.chunks.length, chunksBefore, 'payload baru tidak boleh ditulis ke klien lambat');
    assert.deepEqual(ctx.demands, [1, 0]);
  } finally {
    ctx.created.close();
  }
});

test('klien SSE diputus bila buffer melewati ambang setelah write', async () => {
  const ctx = await connectMockSse();
  try {
    ctx.res.writableLength = 0;
    ctx.res.write = (chunk) => {
      ctx.res.chunks.push(String(chunk));
      ctx.res.writableLength = 2 * 1024 * 1024;
      return true;
    };
    ctx.audit.emit('entry', { id: 1, action: 'test' });
    assert.equal(ctx.res.destroyed, true);
    assert.deepEqual(ctx.demands, [1, 0]);
  } finally {
    ctx.created.close();
  }
});

test('HARDEN-03: key limiter username hanya dibuat untuk format username valid', () => {
  const invalid = [
    '',
    'a',
    'a'.repeat(33),
    'x'.repeat(256 * 1024),
    'nama tidak valid',
    'user!name',
    'user/name',
    'üsername',
  ];
  const keys = new Map();
  for (const username of invalid) {
    const key = loginUsernameRateKey(username);
    assert.equal(key, null);
    if (key) keys.set(key, true);
  }
  assert.equal(keys.size, 0, 'username tidak valid tidak boleh menambah Map limiter');

  assert.equal(loginUsernameRateKey('admin'), 'admin');
  assert.equal(loginUsernameRateKey('Admin.User-01'), 'admin.user-01');
  assert.equal(loginUsernameRateKey(` ${"a".repeat(32)} `), 'a'.repeat(32));
});
