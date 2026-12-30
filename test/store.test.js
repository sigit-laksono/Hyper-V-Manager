import { test } from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../web/src/store.js';

const emptyDetails = () => ({ vmName: null, loading: false, error: null, data: null, seq: 0 });

function installWindow(url = '/') {
  const parsed = new URL(url, 'http://localhost');
  const location = {
    pathname: parsed.pathname,
    search: parsed.search,
    hash: parsed.hash,
  };
  const apply = (next) => {
    const target = new URL(String(next || '/'), 'http://localhost');
    location.pathname = target.pathname;
    location.search = target.search;
    location.hash = target.hash;
  };
  const listeners = new Map();
  const window = {
    location,
    history: {
      pushState(_state, _title, next) {
        apply(next);
      },
      replaceState(_state, _title, next) {
        apply(next);
      },
      back() {},
    },
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    removeEventListener(type) {
      listeners.delete(type);
    },
    scrollTo() {},
  };
  globalThis.window = window;
  return { window, location, listeners };
}

function resetStore({
  role = 'admin',
  page = 'dashboard',
  vms = [],
  drawerVm = null,
  details = null,
  presence = null,
  updatedAt = null,
} = {}) {
  store.teardownLive();
  store.set({
    boot: 'ready',
    bootError: '',
    page,
    me: { username: 'Admin', role },
    version: '1.0.0',
    hosts: [],
    selectedHostId: 'local',
    hostStates: {},
    state: {
      hostId: 'local',
      host: null,
      vms,
      locks: {},
      updatedAt,
      agentOk: true,
      agentError: null,
    },
    presence: presence || { online: 0, connections: 0, users: [] },
    activity: [],
    query: '',
    filter: 'all',
    sort: 'name',
    dir: 'asc',
    conn: 'connecting',
    drawerVm,
    details: details || emptyDetails(),
    modal: null,
    modalBusy: false,
    pending: new Set(),
    selection: new Set(),
    selectMode: false,
    bulkBusy: false,
    lastDrawerSig: '',
    sessionLostFlag: false,
  });
  store.setToastFn(() => {});
  store.fetchDetails = () => {};
  store.fetchVmMetrics = () => {};
  store.refreshDrawerIfNeeded = () => {};
}

function cleanup(t) {
  t.after(() => {
    store.teardownLive();
    delete globalThis.window;
    delete globalThis.EventSource;
  });
}

class FakeEventSource {
  static CLOSED = 2;
  static instances = [];

  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.listeners = new Map();
    FakeEventSource.instances.push(this);
  }

  addEventListener(type, fn) {
    const list = this.listeners.get(type) || [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  close() {
    this.readyState = FakeEventSource.CLOSED;
  }

  emit(type, data) {
    for (const fn of this.listeners.get(type) || []) {
      fn({ data: JSON.stringify(data) });
    }
  }
}

function connectFakeEventSource(t, url = '/') {
  installWindow(url);
  FakeEventSource.instances = [];
  globalThis.EventSource = FakeEventSource;
  resetStore();
  store.connectEvents();
  const first = store.es;
  assert.ok(first, 'EventSource pertama harus dibuat');
  store.teardownLive();
  store.connectEvents();
  const current = store.es;
  assert.ok(current && current !== first, 'EventSource lama harus diganti');
  cleanup(t);
  return { first, current };
}

test('STATE-02: role sendiri mengikuti presence dan kontrol admin dibersihkan', (t) => {
  installWindow('/#users');
  cleanup(t);
  resetStore({
    role: 'admin',
    page: 'users',
    presence: {
      online: 2,
      connections: 2,
      users: [
        { username: 'Admin', role: 'admin' },
        { username: 'Viewer', role: 'viewer' },
      ],
    },
  });
  store.set({
    modal: { kind: 'createUser' },
    modalBusy: true,
    selection: new Set(['vm-1']),
    selectMode: true,
    bulkBusy: true,
  });

  store.applyPresence({
    online: 2,
    connections: 2,
    users: [
      { username: 'admin', role: 'viewer' },
      { username: 'Viewer', role: 'admin' },
    ],
  });

  assert.equal(store.state.me.role, 'viewer');
  assert.equal(store.state.page, 'dashboard');
  assert.equal(store.state.modal, null);
  assert.equal(store.state.modalBusy, false);
  assert.equal(store.state.selectMode, false);
  assert.equal(store.state.bulkBusy, false);
  assert.equal(store.state.selection.size, 0);
  assert.equal(globalThis.window.location.hash, '#dashboard');
});

test('STATE-02: promosi viewer menjadi admin tetap menormalisasi halaman saat ini', (t) => {
  installWindow('/#vms');
  cleanup(t);
  resetStore({ role: 'viewer', page: 'vms' });

  store.applyPresence({
    online: 1,
    connections: 1,
    users: [{ username: 'ADMIN', role: 'admin' }],
  });

  assert.equal(store.state.me.role, 'admin');
  assert.equal(store.state.page, 'vms');
});

test('STATE-02: role disinkronkan walau ringkasan presence tidak berubah', (t) => {
  installWindow('/#users');
  cleanup(t);
  const presence = {
    online: 1,
    connections: 1,
    users: [{ username: 'Admin', role: 'viewer' }],
  };
  resetStore({ role: 'admin', page: 'users', presence });

  store.applyPresence(presence);

  assert.equal(store.state.me.role, 'viewer');
  assert.equal(store.state.page, 'dashboard');
});

test('STATE-03: semua event dari EventSource lama diabaikan', (t) => {
  const { first, current } = connectFakeEventSource(t);
  store.set({ page: 'dashboard', state: { ...store.state.state, vms: [] } });

  first.emit('state', {
    hostId: 'local',
    vms: [{ name: 'VM-Lama' }],
    updatedAt: '2026-01-01T00:00:00.000Z',
  });
  first.emit('presence', {
    online: 99,
    connections: 99,
    users: [{ username: 'Admin', role: 'viewer' }],
  });
  first.emit('activity', { id: 'old-event' });

  assert.equal(store.state.state.vms.length, 0);
  assert.equal(store.state.presence.online, 0);
  assert.equal(store.state.me.role, 'admin');
  assert.equal(store.state.activity.length, 0);

  first.listeners.get('expired')[0]();

  assert.equal(store.es, current);
  assert.equal(store.state.me.username, 'Admin');
  assert.equal(store.state.sessionLostFlag, false);

  current.listeners.get('expired')[0]();
  assert.equal(store.state.me, null);
  assert.equal(store.state.sessionLostFlag, true);
});

test('STATE-04: popstate deep link VM menormalkan halaman dan hash ke vms', (t) => {
  installWindow('/?vm=VM1#dashboard');
  cleanup(t);
  resetStore({ page: 'dashboard', vms: [{ name: 'VM1', state: 'Off' }] });

  store.onPopState({ state: { hvDrawer: false } });

  assert.equal(store.state.page, 'vms');
  assert.equal(store.state.drawerVm, 'VM1');
  assert.equal(globalThis.window.location.hash, '#vms');
  assert.equal(globalThis.window.location.search, '?vm=VM1');
});

test('STATE-04: popstate VM yang sudah terbuka tetap memulihkan halaman vms', (t) => {
  installWindow('/?vm=VM1#dashboard');
  cleanup(t);
  resetStore({
    page: 'dashboard',
    vms: [{ name: 'VM1', state: 'Off' }],
    drawerVm: 'VM1',
    details: { vmName: 'VM1', loading: false, error: null, data: {}, seq: 1 },
  });

  store.onPopState({ state: { hvDrawer: true } });

  assert.equal(store.state.page, 'vms');
  assert.equal(store.state.drawerVm, 'VM1');
  assert.equal(globalThis.window.location.hash, '#vms');
});

test('STATE-04: popstate VM yang sudah hilang menutup drawer dan membersihkan URL', (t) => {
  installWindow('/?vm=Ghost#dashboard');
  cleanup(t);
  resetStore({
    page: 'vms',
    vms: [{ name: 'VM1', state: 'Off' }],
    drawerVm: 'Ghost',
    details: { vmName: 'Ghost', loading: false, error: null, data: null, seq: 1 },
  });

  store.onPopState({ state: { hvDrawer: true } });

  assert.equal(store.state.drawerVm, null);
  assert.equal(globalThis.window.location.search, '');
  assert.equal(globalThis.window.location.hash, '#dashboard');
});

test('STATE-04: back/forward memulihkan drawer dan halaman secara konsisten', (t) => {
  installWindow('/?vm=VM1#vms');
  cleanup(t);
  resetStore({ page: 'vms', vms: [{ name: 'VM1', state: 'Off' }] });

  store.onPopState({ state: { hvDrawer: true } });
  assert.equal(store.state.drawerVm, 'VM1');
  assert.equal(store.state.page, 'vms');

  globalThis.window.history.replaceState({}, '', '/#dashboard');
  store.onPopState({ state: null });
  assert.equal(store.state.drawerVm, null);
  assert.equal(store.state.page, 'dashboard');

  globalThis.window.history.replaceState({}, '', '/?vm=VM1#vms');
  store.onPopState({ state: { hvDrawer: true } });
  assert.equal(store.state.drawerVm, 'VM1');
  assert.equal(store.state.page, 'vms');
  assert.equal(globalThis.window.location.hash, '#vms');
});

test('STATE-04: restoreUrlState deep link ?vm=X#dashboard membuka VM di halaman vms', async (t) => {
  installWindow('/?vm=VM1#dashboard');
  cleanup(t);
  resetStore({
    page: 'dashboard',
    vms: [{ name: 'VM1', state: 'Off' }],
    updatedAt: '2026-01-01T00:00:00.000Z',
  });

  await store.restoreUrlState(Promise.resolve());

  assert.equal(store.state.page, 'vms');
  assert.equal(store.state.drawerVm, 'VM1');
  assert.equal(globalThis.window.location.hash, '#vms');
  assert.equal(globalThis.window.location.search, '?vm=VM1');
});

test('STATE-04: restoreUrlState VM hilang membersihkan parameter vm', async (t) => {
  installWindow('/?vm=Ghost#dashboard');
  cleanup(t);
  resetStore({
    page: 'dashboard',
    vms: [{ name: 'VM1', state: 'Off' }],
    updatedAt: '2026-01-01T00:00:00.000Z',
  });

  await store.restoreUrlState(Promise.resolve());

  assert.equal(store.state.drawerVm, null);
  assert.equal(globalThis.window.location.search, '');
  assert.equal(globalThis.window.location.hash, '#dashboard');
});

test('createVm mengirim job deploy ke /vms/jobs dan langsung menutup modal', async (t) => {
  installWindow('/');
  cleanup(t);
  resetStore();
  const toasts = [];
  store.setToastFn((toast) => toasts.push(toast));
  store.set({ modal: { kind: 'create', error: null }, modalBusy: false });

  const calls = [];
  const job = {
    id: 'job-1',
    kind: 'vm-create',
    hostId: 'local',
    vmName: 'Lab-1',
    status: 'running',
    user: 'Admin',
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: null,
    message: "Creating VM 'Lab-1'…",
  };
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, method: opts.method, body: JSON.parse(opts.body) });
    return { ok: true, status: 202, text: async () => JSON.stringify({ job }) };
  };
  t.after(() => {
    delete globalThis.fetch;
  });

  const ok = await store.createVm({ name: 'Lab-1' });

  assert.equal(ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/hosts/local/vms/jobs');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].body.name, 'Lab-1');
  assert.equal(store.state.modal, null);
  assert.equal(store.state.modalBusy, false);
  assert.equal(store.state.jobs.length, 1);
  assert.equal(store.state.jobs[0].status, 'running');
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].type, 'info');
});

test('event SSE jobs/job memperbarui status dan memberi notifikasi saat selesai', (t) => {
  installWindow('/');
  cleanup(t);
  resetStore();
  const toasts = [];
  store.setToastFn((toast) => toasts.push(toast));
  const running = {
    id: 'job-1',
    kind: 'vm-create',
    hostId: 'local',
    vmName: 'Lab-1',
    status: 'running',
    user: 'admin',
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: null,
    message: "Creating VM 'Lab-1'…",
  };

  store.applyJobsList([running]);
  assert.equal(store.state.jobs.length, 1);

  // Event running ulang bukan transisi selesai -> tidak ada toast.
  store.upsertJob({ ...running });
  assert.equal(toasts.length, 0);

  store.upsertJob({
    ...running,
    status: 'done',
    finishedAt: '2026-01-01T00:03:00.000Z',
    message: "VM 'Lab-1' was created.",
  });
  assert.equal(store.state.jobs[0].status, 'done');
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].type, 'info');

  // Event done berulang tidak menghasilkan toast ganda.
  store.upsertJob({
    ...running,
    status: 'done',
    finishedAt: '2026-01-01T00:03:00.000Z',
    message: "VM 'Lab-1' was created.",
  });
  assert.equal(toasts.length, 1);

  store.upsertJob({
    ...running,
    id: 'job-2',
    vmName: 'Lab-2',
    status: 'running',
  });
  store.upsertJob({
    ...running,
    id: 'job-2',
    vmName: 'Lab-2',
    status: 'error',
    finishedAt: '2026-01-01T00:01:00.000Z',
    message: 'VHD storage folder not found.',
  });
  assert.equal(store.state.jobs.length, 2);
  assert.equal(toasts.length, 2);
  assert.equal(toasts[1].type, 'error');

  store.dismissJob('job-1');
  assert.deepEqual(
    store.state.jobs.map((job) => job.id),
    ['job-2'],
  );
});

test('STATE-03: event jobs dari EventSource lama diabaikan', (t) => {
  const { first, current } = connectFakeEventSource(t);
  store.applyJobsList([]);

  first.emit('jobs', {
    jobs: [{ id: 'job-old', hostId: 'local', vmName: 'Old', status: 'running' }],
  });
  first.emit('job', { id: 'job-old', hostId: 'local', vmName: 'Old', status: 'done' });
  assert.equal(store.state.jobs.length, 0);

  current.emit('job', {
    id: 'job-new',
    hostId: 'local',
    vmName: 'New',
    status: 'running',
    startedAt: '2026-01-01T00:00:00.000Z',
  });
  assert.equal(store.state.jobs.length, 1);
  assert.equal(store.state.jobs[0].id, 'job-new');
});

test('openCreateModal hanya untuk admin dan navigate menutup halaman Create VM', (t) => {
  installWindow('/#vms');
  cleanup(t);
  resetStore({ page: 'vms', role: 'viewer' });
  store.openCreateModal();
  assert.equal(store.state.modal, null);

  resetStore({ page: 'vms', role: 'admin' });
  store.set({
    switches: { loaded: true, loading: false, error: null, list: [] },
    images: { loaded: true, loading: false, error: null, list: [], imagePath: '' },
  });
  store.openCreateModal('img-1');
  assert.equal(store.state.modal.kind, 'create');
  assert.equal(store.state.modal.imageId, 'img-1');

  store.navigate('dashboard');
  assert.equal(store.state.page, 'dashboard');
  assert.equal(store.state.modal, null);
  assert.equal(store.state.modalBusy, false);
});

test('navigate ke halaman yang sama dan popstate menutup halaman Create VM', (t) => {
  installWindow('/#vms');
  cleanup(t);
  resetStore({ page: 'vms' });
  store.set({ modal: { kind: 'create', error: null }, modalBusy: false });
  store.navigate('vms');
  assert.equal(store.state.page, 'vms');
  assert.equal(store.state.modal, null);

  store.set({ page: 'vms', modal: { kind: 'create', error: null }, modalBusy: false });
  store.onPopState({ state: {} });
  assert.equal(store.state.modal, null);
  assert.equal(store.state.modalBusy, false);
});

function freshImagesState(extra = {}) {
  return {
    jobs: [],
    images: { loaded: false, loading: false, error: null, locationId: 'default', imagePath: '', list: [], ...extra },
    storageLocations: { loaded: true, loading: false, error: null, list: [] },
  };
}

test('loadImages memuat katalog per lokasi dan mengabaikan respons lama', async (t) => {
  installWindow('/');
  cleanup(t);
  resetStore();
  store.set(freshImagesState());

  const urls = [];
  const resolvers = [];
  globalThis.fetch = (url) => {
    urls.push(url);
    return new Promise((resolve) => {
      resolvers.push((body) => resolve({ ok: true, status: 200, text: async () => JSON.stringify(body) }));
    });
  };
  t.after(() => {
    delete globalThis.fetch;
  });

  const first = store.loadImages('loc-1');
  const second = store.loadImages('loc-2');
  assert.equal(store.state.images.locationId, 'loc-2');
  assert.equal(store.state.images.loaded, false);
  assert.deepEqual(urls, [
    '/api/hosts/local/images?location=loc-1',
    '/api/hosts/local/images?location=loc-2',
  ]);

  resolvers[1]({ imagePath: 'G:\\H\\Images', images: [{ id: 'b.vhdx', name: 'b' }] });
  await second;
  resolvers[0]({ imagePath: 'F:\\H\\Images', images: [{ id: 'a.vhdx', name: 'a' }] });
  await first;
  assert.equal(store.state.images.imagePath, 'G:\\H\\Images');
  assert.deepEqual(store.state.images.list.map((image) => image.id), ['b.vhdx']);

  const third = store.loadImages('default');
  assert.equal(urls[2], '/api/hosts/local/images');
  resolvers[2]({ imagePath: 'D:\\H\\Images', images: [] });
  await third;
  assert.equal(store.state.images.locationId, 'default');
  assert.equal(store.state.images.loaded, true);
});

test('replicateImage mengirim lokasi sumber dan tujuan lalu mencatat job', async (t) => {
  installWindow('/');
  cleanup(t);
  resetStore();
  const toasts = [];
  store.setToastFn((toast) => toasts.push(toast));
  store.set(freshImagesState({ locationId: 'loc-1', loaded: true }));
  store.openReplicateModal({ id: 'ubuntu/disk.vhdx', name: 'ubuntu' });
  assert.equal(store.state.modal.kind, 'replicate');
  assert.equal(store.state.modal.sourceLocationId, 'loc-1');

  const calls = [];
  const job = {
    id: 'job-9',
    kind: 'image-replicate',
    hostId: 'local',
    vmName: '',
    imageName: 'ubuntu',
    sourceLabel: 'SSD-F',
    targetLabel: 'G',
    status: 'running',
    user: 'Admin',
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: null,
    message: 'Copying',
  };
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, method: opts.method, body: JSON.parse(opts.body) });
    return { ok: true, status: 202, text: async () => JSON.stringify({ job }) };
  };
  t.after(() => {
    delete globalThis.fetch;
  });

  assert.equal(await store.replicateImage('loc-2'), true);
  assert.equal(calls[0].url, '/api/hosts/local/images/replicate');
  assert.deepEqual(calls[0].body, {
    imageId: 'ubuntu/disk.vhdx',
    sourceLocationId: 'loc-1',
    targetLocationId: 'loc-2',
  });
  assert.equal(store.state.modal, null);
  assert.equal(store.state.jobs[0].kind, 'image-replicate');
  assert.equal(toasts[0].type, 'info');

  // Job selesai: toast khusus image, bukan "VM created".
  store.setToastFn((toast) => toasts.push(toast));
  store.loadImages = () => {};
  store.upsertJob({ ...job, status: 'done', message: 'Image copied.', finishedAt: '2026-01-01T00:01:00.000Z' });
  const last = toasts[toasts.length - 1];
  assert.equal(last.type, 'info');
  assert.equal([].concat(last.body.props.children)[0].props.children, 'Image copied');
});

test('openCreateModal tanpa image kembali ke lokasi default, dengan image mempertahankan lokasi', (t) => {
  installWindow('/');
  cleanup(t);
  resetStore();
  const loaded = [];
  store.loadImages = (location) => loaded.push(location);
  store.loadSwitches = () => {};
  store.loadStorageLocations = () => {};
  store.set({
    switches: { loaded: true, loading: false, error: null, list: [] },
    ...freshImagesState({ locationId: 'loc-1', loaded: true }),
  });

  store.openCreateModal('a.vhdx');
  assert.deepEqual(loaded, []);
  store.closeModal();
  store.openCreateModal();
  assert.deepEqual(loaded, ['default']);
});