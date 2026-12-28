import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  SwitchNetworkService,
  isReservedSwitch,
  natRuleNameFor,
  unsupportedDhcp,
  unsupportedNat,
} from '../src/switch-network.js';

function tempFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-switch-network-'));
  return {
    dir,
    file: path.join(dir, 'switch-network.json'),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

class FakeSocket {
  constructor() {
    this.bound = null;
    this.closed = false;
    this.broadcast = false;
  }
  on() {
    return this;
  }
  bind(options, callback) {
    this.bound = options;
    setImmediate(() => callback?.());
  }
  setBroadcast(value) {
    this.broadcast = Boolean(value);
  }
  send(buf, offset, length, port, address, callback) {
    setImmediate(() => callback?.(null));
  }
  close() {
    this.closed = true;
  }
}

function makeSocketFactory() {
  const sockets = [];
  return {
    sockets,
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
  };
}

function makeSwitch(overrides = {}) {
  const base = {
    name: 'Lab-Net',
    switchType: 'Internal',
    netAdapter: '',
    allowManagementOS: null,
    notes: '',
    hostAdapter: {
      name: 'vEthernet (Lab-Net)',
      interfaceIndex: 12,
      status: 'Up',
      macAddress: '00-15-5D-00-00-12',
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
  return { ...base, ...overrides };
}

const enabledDhcp = {
  enabled: true,
  rangeStart: '192.168.50.100',
  rangeEnd: '192.168.50.200',
  gateway: null,
  dnsServers: ['1.1.1.1'],
  leaseSeconds: 3600,
};

test('isReservedSwitch dan unsupportedDhcp', () => {
  assert.equal(isReservedSwitch('Default Switch'), true);
  assert.equal(isReservedSwitch(' default switch '), true);
  assert.equal(isReservedSwitch('WSL (Hyper-V firewall)'), true);
  assert.equal(isReservedSwitch('Lab-Net'), false);
  assert.equal(isReservedSwitch(''), false);
  const info = unsupportedDhcp();
  assert.equal(info.supported, false);
  assert.equal(info.dhcpAvailable, false);
  assert.equal(info.status, 'unsupported');
  assert.equal(info.config, null);
  assert.deepEqual(info.leases, []);
});

test('applyPool menyimpan konfigurasi secara atomik dan bisa dimuat ulang', async () => {
  const { file, cleanup } = tempFile();
  try {
    const { createSocket } = makeSocketFactory();
    const svc = new SwitchNetworkService({
      filePath: file,
      localService: { adapterMap: async () => [] },
      logger: { error() {} },
      createSocket,
    });
    svc.load();
    assert.deepEqual(svc.data, { version: 2, switches: {}, leases: {} });
    assert.equal(svc.getConfig('Lab-Net'), null);

    await svc.applyPool('Lab-Net', {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      dhcp: enabledDhcp,
    });

    assert.equal(fs.existsSync(file), true);
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(raw.version, 2);
    assert.deepEqual(raw.switches['Lab-Net'], {
      switchName: 'Lab-Net',
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      nat: { enabled: false, dnsForwarder: false, dnsUpstreams: [], ruleName: null },
      dhcp: {
        enabled: true,
        rangeStart: '192.168.50.100',
        rangeEnd: '192.168.50.200',
        gateway: null,
        dnsServers: ['1.1.1.1'],
        leaseSeconds: 3600,
      },
    });
    assert.deepEqual(
      fs.readdirSync(path.dirname(file)).filter((name) => name.endsWith('.tmp')),
      [],
    );

    const reloaded = new SwitchNetworkService({
      filePath: file,
      logger: { error() {} },
      createSocket,
    });
    reloaded.load();
    assert.equal(reloaded.getConfig('lab-net').ipAddress, '192.168.50.1');
    assert.equal(reloaded.listConfigs().length, 1);
  } finally {
    cleanup();
  }
});

test('start/stop menjalankan DHCP untuk konfigurasi tersimpan', async () => {
  const { file, cleanup } = tempFile();
  try {
    const factory = makeSocketFactory();
    const svc = new SwitchNetworkService({
      filePath: file,
      localService: { adapterMap: async () => [] },
      logger: { error() {} },
      createSocket: factory.createSocket,
    });
    await svc.applyPool('Lab-Net', {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      dhcp: enabledDhcp,
    });
    await svc.start();
    assert.equal(svc.started, true);
    assert.equal(svc.dhcp.isRunning(), true);
    assert.equal(factory.sockets.length, 1);
    assert.equal(factory.sockets[0].bound.port, 67);

    // start kedua kali tidak membuka socket baru.
    await svc.start();
    assert.equal(factory.sockets.length, 1);

    svc.stop();
    assert.equal(svc.started, false);
    assert.equal(svc.dhcp.isRunning(), false);
    assert.equal(factory.sockets[0].closed, true);
  } finally {
    cleanup();
  }
});

test('describeSwitch melaporkan status untuk semua kondisi switch', async () => {
  const { file, cleanup } = tempFile();
  try {
    let now = Date.now();
    const svc = new SwitchNetworkService({
      filePath: file,
      logger: { error() {} },
      createSocket: makeSocketFactory().createSocket,
      processId: 4242,
      now: () => now,
    });
    svc.load();

    const external = makeSwitch({ name: 'Ext', switchType: 'External', hostAdapter: null });
    const extInfo = svc.describeSwitch(external);
    assert.equal(extInfo.supported, false);
    assert.equal(extInfo.status, 'unsupported');
    assert.match(extInfo.reason, /only available for Internal/i);

    const reserved = svc.describeSwitch(makeSwitch({ name: 'Default Switch' }));
    assert.equal(reserved.supported, false);
    assert.equal(reserved.reserved, true);
    assert.equal(reserved.status, 'reserved');

    const noAdapter = svc.describeSwitch(makeSwitch({ name: 'No-Adapter', hostAdapter: null }));
    assert.equal(noAdapter.supported, false);
    assert.equal(noAdapter.status, 'unsupported');
    assert.match(noAdapter.reason, /not found/i);

    const lab = makeSwitch();
    assert.equal(svc.describeSwitch(lab).status, 'not-configured');

    await svc.applyPool('Lab-Net', {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      dhcp: { enabled: false },
    });
    const disabled = svc.describeSwitch(lab);
    assert.equal(disabled.status, 'disabled');
    assert.equal(disabled.config.enabled, false);
    assert.equal(disabled.running, false);

    await svc.applyPool('Lab-Net', {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      dhcp: enabledDhcp,
    });
    assert.equal(svc.describeSwitch(lab).status, 'stopped');

    await svc.start();
    now += 1000;
    const running = svc.describeSwitch(lab);
    assert.equal(running.status, 'running');
    assert.equal(running.running, true);
    assert.equal(running.config.rangeStart, '192.168.50.100');
    assert.equal(running.config.leaseSeconds, 3600);
    assert.deepEqual(running.leases, []);

    // Listener milik proses ini sendiri tidak dianggap DHCP eksternal.
    const ownListener = makeSwitch({
      hostAdapter: {
        ...makeSwitch().hostAdapter,
        udp67Listeners: [{ address: '192.168.50.1', pid: 4242 }],
      },
    });
    assert.equal(svc.describeSwitch(ownListener).status, 'running');

    // Listener proses lain di IP yang sama memblokir pool.
    const foreignListener = makeSwitch({
      hostAdapter: {
        ...makeSwitch().hostAdapter,
        udp67Listeners: [{ address: '192.168.50.1', pid: 99 }],
      },
    });
    const blocked = svc.describeSwitch(foreignListener);
    assert.equal(blocked.status, 'external');
    assert.equal(blocked.dhcpAvailable, false);
    assert.match(blocked.reason, /Another DHCP server/i);

    // Listener di IP lain (mis. ICS di Default Switch) tidak memblokir.
    const otherListener = makeSwitch({
      hostAdapter: {
        ...makeSwitch().hostAdapter,
        udp67Listeners: [{ address: '172.26.32.1', pid: 99 }],
      },
    });
    assert.equal(svc.describeSwitch(otherListener).status, 'running');

    // Listener global 0.0.0.0 memblokir pool.
    const wildcardListener = makeSwitch({
      hostAdapter: {
        ...makeSwitch().hostAdapter,
        udp67Listeners: [{ address: '0.0.0.0', pid: 99 }],
      },
    });
    assert.equal(svc.describeSwitch(wildcardListener).status, 'external');

    svc.stop();
  } finally {
    cleanup();
  }
});

test('sync men-suspend pool saat switch hilang, berubah tipe, IP tidak cocok, atau ada DHCP eksternal', async () => {
  const { file, cleanup } = tempFile();
  try {
    const svc = new SwitchNetworkService({
      filePath: file,
      logger: { error() {} },
      createSocket: makeSocketFactory().createSocket,
    });
    svc.load();
    await svc.applyPool('Lab-Net', {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      dhcp: enabledDhcp,
    });
    await svc.start();
    const lab = makeSwitch();

    await svc.sync([makeSwitch({ name: 'Other' })]);
    let info = svc.describeSwitch(lab);
    assert.equal(info.status, 'error');
    assert.match(info.error, /not found/i);

    await svc.sync([makeSwitch({ switchType: 'External' })]);
    info = svc.describeSwitch(lab);
    assert.equal(info.status, 'error');
    assert.match(info.error, /Only Internal/i);

    await svc.sync([
      makeSwitch({
        hostAdapter: { ...lab.hostAdapter, ipAddress: '192.168.51.1', addresses: [] },
      }),
    ]);
    info = svc.describeSwitch(lab);
    assert.equal(info.status, 'error');
    assert.match(info.error, /does not match/i);

    await svc.sync([
      makeSwitch({
        hostAdapter: {
          ...lab.hostAdapter,
          udp67Listeners: [{ address: '0.0.0.0', pid: 99 }],
        },
      }),
    ]);
    info = svc.describeSwitch(lab);
    assert.equal(info.status, 'error');
    assert.match(info.error, /Another DHCP server/i);

    await svc.sync([lab]);
    info = svc.describeSwitch(lab);
    assert.equal(info.status, 'running');
    assert.equal(info.error, null);
    svc.stop();
  } finally {
    cleanup();
  }
});

test('renameSwitch dan removeSwitch memindahkan/menghapus konfigurasi serta lease', async () => {
  const { file, cleanup } = tempFile();
  try {
    const svc = new SwitchNetworkService({
      filePath: file,
      logger: { error() {} },
      createSocket: makeSocketFactory().createSocket,
    });
    svc.load();
    await svc.applyPool('Lab-Net', {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      dhcp: enabledDhcp,
    });
    await svc.start();

    svc.renameSwitch('Lab-Net', 'Renamed');
    assert.equal(svc.getConfig('Lab-Net'), null);
    assert.equal(svc.getConfig('Renamed').switchName, 'Renamed');
    assert.equal(svc.dhcp.hasPool('Renamed'), true);
    assert.equal(svc.dhcp.hasPool('Lab-Net'), false);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.switches['Renamed'].switchName, 'Renamed');
    assert.equal(saved.switches['Lab-Net'], undefined);

    svc.removeSwitch('Renamed');
    assert.equal(svc.getConfig('Renamed'), null);
    assert.equal(svc.dhcp.hasPool('Renamed'), false);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).switches, {});
    svc.stop();
  } finally {
    cleanup();
  }
});

test('getSuggestion memilih subnet yang belum terpakai', async () => {
  const { file, cleanup } = tempFile();
  try {
    const svc = new SwitchNetworkService({
      filePath: file,
      logger: { error() {} },
      createSocket: makeSocketFactory().createSocket,
    });
    svc.load();
    const first = svc.getSuggestion([]);
    assert.deepEqual(first, {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      rangeStart: '192.168.50.100',
      rangeEnd: '192.168.50.200',
      gateway: null,
      dnsServers: [],
      leaseSeconds: 86400,
      nat: { enabled: false, dnsForwarder: true, dnsUpstreams: [] },
    });

    const used50 = [
      makeSwitch({
        hostAdapter: {
          ...makeSwitch().hostAdapter,
          ipAddress: '192.168.50.1',
          addresses: [{ address: '192.168.50.1', prefixLength: 24, origin: 'Manual' }],
        },
      }),
    ];
    const second = svc.getSuggestion(used50);
    assert.equal(second.ipAddress, '192.168.51.1');

    const many = [];
    for (let third = 50; third <= 250; third++) {
      many.push(
        makeSwitch({
          name: `Net-${third}`,
          hostAdapter: {
            ...makeSwitch().hostAdapter,
            ipAddress: `192.168.${third}.1`,
            addresses: [{ address: `192.168.${third}.1`, prefixLength: 24, origin: 'Manual' }],
          },
        }),
      );
    }
    assert.equal(svc.getSuggestion(many).ipAddress, '192.168.10.1');
  } finally {
    cleanup();
  }
});

test('resolveSwitchForMac memakai adapterMap dengan cache dan memperbarui saat MAC tidak dikenal', async () => {
  const { file, cleanup } = tempFile();
  try {
    let calls = 0;
    let entries = [{ macAddress: '00-15-5D-AA-BB-01', switchName: 'Lab-Net', vmName: 'VM-A' }];
    const svc = new SwitchNetworkService({
      filePath: file,
      logger: { error() {} },
      createSocket: makeSocketFactory().createSocket,
      localService: {
        adapterMap: async () => {
          calls += 1;
          return entries;
        },
      },
    });
    svc.load();
    assert.equal(await svc.resolveSwitchForMac('00:15:5d:aa:bb:01'), 'Lab-Net');
    assert.equal(calls, 1);
    assert.equal(await svc.resolveSwitchForMac('00155DAABB01'), 'Lab-Net');
    assert.equal(calls, 1);

    // MAC baru memaksa refresh.
    entries = [
      ...entries,
      { macAddress: '00-15-5D-AA-BB-02', switchName: 'Second-Net', vmName: 'VM-B' },
    ];
    assert.equal(await svc.resolveSwitchForMac('00:15:5d:aa:bb:02'), 'Second-Net');
    assert.equal(calls, 2);

    // MAC tak dikenal: refresh paksa setiap kali.
    assert.equal(await svc.resolveSwitchForMac('00:15:5d:aa:bb:ff'), null);
    assert.equal(calls, 3);
    assert.equal(await svc.resolveSwitchForMac('00:15:5d:aa:bb:ff'), null);
    assert.equal(calls, 4);
    // MAC tidak valid tidak memanggil adapterMap.
    assert.equal(await svc.resolveSwitchForMac('not-a-mac'), null);
    assert.equal(calls, 4);
  } finally {
    cleanup();
  }
});

test('lease tersimpan dimuat ulang dan dilengkapi nama VM dari adapterMap', async () => {
  const { file, cleanup } = tempFile();
  try {
    const expiresAt = Date.now() + 60 * 60 * 1000;
    fs.writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        switches: {
          'Lab-Net': {
            switchName: 'Lab-Net',
            ipAddress: '192.168.50.1',
            prefixLength: 24,
            dhcp: {
              enabled: true,
              rangeStart: '192.168.50.100',
              rangeEnd: '192.168.50.200',
              gateway: null,
              dnsServers: [],
              leaseSeconds: 3600,
            },
          },
        },
        leases: {
          'Lab-Net': {
            '00:15:5D:AA:BB:01': {
              ipAddress: '192.168.50.100',
              hostname: 'vm-a',
              expiresAt,
            },
          },
        },
      }),
    );
    const svc = new SwitchNetworkService({
      filePath: file,
      logger: { error() {} },
      createSocket: makeSocketFactory().createSocket,
      localService: {
        adapterMap: async () => [
          { macAddress: '00-15-5D-AA-BB-01', switchName: 'Lab-Net', vmName: 'VM-A' },
        ],
      },
    });
    await svc.start();
    await svc.resolveSwitchForMac('00:15:5d:aa:bb:01');
    const info = svc.describeSwitch(makeSwitch());
    assert.equal(info.status, 'running');
    assert.equal(info.leases.length, 1);
    assert.equal(info.leases[0].ipAddress, '192.168.50.100');
    assert.equal(info.leases[0].macAddress, '00155DAABB01');
    assert.equal(info.leases[0].hostname, 'vm-a');
    assert.equal(info.leases[0].vmName, 'VM-A');
    svc.stop();
  } finally {
    cleanup();
  }
});

test('migrasi file version 1 menambahkan default NAT dan validasi field NAT saat load', () => {
  const { file, cleanup } = tempFile();
  try {
    fs.writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        switches: {
          'Lab-Net': {
            switchName: 'Lab-Net',
            ipAddress: '192.168.50.1',
            prefixLength: 24,
            dhcp: { enabled: false },
          },
          'Old-Nat': {
            switchName: 'Old-Nat',
            ipAddress: '192.168.60.1',
            prefixLength: 24,
            nat: {
              enabled: true,
              dnsForwarder: true,
              dnsUpstreams: ['8.8.8.8', '192.168.60.1', '8.8.8.8', '1.1.1.1', '9.9.9.9'],
              ruleName: 'bad-rule',
            },
            dhcp: { enabled: false },
          },
          'No-Nat': {
            switchName: 'No-Nat',
            ipAddress: '192.168.70.1',
            prefixLength: 24,
            nat: { enabled: false, dnsForwarder: true, dnsUpstreams: ['1.1.1.1'] },
            dhcp: { enabled: false },
          },
        },
        leases: {},
      }),
    );
    const svc = new SwitchNetworkService({
      filePath: file,
      logger: { error() {} },
      createSocket: makeSocketFactory().createSocket,
      dnsCreateSocket: makeSocketFactory().createSocket,
    });
    svc.load();
    assert.equal(svc.data.version, 2);
    assert.deepEqual(svc.getConfig('Lab-Net').nat, {
      enabled: false,
      dnsForwarder: false,
      dnsUpstreams: [],
      ruleName: null,
    });
    assert.deepEqual(svc.getConfig('Old-Nat').nat, {
      enabled: true,
      dnsForwarder: true,
      dnsUpstreams: ['8.8.8.8', '1.1.1.1', '9.9.9.9'],
      ruleName: natRuleNameFor('Old-Nat'),
    });
    assert.equal(svc.getConfig('No-Nat').nat.enabled, false);
    assert.deepEqual(svc.getConfig('No-Nat').nat.dnsUpstreams, []);

    const info = unsupportedNat();
    assert.equal(info.supported, false);
    assert.equal(info.status, 'unsupported');
    assert.equal(info.dnsForwarder.enabled, false);
  } finally {
    cleanup();
  }
});

test('applyPool menyimpan NAT, memaksa gateway/DNS, dan status describeSwitch mengikuti rule NetNat', async () => {
  const { file, cleanup } = tempFile();
  try {
    fs.writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        switches: {
          'Lab-Net': {
            switchName: 'Lab-Net',
            ipAddress: '192.168.50.1',
            prefixLength: 24,
            dhcp: { enabled: true, rangeStart: '192.168.50.100', rangeEnd: '192.168.50.200' },
          },
        },
        leases: {},
      }),
    );
    const dhcpFactory = makeSocketFactory();
    const dnsFactory = makeSocketFactory();
    const svc = new SwitchNetworkService({
      filePath: file,
      logger: { error() {} },
      createSocket: dhcpFactory.createSocket,
      dnsCreateSocket: dnsFactory.createSocket,
      getSystemServers: () => ['9.9.9.9'],
    });
    await svc.start();
    await svc.applyPool('Lab-Net', {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      nat: {
        enabled: true,
        dnsForwarder: true,
        dnsUpstreams: ['1.1.1.1', '192.168.50.1', '1.1.1.1'],
      },
      dhcp: {
        ...enabledDhcp,
        gateway: '192.168.50.254',
        dnsServers: ['8.8.8.8'],
      },
    });

    const ruleName = natRuleNameFor('Lab-Net');
    const cfg = svc.getConfig('Lab-Net');
    assert.deepEqual(cfg.nat, {
      enabled: true,
      dnsForwarder: true,
      dnsUpstreams: ['1.1.1.1'],
      ruleName,
    });
    assert.equal(cfg.dhcp.gateway, '192.168.50.1');
    assert.deepEqual(cfg.dhcp.dnsServers, ['192.168.50.1']);
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(raw.version, 2);
    assert.equal(raw.switches['Lab-Net'].nat.ruleName, ruleName);

    const activeRule = [{ name: ruleName, active: true, prefix: '192.168.50.0/24' }];
    const running = svc.describeSwitch(makeSwitch(), activeRule);
    assert.equal(running.nat.status, 'running');
    assert.equal(running.nat.running, true);
    assert.equal(running.nat.network, '192.168.50.0/24');
    assert.equal(running.nat.ruleName, ruleName);
    assert.equal(running.nat.dnsForwarder.enabled, true);
    assert.equal(running.nat.dnsForwarder.running, true);
    assert.equal(running.nat.dnsForwarder.listeningOn, '192.168.50.1');
    assert.deepEqual(running.nat.dnsForwarder.upstreams, ['1.1.1.1']);

    const missing = svc.describeSwitch(makeSwitch(), []);
    assert.equal(missing.nat.status, 'error');
    assert.match(missing.nat.error, /Host NAT rule is not active/i);

    const inactive = svc.describeSwitch(makeSwitch(), [
      { name: ruleName, active: false, prefix: '192.168.50.0/24' },
    ]);
    assert.equal(inactive.nat.status, 'error');
    assert.match(inactive.nat.error, /not active/i);

    const wrongPrefix = svc.describeSwitch(makeSwitch(), [
      { name: ruleName, active: true, prefix: '192.168.51.0/24' },
    ]);
    assert.equal(wrongPrefix.nat.status, 'error');
    assert.match(wrongPrefix.nat.error, /expected 192\.168\.50\.0\/24/);

    const external = svc.describeSwitch(makeSwitch({ switchType: 'External' }), activeRule);
    assert.equal(external.nat.supported, false);
    assert.equal(external.nat.status, 'unsupported');
    const reserved = svc.describeSwitch(makeSwitch({ name: 'Default Switch' }), activeRule);
    assert.equal(reserved.nat.supported, false);
    assert.equal(reserved.nat.status, 'unsupported');

    // DNS forwarder nonaktif: gateway tetap dipaksa, DNS eksternal dipertahankan, listener DNS ditutup.
    await svc.applyPool('Lab-Net', {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      nat: { enabled: true, dnsForwarder: false },
      dhcp: { ...enabledDhcp, gateway: null, dnsServers: ['8.8.8.8'] },
    });
    const updated = svc.getConfig('Lab-Net');
    assert.equal(updated.dhcp.gateway, '192.168.50.1');
    assert.deepEqual(updated.dhcp.dnsServers, ['8.8.8.8']);
    assert.equal(svc.getConfig('Lab-Net').nat.ruleName, ruleName);
    assert.equal(svc.dns.getStatus('Lab-Net').enabled, false);
    assert.equal(
      svc.describeSwitch(makeSwitch(), activeRule).nat.dnsForwarder.enabled,
      false,
    );
    const dnsClosed = dnsFactory.sockets.filter((s) => s.bound).every((s) => s.closed);
    assert.equal(dnsClosed, true);

    // Rename mempertahankan ruleName dan memindahkan DNS forwarder.
    await svc.applyPool('Lab-Net', {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      nat: { enabled: true, dnsForwarder: true },
      dhcp: enabledDhcp,
    });
    svc.renameSwitch('Lab-Net', 'Renamed-Net');
    assert.equal(svc.getConfig('Lab-Net'), null);
    assert.equal(svc.getConfig('Renamed-Net').nat.ruleName, ruleName);
    assert.equal(svc.dns.getStatus('Renamed-Net').enabled, true);
    assert.equal(svc.dns.getStatus('Lab-Net').enabled, false);
    assert.equal(svc.dhcp.hasPool('Renamed-Net'), true);
    assert.equal(svc.dhcp.hasPool('Lab-Net'), false);

    // removeSwitch menutup DHCP dan DNS forwarder.
    svc.removeSwitch('Renamed-Net');
    assert.equal(svc.getConfig('Renamed-Net'), null);
    assert.equal(svc.dns.getStatus('Renamed-Net').enabled, false);
    assert.equal(svc.dhcp.hasPool('Renamed-Net'), false);

    svc.stop();
    assert.equal(
      dnsFactory.sockets.filter((s) => s.bound).every((s) => s.closed),
      true,
    );
  } finally {
    cleanup();
  }
});

test('start memuat NAT dan DNS forwarder dari file lalu stop menutup listener', async () => {
  const { file, cleanup } = tempFile();
  try {
    const ruleName = natRuleNameFor('Lab-Net');
    fs.writeFileSync(
      file,
      JSON.stringify({
        version: 2,
        switches: {
          'Lab-Net': {
            switchName: 'Lab-Net',
            ipAddress: '192.168.50.1',
            prefixLength: 24,
            nat: {
              enabled: true,
              dnsForwarder: true,
              dnsUpstreams: ['1.1.1.1'],
              ruleName,
            },
            dhcp: {
              ...enabledDhcp,
              gateway: '192.168.50.1',
              dnsServers: ['192.168.50.1'],
            },
          },
        },
        leases: {},
      }),
    );
    const dhcpFactory = makeSocketFactory();
    const dnsFactory = makeSocketFactory();
    const svc = new SwitchNetworkService({
      filePath: file,
      logger: { error() {} },
      createSocket: dhcpFactory.createSocket,
      dnsCreateSocket: dnsFactory.createSocket,
    });
    await svc.start();
    assert.equal(svc.dhcp.isRunning(), true);
    const status = svc.dns.getStatus('Lab-Net');
    assert.equal(status.enabled, true);
    assert.equal(status.running, true);
    assert.equal(status.listeningOn, '192.168.50.1');
    assert.deepEqual(status.upstreams, ['1.1.1.1']);
    assert.equal(dnsFactory.sockets.some((s) => s.bound?.address === '192.168.50.1' && s.bound?.port === 53), true);

    svc.stop();
    assert.equal(svc.dns.getStatus('Lab-Net').running, false);
    assert.equal(
      dnsFactory.sockets.filter((s) => s.bound).every((s) => s.closed),
      true,
    );
  } finally {
    cleanup();
  }
});

test('file konfigurasi rusak tidak menggagalkan load dan kembali ke konfigurasi kosong', () => {
  const { file, cleanup } = tempFile();
  try {
    fs.writeFileSync(file, '{ rusak');
    const logs = [];
    const svc = new SwitchNetworkService({
      filePath: file,
      logger: { error: (message) => logs.push(message) },
      createSocket: makeSocketFactory().createSocket,
    });
    svc.load();
    assert.deepEqual(svc.data, { version: 2, switches: {}, leases: {} });
    assert.equal(logs.length, 1);
    assert.match(logs[0], /Failed to read/i);
  } finally {
    cleanup();
  }
});
