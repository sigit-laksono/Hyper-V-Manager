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