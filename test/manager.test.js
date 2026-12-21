import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  Manager,
  UserError,
  validateCreateSpec,
  ALLOWED_STATES,
  ACTIONS,
} from '../src/manager.js';
import { AgentError } from '../src/hyperv.js';
import { AuditLog } from '../src/audit.js';
import {
  CPU_COUNT_MAX,
  CPU_COUNT_MIN,
  DISK_MAX_GB,
  DISK_MIN_GB,
  MEMORY_MAX_MB,
  MEMORY_MIN_MB,
  VM_NAME_MAX_LENGTH,
} from '../src/limits.js';
import { makeTempDir, removeTempDir } from './helpers.js';

function makeAudit() {
  return {
    entries: [],
    add(entry) {
      this.entries.push(entry);
    },
  };
}

const admin = { username: 'admin', role: 'admin' };
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('aksi yang INDETERMINATE tetap diaudit sebagai error, refresh, dan memawa penanda', async () => {
  const vm = { name: 'Vm-1', state: 'Running' };
  let snapshotCalls = 0;
  const service = {
    async snapshot() {
      snapshotCalls += 1;
      return { host: { computerName: 'H' }, vms: [vm] };
    },
    async action() {
      throw new AgentError(
        'INDETERMINATE',
        'Timeout menunggu respon agent PowerShell (action). Status operasi tidak pasti; verifikasi status VM sebelum mencoba lagi.',
        { indeterminate: true, command: 'action' },
      );
    },
  };
  const audit = makeAudit();
  const manager = new Manager({ service, audit, config: { pollIntervalMs: 60000 } });
  manager.vms = [vm];
  try {
    await assert.rejects(
      manager.performAction('Vm-1', 'shutdown', admin, '127.0.0.1'),
      (err) =>
        err instanceof UserError &&
        err.code === 'INDETERMINATE' &&
        err.indeterminate === true &&
        /verifikasi status/i.test(err.message),
    );
    assert.equal(audit.entries.length, 1);
    assert.equal(audit.entries[0].action, 'vm.shutdown');
    assert.equal(audit.entries[0].result, 'error');
    assert.match(audit.entries[0].message, /verifikasi status/i);
    assert.ok(snapshotCalls >= 1, 'refresh wajib dijalankan setelah hasil tidak pasti');
    assert.equal(manager.locks.size, 0);
  } finally {
    manager.stop();
  }
});

test('error AGENT_BUSY dipetakan ke status 503', async () => {
  const vm = { name: 'Vm-1', state: 'Running' };
  const service = {
    async snapshot() {
      return { host: {}, vms: [vm] };
    },
    async action() {
      throw new AgentError('AGENT_BUSY', 'Agent PowerShell sibuk; antrean penuh.');
    },
  };
  const manager = new Manager({ service, audit: makeAudit(), config: { pollIntervalMs: 60000 } });
  manager.vms = [vm];
  try {
    await assert.rejects(
      manager.performAction('Vm-1', 'shutdown', admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 503 && err.code === 'AGENT_BUSY',
    );
  } finally {
    manager.stop();
  }
});

test('refresh menunggu poll yang berjalan tanpa menumpuk dua snapshot', async () => {
  let releaseFirst;
  const firstGate = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  let calls = 0;
  let inFlight = 0;
  let maxInFlight = 0;
  const service = {
    async snapshot() {
      calls += 1;
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        if (calls === 1) await firstGate;
        return { host: { computerName: 'H' }, vms: [] };
      } finally {
        inFlight -= 1;
      }
    },
  };
  const manager = new Manager({ service, audit: makeAudit(), config: { pollIntervalMs: 60000 } });
  try {
    const pollP = manager.poll();
    const refreshP = manager.refresh();
    await Promise.resolve();
    assert.equal(calls, 1);
    assert.equal(inFlight, 1);
    releaseFirst();
    await Promise.all([pollP, refreshP]);
    assert.equal(maxInFlight, 1, 'snapshot tidak boleh berjalan tumpang tindih');
    assert.equal(calls, 2, 'refresh memaksa satu snapshot baru setelah poll selesai');
  } finally {
    manager.stop();
  }
});

test('tanpa klien SSE polling tidak berjalan dan demand pertama memicu poll', async () => {
  let calls = 0;
  const service = {
    async snapshot() {
      calls += 1;
      return { host: {}, vms: [] };
    },
  };
  const manager = new Manager({ service, audit: makeAudit(), config: { pollIntervalMs: 30 } });
  try {
    manager.start();
    await delay(25);
    assert.equal(calls, 0, 'tidak boleh snapshot saat tidak ada klien');
    assert.equal(manager.pollTimer, null);

    manager.setDemand(1);
    await delay(15);
    assert.equal(calls, 1, 'klien pertama harus memicu poll segera');
    assert.ok(manager.pollTimer, 'timer polling harus aktif saat ada demand');

    await delay(80);
    assert.ok(calls >= 2, 'timer harus terus melakukan poll selama ada demand');

    manager.setDemand(0);
    assert.equal(manager.pollTimer, null, 'timer harus berhenti saat demand nol');
    const frozen = calls;
    await delay(80);
    assert.equal(calls, frozen, 'tidak boleh ada poll baru setelah demand nol');
  } finally {
    manager.stop();
  }
});

test('refresh tetap bekerja saat demand nol tanpa menyalakan timer', async () => {
  let calls = 0;
  const service = {
    async snapshot() {
      calls += 1;
      return { host: { computerName: 'H' }, vms: [] };
    },
  };
  const manager = new Manager({ service, audit: makeAudit(), config: { pollIntervalMs: 60000 } });
  try {
    manager.start();
    assert.equal(calls, 0);
    assert.equal(manager.pollTimer, null);

    await manager.refresh();
    assert.equal(calls, 1);
    assert.equal(manager.pollTimer, null);

    await manager.refresh();
    assert.equal(calls, 2);
    assert.equal(manager.pollTimer, null);
  } finally {
    manager.stop();
  }
});

function validSpec(overrides = {}) {
  return {
    name: 'Test-VM',
    generation: 2,
    cpuCount: 2,
    memoryMB: 2048,
    dynamicMemory: false,
    diskGB: 40,
    storagePath: 'D:\\VMs',
    switchName: 'Default Switch',
    isoPath: '',
    startAfterCreate: false,
    ...overrides,
  };
}

function makeFakeService(initialVms = []) {
  let vms = initialVms.map((vm) => ({ ...vm }));
  const calls = { action: [], createVm: [], deleteVm: [], snapshot: 0 };
  return {
    calls,
    service: {
      async snapshot() {
        calls.snapshot += 1;
        return { host: { computerName: 'H' }, vms: vms.map((vm) => ({ ...vm })) };
      },
      async action(name, action) {
        calls.action.push([name, action]);
        const vm = vms.find((item) => item.name.toLowerCase() === String(name).toLowerCase());
        if (vm) {
          if (action === 'start') vm.state = 'Running';
          else if (action === 'shutdown' || action === 'turnoff') vm.state = 'Off';
        }
        return { message: `${action} ok` };
      },
      async createVm(spec) {
        if (vms.some((vm) => vm.name.toLowerCase() === spec.name.toLowerCase())) {
          throw Object.assign(new Error(`VM '${spec.name}' sudah ada.`), { code: 'CONFLICT' });
        }
        calls.createVm.push(spec);
        vms.push({ name: spec.name, state: 'Off' });
        return { message: `VM '${spec.name}' dibuat.` };
      },
      async deleteVm(name, deleteVhds) {
        calls.deleteVm.push([name, deleteVhds]);
        vms = vms.filter((vm) => vm.name !== name);
        return { message: `VM '${name}' dihapus.` };
      },
    },
  };
}

test('validateCreateSpec menerima spesifikasi valid (memori statis dan dinamis)', () => {
  const statis = validateCreateSpec(validSpec({ name: '  Web-01  ', startAfterCreate: 1 }));
  assert.equal(statis.name, 'Web-01');
  assert.equal(statis.generation, 2);
  assert.equal(statis.cpuCount, 2);
  assert.equal(statis.memoryMinMB, 2048);
  assert.equal(statis.memoryMaxMB, 2048);
  assert.equal(statis.startAfterCreate, true);

  const dinamis = validateCreateSpec(
    validSpec({
      name: 'Db-01',
      generation: 1,
      cpuCount: CPU_COUNT_MIN,
      memoryMB: MEMORY_MIN_MB,
      dynamicMemory: true,
      memoryMinMB: MEMORY_MIN_MB,
      memoryMaxMB: MEMORY_MAX_MB,
      diskGB: DISK_MAX_GB,
    })
  );
  assert.equal(dinamis.generation, 1);
  assert.equal(dinamis.dynamicMemory, true);
  assert.equal(dinamis.memoryMinMB, MEMORY_MIN_MB);
  assert.equal(dinamis.memoryMaxMB, MEMORY_MAX_MB);
  assert.equal(dinamis.diskGB, DISK_MAX_GB);
});

test('validateCreateSpec menolak input yang tidak valid dengan UserError 400', () => {
  const invalid = [
    [null, /Data VM tidak valid/],
    [validSpec({ name: '' }), /Nama VM wajib/],
    [validSpec({ name: 'a'.repeat(VM_NAME_MAX_LENGTH + 1) }), /Nama VM maksimal/],
    [validSpec({ name: 'Bad/Name' }), /karakter yang tidak diizinkan/],
    [validSpec({ name: '...' }), /hanya berisi titik/],
    [validSpec({ generation: 3 }), /Generasi VM/],
    [validSpec({ cpuCount: CPU_COUNT_MIN - 1 }), /Jumlah CPU virtual/],
    [validSpec({ cpuCount: CPU_COUNT_MAX + 1 }), /Jumlah CPU virtual/],
    [validSpec({ cpuCount: 1.5 }), /Jumlah CPU virtual/],
    [validSpec({ memoryMB: MEMORY_MIN_MB - 1 }), /Memori startup tidak valid/],
    [validSpec({ memoryMB: MEMORY_MAX_MB + 1 }), /Memori startup tidak valid/],
    [validSpec({ memoryMB: 512.5 }), /angka bulat/],
    [validSpec({ diskGB: DISK_MIN_GB - 1 }), /Ukuran disk/],
    [validSpec({ diskGB: DISK_MAX_GB + 1 }), /Ukuran disk/],
    [validSpec({ diskGB: 10.5 }), /Ukuran disk/],
    [validSpec({ dynamicMemory: true, memoryMinMB: 1, memoryMaxMB: 4096 }), /minimum dinamis/],
    [validSpec({ dynamicMemory: true, memoryMinMB: 1024, memoryMaxMB: MEMORY_MAX_MB + 1 }), /maksimum dinamis/],
    [validSpec({ dynamicMemory: true, memoryMinMB: 4096, memoryMaxMB: 2048 }), /lebih besar atau sama dengan/],
    [validSpec({ dynamicMemory: true, memoryMinMB: 4096, memoryMaxMB: 8192 }), /berada di antara/],
    [validSpec({ dynamicMemory: true, memoryMinMB: 1024.5, memoryMaxMB: 4096 }), /angka bulat/],
    [validSpec({ storagePath: 'x'.repeat(501) }), /Lokasi penyimpanan terlalu panjang/],
    [validSpec({ switchName: 'x'.repeat(101) }), /Nama switch terlalu panjang/],
    [validSpec({ isoPath: 'x'.repeat(501) }), /Lokasi ISO terlalu panjang/],
  ];
  for (const [input, pattern] of invalid) {
    assert.throws(
      () => validateCreateSpec(input),
      (err) => err instanceof UserError && err.status === 400 && pattern.test(err.message),
      `input tidak valid: ${JSON.stringify(input)}`
    );
  }
});

test('ALLOWED_STATES mencakup semua aksi dan konsisten dengan aturan status', () => {
  assert.deepEqual(Object.keys(ALLOWED_STATES).sort(), [...ACTIONS].sort());
  assert.deepEqual(ALLOWED_STATES.start, ['Off', 'Saved']);
  assert.deepEqual(ALLOWED_STATES.shutdown, ['Running']);
  assert.deepEqual(ALLOWED_STATES.resume, ['Paused']);
  for (const states of Object.values(ALLOWED_STATES)) {
    assert.ok(Array.isArray(states) && states.length > 0);
  }
});

test('lock per-VM menolak aksi kedua dari pengguna lain dengan 409 (case-insensitive)', async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const service = {
    async snapshot() {
      return { host: {}, vms: [{ name: 'Vm-1', state: 'Running' }] };
    },
    async action(name, action) {
      calls += 1;
      if (calls === 1) await gate;
      return { message: `${action} ${name} ok` };
    },
  };
  const audit = makeAudit();
  const manager = new Manager({ service, audit, config: { pollIntervalMs: 60000 } });
  await manager.poll();
  const other = { username: 'operator', role: 'admin' };
  try {
    const first = manager.performAction('Vm-1', 'shutdown', admin, '127.0.0.1');
    assert.ok(manager.locks.has('vm-1'));

    await assert.rejects(
      manager.performAction('vm-1', 'shutdown', other, '10.0.0.2'),
      (err) =>
        err instanceof UserError &&
        err.status === 409 &&
        err.lock &&
        err.lock.username === 'admin' &&
        /sedang diproses oleh admin/.test(err.message)
    );
    assert.equal(calls, 1, 'aksi kedua tidak boleh menyentuh service');

    release();
    assert.deepEqual(await first, { ok: true, message: 'shutdown Vm-1 ok' });
    assert.equal(manager.locks.size, 0);
    assert.equal(audit.entries.length, 1);
    assert.equal(audit.entries[0].result, 'ok');
  } finally {
    manager.stop();
  }
});

test('performAction menolak aksi yang tidak dikenal dan status yang tidak sesuai', async () => {
  const { service, calls } = makeFakeService([
    { name: 'Off-Vm', state: 'Off' },
    { name: 'Run-Vm', state: 'Running' },
  ]);
  const manager = new Manager({ service, audit: makeAudit(), config: { pollIntervalMs: 60000 } });
  await manager.poll();
  try {
    await assert.rejects(
      manager.performAction('Off-Vm', 'reboot', admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 400
    );
    await assert.rejects(
      manager.performAction('Off-Vm', 'shutdown', admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 409 && /tidak dapat dilakukan/.test(err.message)
    );
    await assert.rejects(
      manager.performAction('Run-Vm', 'start', admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 409
    );
    await assert.rejects(
      manager.performAction('Missing', 'start', admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 404
    );
    assert.equal(calls.action.length, 0);
  } finally {
    manager.stop();
  }
});

test('createVm, performAction, dan deleteVm memanggil service palsu serta mencatat audit', async () => {
  const { service, calls } = makeFakeService([{ name: 'Web-01', state: 'Off' }]);
  const audit = makeAudit();
  const manager = new Manager({ service, audit, config: { pollIntervalMs: 60000 } });
  await manager.poll();
  try {
    const created = await manager.createVm(validSpec({ name: 'New-VM' }), admin, '127.0.0.1');
    assert.equal(created.ok, true);
    assert.equal(created.vmName, 'New-VM');
    assert.equal(calls.createVm.length, 1);
    assert.equal(calls.createVm[0].name, 'New-VM');
    assert.equal(manager.pendingNames.size, 0);

    await assert.rejects(
      manager.createVm(validSpec({ name: 'New-VM' }), admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 409 && /sudah ada/.test(err.message)
    );
    assert.equal(calls.createVm.length, 1);

    const action = await manager.performAction('web-01', 'start', admin, '127.0.0.1');
    assert.equal(action.ok, true);
    assert.deepEqual(calls.action, [['Web-01', 'start']]);

    await assert.rejects(
      manager.deleteVm('Web-01', false, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 409 && /harus dalam keadaan Off/.test(err.message)
    );

    const deleted = await manager.deleteVm('new-vm', true, admin, '127.0.0.1');
    assert.equal(deleted.ok, true);
    assert.deepEqual(calls.deleteVm, [['New-VM', true]]);

    assert.deepEqual(
      audit.entries.map((entry) => [entry.action, entry.target, entry.result]),
      [
        ['vm.create', 'New-VM', 'ok'],
        ['vm.create', 'New-VM', 'error'],
        ['vm.start', 'Web-01', 'ok'],
        ['vm.delete', 'New-VM', 'ok'],
      ]
    );
  } finally {
    manager.stop();
  }
});

test('createVm menolak CPU melebihi logical processor host tanpa memanggil service', async () => {
  const { service, calls } = makeFakeService([]);
  const manager = new Manager({ service, audit: makeAudit(), config: { pollIntervalMs: 60000 } });
  manager.host = { logicalProcessors: 1 };
  try {
    await assert.rejects(
      manager.createVm(validSpec({ cpuCount: 2 }), admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 400 && /melebihi jumlah prosesor logis/.test(err.message)
    );
    assert.equal(calls.createVm.length, 0);
  } finally {
    manager.stop();
  }
});

test('kegagalan menulis audit log ke disk tidak menggagalkan aksi VM', async () => {
  const dir = makeTempDir('hv-manager-');
  try {
    // Parent berupa file biasa sehingga mkdir/append audit selalu gagal.
    const blocker = path.join(dir, 'blocker');
    fs.writeFileSync(blocker, 'x', 'utf8');
    const auditFile = path.join(blocker, 'audit.log');
    const audit = new AuditLog(auditFile, { rotate: false });
    const { service, calls } = makeFakeService([{ name: 'Vm-1', state: 'Running' }]);
    const manager = new Manager({ service, audit, config: { pollIntervalMs: 60000 } });
    await manager.poll();
    try {
      const result = await manager.performAction('Vm-1', 'pause', admin, '127.0.0.1');
      assert.equal(result.ok, true);
      assert.deepEqual(calls.action, [['Vm-1', 'pause']]);
      await audit.flush();
      assert.equal(audit.list()[0].action, 'vm.pause');
      assert.equal(audit.list()[0].result, 'ok');
    } finally {
      manager.stop();
    }
  } finally {
    removeTempDir(dir);
  }
});
