import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  Manager,
  UserError,
  validateDiskResize,
  validateHostNetwork,
  validateSwitchPatch,
  validateSwitchSpec,
} from '../src/manager.js';
import { SwitchNetworkService } from '../src/switch-network.js';

const admin = { username: 'admin', role: 'admin' };

function makeAudit() {
  return {
    entries: [],
    add(entry) {
      this.entries.push(entry);
    },
  };
}

function networkPrefixFor(ipAddress, prefixLength) {
  const parts = String(ipAddress).split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return '';
  const value =
    ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  const mask = prefixLength === 0 ? 0 : (0xffffffff << (32 - prefixLength)) >>> 0;
  const net = (value & mask) >>> 0;
  return `${(net >>> 24) & 255}.${(net >>> 16) & 255}.${(net >>> 8) & 255}.${net & 255}/${prefixLength}`;
}

function makeService(vms, initialSwitches = []) {
  const calls = [];
  const switches = [...initialSwitches];
  const natRules = [];
  const upsertNatRule = (name, ipAddress, prefixLength) => {
    const index = natRules.findIndex((rule) => rule.name === name);
    const rule = { name, active: true, prefix: networkPrefixFor(ipAddress, prefixLength) };
    if (index >= 0) natRules[index] = rule;
    else natRules.push(rule);
  };
  const removeNatRule = (name) => {
    const index = natRules.findIndex((rule) => rule.name === name);
    if (index >= 0) natRules.splice(index, 1);
  };
  return {
    calls,
    switchList: switches,
    natRulesList: natRules,
    async snapshot() {
      return { host: { logicalProcessors: 8 }, vms };
    },
    async resizeDisk(name, disk) {
      calls.push(['resizeDisk', name, disk]);
      return { message: 'resized', vmName: name };
    },
    async makeDiskStandalone(name, disk) {
      calls.push(['makeDiskStandalone', name, disk]);
      return { message: 'standalone', vmName: name };
    },
    async switches() {
      return switches.map((item) => ({ ...item }));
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
    async natRules() {
      return natRules.map((rule) => ({ ...rule }));
    },
    async removeHostNat(name) {
      calls.push(['removeHostNat', name]);
      removeNatRule(name);
      return { message: 'removed', ruleName: name, removed: true };
    },
    async createSwitch(spec) {
      calls.push(['createSwitch', spec]);
      if (spec.hostNetwork?.natEnabled && spec.hostNetwork?.natRuleName) {
        upsertNatRule(
          spec.hostNetwork.natRuleName,
          spec.hostNetwork.ipAddress,
          spec.hostNetwork.prefixLength,
        );
      }
      const created = {
        name: spec.name,
        switchType: spec.switchType,
        netAdapter: '',
        allowManagementOS: null,
        notes: spec.notes || '',
        hostAdapter: spec.hostNetwork
          ? {
              name: `vEthernet (${spec.name})`,
              interfaceIndex: 10,
              status: 'Up',
              macAddress: '00-15-5D-00-00-10',
              ipAddress: spec.hostNetwork.ipAddress,
              prefixLength: spec.hostNetwork.prefixLength,
              isApipa: false,
              addresses: [
                {
                  address: spec.hostNetwork.ipAddress,
                  prefixLength: spec.hostNetwork.prefixLength,
                  origin: 'Manual',
                },
              ],
              gateway: '',
              dnsServers: [],
              dhcpEnabled: false,
              udp67Listeners: [],
            }
          : null,
      };
      switches.push(created);
      return { message: 'created', switchName: spec.name };
    },
    async updateSwitch(name, patch) {
      calls.push(['updateSwitch', name, patch]);
      const index = switches.findIndex(
        (item) => String(item.name).toLowerCase() === String(name).toLowerCase(),
      );
      if (index >= 0 && patch.renameTo) {
        switches[index] = { ...switches[index], name: patch.renameTo };
      }
      return { message: 'updated', switchName: patch.renameTo || name };
    },
    async configureHostNetwork(name, options) {
      calls.push(['configureHostNetwork', name, options]);
      if (options.natEnabled && options.natRuleName) {
        upsertNatRule(options.natRuleName, options.ipAddress, options.prefixLength);
      } else if (options.natRuleName) {
        removeNatRule(options.natRuleName);
      }
      const index = switches.findIndex(
        (item) => String(item.name).toLowerCase() === String(name).toLowerCase(),
      );
      if (index >= 0) {
        switches[index] = {
          ...switches[index],
          hostAdapter: {
            ...(switches[index].hostAdapter || {
              name: `vEthernet (${switches[index].name})`,
              status: 'Up',
              macAddress: '00-15-5D-00-00-11',
              addresses: [],
              gateway: '',
              dnsServers: [],
              dhcpEnabled: false,
              udp67Listeners: [],
            }),
            ipAddress: options.ipAddress,
            prefixLength: options.prefixLength,
            isApipa: false,
            addresses: [
              {
                address: options.ipAddress,
                prefixLength: options.prefixLength,
                origin: 'Manual',
              },
            ],
          },
        };
      }
      return { message: 'configured', switchName: name, ...options };
    },
    async deleteSwitch(name) {
      calls.push(['deleteSwitch', name]);
      const index = switches.findIndex(
        (item) => String(item.name).toLowerCase() === String(name).toLowerCase(),
      );
      if (index >= 0) switches.splice(index, 1);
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

test('Manager.makeDiskStandalone mensyaratkan VM Off, memvalidasi disk, lalu mencatat audit', async () => {
  const service = makeService([
    { name: 'Off-1', state: 'Off', generation: 2 },
    { name: 'Run-1', state: 'Running', generation: 2 },
  ]);
  const audit = makeAudit();
  const manager = new Manager({ service, audit, config: { pollIntervalMs: 60000 } });
  await manager.poll();
  const disk = { controllerType: 'scsi', controllerNumber: 0, controllerLocation: 0 };
  try {
    await assert.rejects(
      manager.makeDiskStandalone('Run-1', disk, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 409,
    );
    await assert.rejects(
      manager.makeDiskStandalone('Off-1', { controllerType: 'NVME', controllerNumber: 0, controllerLocation: 0 }, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 400,
    );
    assert.equal(service.calls.length, 0);
    const result = await manager.makeDiskStandalone('off-1', disk, admin, '127.0.0.1');
    assert.equal(result.ok, true);
    assert.deepEqual(service.calls[0], [
      'makeDiskStandalone',
      'Off-1',
      { controllerType: 'SCSI', controllerNumber: 0, controllerLocation: 0 },
    ]);
    assert.equal(audit.entries.at(-1).action, 'vm.make-standalone');
    assert.equal(audit.entries.at(-1).result, 'ok');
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

function makeFakeDnsForwarder() {
  const pools = new Map();
  return {
    pools,
    calls: [],
    async setForwarder(name, options) {
      this.calls.push(['set', name, options]);
      pools.set(name.toLowerCase(), { ...options, switchName: name });
    },
    removeForwarder(name) {
      if (pools.delete(name.toLowerCase())) this.calls.push(['remove', name]);
    },
    renameForwarder(oldName, newName) {
      const pool = pools.get(oldName.toLowerCase());
      if (!pool) return;
      pools.delete(oldName.toLowerCase());
      pool.switchName = newName;
      pools.set(newName.toLowerCase(), pool);
    },
    async start() {},
    stop() {},
    getStatus(name) {
      const pool = pools.get(name.toLowerCase());
      if (!pool) {
        return { enabled: false, running: false, listeningOn: null, upstreams: [], error: null };
      }
      return {
        enabled: true,
        running: true,
        listeningOn: pool.ipAddress,
        upstreams: [...(pool.upstreams || [])],
        error: null,
      };
    },
  };
}

function makeSwitchNetwork() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-features-sn-'));
  const dnsForwarder = makeFakeDnsForwarder();
  const svc = new SwitchNetworkService({
    filePath: path.join(dir, 'switch-network.json'),
    logger: { error() {} },
    localService: { adapterMap: async () => [] },
    dnsForwarder,
  });
  svc.load();
  return {
    svc,
    dnsForwarder,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

const defaultSwitch = {
  name: 'Default Switch',
  switchType: 'Internal',
  netAdapter: '',
  allowManagementOS: null,
  notes: '',
  hostAdapter: {
    name: 'vEthernet (Default Switch)',
    interfaceIndex: 5,
    status: 'Up',
    macAddress: '00-15-5D-00-00-05',
    ipAddress: '172.26.32.1',
    prefixLength: 20,
    isApipa: false,
    addresses: [{ address: '172.26.32.1', prefixLength: 20, origin: 'Manual' }],
    gateway: '',
    dnsServers: [],
    dhcpEnabled: false,
    udp67Listeners: [{ address: '172.26.32.1', pid: 99 }],
  },
};

test('validateHostNetwork menormalisasi dan menolak input host network tidak valid', () => {
  assert.deepEqual(
    validateHostNetwork({ ipAddress: '192.168.50.1', prefixLength: 24 }),
    {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      dhcp: { enabled: false },
      nat: { enabled: false, dnsForwarder: false, dnsUpstreams: [] },
    },
  );
  assert.deepEqual(
    validateHostNetwork({
      ipAddress: ' 192.168.50.1 ',
      prefixLength: '24',
      dhcp: {
        enabled: true,
        rangeStart: '192.168.50.100',
        rangeEnd: '192.168.50.200',
        dnsServers: ['1.1.1.1', '1.1.1.1', '8.8.8.8'],
      },
    }),
    {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      dhcp: {
        enabled: true,
        rangeStart: '192.168.50.100',
        rangeEnd: '192.168.50.200',
        gateway: null,
        dnsServers: ['1.1.1.1', '8.8.8.8'],
        leaseSeconds: 86400,
      },
      nat: { enabled: false, dnsForwarder: false, dnsUpstreams: [] },
    },
  );
  assert.deepEqual(
    validateHostNetwork({
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      dhcp: {
        enabled: true,
        rangeStart: '192.168.50.100',
        rangeEnd: '192.168.50.200',
        gateway: '192.168.50.254',
        leaseSeconds: 300,
      },
    }).dhcp,
    {
      enabled: true,
      rangeStart: '192.168.50.100',
      rangeEnd: '192.168.50.200',
      gateway: '192.168.50.254',
      dnsServers: [],
      leaseSeconds: 300,
    },
  );

  const rejects = (input) =>
    assert.throws(() => validateHostNetwork(input), (err) => err instanceof UserError && err.status === 400);
  rejects(null);
  rejects([]);
  rejects({ prefixLength: 24 });
  rejects({ ipAddress: '999.1.1.1', prefixLength: 24 });
  rejects({ ipAddress: 1234, prefixLength: 24 });
  rejects({ ipAddress: '192.168.50.1', prefixLength: 24, extra: 1 });
  rejects({ ipAddress: '192.168.50.1', prefixLength: 7 });
  rejects({ ipAddress: '192.168.50.1', prefixLength: 31 });
  rejects({ ipAddress: '192.168.50.1', prefixLength: 24.5 });
  rejects({ ipAddress: '192.168.50.0', prefixLength: 24 });
  rejects({ ipAddress: '192.168.50.255', prefixLength: 24 });
  rejects({ ipAddress: '192.168.50.1', prefixLength: 24, dhcp: null });
  rejects({ ipAddress: '192.168.50.1', prefixLength: 24, dhcp: [] });
  rejects({ ipAddress: '192.168.50.1', prefixLength: 24, dhcp: { enabled: true, foo: 1 } });
  rejects({ ipAddress: '192.168.50.1', prefixLength: 24, dhcp: { rangeStart: '192.168.50.100' } });
  rejects({ ipAddress: '192.168.50.1', prefixLength: 24, dhcp: { enabled: 'yes' } });
  rejects({ ipAddress: '192.168.50.1', prefixLength: 24, dhcp: { enabled: true } });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcp: { enabled: true, rangeStart: '192.168.51.100', rangeEnd: '192.168.50.200' },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcp: { enabled: true, rangeStart: '192.168.50.0', rangeEnd: '192.168.50.200' },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcp: { enabled: true, rangeStart: '192.168.50.100', rangeEnd: '192.168.50.255' },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcp: { enabled: true, rangeStart: '192.168.50.200', rangeEnd: '192.168.50.100' },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcp: { enabled: true, rangeStart: '192.168.50.100', rangeEnd: '192.168.54.160' },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcp: { enabled: true, rangeStart: '192.168.50.1', rangeEnd: '192.168.50.100' },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcp: {
      enabled: true,
      rangeStart: '192.168.50.100',
      rangeEnd: '192.168.50.200',
      gateway: '192.168.51.1',
    },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcp: {
      enabled: true,
      rangeStart: '192.168.50.100',
      rangeEnd: '192.168.50.200',
      gateway: '192.168.50.150',
    },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcp: {
      enabled: true,
      rangeStart: '192.168.50.100',
      rangeEnd: '192.168.50.200',
      dnsServers: '1.1.1.1',
    },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcp: {
      enabled: true,
      rangeStart: '192.168.50.100',
      rangeEnd: '192.168.50.200',
      dnsServers: ['1.1.1.1', '8.8.8.8', '9.9.9.9', '4.2.2.1'],
    },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcp: {
      enabled: true,
      rangeStart: '192.168.50.100',
      rangeEnd: '192.168.50.200',
      dnsServers: ['invalid'],
    },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcp: {
      enabled: true,
      rangeStart: '192.168.50.100',
      rangeEnd: '192.168.50.200',
      leaseSeconds: 299,
    },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    dhcp: {
      enabled: true,
      rangeStart: '192.168.50.100',
      rangeEnd: '192.168.50.200',
      leaseSeconds: 1.5,
    },
  });

  // Switch External/Private tidak boleh punya hostNetwork.
  assert.throws(
    () =>
      validateSwitchSpec({
        name: 'Ext',
        switchType: 'External',
        netAdapterName: 'Ethernet0',
        hostNetwork: { ipAddress: '192.168.50.1', prefixLength: 24 },
      }),
    (err) => err instanceof UserError && err.status === 400,
  );
  assert.throws(
    () =>
      validateSwitchSpec({
        name: 'Priv',
        switchType: 'Private',
        hostNetwork: { ipAddress: '192.168.50.1', prefixLength: 24 },
      }),
    (err) => err instanceof UserError && err.status === 400,
  );
  const internal = validateSwitchSpec({
    name: 'Lab-Net',
    switchType: 'Internal',
    hostNetwork: {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      dhcp: { enabled: true, rangeStart: '192.168.50.100', rangeEnd: '192.168.50.200' },
    },
  });
  assert.equal(internal.hostNetwork.ipAddress, '192.168.50.1');
  assert.equal(internal.hostNetwork.dhcp.enabled, true);
});

test('Manager membuat switch Internal dengan host network + DHCP, mengubahnya, rename/delete, dan audit', async () => {
  const { svc: switchNetwork, cleanup } = makeSwitchNetwork();
  const service = makeService(
    [{ name: 'Vm-1', state: 'Off', generation: 2 }],
    [{ ...defaultSwitch }],
  );
  const audit = makeAudit();
  const manager = new Manager({
    service,
    audit,
    config: { pollIntervalMs: 60000 },
    switchNetwork,
  });
  await manager.poll();
  try {
    const created = await manager.createSwitch(
      {
        name: 'Lab-Net',
        switchType: 'Internal',
        hostNetwork: {
          ipAddress: '192.168.50.1',
          prefixLength: 24,
          dhcp: {
            enabled: true,
            rangeStart: '192.168.50.100',
            rangeEnd: '192.168.50.200',
            leaseSeconds: 3600,
          },
        },
      },
      admin,
      '127.0.0.1',
    );
    assert.equal(created.switchName, 'Lab-Net');
    const createCall = service.calls.find((entry) => entry[0] === 'createSwitch');
    assert.deepEqual(createCall[1].hostNetwork, {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      dhcpEnabled: true,
      natEnabled: false,
      natRuleName: '',
      dnsForwarderEnabled: false,
    });
    assert.equal(switchNetwork.getConfig('Lab-Net').ipAddress, '192.168.50.1');
    assert.equal(switchNetwork.getConfig('Lab-Net').dhcp.rangeStart, '192.168.50.100');
    assert.equal(switchNetwork.dhcp.hasPool('Lab-Net'), true);
    assert.match(audit.entries.at(-1).detail, /hostIp=192\.168\.50\.1\/24; dhcp=on/);

    const list = await manager.getSwitches();
    const lab = list.find((sw) => sw.name === 'Lab-Net');
    assert.equal(lab.dhcp.supported, true);
    assert.equal(lab.dhcp.status, 'stopped');
    assert.equal(lab.dhcp.config.rangeStart, '192.168.50.100');
    const reserved = list.find((sw) => sw.name === 'Default Switch');
    assert.equal(reserved.dhcp.reserved, true);
    assert.equal(reserved.dhcp.status, 'reserved');
    assert.equal(manager.getHostNetworkSuggestion().ipAddress, '192.168.51.1');

    // Ubah host network: ganti IP, range, DHCP tetap aktif.
    const updated = await manager.updateSwitchHostNetwork(
      'lab-net',
      {
        ipAddress: '192.168.51.1',
        prefixLength: 24,
        dhcp: {
          enabled: true,
          rangeStart: '192.168.51.100',
          rangeEnd: '192.168.51.150',
          gateway: '192.168.51.1',
          dnsServers: ['1.1.1.1'],
          leaseSeconds: 1800,
        },
      },
      admin,
      '127.0.0.1',
    );
    assert.equal(updated.switchName, 'Lab-Net');
    const hostCall = service.calls.find((entry) => entry[0] === 'configureHostNetwork');
    assert.deepEqual(hostCall[2], {
      ipAddress: '192.168.51.1',
      prefixLength: 24,
      dhcpEnabled: true,
      natEnabled: false,
      natRuleName: '',
      dnsForwarderEnabled: false,
    });
    assert.equal(switchNetwork.getConfig('Lab-Net').ipAddress, '192.168.51.1');
    assert.equal(switchNetwork.getConfig('Lab-Net').dhcp.rangeEnd, '192.168.51.150');
    assert.equal(audit.entries.at(-1).action, 'switch.host-network');
    assert.match(audit.entries.at(-1).detail, /range=192\.168\.51\.100-192\.168\.51\.150/);

    // Rename memindahkan konfigurasi DHCP.
    await manager.updateSwitch('Lab-Net', { renameTo: 'Lab-2' }, admin, '127.0.0.1');
    assert.equal(switchNetwork.getConfig('Lab-Net'), null);
    assert.equal(switchNetwork.getConfig('Lab-2').ipAddress, '192.168.51.1');
    assert.equal(switchNetwork.dhcp.hasPool('Lab-2'), true);
    assert.equal(switchNetwork.dhcp.hasPool('Lab-Net'), false);

    // Delete menghapus konfigurasi DHCP.
    await manager.deleteSwitch('Lab-2', admin, '127.0.0.1');
    assert.equal(switchNetwork.getConfig('Lab-2'), null);
    assert.equal(switchNetwork.dhcp.hasPool('Lab-2'), false);
    assert.deepEqual(
      audit.entries.map((entry) => entry.action),
      ['switch.create', 'switch.host-network', 'switch.update', 'switch.delete'],
    );
    assert.equal(manager.switchBusy, false);
  } finally {
    manager.stop();
    cleanup();
  }
});

test('Manager menolak update host network untuk switch tidak valid, reserved, konflik, atau overlap', async () => {
  const { svc: switchNetwork, cleanup } = makeSwitchNetwork();
  const externalSwitch = {
    name: 'External-LAN',
    switchType: 'External',
    netAdapter: 'Ethernet0',
    allowManagementOS: true,
    notes: '',
    hostAdapter: null,
  };
  const blockedSwitch = {
    name: 'Blocked-Net',
    switchType: 'Internal',
    netAdapter: '',
    allowManagementOS: null,
    notes: '',
    hostAdapter: {
      name: 'vEthernet (Blocked-Net)',
      interfaceIndex: 2,
      status: 'Up',
      macAddress: '00-15-5D-00-00-02',
      ipAddress: '192.168.80.1',
      prefixLength: 24,
      isApipa: false,
      addresses: [{ address: '192.168.80.1', prefixLength: 24, origin: 'Manual' }],
      gateway: '',
      dnsServers: [],
      dhcpEnabled: false,
      udp67Listeners: [{ address: '0.0.0.0', pid: 99 }],
    },
  };
  const labSwitch = {
    name: 'Lab-Net',
    switchType: 'Internal',
    netAdapter: '',
    allowManagementOS: null,
    notes: '',
    hostAdapter: {
      name: 'vEthernet (Lab-Net)',
      interfaceIndex: 3,
      status: 'Up',
      macAddress: '00-15-5D-00-00-03',
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      isApipa: false,
      addresses: [{ address: '192.168.50.1', prefixLength: 24, origin: 'Manual' }],
      gateway: '',
      dnsServers: [],
      dhcpEnabled: false,
      udp67Listeners: [],
    },
  };
  const labSwitch2 = {
    ...labSwitch,
    name: 'Lab-Net-2',
    hostAdapter: {
      ...labSwitch.hostAdapter,
      name: 'vEthernet (Lab-Net-2)',
      interfaceIndex: 4,
      macAddress: '00-15-5D-00-00-04',
      ipAddress: '192.168.60.1',
      addresses: [{ address: '192.168.60.1', prefixLength: 24, origin: 'Manual' }],
    },
  };
  const service = makeService(
    [{ name: 'Vm-1', state: 'Off', generation: 2 }],
    [{ ...defaultSwitch }, externalSwitch, blockedSwitch, labSwitch, labSwitch2],
  );
  const audit = makeAudit();
  const manager = new Manager({
    service,
    audit,
    config: { pollIntervalMs: 60000 },
    switchNetwork,
  });
  await manager.poll();
  try {
    const payload = { ipAddress: '192.168.90.1', prefixLength: 24, dhcp: { enabled: false } };
    await assert.rejects(
      manager.updateSwitchHostNetwork('Missing', payload, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 404,
    );
    await assert.rejects(
      manager.updateSwitchHostNetwork('External-LAN', payload, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 400,
    );
    await assert.rejects(
      manager.updateSwitchHostNetwork('Default Switch', payload, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 409,
    );
    await assert.rejects(
      manager.updateSwitchHostNetwork('Blocked-Net', payload, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 409,
    );
    await assert.rejects(
      manager.updateSwitchHostNetwork(
        'Blocked-Net',
        { ipAddress: '172.26.32.5', prefixLength: 24, dhcp: { enabled: false } },
        admin,
        '127.0.0.1',
      ),
      (err) => err instanceof UserError && err.status === 409,
    );
    // Overlap dengan subnet switch lain (Default Switch 172.26.32.1/20).
    await assert.rejects(
      manager.updateSwitchHostNetwork(
        'Lab-Net',
        { ipAddress: '172.26.40.1', prefixLength: 24, dhcp: { enabled: false } },
        admin,
        '127.0.0.1',
      ),
      (err) => err instanceof UserError && err.status === 400 && /overlaps/i.test(err.message),
    );
    // Overlap dengan subnet switch lain (Lab-Net 192.168.50.1/24).
    await assert.rejects(
      manager.updateSwitchHostNetwork(
        'Blocked-Net',
        { ipAddress: '192.168.50.5', prefixLength: 24, dhcp: { enabled: false } },
        admin,
        '127.0.0.1',
      ),
      (err) => err instanceof UserError && err.status === 409,
    );
    // Pool yang memuat IP host ditolak validasi.
    await assert.rejects(
      manager.updateSwitchHostNetwork(
        'Lab-Net',
        {
          ipAddress: '192.168.90.1',
          prefixLength: 24,
          dhcp: {
            enabled: true,
            rangeStart: '192.168.90.1',
            rangeEnd: '192.168.90.100',
          },
        },
        admin,
        '127.0.0.1',
      ),
      (err) => err instanceof UserError && err.status === 400,
    );
    // Overlap dengan konfigurasi pool DHCP switch lain.
    await switchNetwork.applyPool('Lab-Net', {
      ipAddress: '192.168.70.1',
      prefixLength: 24,
      dhcp: { enabled: false },
    });
    await assert.rejects(
      manager.updateSwitchHostNetwork(
        'Lab-Net-2',
        { ipAddress: '192.168.70.9', prefixLength: 24, dhcp: { enabled: false } },
        admin,
        '127.0.0.1',
      ),
      (err) => err instanceof UserError && err.status === 400 && /overlaps/i.test(err.message),
    );
    // Tanpa hostAdapter yang ditemukan.
    service.switchList.push({
      name: 'No-Adapter',
      switchType: 'Internal',
      netAdapter: '',
      allowManagementOS: null,
      notes: '',
      hostAdapter: null,
    });
    await assert.rejects(
      manager.updateSwitchHostNetwork('No-Adapter', payload, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 409,
    );
    assert.equal(service.calls.length, 0);
    assert.equal(audit.entries.length, 0);
    assert.equal(manager.switchBusy, false);
  } finally {
    manager.stop();
    cleanup();
  }
});

test('Manager membatalkan switch baru bila pendaftaran pool DHCP gagal', async () => {
  const service = makeService([{ name: 'Vm-1', state: 'Off', generation: 2 }]);
  const audit = makeAudit();
  const switchNetwork = {
    listConfigs: () => [],
    applyPool: async () => {
      throw new Error('pool failure');
    },
  };
  const manager = new Manager({
    service,
    audit,
    config: { pollIntervalMs: 60000 },
    switchNetwork,
  });
  await manager.poll();
  try {
    await assert.rejects(
      manager.createSwitch(
        {
          name: 'Lab-Net',
          switchType: 'Internal',
          hostNetwork: {
            ipAddress: '192.168.50.1',
            prefixLength: 24,
            dhcp: {
              enabled: true,
              rangeStart: '192.168.50.100',
              rangeEnd: '192.168.50.200',
            },
          },
        },
        admin,
        '127.0.0.1',
      ),
      /pool failure/,
    );
    assert.deepEqual(
      service.calls.map((entry) => entry[0]),
      ['createSwitch', 'deleteSwitch'],
    );
    assert.equal(service.switchList.length, 0);
    assert.equal(audit.entries[0].result, 'error');
    assert.equal(manager.switchBusy, false);
  } finally {
    manager.stop();
  }
});

test('Tanpa SwitchNetworkService (mis. host WinRM) DHCP dilaporkan unsupported dan ditolak saat diaktifkan', async () => {
  const service = makeService(
    [],
    [
      {
        name: 'Lab-Net',
        switchType: 'Internal',
        netAdapter: '',
        allowManagementOS: null,
        notes: '',
        hostAdapter: {
          name: 'vEthernet (Lab-Net)',
          interfaceIndex: 7,
          status: 'Up',
          macAddress: '00-15-5D-00-00-07',
          ipAddress: '192.168.50.1',
          prefixLength: 24,
          isApipa: false,
          addresses: [{ address: '192.168.50.1', prefixLength: 24, origin: 'Manual' }],
          gateway: '',
          dnsServers: [],
          dhcpEnabled: false,
          udp67Listeners: [],
        },
      },
    ],
  );
  const audit = makeAudit();
  const manager = new Manager({ service, audit, config: { pollIntervalMs: 60000 } });
  try {
    const switches = await manager.getSwitches();
    assert.equal(switches[0].dhcp.supported, false);
    assert.equal(switches[0].dhcp.status, 'unsupported');
    assert.match(switches[0].dhcp.reason, /local host/i);
    assert.equal(switches[0].nat.supported, false);
    assert.equal(switches[0].nat.status, 'unsupported');
    assert.match(switches[0].nat.reason, /local host/i);
    assert.equal(manager.getHostNetworkSuggestion(), null);

    await assert.rejects(
      manager.updateSwitchHostNetwork(
        'Lab-Net',
        {
          ipAddress: '192.168.53.1',
          prefixLength: 24,
          nat: { enabled: true },
          dhcp: { enabled: false },
        },
        admin,
        '127.0.0.1',
      ),
      (err) =>
        err instanceof UserError &&
        err.status === 400 &&
        /local host/i.test(err.message),
    );
    await assert.rejects(
      manager.createSwitch(
        {
          name: 'Nat-Remote',
          switchType: 'Internal',
          hostNetwork: {
            ipAddress: '192.168.54.1',
            prefixLength: 24,
            nat: { enabled: true },
          },
        },
        admin,
        '127.0.0.1',
      ),
      (err) =>
        err instanceof UserError &&
        err.status === 400 &&
        /local host/i.test(err.message),
    );

    await assert.rejects(
      manager.updateSwitchHostNetwork(
        'Lab-Net',
        {
          ipAddress: '192.168.51.1',
          prefixLength: 24,
          dhcp: {
            enabled: true,
            rangeStart: '192.168.51.100',
            rangeEnd: '192.168.51.200',
          },
        },
        admin,
        '127.0.0.1',
      ),
      (err) => err instanceof UserError && err.status === 400,
    );
    await assert.rejects(
      manager.createSwitch(
        {
          name: 'Lab-2',
          switchType: 'Internal',
          hostNetwork: {
            ipAddress: '192.168.52.1',
            prefixLength: 24,
            dhcp: {
              enabled: true,
              rangeStart: '192.168.52.100',
              rangeEnd: '192.168.52.200',
            },
          },
        },
        admin,
        '127.0.0.1',
      ),
      (err) => err instanceof UserError && err.status === 400,
    );

    // Tanpa DHCP, konfigurasi IP host tetap dijalankan lewat ops.
    const result = await manager.updateSwitchHostNetwork(
      'Lab-Net',
      { ipAddress: '192.168.51.1', prefixLength: 24, dhcp: { enabled: false } },
      admin,
      '127.0.0.1',
    );
    assert.equal(result.switchName, 'Lab-Net');
    assert.equal(service.calls[0][0], 'configureHostNetwork');
    assert.equal(audit.entries.at(-1).action, 'switch.host-network');
  } finally {
    manager.stop();
  }
});

test('validateHostNetwork menormalisasi NAT dan memaksa gateway/DNS', () => {
  const full = validateHostNetwork({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    nat: { enabled: true, dnsUpstreams: ['1.1.1.1', '1.1.1.1', '8.8.8.8'] },
    dhcp: {
      enabled: true,
      rangeStart: '192.168.50.100',
      rangeEnd: '192.168.50.200',
      gateway: '192.168.50.254',
      dnsServers: ['9.9.9.9'],
    },
  });
  assert.deepEqual(full.nat, {
    enabled: true,
    dnsForwarder: true,
    dnsUpstreams: ['1.1.1.1', '8.8.8.8'],
  });
  assert.equal(full.dhcp.gateway, '192.168.50.1');
  assert.deepEqual(full.dhcp.dnsServers, ['192.168.50.1']);

  const noDns = validateHostNetwork({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    nat: { enabled: true, dnsForwarder: false },
    dhcp: {
      enabled: true,
      rangeStart: '192.168.50.100',
      rangeEnd: '192.168.50.200',
      gateway: '192.168.50.254',
      dnsServers: ['8.8.8.8'],
    },
  });
  assert.equal(noDns.nat.dnsForwarder, false);
  assert.equal(noDns.dhcp.gateway, '192.168.50.1');
  assert.deepEqual(noDns.dhcp.dnsServers, ['8.8.8.8']);

  const natOnly = validateHostNetwork({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    nat: { enabled: true },
    dhcp: { enabled: false },
  });
  assert.equal(natOnly.nat.enabled, true);
  assert.deepEqual(natOnly.dhcp, { enabled: false });

  const rejects = (input) =>
    assert.throws(() => validateHostNetwork(input), (err) => err instanceof UserError && err.status === 400);
  rejects({ ipAddress: '192.168.50.1', prefixLength: 24, nat: null });
  rejects({ ipAddress: '192.168.50.1', prefixLength: 24, nat: [] });
  rejects({ ipAddress: '192.168.50.1', prefixLength: 24, nat: { dnsForwarder: true } });
  rejects({ ipAddress: '192.168.50.1', prefixLength: 24, nat: { enabled: 'yes' } });
  rejects({ ipAddress: '192.168.50.1', prefixLength: 24, nat: { enabled: true, extra: 1 } });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    nat: { enabled: false, dnsForwarder: true },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    nat: { enabled: false, dnsUpstreams: ['1.1.1.1'] },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    nat: { enabled: true, dnsForwarder: 'yes' },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    nat: { enabled: true, dnsUpstreams: ['1.1.1.1', '8.8.8.8', '9.9.9.9', '4.2.2.1'] },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    nat: { enabled: true, dnsUpstreams: ['invalid'] },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    nat: { enabled: true, dnsUpstreams: ['192.168.50.1'] },
  });
  rejects({
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    nat: { enabled: true, dnsForwarder: false },
    dhcp: {
      enabled: true,
      rangeStart: '192.168.50.100',
      rangeEnd: '192.168.50.200',
      dnsServers: ['192.168.50.1'],
    },
  });
});

test('Manager mengaktifkan NAT + DNS forwarder, memperbarui, dan menghapus rule NAT saat switch dihapus', async () => {
  const { svc: switchNetwork, dnsForwarder, cleanup } = makeSwitchNetwork();
  const service = makeService([{ name: 'Vm-1', state: 'Off', generation: 2 }]);
  const audit = makeAudit();
  const manager = new Manager({
    service,
    audit,
    config: { pollIntervalMs: 60000 },
    switchNetwork,
  });
  await manager.poll();
  try {
    await manager.createSwitch(
      {
        name: 'Lab-Net',
        switchType: 'Internal',
        hostNetwork: {
          ipAddress: '192.168.50.1',
          prefixLength: 24,
          nat: { enabled: true, dnsForwarder: true, dnsUpstreams: ['1.1.1.1'] },
          dhcp: {
            enabled: true,
            rangeStart: '192.168.50.100',
            rangeEnd: '192.168.50.200',
            leaseSeconds: 3600,
          },
        },
      },
      admin,
      '127.0.0.1',
    );
    const ruleName = 'HVWM-' + '0'.repeat(12);
    const createdCall = service.calls.find((entry) => entry[0] === 'createSwitch');
    assert.notEqual(createdCall[1].hostNetwork.natRuleName, '');
    assert.equal(createdCall[1].hostNetwork.natEnabled, true);
    assert.equal(createdCall[1].hostNetwork.dnsForwarderEnabled, true);
    assert.match(createdCall[1].hostNetwork.natRuleName, /^HVWM-[0-9a-f]{12}$/);
    assert.notEqual(createdCall[1].hostNetwork.natRuleName, ruleName);
    assert.match(audit.entries.at(-1).detail, /nat=on; dnsForwarder=on; natRule=HVWM-/);

    const cfg = switchNetwork.getConfig('Lab-Net');
    assert.equal(cfg.nat.enabled, true);
    assert.equal(cfg.nat.ruleName, createdCall[1].hostNetwork.natRuleName);
    assert.deepEqual(cfg.nat.dnsUpstreams, ['1.1.1.1']);
    assert.equal(cfg.dhcp.gateway, '192.168.50.1');
    assert.deepEqual(cfg.dhcp.dnsServers, ['192.168.50.1']);

    const list = await manager.getSwitches();
    const lab = list.find((sw) => sw.name === 'Lab-Net');
    assert.equal(lab.nat.supported, true);
    assert.equal(lab.nat.status, 'running');
    assert.equal(lab.nat.running, true);
    assert.equal(lab.nat.network, '192.168.50.0/24');
    assert.equal(lab.nat.ruleName, cfg.nat.ruleName);
    assert.equal(lab.nat.dnsForwarder.running, true);
    assert.equal(lab.nat.dnsForwarder.listeningOn, '192.168.50.1');
    assert.deepEqual(lab.nat.dnsForwarder.upstreams, ['1.1.1.1']);

    // Update: IP baru, DNS forwarder dimatikan; ruleName tetap.
    await manager.updateSwitchHostNetwork(
      'Lab-Net',
      {
        ipAddress: '192.168.51.1',
        prefixLength: 24,
        nat: { enabled: true, dnsForwarder: false },
        dhcp: {
          enabled: true,
          rangeStart: '192.168.51.100',
          rangeEnd: '192.168.51.200',
          dnsServers: ['8.8.8.8'],
        },
      },
      admin,
      '127.0.0.1',
    );
    const updateCall = service.calls.find((entry) => entry[0] === 'configureHostNetwork');
    assert.equal(updateCall[2].natEnabled, true);
    assert.equal(updateCall[2].natRuleName, cfg.nat.ruleName);
    assert.equal(updateCall[2].dnsForwarderEnabled, false);
    assert.equal(switchNetwork.getConfig('Lab-Net').dhcp.gateway, '192.168.51.1');
    assert.deepEqual(switchNetwork.getConfig('Lab-Net').dhcp.dnsServers, ['8.8.8.8']);
    assert.equal(dnsForwarder.pools.has('lab-net'), false);

    const afterUpdate = await manager.getSwitches();
    const labUpdated = afterUpdate.find((sw) => sw.name === 'Lab-Net');
    assert.equal(labUpdated.nat.status, 'running');
    assert.equal(labUpdated.nat.network, '192.168.51.0/24');
    assert.equal(labUpdated.nat.dnsForwarder.enabled, false);

    // Delete: removeHostNat dipanggil sebelum switch dihapus.
    await manager.deleteSwitch('Lab-Net', admin, '127.0.0.1');
    const deleteCalls = service.calls
      .filter((entry) => entry[0] === 'removeHostNat' || entry[0] === 'deleteSwitch')
      .map((entry) => entry[0]);
    assert.deepEqual(deleteCalls, ['removeHostNat', 'deleteSwitch']);
    assert.equal(service.natRulesList.length, 0);
    assert.equal(switchNetwork.getConfig('Lab-Net'), null);
    assert.equal(switchNetwork.dhcp.hasPool('Lab-Net'), false);
  } finally {
    manager.stop();
    cleanup();
  }
});

test('Manager membatalkan delete bila pembersihan NetNat gagal dan mempertahankan konfigurasi', async () => {
  const { svc: switchNetwork, cleanup } = makeSwitchNetwork();
  const service = makeService([{ name: 'Vm-1', state: 'Off', generation: 2 }]);
  const audit = makeAudit();
  const manager = new Manager({
    service,
    audit,
    config: { pollIntervalMs: 60000 },
    switchNetwork,
  });
  await manager.poll();
  try {
    await manager.createSwitch(
      {
        name: 'Lab-Net',
        switchType: 'Internal',
        hostNetwork: {
          ipAddress: '192.168.50.1',
          prefixLength: 24,
          nat: { enabled: true, dnsForwarder: false },
          dhcp: {
            enabled: true,
            rangeStart: '192.168.50.100',
            rangeEnd: '192.168.50.200',
          },
        },
      },
      admin,
      '127.0.0.1',
    );
    const callsBefore = service.calls.length;
    service.removeHostNat = async () => {
      service.calls.push(['removeHostNat', 'failed']);
      throw new Error('NetNat cleanup failed');
    };
    await assert.rejects(
      manager.deleteSwitch('Lab-Net', admin, '127.0.0.1'),
      /NetNat cleanup failed/,
    );
    assert.equal(service.switchList.some((sw) => sw.name === 'Lab-Net'), true);
    assert.deepEqual(
      service.calls.slice(callsBefore).map((entry) => entry[0]),
      ['removeHostNat'],
    );
    assert.notEqual(switchNetwork.getConfig('Lab-Net'), null);
    assert.equal(switchNetwork.dhcp.hasPool('Lab-Net'), true);
    assert.equal(manager.switchBusy, false);
  } finally {
    manager.stop();
    cleanup();
  }
});

test('Manager membuat ulang switch dan membersihkan NetNat bila applyPool gagal saat membuat switch NAT', async () => {
  const service = makeService([{ name: 'Vm-1', state: 'Off', generation: 2 }]);
  const audit = makeAudit();
  const switchNetwork = {
    listConfigs: () => [],
    applyPool: async () => {
      throw new Error('pool failure');
    },
  };
  const manager = new Manager({
    service,
    audit,
    config: { pollIntervalMs: 60000 },
    switchNetwork,
  });
  await manager.poll();
  try {
    await assert.rejects(
      manager.createSwitch(
        {
          name: 'Lab-Net',
          switchType: 'Internal',
          hostNetwork: {
            ipAddress: '192.168.50.1',
            prefixLength: 24,
            nat: { enabled: true, dnsForwarder: false },
            dhcp: {
              enabled: true,
              rangeStart: '192.168.50.100',
              rangeEnd: '192.168.50.200',
            },
          },
        },
        admin,
        '127.0.0.1',
      ),
      /pool failure/,
    );
    assert.deepEqual(
      service.calls.map((entry) => entry[0]),
      ['createSwitch', 'deleteSwitch', 'removeHostNat'],
    );
    assert.equal(service.natRulesList.length, 0);
    assert.equal(service.switchList.length, 0);
  } finally {
    manager.stop();
  }
});
