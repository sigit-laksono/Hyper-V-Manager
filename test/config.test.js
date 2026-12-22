import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, ensureDataDir, DEFAULT_CONFIG, VERSION } from '../src/config.js';
import { makeTempDir, removeTempDir, makeTestConfig } from './helpers.js';

function setup() {
  const dir = makeTempDir('hv-config-');
  return {
    dir,
    configFile: path.join(dir, 'config.json'),
    dataDir: path.join(dir, 'data'),
    cleanup: () => removeTempDir(dir),
  };
}

test('loadConfig memakai default dan membuat config.json saat belum ada', () => {
  const ctx = setup();
  try {
    const config = loadConfig({}, { configFile: ctx.configFile, dataDir: ctx.dataDir });
    assert.deepEqual(config, DEFAULT_CONFIG);
    assert.ok(fs.existsSync(ctx.configFile), 'config.json default harus dibuat');
    assert.deepEqual(JSON.parse(fs.readFileSync(ctx.configFile, 'utf8')), DEFAULT_CONFIG);
    assert.ok(fs.statSync(ctx.dataDir).isDirectory(), 'direktori data harus dibuat');
  } finally {
    ctx.cleanup();
  }
});

test('loadConfig menggabungkan nilai file dengan override CLI', () => {
  const ctx = setup();
  try {
    fs.mkdirSync(ctx.dir, { recursive: true });
    fs.writeFileSync(
      ctx.configFile,
      JSON.stringify({ host: '127.0.0.1', port: 9000, pollIntervalMs: 5000, cookieSecure: true }),
      'utf8'
    );
    const config = loadConfig(
      { host: ' 10.0.0.2 ', port: '8788' },
      { configFile: ctx.configFile, dataDir: ctx.dataDir }
    );
    assert.equal(config.host, '10.0.0.2');
    assert.equal(config.port, 8788);
    assert.equal(config.pollIntervalMs, 5000);
    assert.equal(config.cookieSecure, true);
    assert.equal(config.sessionTtlHours, DEFAULT_CONFIG.sessionTtlHours);
  } finally {
    ctx.cleanup();
  }
});

test('loadConfig melakukan clamp pada nilai numerik dan menormalisasi trustedProxies', () => {
  const ctx = setup();
  try {
    const low = loadConfig(
      {
        host: '   ',
        port: 0,
        pollIntervalMs: 10,
        sessionTtlHours: 0,
        auditMaxBytes: 1,
        auditMaxFiles: 0,
        trustedProxies: ' 127.0.0.1, 10.0.0.0/24 ,, ',
        trustProxy: 'yes',
      },
      { configFile: ctx.configFile, dataDir: ctx.dataDir }
    );
    assert.equal(low.host, DEFAULT_CONFIG.host);
    assert.equal(low.port, 1);
    assert.equal(low.pollIntervalMs, 1000);
    assert.equal(low.sessionTtlHours, 1);
    assert.equal(low.auditMaxBytes, 64 * 1024);
    assert.equal(low.auditMaxFiles, 1);
    assert.deepEqual(low.trustedProxies, ['127.0.0.1', '10.0.0.0/24']);
    assert.equal(low.trustProxy, true);
    assert.equal(low.cookieSecure, false);

    const high = loadConfig(
      {
        port: 70000,
        pollIntervalMs: 9999999,
        sessionTtlHours: 99999,
        auditMaxBytes: 10 ** 12,
        auditMaxFiles: 999,
        trustedProxies: ['  ', '192.168.1.5'],
      },
      { configFile: ctx.configFile, dataDir: ctx.dataDir }
    );
    assert.equal(high.port, 65535);
    assert.equal(high.pollIntervalMs, 60000);
    assert.equal(high.sessionTtlHours, 24 * 30);
    assert.equal(high.auditMaxBytes, 100 * 1024 * 1024);
    assert.equal(high.auditMaxFiles, 20);
    assert.deepEqual(high.trustedProxies, ['192.168.1.5']);

    const fallback = loadConfig(
      { port: 'abc', pollIntervalMs: null, auditMaxFiles: 'x' },
      { configFile: ctx.configFile, dataDir: ctx.dataDir }
    );
    assert.equal(fallback.port, DEFAULT_CONFIG.port);
    assert.equal(fallback.pollIntervalMs, DEFAULT_CONFIG.pollIntervalMs);
    assert.equal(fallback.auditMaxFiles, DEFAULT_CONFIG.auditMaxFiles);
  } finally {
    ctx.cleanup();
  }
});

test('loadConfig menolak config.json yang rusak atau bukan objek', () => {
  const ctx = setup();
  try {
    fs.mkdirSync(ctx.dir, { recursive: true });
    for (const raw of ['{rusak', '[]', 'null', '"teks"', '123']) {
      fs.writeFileSync(ctx.configFile, raw, 'utf8');
      assert.throws(
        () => loadConfig({}, { configFile: ctx.configFile, dataDir: ctx.dataDir }),
        /Gagal membaca config\.json/,
        `isi ${raw} harus ditolak`
      );
    }
  } finally {
    ctx.cleanup();
  }
});

test('ensureDataDir membuat direktori data yang diberikan', () => {
  const ctx = setup();
  try {
    const nested = path.join(ctx.dataDir, 'nested', 'deep');
    ensureDataDir(nested);
    assert.ok(fs.statSync(nested).isDirectory());
  } finally {
    ctx.cleanup();
  }
});

test('VERSION dibaca dari package.json', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(VERSION, pkg.version);
});

test('config.example.json sinkron dengan DEFAULT_CONFIG', () => {
  const example = JSON.parse(fs.readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'));
  assert.deepEqual(example, DEFAULT_CONFIG);
});

test('makeTestConfig menghasilkan konfigurasi uji yang aman', () => {
  const config = makeTestConfig({ port: 1234 });
  assert.equal(config.port, 1234);
  assert.equal(config.trustProxy, false);
  assert.equal(config.cookieSecure, false);
  assert.deepEqual(config.trustedProxies, []);
  assert.ok(config.pollIntervalMs >= 1000);
});
