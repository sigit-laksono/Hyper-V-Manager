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
  assert.equal(summarizeConfigChanges(patch).includes('notes=changed'), true);
  assert.equal(summarizeConfigChanges(patch).includes('name=Web-Baru'), true);
});

test('validateVmConfig menolak input tidak valid dengan UserError 400', () => {
  const cases = [
    [null, /invalid/i],
    [[], /invalid/i],
    [{}, /No changes/i],
    [{ unknownField: 1 }, /Unknown configuration field/i],
    [{ cpuCount: 0 }, /Virtual CPU count/i],
    [{ cpuCount: 1.5 }, /Virtual CPU count/i],
    [{ memoryMB: 16 }, /Startup memory/i],
    [{ dynamicMemory: 'ya' }, /boolean/i],
    [{ memoryMinMB: 1 }, /Minimum memory/i],
    [{ memoryMinMB: 4096, memoryMaxMB: 2048 }, /greater than or equal to/i],
    [{ memoryMB: 1024, memoryMinMB: 2048 }, /greater than or equal to/i],
    [{ memoryMB: 4096, memoryMaxMB: 2048 }, /less than or equal to/i],
    [{ notes: 'x'.repeat(NOTES_MAX_LENGTH + 1) }, /Notes must be at most/i],
    [{ automaticStartAction: 'Bang' }, /Automatic start action/i],
    [{ automaticStopAction: 'Bang' }, /Automatic stop action/i],
    [{ checkpointType: 'Bang' }, /Checkpoint type/i],
    [{ adapterName: 'Ethernet' }, /switchName is required/i],
    [{ switchName: 's'.repeat(101) }, /Switch name/i],
    [{ isoPath: 'i'.repeat(501) }, /ISO path/i],
    [{ isoPath: 123 }, /must be text/i],
    [{ renameTo: 'Bad/Name' }, /aren't allowed/i],
    [{ renameTo: '...' }, /only of dots/i],
    [{ secureBoot: 'ya' }, /boolean/i],
    [{ secureBootTemplate: 'Unknown' }, /Secure Boot template/i],
    [{ bootOrder: 'HardDrive' }, /array/i],
    [{ bootOrder: [] }, /1 to/i],
    [{ bootOrder: Array.from({ length: BOOT_ORDER_MAX_ITEMS + 2 }, () => 'HardDrive') }, /1 to/i],
    [{ bootOrder: ['Floppy'] }, /Boot device/i],
    [{ bootOrder: ['HardDrive', 'HardDrive'] }, /repeated/i],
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
      (err) => err instanceof UserError && err.status === 400 && /Generation 2/.test(err.message),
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
    (err) => err instanceof UserError && err.status === 400 && /Generation 2/.test(err.message),
  );
  assert.throws(
    () => validateCreateSpec({ ...base, secureBootTemplate: 'Unknown' }),
    (err) => err instanceof UserError && err.status === 400 && /Secure Boot template/.test(err.message),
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
  assert.ok(ALLOWED_CONFIG_STATES.networkAdapters.includes('Running'));
  assert.ok(ALLOWED_CONFIG_STATES.isoPath.includes('Paused'));
});

test('validateCreateSpec dan validateVmConfig menerima networkAdapters multi-switch', () => {
  const base = {
    name: 'Multi-Nic',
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
  const created = validateCreateSpec({
    ...base,
    networkAdapters: [{ switchName: ' SW-A ' }, { switchName: 'SW-B' }, { switchName: '' }],
  });
  assert.deepEqual(created.networkAdapters, [
    { switchName: 'SW-A' },
    { switchName: 'SW-B' },
    { switchName: '' },
  ]);
  assert.equal(created.switchName, 'SW-A');

  const legacy = validateCreateSpec({ ...base, switchName: 'SW-A' });
  assert.deepEqual(legacy.networkAdapters, [{ switchName: 'SW-A' }]);

  const patch = validateVmConfig({
    networkAdapters: [
      { name: ' Network Adapter ', switchName: 'SW-A' },
      { name: 'Network Adapter 2', switchName: '' },
      { switchName: 'SW-B' },
    ],
  });
  assert.deepEqual(patch, {
    networkAdapters: [
      { name: 'Network Adapter', switchName: 'SW-A' },
      { name: 'Network Adapter 2', switchName: '' },
      { switchName: 'SW-B' },
    ],
  });
  assert.match(summarizeConfigChanges(patch), /adapters=Network Adapter:SW-A,Network Adapter 2:none,new:SW-B/);
});

test('validateCreateSpec dan validateVmConfig menolak networkAdapters tidak valid', () => {
  const base = {
    name: 'Multi-Nic',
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
  const createCases = [
    [{ networkAdapters: [] }, /between 1 and 8/i],
    [{ networkAdapters: Array.from({ length: 9 }, () => ({ switchName: 'SW-A' })) }, /between 1 and 8/i],
    [{ networkAdapters: 'SW-A' }, /must be an array/i],
    [{ networkAdapters: [{ switchName: 5 }] }, /must be text/i],
    [{ networkAdapters: [{ switchName: 's'.repeat(101) }] }, /too long/i],
    [{ networkAdapters: [{ name: 'x', switchName: 'SW-A' }] }, /unknown fields/i],
    [{ networkAdapters: [{ switchName: 'SW-A' }], switchName: 'SW-B' }, /not both/i],
  ];
  for (const [input, pattern] of createCases) {
    assert.throws(
      () => validateCreateSpec({ ...base, ...input }),
      (err) => err instanceof UserError && err.status === 400 && pattern.test(err.message),
      JSON.stringify(input),
    );
  }
  const configCases = [
    [{ networkAdapters: [] }, /between 1 and 8/i],
    [{ networkAdapters: 'SW-A' }, /must be an array/i],
    [{ networkAdapters: [null] }, /must be an object/i],
    [{ networkAdapters: [{ name: 'Ethernet' }] }, /switchName/i],
    [{ networkAdapters: [{ name: '', switchName: 'SW-A' }] }, /name is required/i],
    [{ networkAdapters: [{ name: 'Ethernet', switchName: 'SW-A' }, { name: 'ethernet', switchName: 'SW-B' }] }, /repeated/i],
    [{ networkAdapters: [{ name: 'Ethernet', switchName: 'SW-A' }], switchName: 'SW-A' }, /cannot be combined/i],
    [{ networkAdapters: [{ name: 'Ethernet', switchName: 'SW-A' }], adapterName: 'Ethernet' }, /cannot be combined/i],
  ];
  for (const [input, pattern] of configCases) {
    assert.throws(
      () => validateVmConfig(input),
      (err) => err instanceof UserError && err.status === 400 && pattern.test(err.message),
      JSON.stringify(input),
    );
  }
});

test('Manager.updateVmConfig menolak tambah/hapus adapter saat Running dan mengizinkan pindah switch', async () => {
  const calls = [];
  const service = {
    async snapshot() {
      return {
        host: {},
        vms: [
          {
            name: 'Run-Multi',
            state: 'Running',
            generation: 2,
            adapters: [
              { name: 'Ethernet', switchName: 'SW-A' },
              { name: 'Network Adapter 2', switchName: 'SW-B' },
            ],
          },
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
      manager.updateVmConfig(
        'Run-Multi',
        {
          networkAdapters: [
            { name: 'Ethernet', switchName: 'SW-A' },
            { name: 'Network Adapter 2', switchName: 'SW-B' },
            { switchName: 'SW-A' },
          ],
        },
        admin,
        '127.0.0.1',
      ),
      (err) => err instanceof UserError && err.status === 409 && /add or remove network adapters/i.test(err.message),
    );
    await assert.rejects(
      manager.updateVmConfig(
        'Run-Multi',
        { networkAdapters: [{ name: 'Ethernet', switchName: 'SW-A' }] },
        admin,
        '127.0.0.1',
      ),
      (err) => err instanceof UserError && err.status === 409 && /network adapters/i.test(err.message),
    );
    assert.equal(calls.length, 0);

    const moved = await manager.updateVmConfig(
      'Run-Multi',
      {
        networkAdapters: [
          { name: 'Ethernet', switchName: 'SW-B' },
          { name: 'Network Adapter 2', switchName: 'SW-A' },
        ],
      },
      admin,
      '127.0.0.1',
    );
    assert.equal(moved.ok, true);
    assert.equal(calls.length, 1);
  } finally {
    manager.stop();
  }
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
    assert.match(audit.entries[0].detail, /notes=changed/);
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
      (err) => err instanceof UserError && err.status === 409 && /Turn off VM '[^']+' to change/.test(err.message),
    );
    await assert.rejects(
      manager.updateVmConfig('Run-1', { memoryMB: 2048 }, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 409,
    );
    await assert.rejects(
      manager.updateVmConfig('Old-1', { secureBoot: false }, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 400 && /Generation 2/.test(err.message),
    );
    await assert.rejects(
      manager.updateVmConfig('Off-1', { renameTo: 'off-1' }, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 400 && /must be different/.test(err.message),
    );
    assert.equal(calls.length, 0);

    await manager.updateVmConfig('Run-1', { notes: 'boleh saat running' }, admin, '127.0.0.1');
    await manager.updateVmConfig('Run-1', { switchName: 'Default Switch' }, admin, '127.0.0.1');
    assert.equal(calls.length, 2);
  } finally {
    manager.stop();
  }
});
