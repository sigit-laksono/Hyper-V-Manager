import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { HostRegistry, MultiHostManager, createService } from '../src/hosts.js';
import { FakeVmService } from './fakeService.js';
import { HyperVService, WinrmService } from '../src/hyperv.js';
import { SwitchNetworkService } from '../src/switch-network.js';
import { AuditLog } from '../src/audit.js';
import { UserStore, SessionStore } from '../src/auth.js';
import { createRequestHandler } from '../src/app.js';
import { makeTempDir, removeTempDir, makeTestConfig, delay } from './helpers.js';

const CSRF = { 'x-requested-with': 'hyperv-web' };
const admin = { username: 'admin', role: 'admin' };

function makeAudit() {
  return {
    entries: [],
    add(entry) {
      this.entries.push(entry);
    },
  };
}

test('config lama tanpa hosts otomatis menjadi satu host local', () => {
  const dir = makeTempDir('hv-mh-config-');
  try {
    const configFile = path.join(dir, 'config.json');
    fs.writeFileSync(configFile, JSON.stringify({ port: 9000, pollIntervalMs: 4000 }), 'utf8');
    const config = loadConfig({}, { configFile, dataDir: dir });
    assert.equal(config.hosts.length, 1);
    assert.equal(config.hosts[0].id, 'local');
    assert.equal(config.hosts[0].type, 'local');
    assert.equal(config.defaultHostId, 'local');
  } finally {
    removeTempDir(dir);
  }
});

test('config multi-host menormalkan winrm dan menolak id duplikat atau tidak valid', () => {
  const dir = makeTempDir('hv-mh-config-');
  try {
    const configFile = path.join(dir, 'config.json');
    fs.writeFileSync(
      configFile,
      JSON.stringify({
        hosts: [
          { id: 'local', name: 'Local', type: 'local' },
          {
            id: 'hv-02',
            name: 'HV-02',
            type: 'winrm',
            computerName: 'hv-02.corp.local',
            useSsl: true,
            username: 'svc-hv',
            password: 'RahasiaSekali123',
          },
          { id: 'host-c', name: 'Host C', type: 'local' },
        ],
        defaultHostId: 'hv-02',
      }),
      'utf8',
    );
    const config = loadConfig({}, { configFile, dataDir: dir });
    assert.equal(config.hosts.length, 3);
    assert.equal(config.defaultHostId, 'hv-02');
    const winrm = config.hosts.find((h) => h.id === 'hv-02');
    assert.equal(winrm.type, 'winrm');
    assert.equal(winrm.computerName, 'hv-02.corp.local');
    assert.equal(winrm.useSsl, true);
    assert.equal(winrm.username, 'svc-hv');

    const audit = makeAudit();
    const services = {
      local: new FakeVmService({ id: 'local', name: 'Local' }),
      'hv-02': new FakeVmService({ id: 'hv-02', name: 'HV-02' }),
      'host-c': new FakeVmService({ id: 'host-c', name: 'Host C' }),
    };
    const manager = new MultiHostManager({ config, audit, services });
    const hosts = manager.getHosts();
    assert.equal(hosts.length, 3);
    const text = JSON.stringify(hosts);
    assert.ok(!text.includes('RahasiaSekali123'), 'password WinRM tidak boleh terekspos di API/ringkasan host');
    assert.ok(!text.includes('svc-hv'), 'username kredensial tidak perlu diekspos');
    assert.equal(hosts.find((h) => h.id === 'hv-02').isDefault, true);

    fs.writeFileSync(
      configFile,
      JSON.stringify({
        hosts: [
          { id: 'a', type: 'local' },
          { id: 'a', type: 'local' },
        ],
      }),
      'utf8',
    );
    assert.throws(() => loadConfig({}, { configFile, dataDir: dir }), /duplicate/i);

    fs.writeFileSync(configFile, JSON.stringify({ hosts: [{ id: 'bad id', type: 'local' }] }), 'utf8');
    assert.throws(() => loadConfig({}, { configFile, dataDir: dir }), /is invalid/i);
  } finally {
    removeTempDir(dir);
  }
});

test('HostRegistry fallback dan factory createService untuk local/winrm', () => {
  const registry = new HostRegistry({});
  assert.equal(registry.defaultHostId, 'local');
  assert.equal(registry.get('local').type, 'local');

  const local = createService({ id: 'local', type: 'local' });
  assert.ok(local instanceof HyperVService);
  local.dispose();
  const winrm = createService({ id: 'hv-02', type: 'winrm', computerName: 'hv-02.corp.local' });
  assert.ok(winrm instanceof WinrmService);
  winrm.dispose();
});

test('dua host dengan service uji punya state terpisah dan aksi host A tidak memengaruhi host B', async () => {
  const config = makeTestConfig({
    hosts: [
      { id: 'host-a', name: 'Host A', type: 'local' },
      { id: 'host-b', name: 'Host B', type: 'local' },
    ],
    defaultHostId: 'host-a',
  });
  const audit = makeAudit();
  const manager = new MultiHostManager({
    config,
    audit,
    services: {
      'host-a': new FakeVmService({ id: 'host-a', name: 'Host A' }),
      'host-b': new FakeVmService({ id: 'host-b', name: 'Host B' }),
    },
  });
  try {
    await manager.pollAll();
    const stateA = manager.getState('host-a');
    const stateB = manager.getState('host-b');
    assert.equal(stateA.hostId, 'host-a');
    assert.equal(stateB.hostId, 'host-b');
    assert.notEqual(stateA.host.computerName, stateB.host.computerName);
    assert.equal(stateA.vms.find((v) => v.name === 'Db-01').state, 'Off');
    assert.equal(stateB.vms.find((v) => v.name === 'Db-01').state, 'Off');

    await manager.managerFor('host-a').performAction('Db-01', 'start', admin, '127.0.0.1');
    await manager.managerFor('host-b').poll(true);
    assert.equal(
      manager.getState('host-a').vms.find((v) => v.name === 'Db-01').state,
      'Running',
    );
    assert.equal(
      manager.getState('host-b').vms.find((v) => v.name === 'Db-01').state,
      'Off',
      'aksi di host A tidak boleh mengubah state VM bernama sama di host B',
    );
    const entry = audit.entries.find((e) => e.action === 'vm.start');
    assert.equal(entry.host, 'host-a');
  } finally {
    manager.stop();
  }
});

test('lock terisolasi dengan key hostId:vmName untuk VM bernama sama di dua host', async () => {
  const config = makeTestConfig({
    hosts: [
      { id: 'host-a', name: 'Host A', type: 'local' },
      { id: 'host-b', name: 'Host B', type: 'local' },
    ],
  });
  const audit = makeAudit();
  const manager = new MultiHostManager({
    config,
    audit,
    services: {
      'host-a': new FakeVmService({ id: 'host-a', name: 'Host A' }, { actionDelayMs: 90 }),
      'host-b': new FakeVmService({ id: 'host-b', name: 'Host B' }),
    },
  });
  try {
    await manager.pollAll();
    const actionA = manager.managerFor('host-a').performAction('Db-01', 'start', admin, '127.0.0.1');
    await delay(15);
    const mgrA = manager.managerFor('host-a');
    const mgrB = manager.managerFor('host-b');
    assert.ok(mgrA.locks.has('host-a:db-01'), 'lock host A memakai key hostId:vmName');
    assert.equal(mgrB.locks.size, 0, 'lock host A tidak boleh mengunci host B');
    assert.equal(mgrA.getState().locks['host-a:db-01'].vmName, 'Db-01');

    const resultB = await mgrB.performAction('Db-01', 'start', admin, '127.0.0.1');
    assert.equal(resultB.ok, true, 'aksi VM bernama sama di host B tidak terblokir lock host A');
    const resultA = await actionA;
    assert.equal(resultA.ok, true);
  } finally {
    manager.stop();
  }
});

test('error polling di host A tidak menghentikan atau mengganggu host B', async () => {
  const config = makeTestConfig({
    hosts: [
      { id: 'host-a', name: 'Host A', type: 'local' },
      { id: 'host-b', name: 'Host B', type: 'local' },
    ],
  });
  const failing = {
    async snapshot() {
      throw new Error('Host A is unreachable.');
    },
    dispose() {},
  };
  const manager = new MultiHostManager({
    config,
    audit: makeAudit(),
    services: {
      'host-a': failing,
      'host-b': new FakeVmService({ id: 'host-b', name: 'Host B' }),
    },
  });
  try {
    await Promise.all([manager.managerFor('host-a').poll(), manager.managerFor('host-b').poll()]);
    const stateA = manager.getState('host-a');
    const stateB = manager.getState('host-b');
    assert.equal(stateA.agentOk, false);
    assert.match(stateA.agentError, /unreachable/i);
    assert.equal(stateB.agentOk, true);
    assert.equal(stateB.agentError, null);
    assert.ok(stateB.vms.length > 0);

    await manager.managerFor('host-b').poll(true);
    assert.equal(manager.getState('host-b').agentOk, true);
  } finally {
    manager.stop();
  }
});

test('MultiHostManager memasang SwitchNetworkService hanya pada host local', async () => {
  const dir = makeTempDir('hv-mh-sn-');
  try {
    const config = makeTestConfig({
      hosts: [
        { id: 'hv-winrm', name: 'WinRM Host', type: 'winrm', computerName: 'hv-winrm.corp.local' },
        { id: 'local', name: 'Local', type: 'local' },
      ],
      defaultHostId: 'local',
    });
    const manager = new MultiHostManager({
      config,
      audit: makeAudit(),
      switchNetworkPath: path.join(dir, 'switch-network.json'),
      services: {
        local: new FakeVmService({ id: 'local', name: 'Local' }),
        'hv-winrm': new FakeVmService({ id: 'hv-winrm', name: 'WinRM Host' }),
      },
    });
    try {
      assert.ok(manager.switchNetwork instanceof SwitchNetworkService);
      assert.equal(manager.contextFor('local').manager.switchNetwork, manager.switchNetwork);
      assert.equal(manager.contextFor('hv-winrm').manager.switchNetwork, null);

      manager.start();
      await delay(30);
      assert.equal(manager.switchNetwork.started, true);

      const localSwitches = await manager.managerFor('local').getSwitches();
      assert.equal(localSwitches[0].dhcp.supported, false);
      assert.match(localSwitches[0].dhcp.reason, /Internal switches/i);
      const remoteSwitches = await manager.managerFor('hv-winrm').getSwitches();
      assert.equal(remoteSwitches[0].dhcp.supported, false);
      assert.match(remoteSwitches[0].dhcp.reason, /local host/i);
    } finally {
      manager.stop();
    }
    assert.equal(manager.switchNetwork.started, false);
  } finally {
    removeTempDir(dir);
  }
});

async function startMultiServer() {
  const dir = makeTempDir('hv-mh-http-');
  const publicDir = path.join(dir, 'public');
  fs.mkdirSync(publicDir, { recursive: true });
  fs.writeFileSync(path.join(publicDir, 'index.html'), '<!doctype html><title>uji</title>', 'utf8');

  const config = makeTestConfig({
    hosts: [
      { id: 'host-a', name: 'Host A', type: 'local' },
      { id: 'host-b', name: 'Host B', type: 'local' },
    ],
    defaultHostId: 'host-a',
  });
  const users = new UserStore(path.join(dir, 'users.json'));
  users.add('admin', 'admin', 'AdminPass123');
  const sessions = new SessionStore(config.sessionTtlHours * 3600 * 1000);
  const audit = new AuditLog(path.join(dir, 'audit.log'), {
    maxBytes: config.auditMaxBytes,
    maxFiles: config.auditMaxFiles,
  });
  const manager = new MultiHostManager({
    config,
    audit,
    services: {
      'host-a': new FakeVmService({ id: 'host-a', name: 'Host A' }),
      'host-b': new FakeVmService({ id: 'host-b', name: 'Host B' }),
    },
  });
  await manager.pollAll();
  const app = createRequestHandler({ config, users, sessions, audit, manager, publicDir, heartbeatMs: 60000 });
  const server = http.createServer(app.handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    port: server.address().port,
    manager,
    audit,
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
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {}
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function login(port, username, password) {
  const res = await request(port, {
    method: 'POST',
    urlPath: '/api/login',
    headers: CSRF,
    body: { username, password },
  });
  const raw = res.headers['set-cookie'];
  const header = Array.isArray(raw) ? raw.join('\n') : String(raw || '');
  const match = header.match(/hv_session=([^;]+)/);
  return { res, cookie: match ? `hv_session=${match[1]}` : null };
}

function openSse(port, cookie, urlPath = '/api/events') {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: urlPath, method: 'GET', headers: { cookie } },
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
      },
    );
    req.on('error', reject);
    req.end();
  });
}

async function waitUntil(fn, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return;
    await delay(10);
  }
  throw new Error('Timeout menunggu kondisi');
}

test('HTTP multi-host: endpoint host, aksi terisolasi, audit host, alias lama, dan SSE envelope hostId', async () => {
  const ctx = await startMultiServer();
  try {
    const unauth = await request(ctx.port, { urlPath: '/api/hosts' });
    assert.equal(unauth.status, 401);

    const { cookie } = await login(ctx.port, 'admin', 'AdminPass123');
    assert.ok(cookie);

    const hostsRes = await request(ctx.port, { urlPath: '/api/hosts', headers: { cookie } });
    assert.equal(hostsRes.status, 200);
    assert.equal(hostsRes.json.hosts.length, 2);
    assert.equal(hostsRes.json.defaultHostId, 'host-a');
    assert.deepEqual(
      hostsRes.json.hosts.map((h) => h.id),
      ['host-a', 'host-b'],
    );
    assert.ok(hostsRes.json.hosts.every((h) => h.agentOk === true && h.vmCount === 2));

    const legacyState = await request(ctx.port, { urlPath: '/api/state', headers: { cookie } });
    assert.equal(legacyState.status, 200);
    assert.equal(legacyState.json.hostId, 'host-a');
    assert.equal(legacyState.json.vms.find((v) => v.name === 'Db-01').state, 'Off');

    const stateB = await request(ctx.port, {
      urlPath: '/api/hosts/host-b/state',
      headers: { cookie },
    });
    assert.equal(stateB.status, 200);
    assert.equal(stateB.json.hostId, 'host-b');
    assert.equal(stateB.json.host.computerName, 'Host B');

    const missingHost = await request(ctx.port, {
      urlPath: '/api/hosts/tidak-ada/state',
      headers: { cookie },
    });
    assert.equal(missingHost.status, 404);

    const startA = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/vms/Db-01/actions',
      headers: { ...CSRF, cookie },
      body: { action: 'start' },
    });
    assert.equal(startA.status, 200);
    const afterA = await request(ctx.port, { urlPath: '/api/hosts/host-a/state', headers: { cookie } });
    const afterB = await request(ctx.port, { urlPath: '/api/hosts/host-b/state', headers: { cookie } });
    assert.equal(afterA.json.vms.find((v) => v.name === 'Db-01').state, 'Running');
    assert.equal(afterB.json.vms.find((v) => v.name === 'Db-01').state, 'Off');

    const pauseB = await request(ctx.port, {
      method: 'POST',
      urlPath: '/api/hosts/host-b/vms/Web-01/actions',
      headers: { ...CSRF, cookie },
      body: { action: 'pause' },
    });
    assert.equal(pauseB.status, 200);
    const stateAAfter = await request(ctx.port, {
      urlPath: '/api/hosts/host-a/state',
      headers: { cookie },
    });
    const stateBAfter = await request(ctx.port, {
      urlPath: '/api/hosts/host-b/state',
      headers: { cookie },
    });
    assert.equal(stateAAfter.json.vms.find((v) => v.name === 'Web-01').state, 'Running');
    assert.equal(stateBAfter.json.vms.find((v) => v.name === 'Web-01').state, 'Paused');

    const detailsA = await request(ctx.port, {
      urlPath: '/api/vms/Web-01/details',
      headers: { cookie },
    });
    const detailsB = await request(ctx.port, {
      urlPath: '/api/hosts/host-b/vms/Web-01/details',
      headers: { cookie },
    });
    assert.equal(detailsA.status, 200);
    assert.equal(detailsB.status, 200);
    assert.match(detailsA.json.details.disks[0].path, /host-a/);
    assert.match(detailsB.json.details.disks[0].path, /host-b/);

    const activityA = await request(ctx.port, {
      urlPath: '/api/activity?host=host-a',
      headers: { cookie },
    });
    assert.equal(activityA.status, 200);
    assert.ok(activityA.json.entries.length >= 1);
    assert.ok(activityA.json.entries.every((e) => e.host === 'host-a'));
    assert.ok(activityA.json.entries.some((e) => e.action === 'vm.start' && e.target === 'Db-01'));

    const activityB = await request(ctx.port, {
      urlPath: '/api/hosts/host-b/activity',
      headers: { cookie },
    });
    assert.equal(activityB.status, 200);
    assert.ok(activityB.json.entries.every((e) => e.host === 'host-b'));
    assert.ok(activityB.json.entries.some((e) => e.action === 'vm.pause' && e.target === 'Web-01'));

    const activityAll = await request(ctx.port, { urlPath: '/api/activity', headers: { cookie } });
    assert.ok(activityAll.json.entries.some((e) => e.host === 'host-a'));
    assert.ok(activityAll.json.entries.some((e) => e.host === 'host-b'));

    const sse = await openSse(ctx.port, cookie);
    try {
      await waitUntil(
        () => /"hostId":"host-a"/.test(sse.text) && /"hostId":"host-b"/.test(sse.text),
      );
      assert.match(sse.text, /event: presence\ndata:/);
    } finally {
      sse.close();
    }

    const sseB = await openSse(ctx.port, cookie, '/api/hosts/host-b/events');
    try {
      await waitUntil(() => /event: state\ndata: \{.*"hostId":"host-b"/.test(sseB.text));
      assert.ok(!/"hostId":"host-a"/.test(sseB.text), 'stream SSE host B hanya mengirim state host B');
    } finally {
      sseB.close();
    }
  } finally {
    await ctx.close();
  }
});
