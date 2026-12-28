import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import {
  Manager,
  UserError,
  cleanError,
  httpStatusForError,
  validateCreateSpec,
} from '../src/manager.js';
import { Agent, AgentError } from '../src/hyperv.js';
import * as limits from '../src/limits.js';
import { createRequestHandler } from '../src/app.js';
import { createFakeChild } from './helpers.js';

test('httpStatusForError memetakan setiap kode error ke status HTTP', () => {
  assert.equal(httpStatusForError({ code: 'INVALID_INPUT' }), 400);
  assert.equal(httpStatusForError({ code: 'NOT_FOUND' }), 404);
  assert.equal(httpStatusForError({ code: 'CONFLICT' }), 409);
  assert.equal(httpStatusForError({ code: 'PERMISSION' }), 403);
  assert.equal(httpStatusForError({ code: 'TIMEOUT' }), 504);
  assert.equal(httpStatusForError({ code: 'INTERNAL' }), 500);
  assert.equal(httpStatusForError({ code: 'AGENT_TIMEOUT' }), 504);
  assert.equal(httpStatusForError({ code: 'AGENT_BUSY' }), 503);
  assert.equal(httpStatusForError({ code: 'AGENT_EXITED' }), 503);
  assert.equal(httpStatusForError(new Error('tanpa kode')), 500);
  assert.equal(httpStatusForError(null, 503), 503);
  assert.equal(httpStatusForError({ status: 418 }), 418);
  assert.equal(httpStatusForError(new UserError('eksplisit', 422, { code: 'NOT_FOUND' })), 422);
});

test('cleanError memakai kode PERMISSION tanpa bergantung pada isi pesan', () => {
  const msg = cleanError(Object.assign(new Error('Access failed.'), { code: 'PERMISSION' }));
  assert.match(msg, /Run the server as Administrator/);
  assert.doesNotMatch(cleanError(new Error('Access failed.')), /Administrator/);
});

test('validateCreateSpec memakai batas dari limits.js', () => {
  const valid = {
    name: 'Vm-1',
    generation: 2,
    cpuCount: 2,
    memoryMB: 2048,
    diskGB: 40,
    dynamicMemory: false,
    switchName: 'Default Switch',
    storagePath: 'D:\\Hyper-V',
    isoPath: 'D:\\ISO\\installer.iso',
    startAfterCreate: true,
  };
  const createdSpec = validateCreateSpec(valid);
  assert.deepEqual(createdSpec, {
    ...valid,
    networkAdapters: [{ switchName: valid.switchName }],
    memoryMinMB: valid.memoryMB,
    memoryMaxMB: valid.memoryMB,
    startAfterCreate: true,
  });

  const boundary = {
    ...valid,
    name: 'a'.repeat(limits.VM_NAME_MAX_LENGTH),
    cpuCount: limits.CPU_COUNT_MAX,
    memoryMB: limits.MEMORY_MAX_MB,
    diskGB: limits.DISK_MAX_GB,
    storagePath: 'p'.repeat(limits.STORAGE_PATH_MAX_LENGTH),
    switchName: 's'.repeat(limits.SWITCH_NAME_MAX_LENGTH),
    isoPath: 'i'.repeat(limits.ISO_PATH_MAX_LENGTH),
  };
  assert.equal(validateCreateSpec(boundary).name.length, limits.VM_NAME_MAX_LENGTH);
  assert.doesNotThrow(() =>
    validateCreateSpec({
      ...valid,
      cpuCount: limits.CPU_COUNT_MIN,
      memoryMB: limits.MEMORY_MIN_MB,
      diskGB: limits.DISK_MIN_GB,
    }),
  );

  assert.throws(
    () => validateCreateSpec({ ...valid, name: 'a'.repeat(limits.VM_NAME_MAX_LENGTH + 1) }),
    (err) => err instanceof UserError && err.status === 400,
  );
  assert.throws(
    () => validateCreateSpec({ ...valid, cpuCount: limits.CPU_COUNT_MAX + 1 }),
    (err) => err instanceof UserError && err.status === 400,
  );
  assert.throws(
    () => validateCreateSpec({ ...valid, cpuCount: limits.CPU_COUNT_MIN - 1 }),
    (err) => err instanceof UserError && err.status === 400,
  );
  assert.throws(
    () => validateCreateSpec({ ...valid, memoryMB: limits.MEMORY_MAX_MB + 1 }),
    (err) => err instanceof UserError && err.status === 400,
  );
  assert.throws(
    () => validateCreateSpec({ ...valid, memoryMB: limits.MEMORY_MIN_MB - 1 }),
    (err) => err instanceof UserError && err.status === 400,
  );
  assert.throws(
    () => validateCreateSpec({ ...valid, diskGB: limits.DISK_MAX_GB + 1 }),
    (err) => err instanceof UserError && err.status === 400,
  );
  assert.throws(
    () => validateCreateSpec({ ...valid, diskGB: limits.DISK_MIN_GB - 1 }),
    (err) => err instanceof UserError && err.status === 400,
  );
  assert.throws(
    () => validateCreateSpec({ ...valid, storagePath: 'p'.repeat(limits.STORAGE_PATH_MAX_LENGTH + 1) }),
    (err) => err instanceof UserError && err.status === 400,
  );
  assert.throws(
    () => validateCreateSpec({ ...valid, switchName: 's'.repeat(limits.SWITCH_NAME_MAX_LENGTH + 1) }),
    (err) => err instanceof UserError && err.status === 400,
  );
  assert.throws(
    () => validateCreateSpec({ ...valid, isoPath: 'i'.repeat(limits.ISO_PATH_MAX_LENGTH + 1) }),
    (err) => err instanceof UserError && err.status === 400,
  );
  assert.throws(
    () =>
      validateCreateSpec({
        ...valid,
        dynamicMemory: true,
        memoryMB: 1024,
        memoryMinMB: limits.MEMORY_MIN_MB - 1,
        memoryMaxMB: 2048,
      }),
    (err) => err instanceof UserError && err.status === 400,
  );
  assert.throws(
    () =>
      validateCreateSpec({
        ...valid,
        dynamicMemory: true,
        memoryMB: 1024,
        memoryMinMB: 512,
        memoryMaxMB: limits.MEMORY_MAX_MB + 1,
      }),
    (err) => err instanceof UserError && err.status === 400,
  );
  assert.throws(
    () =>
      validateCreateSpec({
        ...valid,
        dynamicMemory: true,
        memoryMB: 3000,
        memoryMinMB: 1024,
        memoryMaxMB: 2048,
      }),
    (err) => err instanceof UserError && err.status === 400,
  );
});

test('Agent meneruskan code dari respons error PowerShell menjadi err.code', async () => {
  const child = createFakeChild((c, req) => {
    setTimeout(() => {
      const msg = { id: req.id, ok: false, code: 'NOT_FOUND', error: 'VM does not exist.' };
      c.stdout.write(JSON.stringify(msg) + '\n');
    }, 1);
  });
  const agent = new Agent('agent.ps1', { spawn: () => child });
  try {
    await assert.rejects(
      agent.request('details', { vmName: 'X' }, 1000),
      (err) => err instanceof AgentError && err.code === 'NOT_FOUND' && /does not exist/i.test(err.message),
    );
  } finally {
    agent.dispose();
  }
});

async function callApi({ service, method, url, body }) {
  const config = { trustProxy: false, sessionTtlHours: 1, cookieSecure: false, pollIntervalMs: 60000 };
  const audit = Object.assign(new EventEmitter(), {
    add() {},
    list() {
      return [];
    },
  });
  const manager = new Manager({ service, audit, config });
  await manager.poll();
  const created = createRequestHandler({
    config,
    users: { find: (name) => (name === 'admin' ? { username: 'admin', role: 'admin' } : null) },
    sessions: {
      get: (token) => (token === 'tok' ? { username: 'admin', role: 'admin' } : null),
      destroy() {},
      cleanup() {},
    },
    audit,
    manager,
  });
  return new Promise((resolve, reject) => {
    const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
    const req = Readable.from(chunks);
    req.method = method;
    req.url = url;
    req.headers = {
      cookie: 'hv_session=tok',
      'x-requested-with': 'hyperv-web',
      host: 'localhost',
    };
    req.socket = { remoteAddress: '127.0.0.1' };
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
        created.close();
        manager.stop();
        try {
          resolve({ status: this.statusCode, body: JSON.parse(Buffer.concat(this.chunks).toString('utf8')) });
        } catch (err) {
          reject(err);
        }
      },
    };
    created.handler(req, res).catch((err) => {
      created.close();
      manager.stop();
      reject(err);
    });
  });
}

function fakeService(overrides = {}) {
  return {
    async snapshot() {
      return { host: {}, vms: [{ name: 'Vm-1', state: 'Running' }] };
    },
    async details() {
      return {};
    },
    async switches() {
      return [];
    },
    async action() {
      return { message: 'ok' };
    },
    async gracefulRestart() {
      return { message: 'ok' };
    },
    async createVm() {
      return { message: 'ok' };
    },
    async deleteVm() {
      return { message: 'ok' };
    },
    async checkpoint() {
      return { message: 'ok' };
    },
    dispose() {},
    ...overrides,
  };
}

test('endpoint HTTP memetakan error service ber-kode ke status yang tepat', async () => {
  const createSpec = {
    name: 'Vm-Baru',
    generation: 2,
    cpuCount: 2,
    memoryMB: 2048,
    diskGB: 40,
    dynamicMemory: false,
    switchName: '',
    storagePath: '',
    isoPath: '',
    startAfterCreate: false,
  };

  let res = await callApi({
    service: fakeService({
      async createVm() {
        throw new AgentError('NOT_FOUND', 'VHD storage folder not found on the host.');
      },
    }),
    method: 'POST',
    url: '/api/vms',
    body: createSpec,
  });
  assert.equal(res.status, 404);
  assert.equal(res.body.code, 'NOT_FOUND');

  res = await callApi({
    service: fakeService({
      async createVm() {
        throw new AgentError('INVALID_INPUT', 'Invalid specification.');
      },
    }),
    method: 'POST',
    url: '/api/vms',
    body: createSpec,
  });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 'INVALID_INPUT');

  res = await callApi({
    service: fakeService({
      async details() {
        throw new AgentError('NOT_FOUND', 'VM hilang.');
      },
    }),
    method: 'GET',
    url: '/api/vms/Hilang/details',
  });
  assert.equal(res.status, 404);
  assert.equal(res.body.code, 'NOT_FOUND');

  res = await callApi({
    service: fakeService({
      async switches() {
        throw new AgentError('PERMISSION', 'Ditolak.');
      },
    }),
    method: 'GET',
    url: '/api/switches',
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 'PERMISSION');
  assert.match(res.body.error, /Run the server as Administrator/);

  res = await callApi({
    service: fakeService({
      async action() {
        throw new AgentError('TIMEOUT', 'Wake operation timed out.');
      },
    }),
    method: 'POST',
    url: '/api/vms/Vm-1/actions',
    body: { action: 'shutdown' },
  });
  assert.equal(res.status, 504);
  assert.equal(res.body.code, 'TIMEOUT');

  res = await callApi({
    service: fakeService({
      async action() {
        throw new AgentError('CONFLICT', 'VM is in another state.');
      },
    }),
    method: 'POST',
    url: '/api/vms/Vm-1/actions',
    body: { action: 'shutdown' },
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.code, 'CONFLICT');
});
