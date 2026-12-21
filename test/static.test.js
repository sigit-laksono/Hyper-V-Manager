import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { EventEmitter } from 'node:events';
import { createRequestHandler, selectEncoding } from '../src/app.js';

const BIG_JS = `export const payload = ${JSON.stringify('halo dunia '.repeat(400))};\n`;
const BIG_CSS = `.kelas { color: #fff; content: "${'x'.repeat(2000)}"; }\n`;

function setupStaticServer() {
  const publicDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-static-'));
  fs.writeFileSync(path.join(publicDir, 'index.html'), '<!doctype html><title>uji</title>');
  fs.writeFileSync(path.join(publicDir, 'big.js'), BIG_JS);
  fs.writeFileSync(path.join(publicDir, 'big.css'), BIG_CSS);
  fs.writeFileSync(path.join(publicDir, 'small.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(publicDir, 'font.woff2'), Buffer.alloc(4096, 7));
  fs.mkdirSync(path.join(publicDir, 'assets'));
  fs.writeFileSync(path.join(publicDir, 'assets', 'app-abc123.js'), BIG_JS);

  const manager = new EventEmitter();
  manager.getState = () => ({ vms: [] });
  manager.start = () => {};
  manager.stop = () => {};

  const audit = Object.assign(new EventEmitter(), {
    add() {},
    list() {
      return [];
    },
    flush() {},
  });

  const created = createRequestHandler({
    config: { trustProxy: false, sessionTtlHours: 1, cookieSecure: false, pollIntervalMs: 60000 },
    users: { find: () => null },
    sessions: { get: () => null, destroy() {}, cleanup() {} },
    audit,
    manager,
    demo: false,
    publicDir,
  });

  const server = http.createServer(created.handler);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        port: server.address().port,
        async close() {
          created.close();
          server.closeAllConnections?.();
          await new Promise((done) => server.close(() => done()));
          fs.rmSync(publicDir, { recursive: true, force: true });
        },
      });
    });
  });
}

function request(port, urlPath, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: urlPath, method, headers: { Connection: 'close', ...headers } },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

test('selectEncoding memilih br/gzip sesuai Accept-Encoding dan q', () => {
  assert.equal(selectEncoding('gzip, deflate, br'), 'br');
  assert.equal(selectEncoding('gzip'), 'gzip');
  assert.equal(selectEncoding('br;q=0, gzip;q=1'), 'gzip');
  assert.equal(selectEncoding('identity'), 'identity');
  assert.equal(selectEncoding(''), 'identity');
  assert.equal(selectEncoding(undefined), 'identity');
  assert.equal(selectEncoding('*'), 'br');
  assert.equal(selectEncoding('*;q=0'), 'identity');
  assert.equal(selectEncoding('br;q=0, gzip;q=0, *'), 'identity');
  assert.equal(selectEncoding('gzip;q=0, *'), 'br');
  assert.equal(selectEncoding('br;q=0.5, gzip;q=1'), 'gzip');
});

test('aset statis dikompresi brotli dengan header benar', async () => {
  const ctx = await setupStaticServer();
  try {
    const res = await request(ctx.port, '/assets/app-abc123.js', { headers: { 'Accept-Encoding': 'gzip, br' } });
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-encoding'], 'br');
    assert.equal(res.headers.vary, 'Accept-Encoding');
    assert.equal(res.headers['content-type'], 'text/javascript; charset=utf-8');
    assert.match(res.headers['cache-control'], /immutable/);
    assert.equal(Number(res.headers['content-length']), res.body.length);
    assert.equal(zlib.brotliDecompressSync(res.body).toString('utf8'), BIG_JS);
    assert.ok(res.body.length < Buffer.byteLength(BIG_JS) * 0.6);
  } finally {
    await ctx.close();
  }
});

test('aset statis fallback ke gzip saat brotli tidak didukung', async () => {
  const ctx = await setupStaticServer();
  try {
    const res = await request(ctx.port, '/big.js', { headers: { 'Accept-Encoding': 'gzip, deflate' } });
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-encoding'], 'gzip');
    assert.equal(res.headers.vary, 'Accept-Encoding');
    assert.equal(Number(res.headers['content-length']), res.body.length);
    assert.equal(zlib.gunzipSync(res.body).toString('utf8'), BIG_JS);

    const css = await request(ctx.port, '/big.css', { headers: { 'Accept-Encoding': 'br;q=0, gzip;q=0.8' } });
    assert.equal(css.headers['content-encoding'], 'gzip');
    assert.equal(zlib.gunzipSync(css.body).toString('utf8'), BIG_CSS);
  } finally {
    await ctx.close();
  }
});

test('tanpa Accept-Encoding mengirim file mentah (identity)', async () => {
  const ctx = await setupStaticServer();
  try {
    const res = await request(ctx.port, '/big.js');
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-encoding'], undefined);
    assert.equal(res.headers.vary, 'Accept-Encoding');
    assert.equal(Number(res.headers['content-length']), Buffer.byteLength(BIG_JS));
    assert.equal(res.body.toString('utf8'), BIG_JS);
  } finally {
    await ctx.close();
  }
});

test('HEAD mengembalikan header kompresi yang sama tanpa body', async () => {
  const ctx = await setupStaticServer();
  try {
    const get = await request(ctx.port, '/assets/app-abc123.js', { headers: { 'Accept-Encoding': 'br' } });
    const head = await request(ctx.port, '/assets/app-abc123.js', {
      method: 'HEAD',
      headers: { 'Accept-Encoding': 'br' },
    });
    assert.equal(head.status, 200);
    assert.equal(head.headers['content-encoding'], 'br');
    assert.equal(head.headers.vary, 'Accept-Encoding');
    assert.equal(head.headers['content-length'], get.headers['content-length']);
    assert.equal(head.body.length, 0);
  } finally {
    await ctx.close();
  }
});

test('respons statis menyertakan header Permissions-Policy', async () => {
  const ctx = await setupStaticServer();
  try {
    const res = await request(ctx.port, '/index.html');
    assert.equal(res.status, 200);
    assert.equal(res.headers['permissions-policy'], 'camera=(), microphone=(), geolocation=()');
  } finally {
    await ctx.close();
  }
});

test('file kecil dan non-teks tidak dikompresi', async () => {
  const ctx = await setupStaticServer();
  try {
    const small = await request(ctx.port, '/small.js', { headers: { 'Accept-Encoding': 'br, gzip' } });
    assert.equal(small.status, 200);
    assert.equal(small.headers['content-encoding'], undefined);
    assert.equal(small.body.toString('utf8'), 'export const a = 1;\n');

    const font = await request(ctx.port, '/font.woff2', { headers: { 'Accept-Encoding': 'br, gzip' } });
    assert.equal(font.status, 200);
    assert.equal(font.headers['content-encoding'], undefined);
    assert.equal(font.headers.vary, undefined);
    assert.deepEqual(font.body, Buffer.alloc(4096, 7));
  } finally {
    await ctx.close();
  }
});

test('request berulang memakai hasil kompresi yang sama dan path hilang 404', async () => {
  const ctx = await setupStaticServer();
  try {
    const first = await request(ctx.port, '/big.js', { headers: { 'Accept-Encoding': 'br' } });
    const second = await request(ctx.port, '/big.js', { headers: { 'Accept-Encoding': 'br' } });
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.deepEqual(first.body, second.body);

    const missing = await request(ctx.port, '/tidak-ada.js');
    assert.equal(missing.status, 404);
    assert.match(missing.body.toString('utf8'), /tidak ditemukan/i);
  } finally {
    await ctx.close();
  }
});
