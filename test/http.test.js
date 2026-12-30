import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequestHandler, LOGIN_RATE_LIMITS, SSE_RETRY_MS } from '../src/app.js';
import { UserStore, SessionStore } from '../src/auth.js';
import { AuditLog } from '../src/audit.js';
import { Manager } from '../src/manager.js';
import { SwitchNetworkService, natRuleNameFor } from '../src/switch-network.js';
import { VERSION } from '../src/config.js';
import { makeTempDir, removeTempDir, makeTestConfig, delay } from './helpers.js';

const CSRF = { 'x-requested-with': 'hyperv-web' };

const GB = 1024 ** 3;
const MB = 1024 ** 2;

function serviceError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function storageSettings(rootPath) {
  const root = String(rootPath || '').replace(/[\\/]+$/, '');
  return {
    rootPath: root,
    virtualMachinePath: `${root}\\VMs`,
    virtualHardDiskPath: `${root}\\Virtual Hard Disks`,
    imagePath: `${root}\\Images`,
    isManagedRoot: Boolean(root),
    volume: { name: 'D:', label: 'VMs', total: 500 * GB, free: 320 * GB, used: 180 * GB },
  };
}

function testHostAdapter(overrides = {}) {
  return {
    name: 'vEthernet (Test)',
    interfaceIndex: 5,
    status: 'Up',
    macAddress: '00-15-5D-00-00-05',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    isApipa: false,
    addresses: [{ address: '192.168.50.1', prefixLength: 24, origin: 'Manual' }],
    gateway: '',
    dnsServers: [],
    dhcpEnabled: false,
    udp67Listeners: [],
    ...overrides,
  };
}

function makeFakeDnsForwarder() {
  const pools = new Map();
  return {
    pools,
    async setForwarder(name, options) {
      pools.set(name.toLowerCase(), { ...options, switchName: name });
    },
    removeForwarder(name) {
      pools.delete(name.toLowerCase());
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

class TestVmService {
  constructor() {
    this.seed = 1;
    this.vms = new Map();
    this.switchCalls = [];
    this.natRulesList = [];
    this.switchList = [
      {
        name: 'Default Switch',
        switchType: 'Internal',
        netAdapter: '',
        allowManagementOS: true,
        notes: '',
        hostAdapter: testHostAdapter({
          name: 'vEthernet (Default Switch)',
          ipAddress: '172.26.32.1',
          prefixLength: 20,
          addresses: [{ address: '172.26.32.1', prefixLength: 20, origin: 'Manual' }],
          udp67Listeners: [{ address: '172.26.32.1', pid: 99 }],
        }),
      },
      {
        name: 'Switch-B',
        switchType: 'Private',
        netAdapter: '',
        allowManagementOS: false,
        notes: '',
        hostAdapter: null,
      },
      {
        name: 'Lab-Net',
        switchType: 'Internal',
        netAdapter: '',
        allowManagementOS: true,
        notes: '',
        hostAdapter: testHostAdapter({
          name: 'vEthernet (Lab-Net)',
          interfaceIndex: 6,
          macAddress: '00-15-5D-00-00-06',
          ipAddress: '169.254.10.20',
          prefixLength: 16,
          isApipa: true,
          addresses: [{ address: '169.254.10.20', prefixLength: 16, origin: 'WellKnown' }],
          dhcpEnabled: true,
        }),
      },
    ];
    this.storageSettings = storageSettings('D:\\Hyper-V');
    this._add({
      name: 'Web-Frontend-01',
      generation: 2,
      state: 'Off',
      cpuCount: 2,
      memoryStartupMB: 2048,
      dynamic: false,
      minMB: 512,
      maxMB: 2048,
      switchName: 'Default Switch',
      mac: '00155DAA0001',
      ips: ['192.168.10.21'],
      notes: 'Nginx reverse proxy',
      diskGB: 40,
      secureBoot: true,
      secureBootTemplate: 'MicrosoftWindows',
      bootOrder: ['HardDrive', 'DvdDrive'],
    });
    this._add({
      name: 'App-Backend-02',
      generation: 2,
      state: 'Running',
      cpuCount: 2,
      memoryStartupMB: 4096,
      dynamic: true,
      minMB: 1024,
      maxMB: 8192,
      switchName: 'Default Switch',
      mac: '00155DAA0002',
      ips: ['192.168.10.22'],
      notes: 'Node.js API',
      diskGB: 60,
      secureBoot: true,
      secureBootTemplate: 'MicrosoftWindows',
      bootOrder: ['HardDrive', 'DvdDrive'],
    });
    this._add({
      name: 'Legacy-ERP',
      generation: 1,
      state: 'Off',
      cpuCount: 1,
      memoryStartupMB: 1024,
      dynamic: false,
      minMB: 1024,
      maxMB: 1024,
      switchName: 'Default Switch',
      mac: '00155DAA0003',
      ips: ['192.168.10.23'],
      notes: 'ERP lama',
      diskGB: 100,
      secureBoot: false,
      secureBootTemplate: '',
      bootOrder: [],
    });
  }

  _add(vm) {
    const base = {
      id: `test-${vm.name}`,
      version: '9.0',
      notes: '',
      isoPath: null,
      automaticCheckpointsEnabled: true,
      checkpointType: 'Production',
      automaticStartAction: 'StartIfRunning',
      automaticStopAction: 'Save',
      secureBoot: true,
      secureBootTemplate: 'MicrosoftWindows',
      bootOrder: ['HardDrive', 'DvdDrive'],
      checkpoints: [],
      ...vm,
    };
    this.vms.set(base.name.toLowerCase(), base);
  }

  _find(name) {
    const vm = this.vms.get(String(name || '').toLowerCase());
    if (!vm) throw serviceError('NOT_FOUND', `VM '${name}' not found.`);
    return vm;
  }

  _view(vm) {
    const running = vm.state === 'Running';
    const assigned = running ? (vm.dynamic ? vm.minMB : vm.memoryStartupMB) * MB : 0;
    return {
      id: vm.id,
      name: vm.name,
      state: vm.state,
      status: running ? 'Operating normally' : 'Stopped',
      cpuUsage: running ? 12 : 0,
      memoryAssigned: assigned,
      memoryDemand: running ? Math.round(assigned * 0.6) : 0,
      memoryStartup: vm.memoryStartupMB * MB,
      memoryMinimum: vm.minMB * MB,
      memoryMaximum: vm.maxMB * MB,
      dynamicMemoryEnabled: Boolean(vm.dynamic),
      processorCount: vm.cpuCount,
      uptimeMs: running ? 3600000 : 0,
      generation: vm.generation,
      version: vm.version,
      notes: vm.notes || '',
      adapters: (vm.adapters || [
        { name: 'Ethernet', switchName: vm.switchName || '', macAddress: vm.mac },
      ]).map((adapter, index) => ({
        name: adapter.name,
        switchName: adapter.switchName || '',
        macAddress: adapter.macAddress || (index === 0 ? vm.mac : ''),
        status: running ? 'Ok' : 'Disconnected',
        isConnected: running,
        ipAddresses: running && index === 0 ? [...(vm.ips || [])] : [],
      })),
    };
  }

  async snapshot() {
    this.seed += 1;
    const vms = [...this.vms.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((vm) => this._view(vm));
    const total = 16 * GB;
    return {
      host: {
        computerName: 'TEST-HOST',
        osCaption: 'Windows Server Test',
        osVersion: '10.0.20348',
        logicalProcessors: 8,
        cpuLoad: 10 + (this.seed % 5),
        memoryTotal: total,
        memoryFree: 8 * GB,
        lastBootUpTime: new Date().toISOString(),
        vmmsStatus: 'Running',
        storage: [{ name: 'C:', label: 'System', total: 200 * GB, free: 120 * GB }],
      },
      vms,
    };
  }

  async details(name) {
    const vm = this._find(name);
    const view = this._view(vm);
    const gen2 = vm.generation === 2;
    return {
      ...view,
      automaticCheckpointsEnabled: vm.automaticCheckpointsEnabled,
      checkpointType: vm.checkpointType,
      automaticStartAction: vm.automaticStartAction,
      automaticStopAction: vm.automaticStopAction,
      secureBoot: gen2 ? Boolean(vm.secureBoot) : false,
      secureBootTemplate: gen2 ? String(vm.secureBootTemplate || '') : '',
      bootOrder: gen2 ? [...(vm.bootOrder || [])] : [],
      disks: [
        {
          controllerType: gen2 ? 'SCSI' : 'IDE',
          controllerNumber: 0,
          controllerLocation: 0,
          path: `C:\\VMs\\${vm.name}\\${vm.name}.vhdx`,
          exists: true,
          size: vm.diskGB * GB,
          fileSize: Math.round(vm.diskGB * GB * 0.4),
          vhdType: 'Dynamic',
        },
      ],
      dvdDrives: [{ controllerNumber: 1, controllerLocation: 0, path: vm.isoPath || null }],
      checkpoints: [],
    };
  }

  async switches() {
    return this.switchList.map((item) => ({
      ...item,
      hostAdapter: item.hostAdapter
        ? {
            ...item.hostAdapter,
            addresses: item.hostAdapter.addresses.map((entry) => ({ ...entry })),
            udp67Listeners: item.hostAdapter.udp67Listeners.map((entry) => ({ ...entry })),
          }
        : null,
    }));
  }

  _upsertNatRule(name, ipAddress, prefixLength) {
    const octets = String(ipAddress).split('.').map(Number);
    const value =
      ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
    const mask = prefixLength === 0 ? 0 : (0xffffffff << (32 - prefixLength)) >>> 0;
    const net = (value & mask) >>> 0;
    const prefix = `${(net >>> 24) & 255}.${(net >>> 16) & 255}.${(net >>> 8) & 255}.${net & 255}/${prefixLength}`;
    const index = this.natRulesList.findIndex((rule) => rule.name === name);
    const rule = { name, active: true, prefix };
    if (index >= 0) this.natRulesList[index] = rule;
    else this.natRulesList.push(rule);
  }

  _removeNatRule(name) {
    this.natRulesList = this.natRulesList.filter((rule) => rule.name !== name);
  }

  async natRules() {
    return this.natRulesList.map((rule) => ({ ...rule }));
  }

  async removeHostNat(name) {
    this.switchCalls.push(['removeHostNat', name]);
    this._removeNatRule(name);
    return { message: `NAT rule '${name}' removed.`, removed: true, ruleName: name };
  }

  async createSwitch(spec) {
    this.switchCalls.push(['createSwitch', spec]);
    if (spec.hostNetwork?.natEnabled && spec.hostNetwork?.natRuleName) {
      this._upsertNatRule(
        spec.hostNetwork.natRuleName,
        spec.hostNetwork.ipAddress,
        spec.hostNetwork.prefixLength,
      );
    }
    this.switchList.push({
      name: spec.name,
      switchType: spec.switchType,
      netAdapter: '',
      allowManagementOS: true,
      notes: spec.notes || '',
      hostAdapter: spec.hostNetwork
        ? testHostAdapter({
            name: `vEthernet (${spec.name})`,
            interfaceIndex: 20,
            ipAddress: spec.hostNetwork.ipAddress,
            prefixLength: spec.hostNetwork.prefixLength,
            addresses: [
              {
                address: spec.hostNetwork.ipAddress,
                prefixLength: spec.hostNetwork.prefixLength,
                origin: 'Manual',
              },
            ],
          })
        : null,
    });
    return { message: `Virtual switch '${spec.name}' created.`, switchName: spec.name };
  }

  async deleteSwitch(name) {
    this.switchCalls.push(['deleteSwitch', name]);
    const index = this.switchList.findIndex(
      (entry) => entry.name.toLowerCase() === String(name).toLowerCase(),
    );
    if (index >= 0) this.switchList.splice(index, 1);
    return { message: `Virtual switch '${name}' deleted.`, switchName: name };
  }

  async configureHostNetwork(name, options) {
    this.switchCalls.push(['configureHostNetwork', name, options]);
    const item = this.switchList.find(
      (entry) => entry.name.toLowerCase() === String(name).toLowerCase(),
    );
    if (!item) {
      const err = new Error(`Switch '${name}' not found.`);
      err.code = 'NOT_FOUND';
      throw err;
    }
    if (options.natEnabled && options.natRuleName) {
      this._upsertNatRule(options.natRuleName, options.ipAddress, options.prefixLength);
    } else if (options.natRuleName) {
      this._removeNatRule(options.natRuleName);
    }
    item.hostAdapter = {
      ...(item.hostAdapter || testHostAdapter({ name: `vEthernet (${item.name})` })),
      ipAddress: options.ipAddress,
      prefixLength: options.prefixLength,
      isApipa: false,
      addresses: [
        { address: options.ipAddress, prefixLength: options.prefixLength, origin: 'Manual' },
      ],
      dhcpEnabled: false,
    };
    return {
      message: `Host network for '${item.name}' was updated.`,
      switchName: item.name,
      ...options,
    };
  }

  async action(name, action) {
    const vm = this._find(name);
    if (action === 'start') vm.state = 'Running';
    else if (action === 'shutdown' || action === 'turnoff') vm.state = 'Off';
    else throw serviceError('INVALID_INPUT', `Unknown action '${action}'.`);
    return { message: `${action} ${vm.name} ok` };
  }

  async updateVmConfig(vmName, patch) {
    await delay(120);
    const vm = this._find(vmName);
    const original = vm.name;
    if (patch.cpuCount != null) vm.cpuCount = Number(patch.cpuCount);
    if (patch.memoryMB != null) vm.memoryStartupMB = Number(patch.memoryMB);
    if (patch.dynamicMemory != null) vm.dynamic = Boolean(patch.dynamicMemory);
    if (patch.memoryMinMB != null) vm.minMB = Number(patch.memoryMinMB);
    if (patch.memoryMaxMB != null) vm.maxMB = Number(patch.memoryMaxMB);
    if (patch.notes != null) vm.notes = String(patch.notes);
    if (patch.automaticStartAction != null) vm.automaticStartAction = String(patch.automaticStartAction);
    if (patch.automaticStopAction != null) vm.automaticStopAction = String(patch.automaticStopAction);
    if (patch.automaticCheckpointsEnabled != null) {
      vm.automaticCheckpointsEnabled = Boolean(patch.automaticCheckpointsEnabled);
    }
    if (patch.checkpointType != null) vm.checkpointType = String(patch.checkpointType);
    if (Array.isArray(patch.networkAdapters)) {
      const current = vm.adapters || [
        { name: 'Ethernet', switchName: vm.switchName || '', macAddress: vm.mac },
      ];
      const next = [];
      let counter = current.length + 1;
      for (const desired of patch.networkAdapters) {
        if (desired.name) {
          const existing = current.find(
            (adapter) => adapter.name.toLowerCase() === desired.name.toLowerCase(),
          );
          if (!existing) throw serviceError('NOT_FOUND', `Adapter '${desired.name}' not found.`);
          next.push({ ...existing, switchName: desired.switchName || '' });
        } else {
          next.push({
            name: `Network Adapter ${counter}`,
            switchName: desired.switchName || '',
            macAddress: '',
          });
          counter += 1;
        }
      }
      vm.adapters = next;
      vm.switchName = next[0]?.switchName || '';
    }
    if (patch.switchName != null) vm.switchName = String(patch.switchName);
    if (patch.isoPath != null) vm.isoPath = String(patch.isoPath) || null;
    if (patch.secureBoot != null) vm.secureBoot = Boolean(patch.secureBoot);
    if (patch.secureBootTemplate != null) vm.secureBootTemplate = String(patch.secureBootTemplate);
    if (patch.bootOrder != null) vm.bootOrder = [...patch.bootOrder];
    if (patch.renameTo) {
      const next = String(patch.renameTo);
      const duplicate = this.vms.get(next.toLowerCase());
      if (duplicate && duplicate !== vm) throw serviceError('CONFLICT', `A VM named '${next}' already exists.`);
      this.vms.delete(vm.name.toLowerCase());
      vm.name = next;
      vm.id = `test-${next}`;
      this.vms.set(next.toLowerCase(), vm);
    }
    return {
      vmName: vm.name,
      message:
        vm.name !== original
          ? `VM '${original}' di-rename menjadi '${vm.name}'.`
          : `VM '${vm.name}' settings were updated.`,
    };
  }

  async getStorageSettings() {
    return { ...this.storageSettings };
  }

  async getImages() {
    return {
      imagePath: this.storageSettings.imagePath,
      images: [
        {
          id: 'ubuntu-server-24.04-lts/disk.vhdx',
          name: 'ubuntu-server-24.04-lts',
          path: `${this.storageSettings.imagePath}\\ubuntu-server-24.04-lts\\disk.vhdx`,
          sizeBytes: 6 * GB,
          diskSizeGB: 60,
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    };
  }

  async setStorageSettings(rootPath) {
    this.storageSettings = storageSettings(rootPath);
    return {
      message: `Default storage locations were updated to '${this.storageSettings.rootPath}'.`,
      settings: { ...this.storageSettings },
    };
  }

  async createVm(spec) {
    if (this.vms.has(String(spec.name).toLowerCase())) {
      throw serviceError('CONFLICT', `A VM named '${spec.name}' already exists.`);
    }
    this._add({
      name: spec.name,
      generation: spec.generation,
      state: spec.startAfterCreate ? 'Running' : 'Off',
      cpuCount: spec.cpuCount,
      memoryStartupMB: spec.memoryMB,
      dynamic: Boolean(spec.dynamicMemory),
      minMB: spec.dynamicMemory ? spec.memoryMinMB : spec.memoryMB,
      maxMB: spec.dynamicMemory ? spec.memoryMaxMB : spec.memoryMB,
      switchName: spec.switchName || '',
      adapters: Array.isArray(spec.networkAdapters)
        ? spec.networkAdapters.map((adapter, index) => ({
            name: index === 0 ? 'Ethernet' : `Network Adapter ${index + 1}`,
            switchName: adapter.switchName || '',
            macAddress: '',
          }))
        : undefined,
      mac: '00155DAA00FF',
      ips: [],
      notes: '',
      diskGB: spec.diskGB,
      secureBoot: spec.generation === 2 ? (spec.secureBoot === undefined ? true : Boolean(spec.secureBoot)) : false,
      secureBootTemplate: spec.generation === 2 ? String(spec.secureBootTemplate || 'MicrosoftWindows') : '',
      bootOrder: spec.generation === 2 ? ['HardDrive', 'DvdDrive'] : [],
      isoPath: spec.isoPath || null,
    });
    return { vmName: spec.name, message: `VM '${spec.name}' was created.` };
  }
}

async function startTestServer({ heartbeatMs = 60000, configOverrides = {}, switchNetwork = null } = {}) {
  const dir = makeTempDir('hv-http-');
  const publicDir = path.join(dir, 'public');
  fs.mkdirSync(publicDir, { recursive: true });
  const indexContent = `<!doctype html><html><body><p>${'konten uji kompresi '.repeat(300)}</p></body></html>`;
  fs.writeFileSync(path.join(publicDir, 'index.html'), indexContent, 'utf8');

  const users = new UserStore(path.join(dir, 'users.json'));
  users.add('admin', 'admin', 'AdminPass123');
  users.add('viewer', 'viewer', 'ViewerPass123');

  const config = makeTestConfig(configOverrides);
  const audit = new AuditLog(path.join(dir, 'audit.log'), {
    maxBytes: config.auditMaxBytes,
    maxFiles: config.auditMaxFiles,
  });
  const sessions = new SessionStore(config.sessionTtlHours * 3600 * 1000);
  const service = new TestVmService();
  const manager = new Manager({ service, audit, config, switchNetwork });
  await manager.poll();

  const app = createRequestHandler({
    config,
    users,
    sessions,
    audit,
    manager,
    publicDir,
    heartbeatMs,
  });
  const server = http.createServer(app.handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;

  return {
    port,
    dir,
    publicDir,
    indexContent,
    users,
    audit,
    manager,
    service,
    async close() {
      app.close();
      manager.stop();
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
      await audit.flush().catch(() => {});
      removeTempDir(dir);
    },
  };
}

function request(port, { method = 'GET', urlPath = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: urlPath,
        method,
        headers: {
          ...(payload ? { 'content-type': 'application/json', 'content-length': payload.length } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks);
          const text = raw.toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {}
          resolve({ status: res.statusCode, headers: res.headers, raw, text, json });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function setCookieHeader(res) {
  const value = res.headers['set-cookie'];
  return Array.isArray(value) ? value.join('\n') : String(value || '');
}

async function login(port, username, password) {
  const res = await request(port, {
    method: 'POST',
    urlPath: '/api/login',
    headers: CSRF,
    body: { username, password },
  });
  const header = setCookieHeader(res);
  const match = header.match(/hv_session=([^;]+)/);
  return { res, cookie: match ? `hv_session=${match[1]}` : null, setCookie: header };
}

function openSse(port, cookie) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/api/events',
        method: 'GET',
        headers: { cookie },
      },
      (res) => {
        let buffer = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buffer += chunk;
        });
        res.on('error', () => {});
        resolve({
          res,
          get text() {
            return buffer;
          },
          close() {
            req.destroy();
            res.destroy();
          },
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function waitUntil(fn, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return;
    await delay(5);
  }
  throw new Error('Timeout menunggu kondisi');
}

test('integration HTTP: login sukses, cookie HttpOnly, dan logout', async () => {
  const ctx = await startTestServer();
  try {
    const { res, cookie, setCookie } = await login(ctx.port, 'admin', 'AdminPass123');
    assert.equal(res.status, 200);
    assert.equal(res.json.user.username, 'admin');
    assert.equal(res.json.user.role, 'admin');
    assert.equal(res.json.version, VERSION);
    assert.ok(cookie, 'cookie sesi harus dikirim');
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    assert.match(setCookie, /Path=\//);
    assert.match(setCookie, /Max-Age=3600/);

    const me = await request(ctx.port, { urlPath: '/api/me', headers: { cookie } });
    assert.equal(me.status, 200);
    assert.equal(me.json.user.username, 'admin');
    assert.equal(me.json.version, VERSION);

    const logout = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/logout',
      headers: { ...CSRF, cookie },
    });
    assert.equal(logout.status, 200);
    assert.deepEqual(logout.json, { ok: true });
    assert.match(setCookieHeader(logout), /Max-Age=0/);

    const after = await request(ctx.port, { urlPath: '/api/me', headers: { cookie } });
    assert.equal(after.status, 401);
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: login gagal, CSRF header wajib, dan origin dicek', async () => {
  const ctx = await startTestServer();
  try {
    const bad = await login(ctx.port, 'admin', 'SalahPass123');
    assert.equal(bad.res.status, 401);
    assert.match(bad.res.json.error, /incorrect/i);
    assert.equal(bad.cookie, null);

    const noCsrf = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/login',
      body: { username: 'admin', password: 'AdminPass123' },
    });
    assert.equal(noCsrf.status, 403);
    assert.match(noCsrf.json.error, /security header/i);

    const { cookie } = await login(ctx.port, 'admin', 'AdminPass123');
    const logoutNoCsrf = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/logout',
      headers: { cookie },
    });
    assert.equal(logoutNoCsrf.status, 403);

    const badOrigin = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/logout',
      headers: { ...CSRF, cookie, origin: 'http://evil.example' },
    });
    assert.equal(badOrigin.status, 403);
    assert.match(badOrigin.json.error, /origin mismatch/i);

    const unauthState = await request(ctx.port, { urlPath: '/api/state' });
    assert.equal(unauthState.status, 401);
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: viewer mendapat 403 pada endpoint admin tetapi bisa membaca data', async () => {
  const ctx = await startTestServer();
  try {
    const { res, cookie } = await login(ctx.port, 'viewer', 'ViewerPass123');
    assert.equal(res.status, 200);
    assert.equal(res.json.user.role, 'viewer');

    const state = await request(ctx.port, { urlPath: '/api/state', headers: { cookie } });
    assert.equal(state.status, 200);
    const activity = await request(ctx.port, { urlPath: '/api/activity', headers: { cookie } });
    assert.equal(activity.status, 200);
    const details = await request(ctx.port, {
      urlPath: '/api/vms/App-Backend-02/details',
      headers: { cookie },
    });
    assert.equal(details.status, 200);

    const create = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/vms',
      headers: { ...CSRF, cookie },
      body: { name: 'X' },
    });
    assert.equal(create.status, 403);
    assert.match(create.json.error, /read-only/i);

    const action = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/vms/App-Backend-02/actions',
      headers: { ...CSRF, cookie },
      body: { action: 'shutdown' },
    });
    assert.equal(action.status, 403);

    const checkpoint = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/vms/App-Backend-02/checkpoints',
      headers: { ...CSRF, cookie },
      body: { name: 'x' },
    });
    assert.equal(checkpoint.status, 403);

    const remove = await request(ctx.port, {
      method: 'DELETE',
      urlPath: '/api/vms/Legacy-ERP',
      headers: { ...CSRF, cookie },
      body: { deleteVhds: false },
    });
    assert.equal(remove.status, 403);
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: storage settings hanya untuk admin dan menurunkan tiga path', async () => {
  const ctx = await startTestServer();
  try {
    const viewer = await login(ctx.port, 'viewer', 'ViewerPass123');
    const viewerGet = await request(ctx.port, {
      urlPath: '/api/settings/storage',
      headers: { cookie: viewer.cookie },
    });
    assert.equal(viewerGet.status, 403);

    const admin = await login(ctx.port, 'admin', 'AdminPass123');
    const current = await request(ctx.port, {
      urlPath: '/api/hosts/local/settings/storage',
      headers: { cookie: admin.cookie },
    });
    assert.equal(current.status, 200);
    assert.equal(current.json.settings.rootPath, 'D:\\Hyper-V');
    assert.equal(current.json.settings.virtualMachinePath, 'D:\\Hyper-V\\VMs');
    assert.equal(
      current.json.settings.virtualHardDiskPath,
      'D:\\Hyper-V\\Virtual Hard Disks',
    );
    assert.equal(current.json.settings.imagePath, 'D:\\Hyper-V\\Images');

    const noCsrf = await request(ctx.port, {
      method: 'PUT',
      urlPath: '/api/settings/storage',
      headers: { cookie: admin.cookie },
      body: { rootPath: 'E:\\VMs' },
    });
    assert.equal(noCsrf.status, 403);

    const empty = await request(ctx.port, {
      method: 'PUT',
      urlPath: '/api/settings/storage',
      headers: { ...CSRF, cookie: admin.cookie },
      body: { rootPath: '   ' },
    });
    assert.equal(empty.status, 400);
    assert.match(empty.json.error, /required/i);

    const saved = await request(ctx.port, {
      method: 'PUT',
      urlPath: '/api/settings/storage',
      headers: { ...CSRF, cookie: admin.cookie },
      body: { rootPath: '  E:\\Storage  ' },
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.ok, true);
    assert.equal(saved.json.settings.rootPath, 'E:\\Storage');
    assert.equal(saved.json.settings.virtualMachinePath, 'E:\\Storage\\VMs');
    assert.equal(
      saved.json.settings.virtualHardDiskPath,
      'E:\\Storage\\Virtual Hard Disks',
    );
    assert.equal(saved.json.settings.imagePath, 'E:\\Storage\\Images');
    assert.ok(ctx.audit.list(20).some((entry) => entry.action === 'settings.storage'));
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: katalog image hanya untuk admin', async () => {
  const ctx = await startTestServer();
  try {
    const viewer = await login(ctx.port, 'viewer', 'ViewerPass123');
    const viewerImages = await request(ctx.port, {
      urlPath: '/api/images',
      headers: { cookie: viewer.cookie },
    });
    assert.equal(viewerImages.status, 403);

    const admin = await login(ctx.port, 'admin', 'AdminPass123');
    const images = await request(ctx.port, {
      urlPath: '/api/hosts/local/images',
      headers: { cookie: admin.cookie },
    });
    assert.equal(images.status, 200);
    assert.equal(images.json.imagePath, 'D:\\Hyper-V\\Images');
    assert.equal(images.json.images[0].id, 'ubuntu-server-24.04-lts/disk.vhdx');
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: host network switch Internal dan DHCP server bawaan', async () => {
  const snDir = makeTempDir('hv-http-sn-');
  const switchNetwork = new SwitchNetworkService({
    filePath: path.join(snDir, 'switch-network.json'),
    logger: { error() {} },
  });
  switchNetwork.load();
  const ctx = await startTestServer({ switchNetwork });
  try {
    const admin = await login(ctx.port, 'admin', 'AdminPass123');
    const viewer = await login(ctx.port, 'viewer', 'ViewerPass123');

    const viewerList = await request(ctx.port, {
      urlPath: '/api/hosts/local/switches',
      headers: { cookie: viewer.cookie },
    });
    assert.equal(viewerList.status, 200);
    assert.equal(viewerList.json.switches.length, 3);

    const listRes = await request(ctx.port, {
      urlPath: '/api/hosts/local/switches',
      headers: { cookie: admin.cookie },
    });
    assert.equal(listRes.status, 200);
    const byName = new Map(listRes.json.switches.map((sw) => [sw.name, sw]));
    assert.equal(byName.get('Default Switch').dhcp.reserved, true);
    assert.equal(byName.get('Default Switch').dhcp.status, 'reserved');
    assert.equal(byName.get('Switch-B').dhcp.supported, false);
    assert.equal(byName.get('Lab-Net').dhcp.supported, true);
    assert.equal(byName.get('Lab-Net').dhcp.status, 'not-configured');
    assert.equal(byName.get('Lab-Net').hostAdapter.isApipa, true);
    assert.equal(listRes.json.hostNetworkSuggestion.ipAddress, '192.168.50.1');
    assert.equal(listRes.json.hostNetworkSuggestion.rangeStart, '192.168.50.100');

    const payload = {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      dhcp: {
        enabled: true,
        rangeStart: '192.168.50.100',
        rangeEnd: '192.168.50.200',
        gateway: null,
        dnsServers: ['1.1.1.1'],
        leaseSeconds: 3600,
      },
    };
    const noCsrf = await request(ctx.port, {
      method: 'PUT',
      urlPath: '/api/hosts/local/switches/Lab-Net/host-network',
      headers: { cookie: admin.cookie },
      body: payload,
    });
    assert.equal(noCsrf.status, 403);

    const viewerPut = await request(ctx.port, {
      method: 'PUT',
      urlPath: '/api/hosts/local/switches/Lab-Net/host-network',
      headers: { ...CSRF, cookie: viewer.cookie },
      body: payload,
    });
    assert.equal(viewerPut.status, 403);

    const invalid = await request(ctx.port, {
      method: 'PUT',
      urlPath: '/api/hosts/local/switches/Lab-Net/host-network',
      headers: { ...CSRF, cookie: admin.cookie },
      body: { ipAddress: '999.1.1.1', prefixLength: 24, dhcp: { enabled: false } },
    });
    assert.equal(invalid.status, 400);

    const putRes = await request(ctx.port, {
      method: 'PUT',
      urlPath: '/api/hosts/local/switches/Lab-Net/host-network',
      headers: { ...CSRF, cookie: admin.cookie },
      body: payload,
    });
    assert.equal(putRes.status, 200);
    assert.equal(putRes.json.switchName, 'Lab-Net');
    assert.deepEqual(ctx.service.switchCalls[0], [
      'configureHostNetwork',
      'Lab-Net',
      {
        ipAddress: '192.168.50.1',
        prefixLength: 24,
        dhcpEnabled: true,
        natEnabled: false,
        natRuleName: '',
        dnsForwarderEnabled: false,
      },
    ]);
    assert.equal(switchNetwork.getConfig('Lab-Net').dhcp.rangeStart, '192.168.50.100');
    assert.equal(switchNetwork.dhcp.hasPool('Lab-Net'), true);

    const reservedPut = await request(ctx.port, {
      method: 'PUT',
      urlPath: '/api/hosts/local/switches/Default%20Switch/host-network',
      headers: { ...CSRF, cookie: admin.cookie },
      body: { ipAddress: '172.26.32.9', prefixLength: 20, dhcp: { enabled: false } },
    });
    assert.equal(reservedPut.status, 409);

    const privatePut = await request(ctx.port, {
      method: 'PUT',
      urlPath: '/api/hosts/local/switches/Switch-B/host-network',
      headers: { ...CSRF, cookie: admin.cookie },
      body: { ipAddress: '192.168.60.1', prefixLength: 24, dhcp: { enabled: false } },
    });
    assert.equal(privatePut.status, 400);

    const createRes = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/hosts/local/switches',
      headers: { ...CSRF, cookie: admin.cookie },
      body: {
        name: 'New-Net',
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
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.json.switchName, 'New-Net');
    const createCall = ctx.service.switchCalls.find((call) => call[0] === 'createSwitch');
    assert.deepEqual(createCall[1].hostNetwork, {
      ipAddress: '192.168.52.1',
      prefixLength: 24,
      dhcpEnabled: true,
      natEnabled: false,
      natRuleName: '',
      dnsForwarderEnabled: false,
    });
    assert.equal(switchNetwork.getConfig('New-Net').dhcp.rangeStart, '192.168.52.100');

    const finalList = await request(ctx.port, {
      urlPath: '/api/hosts/local/switches',
      headers: { cookie: admin.cookie },
    });
    assert.equal(finalList.status, 200);
    const finalByName = new Map(finalList.json.switches.map((sw) => [sw.name, sw]));
    assert.equal(finalByName.get('Lab-Net').dhcp.status, 'stopped');
    assert.equal(finalByName.get('Lab-Net').dhcp.config.rangeEnd, '192.168.50.200');
    assert.equal(finalByName.get('New-Net').dhcp.status, 'stopped');
    assert.equal(finalByName.get('New-Net').dhcp.config.gateway, null);
    assert.equal(finalList.json.hostNetworkSuggestion.ipAddress, '192.168.51.1');

    await delay(20);
    assert.ok(
      ctx.audit.entries.some((entry) => entry.action === 'switch.host-network' && entry.target === 'Lab-Net'),
    );
    assert.ok(
      ctx.audit.entries.some((entry) => entry.action === 'switch.create' && entry.target === 'New-Net'),
    );
  } finally {
    await ctx.close();
    switchNetwork.stop();
    removeTempDir(snDir);
  }
});

test('integration HTTP: NAT + DNS forwarder pada switch Internal', async () => {
  const snDir = makeTempDir('hv-http-nat-');
  const dnsForwarder = makeFakeDnsForwarder();
  const switchNetwork = new SwitchNetworkService({
    filePath: path.join(snDir, 'switch-network.json'),
    logger: { error() {} },
    dnsForwarder,
  });
  switchNetwork.load();
  const ctx = await startTestServer({ switchNetwork });
  try {
    const admin = await login(ctx.port, 'admin', 'AdminPass123');
    const viewer = await login(ctx.port, 'viewer', 'ViewerPass123');
    const ruleName = natRuleNameFor('Lab-Net');

    const payload = {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      nat: { enabled: true, dnsForwarder: true, dnsUpstreams: ['1.1.1.1'] },
      dhcp: {
        enabled: true,
        rangeStart: '192.168.50.100',
        rangeEnd: '192.168.50.200',
        gateway: null,
        dnsServers: ['8.8.8.8'],
        leaseSeconds: 3600,
      },
    };

    const viewerPut = await request(ctx.port, {
      method: 'PUT',
      urlPath: '/api/hosts/local/switches/Lab-Net/host-network',
      headers: { ...CSRF, cookie: viewer.cookie },
      body: payload,
    });
    assert.equal(viewerPut.status, 403);

    const invalidNat = await request(ctx.port, {
      method: 'PUT',
      urlPath: '/api/hosts/local/switches/Lab-Net/host-network',
      headers: { ...CSRF, cookie: admin.cookie },
      body: {
        ...payload,
        nat: { enabled: true, dnsUpstreams: ['192.168.50.1'] },
      },
    });
    assert.equal(invalidNat.status, 400);

    const putRes = await request(ctx.port, {
      method: 'PUT',
      urlPath: '/api/hosts/local/switches/Lab-Net/host-network',
      headers: { ...CSRF, cookie: admin.cookie },
      body: payload,
    });
    assert.equal(putRes.status, 200, putRes.text);
    assert.equal(putRes.json.switchName, 'Lab-Net');
    const configureCall = ctx.service.switchCalls.find(
      (call) => call[0] === 'configureHostNetwork',
    );
    assert.deepEqual(configureCall[2], {
      ipAddress: '192.168.50.1',
      prefixLength: 24,
      dhcpEnabled: true,
      natEnabled: true,
      natRuleName: ruleName,
      dnsForwarderEnabled: true,
    });
    const cfg = switchNetwork.getConfig('Lab-Net');
    assert.equal(cfg.dhcp.gateway, '192.168.50.1');
    assert.deepEqual(cfg.dhcp.dnsServers, ['192.168.50.1']);
    assert.equal(cfg.nat.ruleName, ruleName);

    const listRes = await request(ctx.port, {
      urlPath: '/api/hosts/local/switches',
      headers: { cookie: admin.cookie },
    });
    assert.equal(listRes.status, 200);
    const lab = listRes.json.switches.find((sw) => sw.name === 'Lab-Net');
    assert.equal(lab.nat.supported, true);
    assert.equal(lab.nat.enabled, true);
    assert.equal(lab.nat.running, true);
    assert.equal(lab.nat.status, 'running');
    assert.equal(lab.nat.ruleName, ruleName);
    assert.equal(lab.nat.network, '192.168.50.0/24');
    assert.deepEqual(lab.nat.config, {
      enabled: true,
      dnsForwarder: true,
      dnsUpstreams: ['1.1.1.1'],
    });
    assert.equal(lab.nat.dnsForwarder.enabled, true);
    assert.equal(lab.nat.dnsForwarder.running, true);
    assert.equal(lab.nat.dnsForwarder.listeningOn, '192.168.50.1');
    assert.deepEqual(lab.nat.dnsForwarder.upstreams, ['1.1.1.1']);
    assert.deepEqual(listRes.json.hostNetworkSuggestion.nat, {
      enabled: false,
      dnsForwarder: true,
      dnsUpstreams: [],
    });
    const reserved = listRes.json.switches.find((sw) => sw.name === 'Default Switch');
    assert.equal(reserved.nat.supported, false);
    assert.equal(reserved.nat.status, 'unsupported');
    const privateSwitch = listRes.json.switches.find((sw) => sw.name === 'Switch-B');
    assert.equal(privateSwitch.nat.supported, false);
    assert.equal(privateSwitch.nat.status, 'unsupported');

    // PUT tanpa nat menonaktifkan NAT dan meneruskan nama rule lama untuk cleanup.
    const disableRes = await request(ctx.port, {
      method: 'PUT',
      urlPath: '/api/hosts/local/switches/Lab-Net/host-network',
      headers: { ...CSRF, cookie: admin.cookie },
      body: {
        ipAddress: '192.168.50.1',
        prefixLength: 24,
        dhcp: {
          enabled: true,
          rangeStart: '192.168.50.100',
          rangeEnd: '192.168.50.200',
        },
      },
    });
    assert.equal(disableRes.status, 200, disableRes.text);
    const disableCall = ctx.service.switchCalls.filter(
      (call) => call[0] === 'configureHostNetwork',
    ).at(-1);
    assert.equal(disableCall[2].natEnabled, false);
    assert.equal(disableCall[2].natRuleName, ruleName);
    assert.equal(disableCall[2].dnsForwarderEnabled, false);
    const afterDisable = await request(ctx.port, {
      urlPath: '/api/hosts/local/switches',
      headers: { cookie: admin.cookie },
    });
    const labDisabled = afterDisable.json.switches.find((sw) => sw.name === 'Lab-Net');
    assert.equal(labDisabled.nat.enabled, false);
    assert.equal(labDisabled.nat.status, 'disabled');
    assert.equal(labDisabled.nat.dnsForwarder.enabled, false);

    // POST switch baru dengan NAT.
    const createRes = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/hosts/local/switches',
      headers: { ...CSRF, cookie: admin.cookie },
      body: {
        name: 'Nat-Net',
        switchType: 'Internal',
        hostNetwork: {
          ipAddress: '192.168.52.1',
          prefixLength: 24,
          nat: { enabled: true, dnsForwarder: true },
          dhcp: {
            enabled: true,
            rangeStart: '192.168.52.100',
            rangeEnd: '192.168.52.200',
          },
        },
      },
    });
    assert.equal(createRes.status, 201, createRes.text);
    const natRuleName = natRuleNameFor('Nat-Net');
    const createCall = ctx.service.switchCalls.find((call) => call[0] === 'createSwitch');
    assert.deepEqual(createCall[1].hostNetwork, {
      ipAddress: '192.168.52.1',
      prefixLength: 24,
      dhcpEnabled: true,
      natEnabled: true,
      natRuleName,
      dnsForwarderEnabled: true,
    });
    const afterCreate = await request(ctx.port, {
      urlPath: '/api/hosts/local/switches',
      headers: { cookie: admin.cookie },
    });
    const natNet = afterCreate.json.switches.find((sw) => sw.name === 'Nat-Net');
    assert.equal(natNet.nat.status, 'running');
    assert.equal(natNet.nat.ruleName, natRuleName);
    assert.equal(natNet.nat.network, '192.168.52.0/24');

    // DELETE switch memanggil switch-nat-remove lebih dulu.
    const deleteRes = await request(ctx.port, {
      method: 'DELETE',
      urlPath: '/api/hosts/local/switches/Nat-Net',
      headers: { ...CSRF, cookie: admin.cookie },
    });
    assert.equal(deleteRes.status, 200, deleteRes.text);
    const deleteSequence = ctx.service.switchCalls
      .filter((call) => call[0] === 'removeHostNat' || call[0] === 'deleteSwitch')
      .map((call) => `${call[0]}:${call[1]}`);
    assert.deepEqual(deleteSequence, [
      `removeHostNat:${natRuleName}`,
      'deleteSwitch:Nat-Net',
    ]);
    assert.equal(ctx.service.natRulesList.length, 0);

    await delay(20);
    const hostNetworkAudits = ctx.audit.entries.filter(
      (entry) => entry.action === 'switch.host-network',
    );
    assert.ok(hostNetworkAudits.some((entry) => /nat=on; dnsForwarder=on; natRule=HVWM-/.test(entry.detail)));
    assert.ok(hostNetworkAudits.some((entry) => /nat=off/.test(entry.detail)));
  } finally {
    await ctx.close();
    switchNetwork.stop();
    removeTempDir(snDir);
  }
});

test('integration HTTP: deleteVhds hanya menerima boolean JSON', async () => {
  const ctx = await startTestServer();
  try {
    const { cookie } = await login(ctx.port, 'admin', 'AdminPass123');
    const calls = [];
    ctx.manager.deleteVm = async (name, deleteVhds) => {
      calls.push([name, deleteVhds]);
      return { ok: true, message: 'ok' };
    };

    for (const [body, expected] of [
      [{ deleteVhds: true }, true],
      [{ deleteVhds: false }, false],
      [{}, false],
    ]) {
      const res = await request(ctx.port, {
        method: 'DELETE',
        urlPath: '/api/vms/Legacy-ERP',
        headers: { ...CSRF, cookie },
        body,
      });
      assert.equal(res.status, 200);
      assert.deepEqual(calls[calls.length - 1], ['Legacy-ERP', expected]);
    }

    for (const value of ['false', 'true', 0, 1, {}, [], null]) {
      const before = calls.length;
      const res = await request(ctx.port, {
        method: 'DELETE',
        urlPath: '/api/vms/Legacy-ERP',
        headers: { ...CSRF, cookie },
        body: { deleteVhds: value },
      });
      assert.equal(res.status, 400, `deleteVhds=${JSON.stringify(value)} harus ditolak`);
      assert.equal(res.json.code, 'INVALID_INPUT');
      assert.equal(calls.length, before, 'manager tidak boleh dipanggil untuk boolean tidak valid');
    }
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: GET state, activity, dan details VM memakai layanan Hyper-V pengganti', async () => {
  const ctx = await startTestServer();
  try {
    const { res, cookie } = await login(ctx.port, 'admin', 'AdminPass123');
    assert.equal(res.status, 200);

    const state = await request(ctx.port, { urlPath: '/api/state', headers: { cookie } });
    assert.equal(state.status, 200);
    assert.ok(Array.isArray(state.json.vms));
    assert.ok(state.json.vms.some((vm) => vm.name === 'App-Backend-02'));
    assert.equal(state.json.host.computerName, 'TEST-HOST');
    assert.ok(state.json.updatedAt);
    assert.deepEqual(state.json.presence, { online: 0, connections: 0, users: [] });

    const activity = await request(ctx.port, { urlPath: '/api/activity', headers: { cookie } });
    assert.equal(activity.status, 200);
    assert.ok(Array.isArray(activity.json.entries));
    assert.equal(activity.json.entries[0].action, 'auth.login');
    assert.equal(activity.json.entries[0].result, 'ok');

    const details = await request(ctx.port, {
      urlPath: '/api/vms/App-Backend-02/details',
      headers: { cookie },
    });
    assert.equal(details.status, 200);
    assert.equal(details.json.details.name, 'App-Backend-02');
    assert.equal(details.json.details.disks.length, 1);
    assert.ok(Array.isArray(details.json.details.checkpoints));

    const missing = await request(ctx.port, {
      urlPath: '/api/vms/Tidak-Ada/details',
      headers: { cookie },
    });
    assert.equal(missing.status, 404);
    assert.match(missing.json.error, /not found/i);
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: PATCH konfigurasi VM, validasi, lock, audit, rename, dan Secure Boot Gen 2', async () => {
  const ctx = await startTestServer();
  try {
    const viewer = await login(ctx.port, 'viewer', 'ViewerPass123');
    const viewerPatch = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/vms/Web-Frontend-01/config',
      headers: { ...CSRF, cookie: viewer.cookie },
      body: { notes: 'tidak boleh' },
    });
    assert.equal(viewerPatch.status, 403);
    assert.match(viewerPatch.json.error, /read-only/i);

    const { cookie } = await login(ctx.port, 'admin', 'AdminPass123');

    const invalid = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/vms/Web-Frontend-01/config',
      headers: { ...CSRF, cookie },
      body: { fieldAneh: 1 },
    });
    assert.equal(invalid.status, 400);
    assert.match(invalid.json.error, /Unknown configuration field/i);

    const runningCpu = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/vms/App-Backend-02/config',
      headers: { ...CSRF, cookie },
      body: { cpuCount: 4 },
    });
    assert.equal(runningCpu.status, 409);
    assert.match(runningCpu.json.error, /Turn off VM/i);

    const runningNotes = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/vms/App-Backend-02/config',
      headers: { ...CSRF, cookie },
      body: { notes: 'diubah saat running' },
    });
    assert.equal(runningNotes.status, 200);

    const gen1Firmware = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/vms/Legacy-ERP/config',
      headers: { ...CSRF, cookie },
      body: { secureBoot: false },
    });
    assert.equal(gen1Firmware.status, 400);
    assert.match(gen1Firmware.json.error, /Generation 2/i);

    const fullPatch = {
      cpuCount: 4,
      memoryMB: 4096,
      dynamicMemory: true,
      memoryMinMB: 1024,
      memoryMaxMB: 8192,
      notes: 'Nginx v2',
      automaticStartAction: 'Start',
      automaticStopAction: 'ShutDown',
      automaticCheckpointsEnabled: false,
      checkpointType: 'Standard',
      adapterName: 'Ethernet',
      switchName: 'Default Switch',
      isoPath: 'D:\\ISO\\linux.iso',
      secureBoot: true,
      secureBootTemplate: 'MicrosoftUEFICertificateAuthority',
      bootOrder: ['DvdDrive', 'HardDrive'],
    };
    const updated = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/vms/Web-Frontend-01/config',
      headers: { ...CSRF, cookie },
      body: fullPatch,
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.ok, true);
    assert.equal(updated.json.vmName, 'Web-Frontend-01');

    const details = await request(ctx.port, {
      urlPath: '/api/vms/Web-Frontend-01/details',
      headers: { cookie },
    });
    assert.equal(details.status, 200);
    const d = details.json.details;
    assert.equal(d.processorCount, 4);
    assert.equal(d.dynamicMemoryEnabled, true);
    assert.equal(d.notes, 'Nginx v2');
    assert.equal(d.secureBoot, true);
    assert.equal(d.secureBootTemplate, 'MicrosoftUEFICertificateAuthority');
    assert.deepEqual(d.bootOrder, ['DvdDrive', 'HardDrive']);
    assert.equal(d.dvdDrives[0].path, 'D:\\ISO\\linux.iso');
    assert.equal(d.adapters[0].switchName, 'Default Switch');

    assert.ok(
      ctx.audit.entries.some(
        (entry) =>
          entry.action === 'vm.config' &&
          entry.target === 'Web-Frontend-01' &&
          entry.result === 'ok' &&
          /cpuCount=4/.test(String(entry.detail || '')),
      ),
    );

    const firstLock = request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/vms/Web-Frontend-01/config',
      headers: { ...CSRF, cookie },
      body: { notes: 'lock pertama' },
    });
    await delay(20);
    const secondLock = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/vms/Web-Frontend-01/config',
      headers: { ...CSRF, cookie },
      body: { notes: 'lock kedua' },
    });
    assert.equal(secondLock.status, 409);
    assert.match(secondLock.json.error, /Another operation is running/i);
    const firstResult = await firstLock;
    assert.equal(firstResult.status, 200);

    const renamed = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/vms/Web-Frontend-01/config',
      headers: { ...CSRF, cookie },
      body: { renameTo: 'Web-Frontend-Baru' },
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.json.vmName, 'Web-Frontend-Baru');
    const newDetails = await request(ctx.port, {
      urlPath: '/api/vms/Web-Frontend-Baru/details',
      headers: { cookie },
    });
    assert.equal(newDetails.status, 200);
    assert.equal(newDetails.json.details.name, 'Web-Frontend-Baru');
    const oldDetails = await request(ctx.port, {
      urlPath: '/api/vms/Web-Frontend-01/details',
      headers: { cookie },
    });
    assert.equal(oldDetails.status, 404);

    const createLinux = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/vms',
      headers: { ...CSRF, cookie },
      body: {
        name: 'Ubuntu-New',
        generation: 2,
        cpuCount: 2,
        memoryMB: 2048,
        diskGB: 20,
        dynamicMemory: false,
        switchName: '',
        isoPath: '',
        startAfterCreate: false,
        secureBoot: true,
        secureBootTemplate: 'MicrosoftUEFICertificateAuthority',
      },
    });
    assert.equal(createLinux.status, 201);
    const ubuntu = await request(ctx.port, {
      urlPath: '/api/vms/Ubuntu-New/details',
      headers: { cookie },
    });
    assert.equal(ubuntu.status, 200);
    assert.equal(ubuntu.json.details.secureBoot, true);
    assert.equal(ubuntu.json.details.secureBootTemplate, 'MicrosoftUEFICertificateAuthority');

    const createGen1Firmware = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/vms',
      headers: { ...CSRF, cookie },
      body: {
        name: 'Gen1-Salah',
        generation: 1,
        cpuCount: 2,
        memoryMB: 2048,
        diskGB: 20,
        dynamicMemory: false,
        switchName: '',
        isoPath: '',
        startAfterCreate: false,
        secureBoot: false,
      },
    });
    assert.equal(createGen1Firmware.status, 400);
    assert.match(createGen1Firmware.json.error, /Generation 2/i);
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: create VM dengan dua network adapter dan edit multi-adapter', async () => {
  const ctx = await startTestServer();
  try {
    const { cookie } = await login(ctx.port, 'admin', 'AdminPass123');
    const created = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/vms',
      headers: { ...CSRF, cookie },
      body: {
        name: 'Multi-Nic',
        generation: 2,
        cpuCount: 2,
        memoryMB: 2048,
        diskGB: 20,
        dynamicMemory: false,
        networkAdapters: [{ switchName: 'Default Switch' }, { switchName: 'Switch-B' }],
        isoPath: '',
        startAfterCreate: false,
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.vmName, 'Multi-Nic');

    let details = await request(ctx.port, {
      urlPath: '/api/vms/Multi-Nic/details',
      headers: { cookie },
    });
    assert.equal(details.status, 200);
    assert.deepEqual(
      details.json.details.adapters.map((adapter) => adapter.switchName),
      ['Default Switch', 'Switch-B'],
    );

    const started = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/vms/Multi-Nic/actions',
      headers: { ...CSRF, cookie },
      body: { action: 'start' },
    });
    assert.equal(started.status, 200);

    const addWhileRunning = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/vms/Multi-Nic/config',
      headers: { ...CSRF, cookie },
      body: {
        networkAdapters: [
          { name: 'Ethernet', switchName: 'Default Switch' },
          { name: 'Network Adapter 2', switchName: 'Switch-B' },
          { switchName: 'Default Switch' },
        ],
      },
    });
    assert.equal(addWhileRunning.status, 409);
    assert.match(addWhileRunning.json.error, /network adapters/i);

    const moveWhileRunning = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/vms/Multi-Nic/config',
      headers: { ...CSRF, cookie },
      body: {
        networkAdapters: [
          { name: 'Ethernet', switchName: 'Switch-B' },
          { name: 'Network Adapter 2', switchName: 'Default Switch' },
        ],
      },
    });
    assert.equal(moveWhileRunning.status, 200);

    const stopped = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/vms/Multi-Nic/actions',
      headers: { ...CSRF, cookie },
      body: { action: 'turnoff' },
    });
    assert.equal(stopped.status, 200);

    const addWhileOff = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/vms/Multi-Nic/config',
      headers: { ...CSRF, cookie },
      body: {
        networkAdapters: [
          { name: 'Ethernet', switchName: 'Switch-B' },
          { name: 'Network Adapter 2', switchName: 'Default Switch' },
          { switchName: 'Switch-B' },
        ],
      },
    });
    assert.equal(addWhileOff.status, 200);

    details = await request(ctx.port, {
      urlPath: '/api/vms/Multi-Nic/details',
      headers: { cookie },
    });
    assert.deepEqual(
      details.json.details.adapters.map((adapter) => [adapter.name, adapter.switchName]),
      [
        ['Ethernet', 'Switch-B'],
        ['Network Adapter 2', 'Default Switch'],
        ['Network Adapter 3', 'Switch-B'],
      ],
    );
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: SSE /api/events mengirim retry, event state, dan presence', async () => {
  const ctx = await startTestServer();
  try {
    const { cookie } = await login(ctx.port, 'admin', 'AdminPass123');
    const sse = await openSse(ctx.port, cookie);
    try {
      assert.equal(sse.res.statusCode, 200);
      assert.match(sse.res.headers['content-type'], /text\/event-stream/);
      assert.match(sse.res.headers['cache-control'], /no-cache/);
      await waitUntil(
        () => /event: state\ndata:/.test(sse.text) && /event: presence\ndata:/.test(sse.text)
      );
      assert.ok(sse.text.includes(`retry: ${SSE_RETRY_MS}\n\n`));
      assert.match(sse.text, /event: state\ndata: \{.*"agentOk":true/);
      assert.match(sse.text, /event: presence\ndata: \{.*"connections":1/);
      const presenceMatch = sse.text.match(/event: presence\ndata: (\{.*\})\n\n/);
      assert.ok(presenceMatch);
      const presence = JSON.parse(presenceMatch[1]);
      assert.equal(presence.online, 1);
      assert.deepEqual(presence.users, [{ username: 'admin', role: 'admin' }]);
    } finally {
      sse.close();
    }
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: deploy VM berjalan di latar belakang lewat /api/vms/jobs dan SSE', async () => {
  const ctx = await startTestServer();
  try {
    const { cookie } = await login(ctx.port, 'admin', 'AdminPass123');
    const viewer = await login(ctx.port, 'viewer', 'ViewerPass123');
    const sse = await openSse(ctx.port, cookie);
    try {
      await waitUntil(() => /event: jobs\ndata:/.test(sse.text));
      assert.match(sse.text, /event: jobs\ndata: \{"jobs":\[\]\}/);

      const spec = {
        name: 'Background-01',
        generation: 2,
        cpuCount: 2,
        memoryMB: 2048,
        diskGB: 20,
        dynamicMemory: false,
        switchName: 'Default Switch',
        isoPath: '',
        startAfterCreate: false,
      };

      const denied = await request(ctx.port, {
        method: 'POST',
        urlPath: '/api/vms/jobs',
        headers: { ...CSRF, cookie: viewer.cookie },
        body: spec,
      });
      assert.equal(denied.status, 403);

      const unauth = await request(ctx.port, { urlPath: '/api/vms/jobs' });
      assert.equal(unauth.status, 401);

      const created = await request(ctx.port, {
        method: 'POST',
        urlPath: '/api/vms/jobs',
        headers: { ...CSRF, cookie },
        body: spec,
      });
      assert.equal(created.status, 202);
      assert.ok(created.json.job.id);
      assert.equal(created.json.job.kind, 'vm-create');
      assert.equal(created.json.job.vmName, 'Background-01');
      assert.equal(created.json.job.status, 'running');
      assert.equal(created.json.job.user, 'admin');

      await waitUntil(() =>
        /event: job\ndata: \{.*"vmName":"Background-01".*"status":"done"/.test(sse.text),
      );

      const viewerList = await request(ctx.port, {
        urlPath: '/api/vms/jobs',
        headers: { cookie: viewer.cookie },
      });
      assert.equal(viewerList.status, 200);
      assert.equal(viewerList.json.jobs.length, 1);
      assert.equal(viewerList.json.jobs[0].status, 'done');
      assert.match(viewerList.json.jobs[0].message, /Background-01/);

      const details = await request(ctx.port, {
        urlPath: '/api/vms/Background-01/details',
        headers: { cookie },
      });
      assert.equal(details.status, 200);
    } finally {
      sse.close();
    }
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: aset statis mengirim header CSP dan kompresi gzip/br', async () => {
  const ctx = await startTestServer();
  try {
    const gzip = await request(ctx.port, {
      urlPath: '/',
      headers: { 'accept-encoding': 'gzip' },
    });
    assert.equal(gzip.status, 200);
    assert.equal(gzip.headers['content-encoding'], 'gzip');
    assert.equal(gzip.headers.vary, 'Accept-Encoding');
    assert.match(gzip.headers['content-security-policy'], /default-src 'self'/);
    assert.match(gzip.headers['content-security-policy'], /frame-ancestors 'none'/);
    assert.equal(gzip.headers['x-frame-options'], 'DENY');
    assert.equal(gzip.headers['x-content-type-options'], 'nosniff');
    assert.equal(gzip.headers['referrer-policy'], 'no-referrer');
    assert.equal(zlib.gunzipSync(gzip.raw).toString('utf8'), ctx.indexContent);

    const identity = await request(ctx.port, { urlPath: '/' });
    assert.equal(identity.status, 200);
    assert.equal(identity.headers['content-encoding'], undefined);
    assert.equal(identity.text, ctx.indexContent);
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: rate limit login mengembalikan 429 setelah batas kegagalan per IP', async () => {
  const ctx = await startTestServer();
  try {
    const max = LOGIN_RATE_LIMITS.maxFailsPerIp;
    for (let i = 0; i < max; i++) {
      const fail = await request(ctx.port, {
        method: 'POST',
        urlPath: '/api/login',
        headers: CSRF,
        body: { username: `tidak-ada-${i}`, password: 'PasswordSalah1' },
      });
      assert.equal(fail.status, 401, `percobaan gagal ke-${i + 1} harus 401`);
    }
    const limited = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/login',
      headers: CSRF,
      body: { username: 'admin', password: 'AdminPass123' },
    });
    assert.equal(limited.status, 429);
    assert.match(limited.json.error, /too many failed sign-in attempts/i);
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: username tidak valid panjang tidak memicu rate limit per username', async () => {
  const ctx = await startTestServer({ configOverrides: { trustProxy: true } });
  try {
    const invalidUsername = `invalid!${'x'.repeat(200)}`;
    const attempts = LOGIN_RATE_LIMITS.maxFailsPerUser + 3;
    for (let i = 0; i < attempts; i++) {
      const ip = `10.20.${Math.floor(i / 250)}.${(i % 250) + 1}`;
      const fail = await request(ctx.port, {
        method: 'POST',
        urlPath: '/api/login',
        headers: { ...CSRF, 'x-forwarded-for': ip },
        body: { username: invalidUsername, password: 'PasswordSalah1' },
      });
      assert.equal(fail.status, 401, `percobaan username tidak valid ke-${i + 1}`);
      assert.equal(fail.json.error, 'Incorrect username or password.');
    }
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: username valid tetap dibatasi walau IP berbeda-beda', async () => {
  const ctx = await startTestServer({ configOverrides: { trustProxy: true } });
  try {
    const max = LOGIN_RATE_LIMITS.maxFailsPerUser;
    for (let i = 0; i < max; i++) {
      const fail = await request(ctx.port, {
        method: 'POST',
        urlPath: '/api/login',
        headers: { ...CSRF, 'x-forwarded-for': `10.30.0.${i + 1}` },
        body: { username: 'tidak-ada', password: 'PasswordSalah1' },
      });
      assert.equal(fail.status, 401);
    }
    const limited = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/login',
      headers: { ...CSRF, 'x-forwarded-for': '10.30.0.200' },
      body: { username: 'tidak-ada', password: 'PasswordSalah1' },
    });
    assert.equal(limited.status, 429);
    assert.match(limited.json.error, /too many failed sign-in attempts/i);
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: otorisasi dan CRUD manajemen pengguna admin serta audit tanpa password', async () => {
  const ctx = await startTestServer();
  const secrets = ['AdminPass123', 'ViewerPass123'];
  try {
    const noLoginList = await request(ctx.port, { urlPath: '/api/users' });
    assert.equal(noLoginList.status, 401);
    const noLoginPost = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/users',
      headers: CSRF,
      body: { username: 'x1', role: 'viewer' },
    });
    assert.equal(noLoginPost.status, 401);

    const viewer = await login(ctx.port, 'viewer', 'ViewerPass123');
    assert.ok(viewer.cookie);
    const viewerList = await request(ctx.port, {
      urlPath: '/api/users',
      headers: { cookie: viewer.cookie },
    });
    assert.equal(viewerList.status, 403);
    const viewerPost = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/users',
      headers: { ...CSRF, cookie: viewer.cookie },
      body: { username: 'x1', role: 'viewer' },
    });
    assert.equal(viewerPost.status, 403);
    const viewerPatch = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/users/admin',
      headers: { ...CSRF, cookie: viewer.cookie },
      body: { role: 'viewer' },
    });
    assert.equal(viewerPatch.status, 403);
    const viewerDelete = await request(ctx.port, {
      method: 'DELETE',
      urlPath: '/api/users/admin',
      headers: { ...CSRF, cookie: viewer.cookie },
    });
    assert.equal(viewerDelete.status, 403);

    const admin = await login(ctx.port, 'admin', 'AdminPass123');
    assert.ok(admin.cookie);

    const list = await request(ctx.port, {
      urlPath: '/api/users',
      headers: { cookie: admin.cookie },
    });
    assert.equal(list.status, 200);
    assert.equal(list.json.users.length, 2);
    assert.ok(list.json.users.every((u) => !('passwordHash' in u)));
    assert.ok(!list.text.includes('passwordHash'));

    const noCsrf = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/users',
      headers: { cookie: admin.cookie },
      body: { username: 'operator', role: 'viewer' },
    });
    assert.equal(noCsrf.status, 403);

    const badRole = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/users',
      headers: { ...CSRF, cookie: admin.cookie },
      body: { username: 'operator', role: 'owner' },
    });
    assert.equal(badRole.status, 400);
    assert.equal(badRole.json.code, 'INVALID_INPUT');

    const badName = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/users',
      headers: { ...CSRF, cookie: admin.cookie },
      body: { username: 'a', role: 'viewer' },
    });
    assert.equal(badName.status, 400);

    const shortPw = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/users',
      headers: { ...CSRF, cookie: admin.cookie },
      body: { username: 'operator', role: 'viewer', password: 'pendek' },
    });
    assert.equal(shortPw.status, 400);

    const created = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/users',
      headers: { ...CSRF, cookie: admin.cookie },
      body: { username: 'operator', role: 'viewer' },
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.user.username, 'operator');
    assert.equal(created.json.user.role, 'viewer');
    assert.ok(created.json.generatedPassword);
    assert.ok(!created.text.includes('passwordHash'));
    secrets.push(created.json.generatedPassword);

    const duplicate = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/users',
      headers: { ...CSRF, cookie: admin.cookie },
      body: { username: 'operator', role: 'viewer', password: 'PasswordValid1' },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.json.code, 'CONFLICT');

    const lastAdminDemote = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/users/admin',
      headers: { ...CSRF, cookie: admin.cookie },
      body: { role: 'viewer' },
    });
    assert.equal(lastAdminDemote.status, 409);

    const lastAdminDelete = await request(ctx.port, {
      method: 'DELETE',
      urlPath: '/api/users/admin',
      headers: { ...CSRF, cookie: admin.cookie },
    });
    assert.equal(lastAdminDelete.status, 409);

    const missingPatch = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/users/tidak-ada',
      headers: { ...CSRF, cookie: admin.cookie },
      body: { role: 'viewer' },
    });
    assert.equal(missingPatch.status, 404);
    assert.equal(missingPatch.json.code, 'NOT_FOUND');

    const emptyPatch = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/users/operator',
      headers: { ...CSRF, cookie: admin.cookie },
      body: {},
    });
    assert.equal(emptyPatch.status, 400);

    const operatorLogin = await login(ctx.port, 'operator', created.json.generatedPassword);
    assert.equal(operatorLogin.res.status, 200);
    assert.ok(operatorLogin.cookie);
    const operatorSse = await openSse(ctx.port, operatorLogin.cookie);
    await waitUntil(() => /event: state\ndata:/.test(operatorSse.text));

    const changedRole = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/users/operator',
      headers: { ...CSRF, cookie: admin.cookie },
      body: { role: 'admin' },
    });
    assert.equal(changedRole.status, 200);
    assert.equal(changedRole.json.user.role, 'admin');
    const operatorMe = await request(ctx.port, {
      urlPath: '/api/me',
      headers: { cookie: operatorLogin.cookie },
    });
    assert.equal(operatorMe.json.user.role, 'admin');

    const reset = await request(ctx.port, {
      method: 'PATCH',
      urlPath: '/api/users/operator',
      headers: { ...CSRF, cookie: admin.cookie },
      body: { password: '' },
    });
    assert.equal(reset.status, 200);
    assert.ok(reset.json.generatedPassword);
    assert.ok(!reset.text.includes('passwordHash'));
    secrets.push(reset.json.generatedPassword);
    await waitUntil(() => /event: expired/.test(operatorSse.text));
    operatorSse.close();
    const operatorAfterReset = await request(ctx.port, {
      urlPath: '/api/me',
      headers: { cookie: operatorLogin.cookie },
    });
    assert.equal(operatorAfterReset.status, 401);
    const oldGeneratedLogin = await login(ctx.port, 'operator', created.json.generatedPassword);
    assert.equal(oldGeneratedLogin.res.status, 401);
    const newGeneratedLogin = await login(ctx.port, 'operator', reset.json.generatedPassword);
    assert.equal(newGeneratedLogin.res.status, 200);

    const removed = await request(ctx.port, {
      method: 'DELETE',
      urlPath: '/api/users/operator',
      headers: { ...CSRF, cookie: admin.cookie },
    });
    assert.equal(removed.status, 200);
    const removedList = await request(ctx.port, {
      urlPath: '/api/users',
      headers: { cookie: admin.cookie },
    });
    assert.equal(removedList.json.users.length, 2);
    assert.equal(removedList.json.users.some((u) => u.username === 'operator'), false);

    const actions = ctx.audit.list(500).map((e) => e.action);
    for (const action of ['user.add', 'user.role', 'user.password_reset', 'user.remove']) {
      assert.ok(actions.includes(action), `audit harus memuat ${action}`);
    }
    const auditText = JSON.stringify(ctx.audit.list(500));
    assert.ok(!auditText.includes('passwordHash'));
    assert.ok(!auditText.includes('scrypt$'));
    for (const secret of secrets) assert.ok(!auditText.includes(secret));
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: ganti password sendiri memverifikasi password lama dan memutus sesi lain', async () => {
  const ctx = await startTestServer();
  try {
    const first = await login(ctx.port, 'admin', 'AdminPass123');
    const second = await login(ctx.port, 'admin', 'AdminPass123');
    assert.ok(first.cookie && second.cookie);
    const secondSse = await openSse(ctx.port, second.cookie);
    await waitUntil(() => /event: state\ndata:/.test(secondSse.text));

    const noLogin = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/me/password',
      headers: CSRF,
      body: { currentPassword: 'AdminPass123', newPassword: 'NewAdminPass456' },
    });
    assert.equal(noLogin.status, 401);

    const wrongOld = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/me/password',
      headers: { ...CSRF, cookie: first.cookie },
      body: { currentPassword: 'SalahPass123', newPassword: 'NewAdminPass456' },
    });
    assert.equal(wrongOld.status, 400);
    assert.match(wrongOld.json.error, /current password is incorrect/i);
    const stillValid = await request(ctx.port, {
      urlPath: '/api/me',
      headers: { cookie: first.cookie },
    });
    assert.equal(stillValid.status, 200);

    const weakNew = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/me/password',
      headers: { ...CSRF, cookie: first.cookie },
      body: { currentPassword: 'AdminPass123', newPassword: 'pendek' },
    });
    assert.equal(weakNew.status, 400);

    const changed = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/me/password',
      headers: { ...CSRF, cookie: first.cookie },
      body: { currentPassword: 'AdminPass123', newPassword: 'NewAdminPass456' },
    });
    assert.equal(changed.status, 200);

    const firstStillValid = await request(ctx.port, {
      urlPath: '/api/me',
      headers: { cookie: first.cookie },
    });
    assert.equal(firstStillValid.status, 200);
    const secondInvalid = await request(ctx.port, {
      urlPath: '/api/me',
      headers: { cookie: second.cookie },
    });
    assert.equal(secondInvalid.status, 401);
    await waitUntil(() => /event: expired/.test(secondSse.text));
    secondSse.close();

    const oldLogin = await login(ctx.port, 'admin', 'AdminPass123');
    assert.equal(oldLogin.res.status, 401);
    const newLogin = await login(ctx.port, 'admin', 'NewAdminPass456');
    assert.equal(newLogin.res.status, 200);

    const viewer = await login(ctx.port, 'viewer', 'ViewerPass123');
    const viewerChanged = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/me/password',
      headers: { ...CSRF, cookie: viewer.cookie },
      body: { currentPassword: 'ViewerPass123', newPassword: 'NewViewerPass789' },
    });
    assert.equal(viewerChanged.status, 200);

    const entries = ctx.audit.list(500);
    const changeEntries = entries.filter((e) => e.action === 'auth.password_change');
    assert.ok(changeEntries.some((e) => e.result === 'ok'));
    assert.ok(changeEntries.some((e) => e.result === 'error'));
    const auditText = JSON.stringify(entries);
    for (const secret of [
      'AdminPass123',
      'NewAdminPass456',
      'ViewerPass123',
      'NewViewerPass789',
      'SalahPass123',
    ]) {
      assert.ok(!auditText.includes(secret));
    }
    assert.ok(!auditText.includes('passwordHash'));
    assert.ok(!auditText.includes('scrypt$'));
  } finally {
    await ctx.close();
  }
});

test('integration HTTP: endpoint metrik butuh login, mendukung rentang valid, dan menolak rentang salah', async () => {
  const ctx = await startTestServer();
  try {
    const noLogin = await request(ctx.port, { urlPath: '/api/metrics' });
    assert.equal(noLogin.status, 401);
    const noLoginVm = await request(ctx.port, { urlPath: '/api/vms/App-Backend-02/metrics' });
    assert.equal(noLoginVm.status, 401);

    const { cookie } = await login(ctx.port, 'viewer', 'ViewerPass123');
    // Sampel tambahan agar grafik berisi banyak titik.
    for (let i = 0; i < 3; i++) {
      await delay(20);
      await ctx.manager.poll(true);
    }

    const host = await request(ctx.port, { urlPath: '/api/metrics?range=15m', headers: { cookie } });
    assert.equal(host.status, 200);
    assert.equal(host.json.intervalMs, 15000);
    assert.ok(Array.isArray(host.json.points));
    assert.ok(host.json.points.length > 0, 'riwayat metrik harus berisi titik');
    const point = host.json.points[host.json.points.length - 1];
    assert.ok(Number.isFinite(point.ts));
    assert.ok(point.cpuLoad == null || Number.isFinite(point.cpuLoad));
    assert.ok(Number.isFinite(point.memoryUsed));

    const vm = await request(ctx.port, {
      urlPath: '/api/vms/App-Backend-02/metrics?range=15m',
      headers: { cookie },
    });
    assert.equal(vm.status, 200);
    assert.equal(vm.json.found, true);
    assert.ok(vm.json.points.length > 0);
    const vmPoint = vm.json.points[vm.json.points.length - 1];
    assert.ok(Number.isFinite(vmPoint.cpuUsage));
    assert.equal('memoryAssigned' in vmPoint, false, 'metrik VM hanya berisi CPU, tanpa turunan memori');

    const missing = await request(ctx.port, {
      urlPath: '/api/vms/Tidak-Ada/metrics',
      headers: { cookie },
    });
    assert.equal(missing.status, 404);

    const invalid = await request(ctx.port, {
      urlPath: '/api/metrics?range=abc',
      headers: { cookie },
    });
    assert.equal(invalid.status, 400);
    assert.match(invalid.json.error, /metrics range/i);

    const clamped = await request(ctx.port, {
      urlPath: '/api/metrics?range=10h',
      headers: { cookie },
    });
    assert.equal(clamped.status, 200);
    assert.equal(clamped.json.rangeMs, 60 * 60 * 1000);

    // Payload tetap wajar: sampel maksimal 1 jam dengan 240 titik.
    assert.ok(host.json.points.length <= 240);
    const raw = host.raw.length;
    assert.ok(raw < 200 * 1024, `payload metrik terlalu besar: ${raw} byte`);
    assert.ok(Array.isArray(ctx.manager.getState().host.storage));
    assert.ok(ctx.manager.getState().host.storage.length > 0, 'layanan uji menyediakan storage host');
  } finally {
    await ctx.close();
  }
});
