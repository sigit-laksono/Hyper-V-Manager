import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function createFakeChild(onRequest) {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.requests = [];
  child.killed = false;

  const stdin = new EventEmitter();
  stdin.write = (chunk) => {
    const line = String(chunk).trim();
    if (!line) return true;
    const req = JSON.parse(line);
    child.requests.push(req);
    if (onRequest) onRequest(child, req);
    return true;
  };
  child.stdin = stdin;

  child.respond = (id, ok, payload) => {
    const msg = ok ? { id, ok: true, data: payload ?? {} } : { id, ok: false, error: String(payload ?? '') };
    child.stdout.write(JSON.stringify(msg) + '\n');
  };

  child.kill = () => {
    if (child.killed) return true;
    child.killed = true;
    setImmediate(() => {
      try {
        child.stdout.end();
      } catch {}
      try {
        child.stderr.end();
      } catch {}
      child.emit('exit', null, 'SIGKILL');
    });
    return true;
  };

  return child;
}

export function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Membuat direktori sementara (mkdtemp) untuk data uji agar test tidak pernah
 * menyentuh folder data/ atau config.json milik pengembangan.
 */
export function makeTempDir(prefix = 'hv-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function removeTempDir(dir) {
  if (!dir) return;
  fs.rmSync(dir, { recursive: true, force: true });
}

export function makeTestConfig(overrides = {}) {
  return {
    host: '127.0.0.1',
    port: 0,
    pollIntervalMs: 60000,
    sessionTtlHours: 1,
    cookieSecure: false,
    trustProxy: false,
    trustedProxies: [],
    auditMaxBytes: 1024 * 1024,
    auditMaxFiles: 2,
    ...overrides,
  };
}
