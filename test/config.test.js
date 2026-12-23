import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_CONFIG_STATES,
  CONFIG_FIELDS,
  Manager,
  UserError,
  summarizeConfigChanges,
  validateCreateSpec,
  validateVmConfig,
} from '../src/manager.js';
import { normalizeDetails } from '../src/hyperv.js';
import {
  BOOT_ORDER_MAX_ITEMS,
  NOTES_MAX_LENGTH,
  SECURE_BOOT_TEMPLATES,
} from '../src/limits.js';

function makeAudit() {
  return {
    entries: [],
    add(entry) {
      this.entries.push(entry);
    },
  };
}

const admin = { username: 'admin', role: 'admin' };

test('validateVmConfig menormalkan patch valid lengkap untuk VM Gen 2', () => {
  const patch = validateVmConfig(
    {
      cpuCount: 4,
      memoryMB: 4096,
      dynamicMemory: true,
      memoryMinMB: 1024,
      memoryMaxMB: 8192,
      notes: '  catatan baru  ',
      automaticStartAction: 'Start',
      automaticStopAction: 'ShutDown',
      automaticCheckpointsEnabled: false,
      checkpointType: 'Standard',
      adapterName: ' Ethernet ',
      switchName: ' Default Switch ',
      isoPath: ' D:\\ISO\\linux.iso ',
      renameTo: ' Web-Baru ',
      secureBoot: true,
      secureBootTemplate: 'MicrosoftUEFICertificateAuthority',
      bootOrder: ['DvdDrive', 'HardDrive'],
    },
    { generation: 2 },
  );
  assert.deepEqual(patch, {
    cpuCount: 4,
    memoryMB: 4096,
    dynamicMemory: true,
    memoryMinMB: 1024,
    memoryMaxMB: 8192,
    notes: 'catatan baru',
    automaticStartAction: 'Start',
    automaticStopAction: 'ShutDown',
    automaticCheckpointsEnabled: false,
    checkpointType: 'Standard',
    adapterName: 'Ethernet',
    switchName: 'Default Switch',
    isoPath: 'D:\\ISO\\linux.iso',
    renameTo: 'Web-Baru',
    secureBoot: true,
    secureBootTemplate: 'MicrosoftUEFICertificateAuthority',
    bootOrder: ['DvdDrive', 'HardDrive'],
  });
  assert.equal(summarizeConfigChanges(patch).includes('notes=diubah'), true);
  assert.equal(summarizeConfigChanges(patch).includes('nama=Web-Baru'), true);
});

test('validateVmConfig menolak input tidak valid dengan UserError 400', () => {
  const cases = [
    [null, /tidak valid/i],
    [[], /tidak valid/i],
    [{}, /Tidak ada perubahan/i],
    [{ unknownField: 1 }, /tidak dikenal/i],
    [{ cpuCount: 0 }, /Jumlah CPU/i],
    [{ cpuCount: 1.5 }, /Jumlah CPU/i],
    [{ memoryMB: 16 }, /Memori startup/i],
    [{ dynamicMemory: 'ya' }, /boolean/i],
    [{ memoryMinMB: 1 }, /Memori minimum/i],
    [{ memoryMinMB: 4096, memoryMaxMB: 2048 }, /lebih besar atau sama dengan/i],
    [{ memoryMB: 1024, memoryMinMB: 2048 }, /lebih besar atau sama dengan/i],
    [{ memoryMB: 4096, memoryMaxMB: 2048 }, /lebih kecil atau sama dengan/i],
    [{ notes: 'x'.repeat(NOTES_MAX_LENGTH + 1) }, /Catatan maksimal/i],
    [{ automaticStartAction: 'Bang' }, /Aksi start otomatis/i],
    [{ automaticStopAction: 'Bang' }, /Aksi stop otomatis/i],
    [{ checkpointType: 'Bang' }, /Jenis checkpoint/i],
    [{ adapterName: 'Ethernet' }, /switchName wajib/i],
    [{ switchName: 's'.repeat(101) }, /Nama switch/i],
    [{ isoPath: 'i'.repeat(501) }, /Lokasi ISO/i],
    [{ isoPath: 123 }, /harus berupa teks/i],
    [{ renameTo: 'Bad/Name' }, /karakter yang tidak diizinkan/i],
    [{ renameTo: '...' }, /hanya berisi titik/i],
    [{ secureBoot: 'ya' }, /boolean/i],
    [{ secureBootTemplate: 'Unknown' }, /Template Secure Boot/i],
    [{ bootOrder: 'HardDrive' }, /array/i],
    [{ bootOrder: [] }, /1 sampai/i],
    [{ bootOrder: Array.from({ length: BOOT_ORDER_MAX_ITEMS + 2 }, () => 'HardDrive') }, /1 sampai/i],
    [{ bootOrder: ['Floppy'] }, /Perangkat boot/i],
    [{ bootOrder: ['HardDrive', 'HardDrive'] }, /duplikat/i],
  ];
  for (const [input, pattern] of cases) {
    assert.throws(
      () => validateVmConfig(input),
      (err) => err instanceof UserError && err.status === 400 && pattern.test(err.message),
      `input tidak valid: ${JSON.stringify(input)}`,
    );
  }
});

test('validateVmConfig menolak field firmware untuk VM Gen 1', () => {
  for (const input of [
    { secureBoot: true },
    { secureBootTemplate: SECURE_BOOT_TEMPLATES[0] },
    { bootOrder: ['HardDrive'] },
  ]) {
    assert.throws(
      () => validateVmConfig(input, { generation: 1 }),
      (err) => err instanceof UserError && err.status === 400 && /Generasi 2/.test(err.message),
    );
  }
  assert.deepEqual(validateVmConfig({ notes: 'ok' }, { generation: 1 }), { notes: 'ok' });
});

test('validateCreateSpec menerima opsi Secure Boot Gen 2 dan menolak untuk Gen 1', () => {
  const base = {
    name: 'Linux-01',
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
  const linux = validateCreateSpec({
    ...base,
    secureBoot: true,
    secureBootTemplate: 'MicrosoftUEFICertificateAuthority',
  });
  assert.equal(linux.secureBoot, true);
  assert.equal(linux.secureBootTemplate, 'MicrosoftUEFICertificateAuthority');

  const noSecureBoot = validateCreateSpec({ ...base, secureBoot: false });
  assert.equal(noSecureBoot.secureBoot, false);
  assert.equal(Object.prototype.hasOwnProperty.call(noSecureBoot, 'secureBootTemplate'), false);

  assert.throws(
    () => validateCreateSpec({ ...base, generation: 1, secureBoot: false }),
    (err) => err instanceof UserError && err.status === 400 && /Generasi 2/.test(err.message),
  );
  assert.throws(
    () => validateCreateSpec({ ...base, secureBootTemplate: 'Unknown' }),
    (err) => err instanceof UserError && err.status === 400 && /Template Secure Boot/.test(err.message),
  );
});

test('ALLOWED_CONFIG_STATES mencakup semua field dan aturan Off/online', () => {
  assert.deepEqual(Object.keys(ALLOWED_CONFIG_STATES).sort(), [...CONFIG_FIELDS].sort());
  assert.deepEqual(ALLOWED_CONFIG_STATES.cpuCount, ['Off']);
  assert.deepEqual(ALLOWED_CONFIG_STATES.memoryMB, ['Off']);
  assert.deepEqual(ALLOWED_CONFIG_STATES.renameTo, ['Off']);
  assert.deepEqual(ALLOWED_CONFIG_STATES.secureBoot, ['Off']);
  assert.deepEqual(ALLOWED_CONFIG_STATES.secureBootTemplate, ['Off']);
  assert.deepEqual(ALLOWED_CONFIG_STATES.bootOrder, ['Off']);
  assert.ok(ALLOWED_CONFIG_STATES.notes.includes('Running'));
  assert.ok(ALLOWED_CONFIG_STATES.switchName.includes('Running'));
  assert.ok(ALLOWED_CONFIG_STATES.isoPath.includes('Paused'));
});

test('normalizeDetails menormalkan field firmware Gen 2', () => {
  const details = normalizeDetails({
    name: 'Linux-01',
    generation: 2,
    secureBoot: 1,
    secureBootTemplate: 'MicrosoftUEFICertificateAuthority',
    bootOrder: ['DvdDrive', 'HardDrive', ''],
  });
  assert.equal(details.secureBoot, true);
  assert.equal(details.secureBootTemplate, 'MicrosoftUEFICertificateAuthority');
  assert.deepEqual(details.bootOrder, ['DvdDrive', 'HardDrive']);

  const empty = normalizeDetails(null);
  assert.equal(empty.secureBoot, false);
  assert.equal(empty.secureBootTemplate, '');
  assert.deepEqual(empty.bootOrder, []);
});

test('Manager.updateVmConfig memakai lock, audit, dan meneruskan patch ke service', async () => {
  const calls = [];
  const service = {
    async snapshot() {
      return {
        host: { computerName: 'H' },
        vms: [{ name: 'Vm-1', state: 'Off', generation: 2 }],
      };
    },
    async updateVmConfig(name, patch) {
      calls.push([name, patch]);
      return { message: 'ok', vmName: patch.renameTo || name };
    },
  };
  const audit = makeAudit();
  const manager = new Manager({ service, audit, config: { pollIntervalMs: 60000 } });
  await manager.poll();
  try {
    const result = await manager.updateVmConfig(
      'vm-1',
      { cpuCount: 4, notes: 'halo', secureBoot: true, secureBootTemplate: 'MicrosoftWindows' },
      admin,
      '127.0.0.1',
    );
    assert.equal(result.ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 'Vm-1');
    assert.deepEqual(calls[0][1], {
      cpuCount: 4,
      notes: 'halo',
      secureBoot: true,
      secureBootTemplate: 'MicrosoftWindows',
    });
    assert.equal(audit.entries[0].action, 'vm.config');
    assert.equal(audit.entries[0].target, 'Vm-1');
    assert.equal(audit.entries[0].result, 'ok');
    assert.match(audit.entries[0].detail, /cpuCount=4/);
    assert.match(audit.entries[0].detail, /notes=diubah/);
    assert.equal(manager.locks.size, 0);

    await manager.updateVmConfig('Vm-1', { renameTo: 'Vm-2' }, admin, '127.0.0.1');
    assert.equal(calls[1][1].renameTo, 'Vm-2');
  } finally {
    manager.stop();
  }
});

test('Manager.updateVmConfig menolak state salah (409), Gen 1 (400), dan nama sama (400)', async () => {
  const calls = [];
  const service = {
    async snapshot() {
      return {
        host: {},
        vms: [
          { name: 'Run-1', state: 'Running', generation: 2 },
          { name: 'Old-1', state: 'Off', generation: 1 },
          { name: 'Off-1', state: 'Off', generation: 2 },
        ],
      };
    },
    async updateVmConfig(name, patch) {
      calls.push([name, patch]);
      return { message: 'ok' };
    },
  };
  const manager = new Manager({ service, audit: makeAudit(), config: { pollIntervalMs: 60000 } });
  await manager.poll();
  try {
    await assert.rejects(
      manager.updateVmConfig('Run-1', { cpuCount: 4 }, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 409 && /hanya dapat dilakukan saat VM Off/.test(err.message),
    );
    await assert.rejects(
      manager.updateVmConfig('Run-1', { memoryMB: 2048 }, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 409,
    );
    await assert.rejects(
      manager.updateVmConfig('Old-1', { secureBoot: false }, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 400 && /Generasi 2/.test(err.message),
    );
    await assert.rejects(
      manager.updateVmConfig('Off-1', { renameTo: 'off-1' }, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 400 && /berbeda/.test(err.message),
    );
    assert.equal(calls.length, 0);

    await manager.updateVmConfig('Run-1', { notes: 'boleh saat running' }, admin, '127.0.0.1');
    await manager.updateVmConfig('Run-1', { switchName: 'Default Switch' }, admin, '127.0.0.1');
    assert.equal(calls.length, 2);
  } finally {
    manager.stop();
  }
});
