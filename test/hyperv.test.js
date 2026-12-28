import test from 'node:test';
import assert from 'node:assert/strict';
import { Agent, AgentError, normalizeSnapshot, normalizeDetails } from '../src/hyperv.js';
import { createFakeChild } from './helpers.js';

test('normalizeSnapshot mengisi default dan menormalkan host, VM, serta adapter', () => {
  const empty = normalizeSnapshot(null);
  assert.equal(empty.host.computerName, '');
  assert.equal(empty.host.cpuLoad, null);
  assert.equal(empty.host.lastBootUpTime, null);
  assert.deepEqual(empty.vms, []);

  const snapshot = normalizeSnapshot({
    host: {
      computerName: 'HV-01',
      osCaption: 'Windows Server 2022',
      logicalProcessors: '8',
      cpuLoad: '42.5',
      memoryTotal: 34359738368,
      memoryFree: 'not-a-number',
      lastBootUpTime: '2026-01-02T03:04:05Z',
      vmmsStatus: 'Running',
    },
    vms: [
      {
        id: 'vm-1',
        name: 'App-01',
        state: 'Running',
        cpuUsage: '12',
        memoryAssigned: '1073741824',
        dynamicMemoryEnabled: 1,
        uptimeMs: '12345',
        guestOs: 'Windows Server 2022',
        guestOsType: 'windows',
        adapters: [
          {
            name: 'Ethernet',
            switchName: 'Default Switch',
            macAddress: '00155D000001',
            isConnected: true,
            ipAddresses: '10.0.0.5',
          },
          { name: 'Ethernet 2', ipAddresses: ['10.0.0.6', 7] },
        ],
      },
      { name: 'Minimal' },
    ],
  });

  assert.equal(snapshot.host.computerName, 'HV-01');
  assert.equal(snapshot.host.logicalProcessors, 8);
  assert.equal(snapshot.host.cpuLoad, 42.5);
  assert.equal(snapshot.host.memoryFree, 0);
  assert.equal(snapshot.host.lastBootUpTime, '2026-01-02T03:04:05Z');

  const [vm, minimal] = snapshot.vms;
  assert.equal(vm.name, 'App-01');
  assert.equal(vm.cpuUsage, 12);
  assert.equal(vm.memoryAssigned, 1073741824);
  assert.equal(vm.dynamicMemoryEnabled, true);
  assert.equal(vm.processorCount, 0);
  assert.equal(vm.guestOs, 'Windows Server 2022');
  assert.equal(vm.guestOsType, 'windows');
  assert.equal(vm.adapters.length, 2);
  assert.deepEqual(vm.adapters[0], {
    name: 'Ethernet',
    switchName: 'Default Switch',
    macAddress: '00155D000001',
    status: '',
    isConnected: true,
    ipAddresses: ['10.0.0.5'],
  });
  assert.deepEqual(vm.adapters[1].ipAddresses, ['10.0.0.6', '7']);
  assert.equal(minimal.state, 'Unknown');
  assert.equal(minimal.guestOs, '');
  assert.equal(minimal.guestOsType, '');
  assert.deepEqual(minimal.adapters, []);
});

test('normalizeDetails menormalkan disk, DVD, dan checkpoint', () => {
  const empty = normalizeDetails(null);
  assert.deepEqual(empty.disks, []);
  assert.deepEqual(empty.dvdDrives, []);
  assert.deepEqual(empty.checkpoints, []);
  assert.equal(empty.automaticCheckpointsEnabled, false);
  assert.equal(empty.state, 'Unknown');

  const details = normalizeDetails({
    id: 'vm-2',
    name: 'Db-01',
    state: 'Off',
    automaticCheckpointsEnabled: true,
    checkpointType: 'Production',
    automaticStartAction: 'StartIfRunning',
    automaticStopAction: 'Save',
    disks: {
      controllerType: 'SCSI',
      controllerNumber: '0',
      controllerLocation: 1,
      path: 'D:\\VMs\\Db-01.vhdx',
      exists: true,
      size: '10737418240',
      fileSize: null,
      vhdType: 'Dynamic',
    },
    dvdDrives: [{ controllerNumber: 1, path: 'D:\\ISO\\installer.iso' }, {}],
    checkpoints: [
      {
        id: 'cp-1',
        name: 'Bersih',
        snapshotType: 'Standard',
        creationTime: '2026-02-03T04:05:06Z',
        parentId: 'cp-0',
      },
      {},
    ],
  });

  assert.equal(details.name, 'Db-01');
  assert.equal(details.automaticCheckpointsEnabled, true);
  assert.equal(details.checkpointType, 'Production');
  assert.equal(details.disks.length, 1);
  assert.deepEqual(details.disks[0], {
    controllerType: 'SCSI',
    controllerNumber: 0,
    controllerLocation: 1,
    path: 'D:\\VMs\\Db-01.vhdx',
    exists: true,
    size: 10737418240,
    fileSize: null,
    vhdType: 'Dynamic',
  });
  assert.equal(details.dvdDrives.length, 2);
  assert.equal(details.dvdDrives[0].path, 'D:\\ISO\\installer.iso');
  assert.equal(details.dvdDrives[1].path, null);
  assert.equal(details.dvdDrives[1].controllerNumber, 0);
  assert.equal(details.checkpoints.length, 2);
  assert.equal(details.checkpoints[0].parentId, 'cp-0');
  assert.equal(details.checkpoints[1].id, '');
  assert.equal(details.checkpoints[1].creationTime, null);
});

test('Agent mem-parse JSON baris per baris, mengabaikan output non-protokol dan id asing', async () => {
  const child = createFakeChild((c, req) => {
    if (req.cmd === 'ping') {
      c.stdout.write('Peringatan: modul dimuat ulang\r\n');
      const line = JSON.stringify({ id: req.id, ok: true, data: { pong: true } }) + '\n';
      c.stdout.write(line.slice(0, 12));
      setTimeout(() => c.stdout.write(line.slice(12)), 5);
    } else if (req.cmd === 'snapshot') {
      c.stdout.write(JSON.stringify({ id: 999, ok: true, data: { stale: true } }) + '\n');
      c.stdout.write(JSON.stringify({ id: req.id, ok: false, code: 'PERMISSION', error: 'Access denied' }) + '\n');
    } else if (req.cmd === 'action') {
      c.stdout.write(JSON.stringify({ id: req.id, ok: true, data: { message: 'selesai' } }) + '\n');
    }
  });
  const agent = new Agent('agent.ps1', { spawn: () => child });
  try {
    assert.deepEqual(await agent.request('ping', {}, 1000), { pong: true });
    await assert.rejects(
      agent.request('snapshot', {}, 1000),
      (err) => err instanceof AgentError && err.code === 'PERMISSION' && err.message === 'Access denied'
    );
    assert.deepEqual(await agent.request('action', { vmName: 'A' }, 1000), { message: 'selesai' });
    assert.equal(agent.healthy, true);
    assert.equal(agent.spawnFailures, 0);
  } finally {
    agent.dispose();
  }
});

test('normalizeSnapshot menormalkan ringkasan storage host dengan fallback aman', () => {
  const empty = normalizeSnapshot(null);
  assert.deepEqual(empty.host.storage, []);

  const snapshot = normalizeSnapshot({
    host: {
      storage: [
        { name: 'C:', label: 'System', total: 256 * 1024 ** 3, free: 100 * 1024 ** 3 },
        { name: 'D:', total: '1000', free: '250' },
        { name: 'E:', total: 0, free: 0 },
        { total: 500, free: 'bukan-angka' },
      ],
    },
  });
  assert.equal(snapshot.host.storage.length, 3, 'volume tanpa ukuran dibuang');
  const [c, d, e] = snapshot.host.storage;
  assert.equal(c.name, 'C:');
  assert.equal(c.label, 'System');
  assert.equal(c.used, 156 * 1024 ** 3);
  assert.equal(d.total, 1000);
  assert.equal(d.free, 250);
  assert.equal(d.label, '');
  assert.equal(e.free, 0);
  assert.equal(e.used, 500);
});

test('normalizeSnapshot mengubah satu objek storage menjadi array', () => {
  const snapshot = normalizeSnapshot({
    host: { storage: { name: 'D:', total: 100, free: 40 } },
  });
  assert.equal(snapshot.host.storage.length, 1);
  assert.deepEqual(snapshot.host.storage[0], {
    name: 'D:',
    label: '',
    total: 100,
    free: 40,
    used: 60,
  });
});
