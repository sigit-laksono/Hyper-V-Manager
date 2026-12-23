import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Manager,
  UserError,
  validateDiskResize,
  validateSwitchPatch,
  validateSwitchSpec,
} from '../src/manager.js';

const admin = { username: 'admin', role: 'admin' };

function makeAudit() {
  return {
    entries: [],
    add(entry) {
      this.entries.push(entry);
    },
  };
}

function makeService(vms) {
  const calls = [];
  return {
    calls,
    async snapshot() {
      return { host: { logicalProcessors: 8 }, vms };
    },
    async resizeDisk(name, disk) {
      calls.push(['resizeDisk', name, disk]);
      return { message: 'resized', vmName: name };
    },
    async switches() {
      return [];
    },
    async netAdapters() {
      return [
        {
          name: 'Ethernet0',
          interfaceDescription: 'Intel NIC',
          status: 'Up',
          linkSpeed: '1 Gbps',
          macAddress: 'AA-BB-CC-DD-EE-FF',
        },
      ];
    },
    async createSwitch(spec) {
      calls.push(['createSwitch', spec]);
      return { message: 'created', switchName: spec.name };
    },
    async updateSwitch(name, patch) {
      calls.push(['updateSwitch', name, patch]);
      return { message: 'updated', switchName: patch.renameTo || name };
    },
    async deleteSwitch(name) {
      calls.push(['deleteSwitch', name]);
      return { message: 'deleted', switchName: name };
    },
  };
}

test('validateDiskResize menormalkan input dan menolak nilai tidak valid', () => {
  assert.deepEqual(
    validateDiskResize({
      controllerType: 'scsi',
      controllerNumber: 0,
      controllerLocation: 1,
      sizeGB: 120,
    }),
    { controllerType: 'SCSI', controllerNumber: 0, controllerLocation: 1, sizeGB: 120 },
  );
  assert.throws(() => validateDiskResize({ controllerType: 'NVME', controllerNumber: 0, controllerLocation: 0, sizeGB: 10 }));
  assert.throws(() => validateDiskResize({ controllerType: 'SCSI', controllerNumber: -1, controllerLocation: 0, sizeGB: 10 }));
  assert.throws(() => validateDiskResize({ controllerType: 'SCSI', controllerNumber: 0, controllerLocation: 0, sizeGB: 1.5 }));
});

test('validateSwitchSpec/Patch menerapkan aturan tipe dan field', () => {
  const external = validateSwitchSpec({
    name: 'External-LAN',
    switchType: 'External',
    netAdapterName: 'Ethernet0',
    allowManagementOS: false,
    notes: ' uplink ',
  });
  assert.deepEqual(external, {
    name: 'External-LAN',
    switchType: 'External',
    netAdapterName: 'Ethernet0',
    allowManagementOS: false,
    notes: 'uplink',
  });
  assert.deepEqual(validateSwitchSpec({ name: 'Lab', switchType: 'Private' }), {
    name: 'Lab',
    switchType: 'Private',
  });
  assert.throws(() => validateSwitchSpec({ name: 'A', switchType: 'External' }));
  assert.throws(() => validateSwitchSpec({ name: 'A', switchType: 'Private', netAdapterName: 'Ethernet0' }));
  assert.throws(() => validateSwitchSpec({ name: 'A/B', switchType: 'Internal' }));
  assert.deepEqual(validateSwitchPatch({ renameTo: 'Baru', notes: '' }), { renameTo: 'Baru', notes: '' });
  assert.throws(() => validateSwitchPatch({}));
  assert.throws(() => validateSwitchPatch({ foo: 1 }));
});

test('Manager.resizeDisk mensyaratkan VM Off lalu memanggil service, lock, dan audit', async () => {
  const service = makeService([
    { name: 'Off-1', state: 'Off', generation: 2 },
    { name: 'Run-1', state: 'Running', generation: 2 },
  ]);
  const audit = makeAudit();
  const manager = new Manager({ service, audit, config: { pollIntervalMs: 60000 } });
  await manager.poll();
  try {
    await assert.rejects(
      manager.resizeDisk('Run-1', { controllerType: 'SCSI', controllerNumber: 0, controllerLocation: 0, sizeGB: 80 }, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 409,
    );
    const result = await manager.resizeDisk(
      'off-1',
      { controllerType: 'SCSI', controllerNumber: 0, controllerLocation: 0, sizeGB: 80 },
      admin,
      '127.0.0.1',
    );
    assert.equal(result.ok, true);
    assert.equal(result.vmName, 'Off-1');
    assert.equal(service.calls.length, 1);
    assert.deepEqual(service.calls[0], [
      'resizeDisk',
      'Off-1',
      { controllerType: 'SCSI', controllerNumber: 0, controllerLocation: 0, sizeGB: 80 },
    ]);
    assert.equal(audit.entries[0].action, 'vm.resize-disk');
    assert.equal(audit.entries[0].result, 'ok');
    assert.equal(manager.locks.size, 0);
  } finally {
    manager.stop();
  }
});

test('Manager mengelola virtual switch dan mencatat audit', async () => {
  const service = makeService([{ name: 'Vm-1', state: 'Off', generation: 2 }]);
  const audit = makeAudit();
  const manager = new Manager({ service, audit, config: { pollIntervalMs: 60000 } });
  await manager.poll();
  try {
    const adapters = await manager.getNetAdapters();
    assert.equal(adapters.length, 1);
    const created = await manager.createSwitch(
      { name: 'Ext', switchType: 'External', netAdapterName: 'Ethernet0', allowManagementOS: true },
      admin,
      '127.0.0.1',
    );
    assert.equal(created.switchName, 'Ext');
    const updated = await manager.updateSwitch(
      'Ext',
      { renameTo: 'Ext2', notes: 'baru' },
      admin,
      '127.0.0.1',
    );
    assert.equal(updated.switchName, 'Ext2');
    const deleted = await manager.deleteSwitch('Ext2', admin, '127.0.0.1');
    assert.equal(deleted.switchName, 'Ext2');
    assert.deepEqual(
      service.calls.map((c) => c[0]),
      ['createSwitch', 'updateSwitch', 'deleteSwitch'],
    );
    assert.deepEqual(
      audit.entries.map((e) => e.action),
      ['switch.create', 'switch.update', 'switch.delete'],
    );
    await assert.rejects(
      manager.updateSwitch('Ext2', { renameTo: 'ext2' }, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 400,
    );
    assert.equal(manager.switchBusy, false);
  } finally {
    manager.stop();
  }
});
