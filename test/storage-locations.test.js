import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequestHandler } from '../src/app.js';
import { UserStore, SessionStore } from '../src/auth.js';
import { AuditLog } from '../src/audit.js';
import { HyperVService } from '../src/hyperv.js';
import {
  Manager,
  UserError,
  validateCreateSpec,
  validateImageReplicateInput,
  validateStorageLocationInput,
} from '../src/manager.js';
import {
  StorageLocationStore,
  pathKey,
  rootsOverlap,
  storageLocationPaths,
} from '../src/storage-locations.js';
import { FakeVmService } from './fakeService.js';
import { makeTempDir, removeTempDir, makeTestConfig, delay } from './helpers.js';

const CSRF = { 'x-requested-with': 'hyperv-web' };
const admin = { username: 'admin', role: 'admin' };

function makeAudit() {
  return { entries: [], add(entry) { this.entries.push(entry); } };
}

function makeManager({ store = null, service = null } = {}) {
  const svc = service || new FakeVmService({ id: 'local' });
  const manager = new Manager({
    service: svc,
    audit: makeAudit(),
    config: { pollIntervalMs: 60000 },
    hostId: 'local',
    storageLocations: store || new StorageLocationStore(),
  });
  return { manager, service: svc };
}

const baseSpec = () => ({
  name: 'Vm-F',
  generation: 2,
  cpuCount: 2,
  memoryMB: 4096,
  diskGB: 60,
  startAfterCreate: false,
});

async function waitFor(fn, timeoutMs = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fn()) return;
    await delay(10);
  }
  throw new Error('waitFor timed out');
}

test('pathKey dan rootsOverlap membandingkan path Windows tanpa beda huruf besar', () => {
  assert.equal(pathKey(' F:/Hyper-V/ '), 'f:\\hyper-v');
  assert.equal(rootsOverlap('F:\\Hyper-V', 'f:\\hyper-v\\'), true);
  assert.equal(rootsOverlap('F:\\Hyper-V', 'F:\\Hyper-V\\Sub'), true);
  assert.equal(rootsOverlap('F:\\Hyper-V\\Sub', 'F:\\Hyper-V'), true);
  assert.equal(rootsOverlap('F:\\Hyper-V', 'F:\\Hyper-V2'), false);
  assert.equal(rootsOverlap('F:\\Hyper-V', 'G:\\Hyper-V'), false);
  assert.deepEqual(storageLocationPaths('G:\\Hyper-V\\'), {
    rootPath: 'G:\\Hyper-V',
    virtualMachinePath: 'G:\\Hyper-V\\VMs',
    virtualHardDiskPath: 'G:\\Hyper-V\\Virtual Hard Disks',
    imagePath: 'G:\\Hyper-V\\Images',
  });
});

test('StorageLocationStore menyimpan per host dan memuat ulang dari file', () => {
  const dir = makeTempDir('hv-loc-');
  try {
    const file = path.join(dir, 'storage-locations.json');
    const store = new StorageLocationStore({ filePath: file });
    const a = store.add('local', { label: 'SSD-F', rootPath: 'F:\\Hyper-V' });
    store.add('other', { label: 'SSD-F', rootPath: 'F:\\Hyper-V' });
    assert.match(a.id, /^loc-[0-9a-f]{8}$/);

    const reloaded = new StorageLocationStore({ filePath: file });
    assert.deepEqual(reloaded.list('local').map((item) => item.label), ['SSD-F']);
    assert.equal(reloaded.find('local', a.id).rootPath, 'F:\\Hyper-V');
    assert.equal(reloaded.find('local', 'nope'), null);

    assert.equal(reloaded.remove('local', a.id), true);
    assert.equal(reloaded.remove('local', a.id), false);
    const again = new StorageLocationStore({ filePath: file });
    assert.equal(again.list('local').length, 0);
    assert.equal(again.list('other').length, 1);
  } finally {
    removeTempDir(dir);
  }
});

test('StorageLocationStore menolak file JSON rusak agar data tidak tertimpa', () => {
  const dir = makeTempDir('hv-loc-');
  try {
    const file = path.join(dir, 'storage-locations.json');
    fs.writeFileSync(file, '{ rusak', 'utf8');
    assert.throws(() => new StorageLocationStore({ filePath: file }), /not valid JSON/);
  } finally {
    removeTempDir(dir);
  }
});

test('validateStorageLocationInput memeriksa label dan root', () => {
  assert.deepEqual(validateStorageLocationInput({ label: '  SSD F ', rootPath: ' F:\\Hyper-V ' }), {
    label: 'SSD F',
    rootPath: 'F:\\Hyper-V',
  });
  for (const bad of [
    null,
    [],
    { label: 5, rootPath: 'F:\\x' },
    { label: '', rootPath: 'F:\\x' },
    { label: 'a'.repeat(33), rootPath: 'F:\\x' },
    { label: '-mulai', rootPath: 'F:\\x' },
    { label: 'ada;titik', rootPath: 'F:\\x' },
    { label: 'Default', rootPath: 'F:\\x' },
    { label: 'ok' },
    { label: 'ok', rootPath: '  ' },
  ]) {
    assert.throws(
      () => validateStorageLocationInput(bad),
      (err) => err instanceof UserError && err.status === 400,
      JSON.stringify(bad),
    );
  }
});

test('validateImageReplicateInput menolak lokasi sama dan input kosong', () => {
  assert.deepEqual(
    validateImageReplicateInput({ imageId: 'a/disk.vhdx', sourceLocationId: 'default', targetLocationId: 'loc-1' }),
    { imageId: 'a/disk.vhdx', sourceLocationId: 'default', targetLocationId: 'loc-1' },
  );
  for (const bad of [
    null,
    { sourceLocationId: 'default', targetLocationId: 'x' },
    { imageId: 'a.vhdx', targetLocationId: 'x' },
    { imageId: 'a.vhdx', sourceLocationId: 'x' },
    { imageId: 'a.vhdx', sourceLocationId: 'x', targetLocationId: 'x' },
    { imageId: 'a\u0000.vhdx', sourceLocationId: 'x', targetLocationId: 'y' },
  ]) {
    assert.throws(
      () => validateImageReplicateInput(bad),
      (err) => err instanceof UserError && err.status === 400,
      JSON.stringify(bad),
    );
  }
});

test('validateCreateSpec membawa locationId kustom dan mengabaikan default', () => {
  assert.equal(validateCreateSpec({ ...baseSpec(), locationId: 'loc-1234abcd' }).locationId, 'loc-1234abcd');
  assert.equal('locationId' in validateCreateSpec({ ...baseSpec(), locationId: 'default' }), false);
  assert.equal('locationId' in validateCreateSpec({ ...baseSpec(), locationId: '' }), false);
  assert.equal('locationId' in validateCreateSpec(baseSpec()), false);
  assert.throws(
    () => validateCreateSpec({ ...baseSpec(), locationId: 'x'.repeat(65) }),
    (err) => err instanceof UserError && err.status === 400,
  );
});

test('Manager menambah lokasi, menolak duplikat dan root yang tumpang tindih', async () => {
  const { manager, service } = makeManager();
  try {
    const added = await manager.addStorageLocation({ label: 'SSD-F', rootPath: 'F:\\Hyper-V' }, admin, '127.0.0.1');
    assert.equal(added.ok, true);
    assert.equal(added.location.rootPath, 'F:\\Hyper-V');
    assert.equal(added.location.imagePath, 'F:\\Hyper-V\\Images');
    assert.ok(service.preparedRoots.has('f:\\hyper-v'));

    await assert.rejects(
      manager.addStorageLocation({ label: 'ssd-f', rootPath: 'G:\\Hyper-V' }, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 409 && /already exists/.test(err.message),
    );
    await assert.rejects(
      manager.addStorageLocation({ label: 'Lain', rootPath: 'f:\\hyper-v\\Sub' }, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 409 && /overlaps/.test(err.message),
    );
    await assert.rejects(
      manager.addStorageLocation({ label: 'Default2', rootPath: 'D:\\Hyper-V\\local' }, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 409 && /default storage root/.test(err.message),
    );
    await assert.rejects(
      manager.addStorageLocation({ label: 'Kecil', rootPath: 'E:\\Hyper-V' }, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 400 && /terlalu kecil/.test(err.message),
    );
    assert.equal(manager.storageLocations.list('local').length, 1);
    assert.equal(manager.storageBusy, false);
    assert.ok(manager.audit.entries.some((e) => e.action === 'settings.storage-location.add' && e.result === 'ok'));
    assert.ok(manager.audit.entries.some((e) => e.action === 'settings.storage-location.add' && e.result === 'error'));
  } finally {
    manager.stop();
  }
});

test('Manager.listStorageLocations menampilkan default lalu lokasi kustom beserta volume', async () => {
  const { manager } = makeManager();
  try {
    await manager.addStorageLocation({ label: 'SSD-F', rootPath: 'F:\\Hyper-V' }, admin, 'ip');
    const { locations } = await manager.listStorageLocations();
    assert.equal(locations.length, 2);
    assert.equal(locations[0].id, 'default');
    assert.equal(locations[0].isDefault, true);
    assert.equal(locations[0].label, 'Default (D:)');
    assert.equal(locations[0].imagePath, 'D:\\Hyper-V\\local\\Images');
    assert.equal(locations[1].label, 'SSD-F');
    assert.equal(locations[1].isAvailable, true);
    assert.equal(locations[1].volume.name, 'F:');
  } finally {
    manager.stop();
  }
});

test('Manager menghapus lokasi hanya bila tidak dipakai VM', async () => {
  const { manager, service } = makeManager();
  try {
    const { location } = await manager.addStorageLocation({ label: 'SSD-F', rootPath: 'F:\\Hyper-V' }, admin, 'ip');
    await manager.createVm({ ...baseSpec(), locationId: location.id }, admin, 'ip');
    await assert.rejects(
      manager.removeStorageLocation(location.id, admin, 'ip'),
      (err) => err instanceof UserError && err.status === 409 && /Vm-F/.test(err.message),
    );
    assert.equal(manager.storageLocations.list('local').length, 1);

    service.vms.delete('vm-f');
    const removed = await manager.removeStorageLocation(location.id, admin, 'ip');
    assert.equal(removed.ok, true);
    assert.equal(manager.storageLocations.list('local').length, 0);
    await assert.rejects(
      manager.removeStorageLocation(location.id, admin, 'ip'),
      (err) => err instanceof UserError && err.status === 404,
    );
  } finally {
    manager.stop();
  }
});

test('createVm memetakan locationId ke path lokasi dan menolak id tidak dikenal', async () => {
  const { manager, service } = makeManager();
  try {
    const { location } = await manager.addStorageLocation({ label: 'SSD-F', rootPath: 'F:\\Hyper-V' }, admin, 'ip');
    await manager.createVm({ ...baseSpec(), locationId: location.id, storagePath: 'C:\\liar' }, admin, 'ip');
    assert.equal(service.lastCreateSpec.storagePath, 'F:\\Hyper-V\\Virtual Hard Disks');
    assert.equal(service.lastCreateSpec.locationRoot, 'F:\\Hyper-V');
    assert.equal('locationId' in service.lastCreateSpec, false);

    await manager.createVm({ ...baseSpec(), name: 'Vm-D' }, admin, 'ip');
    assert.equal(service.lastCreateSpec.locationRoot, undefined);

    await assert.rejects(
      manager.createVm({ ...baseSpec(), name: 'Vm-X', locationId: 'loc-ffffffff' }, admin, 'ip'),
      (err) => err instanceof UserError && err.status === 400 && /location not found/i.test(err.message),
    );
  } finally {
    manager.stop();
  }
});

test('getImages per lokasi memakai root lokasi dan default tanpa argumen', async () => {
  const { manager, service } = makeManager();
  try {
    const { location } = await manager.addStorageLocation({ label: 'SSD-F', rootPath: 'F:\\Hyper-V' }, admin, 'ip');
    const calls = [];
    const original = service.getImages.bind(service);
    service.getImages = async (...args) => {
      calls.push(args);
      return original(...args);
    };

    const def = await manager.getImages();
    assert.equal(def.locationId, 'default');
    assert.equal(def.images.length, 1);
    assert.deepEqual(calls[0], []);

    const custom = await manager.getImages(location.id);
    assert.equal(custom.locationId, location.id);
    assert.equal(custom.imagePath, 'F:\\Hyper-V\\Images');
    assert.equal(custom.images.length, 0);
    assert.deepEqual(calls[1], ['F:\\Hyper-V']);

    await assert.rejects(
      manager.getImages('loc-ffffffff'),
      (err) => err instanceof UserError && err.status === 404,
    );
  } finally {
    manager.stop();
  }
});

test('startReplicateImage menyalin image antar lokasi lewat job dan menolak yang sudah ada', async () => {
  const { manager } = makeManager({ service: new FakeVmService({ id: 'local' }, { actionDelayMs: 60 }) });
  try {
    const { location } = await manager.addStorageLocation({ label: 'SSD-F', rootPath: 'F:\\Hyper-V' }, admin, 'ip');
    const events = [];
    manager.on('job', (job) => events.push(job));
    const request = {
      imageId: 'ubuntu-server-24.04-lts/disk.vhdx',
      sourceLocationId: 'default',
      targetLocationId: location.id,
    };
    const job = await manager.startReplicateImage(request, admin, 'ip');
    assert.equal(job.kind, 'image-replicate');
    assert.equal(job.status, 'running');
    assert.equal(job.imageName, 'ubuntu-server-24.04-lts');
    assert.equal(job.sourceLabel, 'Default (D:)');
    assert.equal(job.targetLabel, 'SSD-F');

    await assert.rejects(
      manager.startReplicateImage(request, admin, 'ip'),
      (err) => err instanceof UserError && err.status === 409,
    );

    await waitFor(() => events.some((e) => e.id === job.id && e.status === 'done'));
    assert.equal(manager.replicateTargets.size, 0);
    const copied = await manager.getImages(location.id);
    assert.equal(copied.images.length, 1);
    assert.equal(copied.images[0].path, 'F:\\Hyper-V\\Images\\ubuntu-server-24.04-lts\\disk.vhdx');
    assert.ok(manager.audit.entries.some((e) => e.action === 'image.replicate' && e.result === 'ok'));

    // Salinan kedua ke lokasi yang sama gagal karena file sudah ada.
    const second = await manager.startReplicateImage(request, admin, 'ip');
    await waitFor(() => events.some((e) => e.id === second.id && e.status === 'error'));
    assert.match(events.filter((e) => e.id === second.id).pop().message, /sudah ada/);
    assert.ok(manager.audit.entries.some((e) => e.action === 'image.replicate' && e.result === 'error'));

    // Dari lokasi kustom kembali ke default juga diperbolehkan.
    await assert.rejects(
      manager.startReplicateImage({ ...request, sourceLocationId: 'loc-ffffffff' }, admin, 'ip'),
      (err) => err instanceof UserError && err.status === 404,
    );
  } finally {
    manager.stop();
  }
});

test('HyperVService meneruskan operasi lokasi storage ke runOps', async () => {
  const calls = [];
  const service = new HyperVService('scripts', {
    agent: { request() {}, dispose() {} },
    runOps: async (payload, timeoutMs, options) => {
      calls.push({ payload, timeoutMs, options });
      switch (payload.op) {
        case 'storage-location-prepare':
          return { rootPath: 'F:\\Hyper-V', volume: { name: 'F:', label: 'X', total: 100, free: 40 } };
        case 'storage-location-facts':
          return { locations: [{ rootPath: 'F:\\Hyper-V', exists: true, volume: { name: 'F:', total: 100, free: 40 } }] };
        case 'storage-location-usage':
          return { vmNames: ['A', ' ', 'B'] };
        case 'image-replicate':
          return { message: 'ok' };
        default:
          return { imagePath: 'F:\\Hyper-V\\Images', images: [] };
      }
    },
  });

  const prepared = await service.prepareStorageLocation('F:\\Hyper-V');
  assert.equal(prepared.rootPath, 'F:\\Hyper-V');
  assert.equal(prepared.volume.used, 60);
  const facts = await service.getStorageLocationFacts(['F:\\Hyper-V']);
  assert.equal(facts[0].exists, true);
  assert.equal(facts[0].volume.free, 40);
  assert.deepEqual((await service.getStorageLocationUsage('F:\\Hyper-V')).vmNames, ['A', 'B']);
  await service.replicateImage({ imageId: 'a/disk.vhdx', sourceRoot: 'D:\\H', targetRoot: 'F:\\H' });
  await service.getImages('F:\\Hyper-V');
  await service.getImages();

  assert.deepEqual(calls.map((c) => c.payload), [
    { op: 'storage-location-prepare', rootPath: 'F:\\Hyper-V' },
    { op: 'storage-location-facts', rootPaths: ['F:\\Hyper-V'] },
    { op: 'storage-location-usage', rootPath: 'F:\\Hyper-V' },
    { op: 'image-replicate', imageId: 'a/disk.vhdx', sourceRoot: 'D:\\H', targetRoot: 'F:\\H' },
    { op: 'image-list', rootPath: 'F:\\Hyper-V' },
    { op: 'image-list' },
  ]);
  assert.equal(calls[3].timeoutMs, 1800000);
  assert.deepEqual(calls[3].options, { write: true });
  assert.deepEqual(calls[5].options, { write: false });
});

async function startServer() {
  const dir = makeTempDir('hv-loc-http-');
  const publicDir = path.join(dir, 'public');
  fs.mkdirSync(publicDir, { recursive: true });
  fs.writeFileSync(path.join(publicDir, 'index.html'), '<!doctype html><p>x</p>', 'utf8');
  const users = new UserStore(path.join(dir, 'users.json'));
  users.add('admin', 'admin', 'AdminPass123');
  users.add('viewer', 'viewer', 'ViewerPass123');
  const config = makeTestConfig();
  const audit = new AuditLog(path.join(dir, 'audit.log'), {
    maxBytes: config.auditMaxBytes,
    maxFiles: config.auditMaxFiles,
  });
  const sessions = new SessionStore(config.sessionTtlHours * 3600 * 1000);
  const service = new FakeVmService({ id: 'local' });
  const manager = new Manager({ service, audit, config, hostId: null });
  const app = createRequestHandler({ config, users, sessions, audit, manager, publicDir, heartbeatMs: 60000 });
  const server = http.createServer(app.handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    port: server.address().port,
    manager,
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

function call(port, { method = 'GET', urlPath, headers = {}, body }) {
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
          resolve({ status: res.statusCode, headers: res.headers, json });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function loginAs(port, username, password) {
  const res = await call(port, {
    method: 'POST',
    urlPath: '/api/login',
    headers: CSRF,
    body: { username, password },
  });
  const header = res.headers['set-cookie'];
  const text = Array.isArray(header) ? header.join('\n') : String(header || '');
  const match = text.match(/hv_session=([^;]+)/);
  return `hv_session=${match[1]}`;
}

test('integration HTTP: lokasi storage, image per lokasi, dan replikasi hanya untuk admin', async () => {
  const ctx = await startServer();
  try {
    const viewer = await loginAs(ctx.port, 'viewer', 'ViewerPass123');
    for (const spec of [
      { method: 'GET', urlPath: '/api/storage/locations' },
      { method: 'POST', urlPath: '/api/storage/locations', body: { label: 'A', rootPath: 'F:\\H' } },
      { method: 'DELETE', urlPath: '/api/storage/locations/loc-1' },
      { method: 'POST', urlPath: '/api/images/replicate', body: {} },
    ]) {
      const res = await call(ctx.port, { ...spec, headers: { ...CSRF, cookie: viewer } });
      assert.equal(res.status, 403, `${spec.method} ${spec.urlPath}`);
    }

    const cookie = await loginAs(ctx.port, 'admin', 'AdminPass123');
    const headers = { ...CSRF, cookie };

    const noCsrf = await call(ctx.port, {
      method: 'POST',
      urlPath: '/api/storage/locations',
      headers: { cookie },
      body: { label: 'SSD-F', rootPath: 'F:\\Hyper-V' },
    });
    assert.equal(noCsrf.status, 403);

    const bad = await call(ctx.port, {
      method: 'POST',
      urlPath: '/api/storage/locations',
      headers,
      body: { label: 'bad;label', rootPath: 'F:\\Hyper-V' },
    });
    assert.equal(bad.status, 400);

    const added = await call(ctx.port, {
      method: 'POST',
      urlPath: '/api/storage/locations',
      headers,
      body: { label: 'SSD-F', rootPath: 'F:\\Hyper-V' },
    });
    assert.equal(added.status, 201);
    const locationId = added.json.location.id;

    const dup = await call(ctx.port, {
      method: 'POST',
      urlPath: '/api/storage/locations',
      headers,
      body: { label: 'SSD-F', rootPath: 'G:\\Hyper-V' },
    });
    assert.equal(dup.status, 409);

    const list = await call(ctx.port, { urlPath: '/api/storage/locations', headers: { cookie } });
    assert.equal(list.status, 200);
    assert.deepEqual(list.json.locations.map((item) => item.label), ['Default (D:)', 'SSD-F']);

    const emptyF = await call(ctx.port, {
      urlPath: `/api/images?location=${encodeURIComponent(locationId)}`,
      headers: { cookie },
    });
    assert.equal(emptyF.status, 200);
    assert.equal(emptyF.json.images.length, 0);
    assert.equal(emptyF.json.locationId, locationId);

    const unknown = await call(ctx.port, { urlPath: '/api/images?location=loc-ffffffff', headers: { cookie } });
    assert.equal(unknown.status, 404);

    const replicate = await call(ctx.port, {
      method: 'POST',
      urlPath: '/api/images/replicate',
      headers,
      body: {
        imageId: 'ubuntu-server-24.04-lts/disk.vhdx',
        sourceLocationId: 'default',
        targetLocationId: locationId,
      },
    });
    assert.equal(replicate.status, 202);
    assert.equal(replicate.json.job.kind, 'image-replicate');
    await waitFor(() => ctx.manager.getJobs().some((job) => job.id === replicate.json.job.id && job.status === 'done'));

    const copied = await call(ctx.port, {
      urlPath: `/api/images?location=${encodeURIComponent(locationId)}`,
      headers: { cookie },
    });
    assert.equal(copied.json.images.length, 1);

    const sameLocation = await call(ctx.port, {
      method: 'POST',
      urlPath: '/api/images/replicate',
      headers,
      body: { imageId: 'a.vhdx', sourceLocationId: locationId, targetLocationId: locationId },
    });
    assert.equal(sameLocation.status, 400);

    const removed = await call(ctx.port, {
      method: 'DELETE',
      urlPath: `/api/storage/locations/${encodeURIComponent(locationId)}`,
      headers,
    });
    assert.equal(removed.status, 200);
    const gone = await call(ctx.port, {
      method: 'DELETE',
      urlPath: `/api/storage/locations/${encodeURIComponent(locationId)}`,
      headers,
    });
    assert.equal(gone.status, 404);
  } finally {
    await ctx.close();
  }
});
