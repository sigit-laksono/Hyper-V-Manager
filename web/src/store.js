import { createElement } from 'react';
import {
  api,
  configureApi,
  VM_ACTION_TIMEOUT_MS,
  VM_LONG_OPERATION_TIMEOUT_MS,
} from './api.js';
import { actionLabel, CONFIRM_ACTIONS, FILTERS } from './constants.js';
import { DEFAULT_PAGE, normalizePage, pageHash, readPageFromHash } from './navigation.js';
import { deepEqual, reconcileLocks, reconcileVmList } from './reconcile.js';
import { buildSearch, defaultSortDir, readUrlState, SORT_KEYS } from './urlState.js';

const BULK_ACTION_STATES = {
  start: ['Off', 'Saved'],
  shutdown: ['Running'],
  pause: ['Running'],
  resume: ['Paused'],
};

const BULK_CONCURRENCY = 3;

const ACTION_SUCCESS_TITLE = {
  start: 'VM started',
  shutdown: 'Shutdown sent',
  turnoff: 'VM turned off',
  restart: 'VM restarted',
  reset: 'VM reset',
  pause: 'VM paused',
  resume: 'VM resumed',
  save: 'VM saved',
};

const emptyState = () => ({
  hostId: null,
  host: null,
  vms: [],
  locks: {},
  updatedAt: null,
  agentOk: false,
  agentError: null,
});

const emptyDetails = () => ({ vmName: null, loading: false, error: null, data: null, seq: 0 });
const emptySwitches = () => ({ loaded: false, loading: false, error: null, list: [] });
const DEFAULT_LOCATION_ID = 'default';
const emptyImages = () => ({
  loaded: false,
  loading: false,
  error: null,
  locationId: DEFAULT_LOCATION_ID,
  imagePath: '',
  list: [],
});
const emptyStorageLocations = () => ({ loaded: false, loading: false, error: null, list: [] });
// Riwayat metrik: host + per VM. `seq` mencegah respons lama menimpa data baru.
const emptyHostMetrics = () => ({ loading: false, error: null, points: [], intervalMs: 0, rangeMs: 0, fetchedAt: 0 });
const emptyVmMetrics = () => ({
  loading: false,
  error: null,
  points: [],
  intervalMs: 0,
  rangeMs: 0,
  fetchedAt: 0,
});
const METRICS_RANGE = '15m';
const HOST_METRICS_REFRESH_MS = 15000;

const initialState = () => ({
  boot: 'loading',
  bootError: '',
  page: DEFAULT_PAGE,
  me: null,
  version: '',
  loginInfo: '',
  loginError: '',
  loggingIn: false,
  hosts: [],
  selectedHostId: null,
  hostStates: {},
  state: emptyState(),
  presence: { online: 0, connections: 0, users: [] },
  activity: [],
  query: '',
  filter: 'all',
  sort: 'name',
  dir: 'asc',
  conn: 'connecting',
  drawerVm: null,
  details: emptyDetails(),
  modal: null,
  modalBusy: false,
  jobs: [],
  pending: new Set(),
  selection: new Set(),
  selectMode: false,
  bulkBusy: false,
  switches: emptySwitches(),
  images: emptyImages(),
  storageLocations: emptyStorageLocations(),
  metrics: { host: emptyHostMetrics(), vms: {} },
  lastDrawerSig: '',
  sessionLostFlag: false,
});

class AppStore {
  constructor() {
    this.state = initialState();
    this.version = 0;
    this.listeners = new Set();
    this.es = null;
    this.retryTimer = null;
    this.retryAttempt = 0;
    this.detailSeq = 0;
    this.metricsSeq = 0;
    this.imagesSeq = 0;
    this.locationsSeq = 0;
    this.vmMetricsSeq = new Map();
    this.metricsTimer = null;
    this.showToast = null;
    this.drawerPushed = false;
    this.urlSyncInstalled = false;
  }

  getState = () => this.state;

  getVersion = () => this.version;

  subscribe = (fn) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  set(patch) {
    const next = typeof patch === 'function' ? patch(this.state) : patch;
    this.state = { ...this.state, ...next };
    this.version += 1;
    for (const fn of [...this.listeners]) fn();
  }

  setToastFn(fn) {
    this.showToast = fn;
  }

  // ---- toast ---------------------------------------------------------------
  toast(type, title, msg = '') {
    if (!this.showToast) {
      console.log(`[toast:${type}] ${title}${msg ? ` - ${msg}` : ''}`);
      return;
    }
    const body = createElement(
      'span',
      { className: 'toast-body' },
      createElement('span', { className: 'toast-title' }, title),
      msg ? createElement('span', { className: 'toast-msg' }, msg) : null,
    );
    this.showToast({
      type: type === 'error' ? 'error' : 'info',
      body,
      isAutoHide: true,
      autoHideDuration: 5500,
    });
  }

  // ---- helper baca state ---------------------------------------------------
  getHostId() {
    return (
      this.state.selectedHostId ||
      this.state.state?.hostId ||
      this.state.hosts.find((h) => h.isDefault)?.id ||
      this.state.hosts[0]?.id ||
      'local'
    );
  }

  hostApi(path, hostId = this.getHostId()) {
    return `/api/hosts/${encodeURIComponent(hostId)}${path}`;
  }

  selectedHost() {
    const id = this.getHostId();
    return this.state.hosts.find((h) => h.id === id) || null;
  }

  findVm(vmName) {
    const key = String(vmName ?? '').toLowerCase();
    return (this.state.state.vms || []).find((v) => String(v.name).toLowerCase() === key) || null;
  }

  getLock(vmName) {
    const locks = this.state.state.locks || {};
    const key = String(vmName).toLowerCase();
    const hostId = this.state.selectedHostId || this.state.state?.hostId;
    return (hostId && locks[`${hostId}:${key}`]) || locks[key] || null;
  }

  isBusy(vmName) {
    const key = String(vmName).toLowerCase();
    return Boolean(this.getLock(vmName)) || this.state.pending.has(key);
  }

  addPending(key) {
    const pending = new Set(this.state.pending);
    pending.add(key);
    this.set({ pending });
  }

  removePending(key) {
    const pending = new Set(this.state.pending);
    pending.delete(key);
    this.set({ pending });
  }

  // ---- sinkronisasi URL ----------------------------------------------------
  installUrlSync() {
    if (this.urlSyncInstalled || typeof window === 'undefined') return;
    this.urlSyncInstalled = true;
    window.addEventListener('popstate', this.onPopState);
    window.addEventListener('hashchange', this.onHashChange);
  }

  syncUrl({ push = false } = {}) {
    if (typeof window === 'undefined') return;
    const { query, filter, sort, dir, drawerVm, page, hosts, selectedHostId } = this.state;
    const host = hosts.length > 1 ? selectedHostId : null;
    const search = buildSearch({ q: query, status: filter, sort, dir, vm: drawerVm, host });
    const next = `${window.location.pathname}${search}${pageHash(page)}`;
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (current === next) return;
    const historyState = { hvDrawer: Boolean(push) || this.drawerPushed, hvPage: page };
    try {
      if (push) window.history.pushState(historyState, '', next);
      else window.history.replaceState(historyState, '', next);
    } catch {
      // History API tidak tersedia/dibatasi; state UI tetap jalan.
    }
  }

  navigate(page) {
    if (!this.state.me) return;
    const next = normalizePage(page, this.state.me.role);
    const createOpen = this.state.modal?.kind === 'create';
    if (next === this.state.page) {
      if (createOpen) this.set({ modal: null, modalBusy: false });
      if (next === 'vms' && this.state.drawerVm) {
        this.closeDrawer();
        return;
      }
      this.syncUrl();
      return;
    }
    this.drawerPushed = false;
    this.set({
      page: next,
      selection: new Set(),
      selectMode: false,
      drawerVm: null,
      lastDrawerSig: '',
      details: { ...emptyDetails(), seq: this.detailSeq },
      ...(createOpen ? { modal: null, modalBusy: false } : {}),
    });
    this.syncUrl({ push: true });
  }

  onHashChange = () => {
    if (!this.state.me) return;
    const raw = readPageFromHash(window.location.hash);
    const page = normalizePage(raw, this.state.me.role);
    if (page === this.state.page && raw === page) return;
    const pageChanged = page !== this.state.page;
    const createOpen = this.state.modal?.kind === 'create';
    this.drawerPushed = false;
    this.set({
      page,
      ...(pageChanged ? { selection: new Set(), selectMode: false } : {}),
      ...(createOpen ? { modal: null, modalBusy: false } : {}),
      ...(pageChanged && this.state.drawerVm
        ? {
            drawerVm: null,
            lastDrawerSig: '',
            details: { ...emptyDetails(), seq: this.detailSeq },
          }
        : {}),
    });
    this.syncUrl();
  };

  onPopState = (event) => {
    if (!this.state.me) return;
    const url = readUrlState();
    if (url.host && url.host !== this.state.selectedHostId) {
      this.switchHost(url.host, { sync: false });
    }
    const rawPage = readPageFromHash(window.location.hash);
    const page = normalizePage(rawPage, this.state.me.role);
    const pageChanged = page !== this.state.page;
    const createOpen = this.state.modal?.kind === 'create';
    this.set({
      query: url.q,
      filter: url.status,
      sort: url.sort,
      dir: url.dir,
      page,
      selection: new Set(),
      ...(pageChanged ? { selectMode: false } : {}),
      ...(createOpen ? { modal: null, modalBusy: false } : {}),
    });

    if (url.vm) {
      const vm = this.findVm(url.vm);
      if (!vm) {
        if (this.state.drawerVm) this.closeDrawerInternal();
        this.drawerPushed = false;
        this.toast('info', 'VM not found', `VM '${url.vm}' no longer exists on this host.`);
        this.syncUrl();
        return;
      }
      this.drawerPushed = Boolean(event?.state?.hvDrawer);
      const openName = String(this.state.drawerVm || '').toLowerCase();
      const sameOpen = openName === String(vm.name).toLowerCase() && !this.state.details.error;
      if (!sameOpen || this.state.page !== 'vms') this.openDrawerInternal(vm.name);
      // openDrawerInternal() memaksa halaman 'vms' untuk deep link VM, jadi URL
      // harus dinormalisasi setelahnya (mis. ?vm=X#dashboard -> ?vm=X#vms).
      this.syncUrl();
      return;
    }

    this.drawerPushed = false;
    if (this.state.drawerVm) this.closeDrawerInternal();
    this.syncUrl();
  };

  async restoreUrlState(ready) {
    const url = readUrlState();
    this.set({
      query: url.q,
      filter: url.status,
      sort: url.sort,
      dir: url.dir,
    });
    if (!url.vm) {
      if (url.host) {
        const me = this.state.me;
        await ready;
        if (!this.state.me || this.state.me !== me) return;
        if (url.host !== this.state.selectedHostId && this.state.hosts.some((h) => h.id === url.host)) {
          this.switchHost(url.host, { sync: false });
          try {
            await this.refreshHostState(url.host);
          } catch {}
          if (!this.state.me || this.state.me !== me) return;
        }
      }
      this.syncUrl();
      return;
    }
    const me = this.state.me;
    await ready;
    if (!this.state.me || this.state.me !== me) return;
    if (url.host && url.host !== this.state.selectedHostId) {
      this.switchHost(url.host, { sync: false });
      try {
        await this.refreshHostState(url.host);
      } catch {}
      if (!this.state.me || this.state.me !== me) return;
    }
    const vm = this.findVm(url.vm);
    if (!vm && this.state.state.updatedAt) {
      this.toast('info', 'VM not found', `VM '${url.vm}' doesn't exist on this host.`);
      this.syncUrl();
      return;
    }
    this.drawerPushed = false;
    this.openDrawerInternal(vm?.name || url.vm);
    this.syncUrl();
  }

  // ---- sesi & auth ---------------------------------------------------------
  resetSession() {
    this.detailSeq = 0;
    this.stopHostMetrics();
    this.vmMetricsSeq.clear();
    this.drawerPushed = false;
    this.set({
      hosts: [],
      selectedHostId: null,
      hostStates: {},
      state: emptyState(),
      presence: { online: 0, connections: 0, users: [] },
      activity: [],
      page: DEFAULT_PAGE,
      query: '',
      filter: 'all',
      sort: 'name',
      dir: 'asc',
      conn: 'connecting',
      drawerVm: null,
      details: emptyDetails(),
      modal: null,
      modalBusy: false,
      jobs: [],
      pending: new Set(),
      selection: new Set(),
      selectMode: false,
      bulkBusy: false,
      switches: emptySwitches(),
      images: emptyImages(),
      storageLocations: emptyStorageLocations(),
      metrics: { host: emptyHostMetrics(), vms: {} },
      lastDrawerSig: '',
      sessionLostFlag: false,
    });
  }

  async boot() {
    this.set({ boot: 'loading', bootError: '' });
    try {
      const me = await api('GET', '/api/me');
      this.resetSession();
      this.set({
        me: me.user,
        version: me.version || '',
        boot: 'ready',
        loginInfo: '',
        loginError: '',
      });
      this.enterApp();
    } catch (err) {
      if (err.status === 401) {
        this.set({ boot: 'ready', me: null });
        return;
      }
      this.set({ boot: 'error', bootError: err.message || "Couldn't connect to the server." });
    }
  }

  async login(username, password) {
    if (this.state.loggingIn) return false;
    if (!username || !password) {
      this.set({ loginError: 'Enter your username and password.' });
      return false;
    }
    this.set({ loggingIn: true, loginError: '' });
    try {
      const res = await api('POST', '/api/login', { username, password });
      this.resetSession();
      this.set({
        me: res.user,
        version: res.version || '',
        loggingIn: false,
        loginInfo: '',
        loginError: '',
      });
      this.enterApp();
      return true;
    } catch (err) {
      this.set({ loggingIn: false, loginError: err.message || "Couldn't sign in." });
      return false;
    }
  }

  async logout() {
    try {
      await api('POST', '/api/logout', {});
    } catch {
      // tetap lanjut ke layar login
    }
    this.teardownLive();
    this.drawerPushed = false;
    this.set({
      me: null,
      loginInfo: 'You have signed out.',
      loginError: '',
      loggingIn: false,
      page: DEFAULT_PAGE,
      hosts: [],
      selectedHostId: null,
      hostStates: {},
      state: emptyState(),
      modal: null,
      modalBusy: false,
      jobs: [],
      drawerVm: null,
      details: emptyDetails(),
      query: '',
      filter: 'all',
      sort: 'name',
      dir: 'asc',
      selection: new Set(),
      selectMode: false,
      bulkBusy: false,
      switches: emptySwitches(),
      images: emptyImages(),
      storageLocations: emptyStorageLocations(),
    });
    this.syncUrl();
  }

  sessionLost(reason) {
    if (this.state.sessionLostFlag) return;
    this.teardownLive();
    this.set({
      sessionLostFlag: true,
      me: null,
      page: DEFAULT_PAGE,
      loginInfo: reason || 'Your session has expired. Please sign in again.',
      loginError: '',
    });
  }

  enterApp() {
    if (typeof window !== 'undefined') {
      const page = normalizePage(readPageFromHash(window.location.hash), this.state.me?.role);
      this.set({ page });
    }
    this.connectEvents();
    const ready = this.refreshAll().catch((err) => {
      if (err.status !== 401 && this.state.me) {
        this.toast('error', "Couldn't load data", err.message || 'Check your connection to the server.');
      }
    });
    this.restoreUrlState(ready);
    this.startHostMetrics();
  }

  // ---- SSE -----------------------------------------------------------------
  teardownLive() {
    if (this.es) {
      try {
        this.es.close();
      } catch {}
      this.es = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.stopHostMetrics();
    this.retryAttempt = 0;
    this.set({ conn: 'connecting' });
  }

  parseEvent(e, fn) {
    let data;
    try {
      data = JSON.parse(e.data);
    } catch {
      return;
    }
    fn(data);
  }

  connectEvents() {
    if (!this.state.me || this.es) return;
    this.set({ conn: 'connecting' });
    const es = new EventSource('/api/events');
    this.es = es;
    es.onopen = () => {
      if (this.es === es) {
        this.retryAttempt = 0;
        this.set({ conn: 'online' });
      }
    };
    es.onerror = () => {
      if (this.es !== es) return;
      if (es.readyState === EventSource.CLOSED) {
        this.es = null;
        this.set({ conn: 'offline' });
        this.scheduleReconnect();
      } else {
        this.set({ conn: 'connecting' });
      }
    };
    es.addEventListener('state', (e) => {
      if (this.es !== es) return;
      this.parseEvent(e, (d) => this.applyState(d));
    });
    es.addEventListener('presence', (e) => {
      if (this.es !== es) return;
      this.parseEvent(e, (d) => this.applyPresence(d));
    });
    es.addEventListener('activity', (e) => {
      if (this.es !== es) return;
      this.parseEvent(e, (d) => this.addActivity(d));
    });
    es.addEventListener('vm-event', (e) => {
      if (this.es !== es) return;
      this.parseEvent(e, (d) => this.onVmEvent(d));
    });
    es.addEventListener('jobs', (e) => {
      if (this.es !== es) return;
      this.parseEvent(e, (d) => this.applyJobsList(d?.jobs));
    });
    es.addEventListener('job', (e) => {
      if (this.es !== es) return;
      this.parseEvent(e, (d) => this.upsertJob(d));
    });
    es.addEventListener('expired', () => {
      if (this.es !== es) return;
      try {
        es.close();
      } catch {}
      this.es = null;
      this.sessionLost('Your session has expired. Please sign in again.');
    });
  }

  scheduleReconnect() {
    if (!this.state.me || this.retryTimer) return;
    const base = Math.min(30000, 1000 * 2 ** Math.min(this.retryAttempt, 5));
    const jitter = Math.floor(Math.random() * Math.min(1000, base * 0.25));
    const delay = base + jitter;
    this.retryAttempt += 1;
    this.retryTimer = setTimeout(async () => {
      this.retryTimer = null;
      if (!this.state.me) return;
      try {
        const me = await api('GET', '/api/me');
        if (!this.state.me || !me?.user) return;
        const page = normalizePage(this.state.page, me.user.role);
        const pageChanged = page !== this.state.page;
        this.set({
          me: me.user,
          ...(pageChanged ? { page, selection: new Set(), selectMode: false } : {}),
        });
        if (pageChanged) this.syncUrl();
        this.connectEvents();
        this.refreshAll().catch(() => {});
      } catch (err) {
        if (err.status === 401) return;
        this.scheduleReconnect();
      }
    }, delay);
  }

  applyHosts(hosts, defaultHostId = null) {
    const list = Array.isArray(hosts) ? hosts : [];
    const valid = new Set(list.map((h) => h.id));
    const url = readUrlState();
    const fromUrl = url.host && valid.has(url.host) ? url.host : null;
    const firstLoad = this.state.hosts.length === 0;
    let selected = firstLoad ? null : this.state.selectedHostId;
    if (!selected || !valid.has(selected)) {
      selected =
        fromUrl ||
        (defaultHostId && valid.has(defaultHostId) ? defaultHostId : null) ||
        list.find((h) => h.isDefault)?.id ||
        list[0]?.id ||
        'local';
    }
    const hostState = this.state.hostStates?.[selected] || null;
    const patch = {
      hosts: list,
      selectedHostId: selected,
    };
    if (hostState) patch.state = hostState;
    else if (this.state.state?.hostId && this.state.state.hostId !== selected) {
      patch.state = { ...emptyState(), hostId: selected };
    }
    this.set(patch);
  }

  switchHost(hostId, { sync = true } = {}) {
    if (!hostId || hostId === this.state.selectedHostId) return false;
    if (!this.state.hosts.some((h) => h.id === hostId)) return false;
    const nextState = this.state.hostStates?.[hostId] || { ...emptyState(), hostId };
    this.drawerPushed = false;
    this.set({
      selectedHostId: hostId,
      state: nextState,
      selection: new Set(),
      selectMode: false,
      drawerVm: null,
      lastDrawerSig: '',
      details: { ...emptyDetails(), seq: this.detailSeq },
      modal: null,
      modalBusy: false,
      switches: emptySwitches(),
      images: emptyImages(),
      storageLocations: emptyStorageLocations(),
      metrics: { host: emptyHostMetrics(), vms: {} },
      pending: new Set(),
      activity: this.state.activity,
    });
    if (sync) this.syncUrl();
    this.refreshHostState(hostId).catch(() => {});
    this.refreshJobs(hostId);
    this.fetchHostMetrics();
    return true;
  }

  selectHost(hostId) {
    if (!this.switchHost(hostId)) return;
  }

  async refreshHostState(hostId = this.getHostId()) {
    const st = await api('GET', this.hostApi('/state', hostId));
    if (!this.state.me) return;
    if (st && typeof st === 'object') this.applyState({ ...st, hostId: st.hostId || hostId });
  }

  applyState(st) {
    if (!st || typeof st !== 'object') return;
    const hostId = String(
      st.hostId ||
        this.state.selectedHostId ||
        this.state.hosts.find((h) => h.isDefault)?.id ||
        this.state.hosts[0]?.id ||
        'local',
    );
    const prevForHost = this.state.hostStates?.[hostId] || emptyState();
    const host = st.host ?? null;
    const incomingLocks = st.locks && typeof st.locks === 'object' && !Array.isArray(st.locks) ? st.locks : {};
    // Pertahankan referensi objek yang isinya sama supaya memo/selector tidak
    // menganggapnya berubah saat hanya sebagian kecil snapshot yang berubah.
    const nextState = {
      hostId,
      host: deepEqual(prevForHost.host, host) ? prevForHost.host : host,
      vms: reconcileVmList(prevForHost.vms, Array.isArray(st.vms) ? st.vms : []),
      locks: reconcileLocks(prevForHost.locks, incomingLocks),
      updatedAt: st.updatedAt ?? null,
      agentOk: Boolean(st.agentOk),
      agentError: st.agentError ?? null,
    };
    const hostStates = { ...this.state.hostStates, [hostId]: nextState };
    let hosts = this.state.hosts;
    if (hosts.length) {
      let changed = false;
      hosts = hosts.map((h) => {
        if (h.id !== hostId) return h;
        const agentOk = Boolean(st.agentOk);
        const agentError = st.agentError ?? null;
        const vmCount = nextState.vms.length;
        const updatedAt = st.updatedAt ?? null;
        const computerName = nextState.host?.computerName || h.computerName || '';
        if (
          h.agentOk === agentOk &&
          h.agentError === agentError &&
          h.vmCount === vmCount &&
          h.updatedAt === updatedAt &&
          h.computerName === computerName
        ) {
          return h;
        }
        changed = true;
        return { ...h, agentOk, agentError, vmCount, updatedAt, computerName };
      });
      if (!changed) hosts = this.state.hosts;
    }
    const isSelected = !this.state.selectedHostId || this.state.selectedHostId === hostId;
    let selection = this.state.selection;
    if (isSelected && selection.size) {
      const known = new Set(nextState.vms.map((v) => String(v.name).toLowerCase()));
      let stale = false;
      for (const key of selection) {
        if (!known.has(key)) {
          stale = true;
          break;
        }
      }
      if (stale) selection = new Set([...selection].filter((key) => known.has(key)));
    }
    this.set({
      hostStates,
      hosts,
      ...(isSelected ? { state: nextState, selectedHostId: hostId, selection } : {}),
    });
    if (isSelected) this.refreshDrawerIfNeeded();
  }

  applyPresence(p) {
    if (!p || typeof p !== 'object') return;
    const nextPresence = {
      online: Number(p.online) || 0,
      connections: Number(p.connections) || 0,
      users: Array.isArray(p.users) ? p.users : [],
    };
    const me = this.state.me;
    let nextMe = me;
    if (me) {
      const own = nextPresence.users.find(
        (u) => String(u?.username || '').toLowerCase() === String(me.username || '').toLowerCase(),
      );
      if (own && (own.role === 'admin' || own.role === 'viewer') && own.role !== me.role) {
        nextMe = { ...me, role: own.role };
      }
    }
    const presenceChanged = !deepEqual(this.state.presence, nextPresence);
    const roleChanged = nextMe !== me;
    if (!presenceChanged && !roleChanged) return;

    const patch = {};
    if (presenceChanged) patch.presence = nextPresence;
    let page = this.state.page;
    if (roleChanged) {
      page = normalizePage(this.state.page, nextMe.role);
      patch.me = nextMe;
      if (page !== this.state.page) {
        patch.page = page;
        patch.selection = new Set();
        patch.selectMode = false;
      }
      if (nextMe.role !== 'admin') {
        // Kontrol admin yang sedang terbuka tidak lagi valid setelah demosi.
        patch.modal = null;
        patch.modalBusy = false;
        patch.selection = new Set();
        patch.selectMode = false;
        patch.bulkBusy = false;
      }
    }
    const pageChanged = page !== this.state.page;
    this.set(patch);
    if (roleChanged && pageChanged) this.syncUrl();
  }

  addActivity(entry) {
    if (!entry || !entry.id) return;
    if (this.state.activity.some((e) => e.id === entry.id)) return;
    const activity = [entry, ...this.state.activity];
    if (activity.length > 120) activity.length = 120;
    this.set({ activity });
  }

  jobHostId(job) {
    return job?.hostId || 'local';
  }

  notifyJobFinished(job) {
    if (!job) return;
    if (job.kind === 'image-replicate') {
      if (job.status === 'done') {
        this.toast('success', 'Image copied', job.message || `Image '${job.imageName}' was copied.`);
        if (this.state.images.loaded && this.jobHostId(job) === this.getHostId()) this.loadImages();
      } else if (job.status === 'error') {
        this.toast('error', 'Image copy failed', job.message || `Couldn't copy image '${job.imageName}'.`);
      }
      return;
    }
    if (job.status === 'done') {
      this.toast('success', 'VM created', job.message || `VM '${job.vmName}' was created.`);
    } else if (job.status === 'error') {
      this.toast(
        'error',
        job.indeterminate ? 'Status uncertain' : 'VM creation failed',
        job.message || `Couldn't create VM '${job.vmName}'.`,
      );
    }
  }

  applyJobsList(list) {
    if (!Array.isArray(list)) return;
    const prevById = new Map(this.state.jobs.map((job) => [job.id, job]));
    const next = [];
    for (const incoming of list) {
      if (!incoming || !incoming.id) continue;
      const prev = prevById.get(incoming.id) || null;
      const transitioned = Boolean(prev && prev.status === 'running' && incoming.status !== 'running');
      // `live` menandai job yang aktif/berubah selama sesi ini, agar riwayat lama
      // dari server tidak memenuhi layar dengan banner yang sudah selesai.
      const live = incoming.status === 'running' || transitioned;
      next.push({ ...incoming, live });
      if (transitioned) this.notifyJobFinished(incoming);
    }
    this.set({ jobs: next });
  }

  upsertJob(job, { notify = true } = {}) {
    if (!job || !job.id) return;
    const prev = this.state.jobs.find((item) => item.id === job.id) || null;
    const transitioned = Boolean(prev && prev.status === 'running' && job.status !== 'running');
    const nextJob = {
      ...job,
      live: job.status === 'running' || transitioned || Boolean(prev?.live),
    };
    const jobs = prev
      ? this.state.jobs.map((item) => (item.id === job.id ? nextJob : item))
      : [...this.state.jobs, nextJob];
    this.set({ jobs });
    if (notify && transitioned) this.notifyJobFinished(job);
  }

  dismissJob(id) {
    this.set({ jobs: this.state.jobs.filter((job) => job.id !== id) });
  }

  async refreshJobs(hostId = this.getHostId()) {
    try {
      const res = await api('GET', this.hostApi('/vms/jobs', hostId));
      if (!this.state.me || this.getHostId() !== hostId) return;
      const incoming = Array.isArray(res?.jobs) ? res.jobs : [];
      const others = this.state.jobs.filter((job) => this.jobHostId(job) !== hostId);
      this.applyJobsList([...others, ...incoming]);
    } catch {
      // Status job juga datang lewat SSE; kegagalan refresh tidak perlu mengganggu UI.
    }
  }

  onVmEvent(ev) {
    const vmName = ev?.vmName;
    if (!vmName || !this.state.drawerVm) return;
    if (ev?.hostId && ev.hostId !== this.getHostId()) return;
    if (String(this.state.drawerVm).toLowerCase() !== String(vmName).toLowerCase()) return;
    if (this.state.pending.has(String(vmName).toLowerCase())) return;
    const { details } = this.state;
    if (details.vmName && !details.loading) this.fetchDetails(details.vmName);
  }

  async refreshAll() {
    const hostsRes = await api('GET', '/api/hosts');
    if (!this.state.me) return;
    const hosts = Array.isArray(hostsRes?.hosts) ? hostsRes.hosts : [];
    const defaultHostId =
      hostsRes?.defaultHostId || hosts.find((h) => h.isDefault)?.id || hosts[0]?.id || 'local';
    this.applyHosts(hosts, defaultHostId);
    const hostId = this.getHostId();
    this.refreshJobs(hostId);
    const [st, act] = await Promise.all([
      api('GET', this.hostApi('/state', hostId)),
      api('GET', '/api/activity?limit=100'),
    ]);
    if (!this.state.me) return;
    if (st && typeof st === 'object') {
      // Saat SSE sudah tersambung, event presence dari stream lebih baru daripada snapshot HTTP ini.
      if (st.presence && this.state.conn !== 'online') this.applyPresence(st.presence);
      this.applyState({ ...st, hostId: st.hostId || hostId });
    }
    this.set({ activity: Array.isArray(act?.entries) ? act.entries : [] });
    this.fetchHostMetrics();
  }

  // ---- riwayat metrik ------------------------------------------------------
  // Data diambil saat mount + refresh berkala terpisah dari SSE (rentang 15m).
  // Respons berurutan dijaga `seq`; error jaringan tidak mengosongkan grafik lama.
  async fetchHostMetrics({ silent = false } = {}) {
    if (!this.state.selectedHostId) return;
    const hostId = this.getHostId();
    const seq = ++this.metricsSeq;
    const current = this.state.metrics.host;
    if (!silent || !current.points.length) {
      this.set({ metrics: { ...this.state.metrics, host: { ...current, loading: true, error: null } } });
    }
    try {
      const res = await api('GET', this.hostApi(`/metrics?range=${METRICS_RANGE}`, hostId));
      if (this.metricsSeq !== seq || this.getHostId() !== hostId) return;
      const points = Array.isArray(res?.points) ? res.points : [];
      this.set({
        metrics: {
          ...this.state.metrics,
          host: {
            loading: false,
            error: null,
            points,
            intervalMs: Number(res?.intervalMs) || 0,
            rangeMs: Number(res?.rangeMs) || 0,
            fetchedAt: Date.now(),
          },
        },
      });
    } catch (err) {
      if (this.metricsSeq !== seq || err.status === 401 || this.getHostId() !== hostId) return;
      this.set({
        metrics: {
          ...this.state.metrics,
          host: {
            ...this.state.metrics.host,
            loading: false,
            error: err.message || "Couldn't load host metrics history.",
          },
        },
      });
    }
  }

  startHostMetrics() {
    if (this.metricsTimer || typeof window === 'undefined') return;
    this.fetchHostMetrics();
    this.metricsTimer = setInterval(() => {
      this.fetchHostMetrics({ silent: true });
      // Tren VM ikut diperbarui hanya saat drawer sedang terbuka (satu request kecil).
      if (this.state.drawerVm) this.fetchVmMetrics(this.state.drawerVm);
    }, HOST_METRICS_REFRESH_MS);
  }

  stopHostMetrics() {
    if (this.metricsTimer) {
      clearInterval(this.metricsTimer);
      this.metricsTimer = null;
    }
  }

  async fetchVmMetrics(vmName) {
    const name = this.findVm(vmName)?.name || vmName;
    if (!name) return;
    const hostId = this.getHostId();
    const key = `${hostId}:${String(name).toLowerCase()}`;
    const seq = (this.vmMetricsSeq.get(key) || 0) + 1;
    this.vmMetricsSeq.set(key, seq);
    const current = this.state.metrics.vms[key] || emptyVmMetrics();
    if (!current.points.length) {
      this.set({
        metrics: {
          ...this.state.metrics,
          vms: { ...this.state.metrics.vms, [key]: { ...current, loading: true, error: null } },
        },
      });
    }
    try {
      const res = await api(
        'GET',
        this.hostApi(`/vms/${encodeURIComponent(name)}/metrics?range=${METRICS_RANGE}`, hostId),
      );
      if (this.vmMetricsSeq.get(key) !== seq) return;
      if (this.getHostId() !== hostId) return;
      if (String(this.state.drawerVm || '').toLowerCase() !== String(name).toLowerCase()) return;
      this.set({
        metrics: {
          ...this.state.metrics,
          vms: {
            ...this.state.metrics.vms,
            [key]: {
              loading: false,
              error: null,
              points: Array.isArray(res?.points) ? res.points : [],
              intervalMs: Number(res?.intervalMs) || 0,
              rangeMs: Number(res?.rangeMs) || 0,
              fetchedAt: Date.now(),
            },
          },
        },
      });
    } catch (err) {
      if (this.vmMetricsSeq.get(key) !== seq || err.status === 401 || this.getHostId() !== hostId) return;
      this.set({
        metrics: {
          ...this.state.metrics,
          vms: {
            ...this.state.metrics.vms,
            [key]: {
              ...(this.state.metrics.vms[key] || emptyVmMetrics()),
              loading: false,
              error: err.message || "Couldn't load VM metrics history.",
            },
          },
        },
      });
    }
  }

  // ---- filter, pencarian, sorting ------------------------------------------
  setQuery(query) {
    if (query === this.state.query) return;
    this.set({ query, selection: this.state.selection.size ? new Set() : this.state.selection });
    this.syncUrl();
  }

  setFilter(filter) {
    const next = FILTERS.some((f) => f.key === filter) ? filter : 'all';
    if (next === this.state.filter) return;
    this.set({ filter: next, selection: new Set() });
    this.syncUrl();
  }

  resetFilter() {
    this.set({ query: '', filter: 'all', selection: new Set() });
    this.syncUrl();
  }

  setSort(sort) {
    const next = SORT_KEYS.includes(sort) ? sort : 'name';
    if (next === this.state.sort) return;
    this.set({ sort: next, dir: defaultSortDir(next), selection: new Set() });
    this.syncUrl();
  }

  toggleSortDir() {
    const dir = this.state.dir === 'asc' ? 'desc' : 'asc';
    this.set({ dir, selection: new Set() });
    this.syncUrl();
  }

  // ---- seleksi & aksi massal ----------------------------------------------
  toggleSelectMode() {
    if (this.state.me?.role !== 'admin') return;
    const selectMode = !this.state.selectMode;
    this.set({ selectMode, selection: new Set() });
  }

  setVmSelected(vmName, selected) {
    if (this.state.me?.role !== 'admin') return;
    const vm = this.findVm(vmName);
    if (selected && (!vm || this.isBusy(vm.name))) return;
    const key = String(vm?.name || vmName).toLowerCase();
    const selection = new Set(this.state.selection);
    if (selected) selection.add(key);
    else selection.delete(key);
    this.set({ selection });
  }

  clearSelection() {
    if (this.state.selection.size) this.set({ selection: new Set() });
  }

  getBulkTargets(action) {
    const states = BULK_ACTION_STATES[action];
    if (!states) return [];
    const byKey = new Map((this.state.state.vms || []).map((vm) => [String(vm.name).toLowerCase(), vm]));
    const targets = [];
    for (const key of this.state.selection) {
      const vm = byKey.get(key);
      if (!vm || this.isBusy(vm.name)) continue;
      if (!states.includes(vm.state)) continue;
      targets.push(vm);
    }
    return targets;
  }

  askBulkAction(action) {
    if (this.state.me?.role !== 'admin' || this.state.bulkBusy) return;
    if (!BULK_ACTION_STATES[action]) return;
    const targets = this.getBulkTargets(action);
    if (!targets.length) {
      this.toast(
        'info',
        `No VMs eligible for ${actionLabel(action)}`,
        'The selected VMs are busy or not in a suitable state.',
      );
      return;
    }
    const vmNames = targets.map((vm) => vm.name);
    if (action === 'shutdown') {
      this.openConfirm({ kind: 'bulkAction', action, vmNames });
    } else {
      this.executeBulkAction(action, vmNames);
    }
  }

  async executeBulkAction(action, vmNames) {
    if (this.state.me?.role !== 'admin' || this.state.bulkBusy) return;
    const list = Array.isArray(vmNames) ? vmNames.filter(Boolean) : [];
    if (!list.length) return;
    const label = actionLabel(action);
    this.set({ bulkBusy: true });
    const queue = [...list];
    const ok = [];
    const failed = [];
    let aborted = false;

    const worker = async () => {
      while (!aborted) {
        const name = queue.shift();
        if (!name) return;
        if (this.isBusy(name)) {
          failed.push({ name, message: 'Already in progress' });
          continue;
        }
        try {
          const res = await this.runVmAction(name, action, {
            notifyError: false,
            notifySuccess: false,
          });
          if (res == null) failed.push({ name, message: 'Already in progress' });
          else ok.push(name);
        } catch (err) {
          if (err?.status === 401) {
            aborted = true;
            return;
          }
          failed.push({ name, message: err?.message || 'Request failed.' });
        }
      }
    };

    try {
      const workers = Array.from(
        { length: Math.min(BULK_CONCURRENCY, queue.length) },
        () => worker(),
      );
      await Promise.all(workers);
    } finally {
      this.set({ bulkBusy: false, selection: new Set() });
    }

    if (aborted) return;
    const total = ok.length + failed.length;
    if (!failed.length) {
      this.toast('success', `${label} complete`, `${ok.length} VM${ok.length === 1 ? '' : 's'} processed.`);
      return;
    }
    const preview = failed
      .slice(0, 3)
      .map((f) => `${f.name} (${f.message})`)
      .join('; ');
    const more = failed.length > 3 ? `; and ${failed.length - 3} more` : '';
    this.toast(
      'error',
      `${label} finished with errors`,
      `${ok.length} of ${total} succeeded. Failed: ${preview}${more}`,
    );
  }

  // ---- drawer detail VM ----------------------------------------------------
  drawerSignature(vmName) {
    const vm = this.findVm(vmName);
    const lock = this.getLock(vmName);
    return `${vm?.state || 'missing'}#${lock ? `${lock.action}|${lock.username}|${lock.startedAt}` : ''}`;
  }

  openDrawer(vmName) {
    const name = this.findVm(vmName)?.name || vmName;
    const { drawerVm, details } = this.state;
    if (drawerVm === name && details.vmName === name && !details.error) return;
    this.drawerPushed = true;
    this.openDrawerInternal(name);
    this.syncUrl({ push: true });
    if (typeof window !== 'undefined') {
      try {
        window.scrollTo(0, 0);
      } catch {
        // Scroll ke atas hanya kenyamanan; abaikan bila dibatasi.
      }
    }
  }

  openDrawerInternal(vmName) {
    const name = this.findVm(vmName)?.name || vmName;
    const seq = ++this.detailSeq;
    const pageChanged = this.state.page !== 'vms';
    this.set({
      page: 'vms',
      ...(pageChanged ? { selection: new Set(), selectMode: false } : {}),
      drawerVm: name,
      details: { vmName: name, loading: true, error: null, data: null, seq },
      lastDrawerSig: this.drawerSignature(name),
    });
    this.fetchDetails(name);
    this.fetchVmMetrics(name);
  }

  closeDrawer() {
    const shouldGoBack = this.drawerPushed;
    this.drawerPushed = false;
    this.set({
      drawerVm: null,
      lastDrawerSig: '',
      details: { ...emptyDetails(), seq: this.detailSeq },
    });
    if (shouldGoBack && typeof window !== 'undefined') {
      window.history.back();
    } else {
      this.syncUrl();
    }
  }

  closeDrawerInternal() {
    this.set({
      drawerVm: null,
      lastDrawerSig: '',
      details: { ...emptyDetails(), seq: this.detailSeq },
    });
  }

  async fetchDetails(vmName) {
    const hostId = this.getHostId();
    const seq = ++this.detailSeq;
    const same = this.state.details.vmName === vmName;
    const prevData = same ? this.state.details.data : null;
    this.set({
      details: { vmName, loading: true, error: null, data: prevData, seq },
    });
    try {
      const res = await api(
        'GET',
        this.hostApi(`/vms/${encodeURIComponent(vmName)}/details`, hostId),
      );
      if (this.state.details.seq !== seq || this.state.drawerVm !== vmName) return;
      if (this.getHostId() !== hostId) return;
      this.set({
        details: { ...this.state.details, data: res.details, error: null },
      });
    } catch (err) {
      if (this.state.details.seq !== seq || this.state.drawerVm !== vmName) return;
      if (this.getHostId() !== hostId) return;
      if (err.status === 401) return;
      if (err.status === 404) {
        this.toast('info', 'VM not found', err.message || `VM '${vmName}' no longer exists.`);
        if (this.state.drawerVm === vmName) this.closeDrawer();
        return;
      }
      this.set({
        details: { ...this.state.details, error: err.message || "Couldn't load VM details." },
      });
    } finally {
      if (this.state.details.seq === seq && this.state.drawerVm === vmName) {
        this.set({ details: { ...this.state.details, loading: false } });
      }
    }
  }

  refreshDrawerIfNeeded() {
    const { drawerVm, details, pending } = this.state;
    if (!drawerVm) return;
    const name = drawerVm;
    if (pending.has(String(name).toLowerCase())) return;
    if (!details.vmName || details.vmName.toLowerCase() !== name.toLowerCase()) return;
    const sig = this.drawerSignature(name);
    if (sig !== this.state.lastDrawerSig) {
      this.set({ lastDrawerSig: sig });
      this.fetchVmMetrics(name);
      if (!details.loading) this.fetchDetails(details.vmName || name);
    }
  }

  refreshDrawerFor(vmName) {
    const { me, drawerVm, details } = this.state;
    if (!me || !drawerVm) return;
    if (String(drawerVm).toLowerCase() !== String(vmName).toLowerCase()) return;
    if (!details.vmName) return;
    if (!details.loading) this.fetchDetails(details.vmName);
  }

  retryDetails() {
    const { drawerVm } = this.state;
    if (!drawerVm) return;
    this.set({ lastDrawerSig: this.drawerSignature(drawerVm) });
    this.fetchDetails(drawerVm);
  }

  // ---- switches ------------------------------------------------------------
  async loadSwitches() {
    if (this.state.switches.loading) return;
    const hostId = this.getHostId();
    this.set({ switches: { ...this.state.switches, loading: true, error: null } });
    try {
      const res = await api('GET', this.hostApi('/switches', hostId));
      if (this.getHostId() !== hostId) return;
      this.set({
        switches: {
          ...this.state.switches,
          list: Array.isArray(res?.switches) ? res.switches : [],
          loaded: true,
          loading: false,
          error: null,
        },
      });
    } catch (err) {
      if (err.status === 401) {
        this.set({ switches: { ...this.state.switches, loading: false } });
        return;
      }
      if (this.getHostId() !== hostId) return;
      this.set({
        switches: {
          ...this.state.switches,
          loading: false,
          error: err.message || "Couldn't load virtual switches.",
        },
      });
    }
  }

  // ---- images --------------------------------------------------------------
  currentImageLocation() {
    return this.state.images.locationId || DEFAULT_LOCATION_ID;
  }

  // Memuat katalog image untuk satu lokasi. Tanpa argumen memuat ulang lokasi yang sedang dipilih.
  async loadImages(locationId) {
    const hostId = this.getHostId();
    const current = this.currentImageLocation();
    const wanted = locationId === undefined ? current : String(locationId || DEFAULT_LOCATION_ID);
    const changed = wanted !== current;
    if (this.state.images.loading && !changed) return;
    const seq = ++this.imagesSeq;
    this.set({
      images: {
        ...this.state.images,
        ...(changed ? { list: [], imagePath: '', loaded: false } : {}),
        locationId: wanted,
        loading: true,
        error: null,
      },
    });
    try {
      const query = wanted === DEFAULT_LOCATION_ID ? '' : `?location=${encodeURIComponent(wanted)}`;
      const res = await api('GET', this.hostApi(`/images${query}`, hostId));
      if (seq !== this.imagesSeq || this.getHostId() !== hostId) return;
      this.set({
        images: {
          ...this.state.images,
          imagePath: res?.imagePath || '',
          list: Array.isArray(res?.images) ? res.images : [],
          loaded: true,
          loading: false,
          error: null,
        },
      });
    } catch (err) {
      if (seq !== this.imagesSeq) return;
      if (err.status === 401) {
        this.set({ images: { ...this.state.images, loading: false } });
        return;
      }
      if (this.getHostId() !== hostId) return;
      this.set({
        images: {
          ...this.state.images,
          loading: false,
          error: err.message || "Couldn't load images.",
        },
      });
    }
  }

  // ---- storage locations ---------------------------------------------------
  async loadStorageLocations() {
    const hostId = this.getHostId();
    const seq = ++this.locationsSeq;
    this.set({ storageLocations: { ...this.state.storageLocations, loading: true, error: null } });
    try {
      const res = await api('GET', this.hostApi('/storage/locations', hostId));
      if (seq !== this.locationsSeq || this.getHostId() !== hostId) return;
      const list = Array.isArray(res?.locations) ? res.locations : [];
      const patch = { storageLocations: { loaded: true, loading: false, error: null, list } };
      // Lokasi yang dipilih sudah dihapus: kembali ke default.
      const selected = this.currentImageLocation();
      const resetImages = selected !== DEFAULT_LOCATION_ID && !list.some((item) => item.id === selected);
      this.set(patch);
      if (resetImages) this.loadImages(DEFAULT_LOCATION_ID);
    } catch (err) {
      if (seq !== this.locationsSeq) return;
      if (err.status === 401) {
        this.set({ storageLocations: { ...this.state.storageLocations, loading: false } });
        return;
      }
      if (this.getHostId() !== hostId) return;
      this.set({
        storageLocations: {
          ...this.state.storageLocations,
          loading: false,
          error: err.message || "Couldn't load storage locations.",
        },
      });
    }
  }

  async addStorageLocation({ label, rootPath }) {
    const hostId = this.getHostId();
    const res = await api(
      'POST',
      this.hostApi('/storage/locations', hostId),
      { label, rootPath },
      { timeoutMs: 130000 },
    );
    if (this.getHostId() === hostId) this.loadStorageLocations();
    return res;
  }

  async removeStorageLocation(id) {
    const hostId = this.getHostId();
    const res = await api(
      'DELETE',
      this.hostApi(`/storage/locations/${encodeURIComponent(id)}`, hostId),
      undefined,
      { timeoutMs: 90000 },
    );
    if (this.getHostId() === hostId) this.loadStorageLocations();
    return res;
  }

  openReplicateModal(image) {
    if (this.state.me?.role !== 'admin' || !image?.id) return;
    this.set({
      modal: {
        kind: 'replicate',
        error: null,
        imageId: String(image.id),
        imageName: String(image.name || image.id),
        sourceLocationId: this.currentImageLocation(),
      },
      modalBusy: false,
    });
    if (!this.state.storageLocations.loaded && !this.state.storageLocations.loading) {
      this.loadStorageLocations();
    }
  }

  async replicateImage(targetLocationId) {
    if (this.state.me?.role !== 'admin') return false;
    const modal = this.state.modal;
    if (!modal || modal.kind !== 'replicate' || this.state.modalBusy) return false;
    const hostId = this.getHostId();
    this.set({ modalBusy: true, modal: { ...modal, error: null } });
    try {
      const res = await api('POST', this.hostApi('/images/replicate', hostId), {
        imageId: modal.imageId,
        sourceLocationId: modal.sourceLocationId,
        targetLocationId,
      });
      const job = res?.job || null;
      if (job) this.upsertJob({ ...job, hostId: job.hostId || hostId }, { notify: false });
      this.toast(
        'info',
        'Image copy started',
        `'${modal.imageName}' is being copied in the background. You'll be notified when it finishes.`,
      );
      this.set({ modal: null, modalBusy: false });
      return true;
    } catch (err) {
      if (err.status === 401) {
        this.set({ modalBusy: false });
        return false;
      }
      const cur = this.state.modal;
      if (cur && cur.kind === 'replicate') {
        this.set({ modal: { ...cur, error: err.message || "Couldn't start the image copy." }, modalBusy: false });
      } else {
        this.set({ modalBusy: false });
      }
      return false;
    }
  }

  // ---- modal ---------------------------------------------------------------
  openConfirm(payload) {
    this.set({ modal: payload, modalBusy: false });
  }

  closeModal() {
    if (this.state.modalBusy) return;
    this.set({ modal: null, modalBusy: false });
  }

  openCreateModal(imageId = '') {
    if (this.state.me?.role !== 'admin') return;
    this.set({
      modal: { kind: 'create', error: null, imageId: String(imageId || '') },
      modalBusy: false,
    });
    if (!this.state.switches.loaded && !this.state.switches.loading) this.loadSwitches();
    // Dari tombol Deploy, lokasi yang sedang dibuka dipertahankan; dari tempat lain mulai dari default.
    const wantLocation = imageId ? this.currentImageLocation() : DEFAULT_LOCATION_ID;
    if (wantLocation !== this.currentImageLocation()) this.loadImages(wantLocation);
    else if (!this.state.images.loaded && !this.state.images.loading) this.loadImages();
    const locations = this.state.storageLocations;
    if (locations && !locations.loaded && !locations.loading) this.loadStorageLocations();
  }

  openCheckpointModal(vmName) {
    if (this.state.me?.role !== 'admin') return;
    const name = this.findVm(vmName)?.name || vmName;
    this.set({ modal: { kind: 'checkpoint', vmName: name, error: null }, modalBusy: false });
  }

  openConfigModal(vmName) {
    if (this.state.me?.role !== 'admin') return;
    const name = this.findVm(vmName)?.name || vmName;
    this.set({ modal: { kind: 'config', vmName: name, error: null }, modalBusy: false });
    if (!this.state.switches.loaded && !this.state.switches.loading) this.loadSwitches();
    const { details } = this.state;
    const matches = details.vmName && String(details.vmName).toLowerCase() === String(name).toLowerCase();
    if (!matches || !details.data) {
      if (!details.loading || !matches) this.fetchDetails(name);
    }
  }

  openResizeDiskModal(vmName, disk) {
    if (this.state.me?.role !== 'admin') return;
    const name = this.findVm(vmName)?.name || vmName;
    this.set({ modal: { kind: 'resizeDisk', vmName: name, disk, error: null }, modalBusy: false });
  }

  openMakeStandaloneModal(vmName, disk) {
    if (this.state.me?.role !== 'admin') return;
    const name = this.findVm(vmName)?.name || vmName;
    this.set({ modal: { kind: 'makeStandalone', vmName: name, disk, error: null }, modalBusy: false });
  }

  openPasswordModal() {
    if (!this.state.me) return;
    this.set({ modal: { kind: 'changePassword', error: null }, modalBusy: false });
  }

  updateMe(patch) {
    if (!this.state.me) return;
    const me = { ...this.state.me, ...patch };
    const page = normalizePage(this.state.page, me.role);
    const pageChanged = page !== this.state.page;
    this.set({
      me,
      ...(pageChanged ? { page, selection: new Set(), selectMode: false } : {}),
    });
    if (pageChanged) this.syncUrl();
  }

  setModalError(message) {
    const cur = this.state.modal;
    if (!cur) return;
    this.set({ modal: { ...cur, error: message } });
  }

  // ---- aksi VM -------------------------------------------------------------
  async runVmAction(vmName, act, { notifyError = true, notifySuccess = true } = {}) {
    const key = String(vmName).toLowerCase();
    if (this.state.pending.has(key)) return null;
    const hostId = this.getHostId();
    this.addPending(key);
    try {
      const res = await api(
        'POST',
        this.hostApi(`/vms/${encodeURIComponent(vmName)}/actions`, hostId),
        { action: act },
        { timeoutMs: VM_ACTION_TIMEOUT_MS },
      );
      if (notifySuccess) {
        const label = actionLabel(act);
        this.toast('success', ACTION_SUCCESS_TITLE[act] || `${label} complete`, res?.message || `${label} finished on ${vmName}.`);
      }
      return res;
    } catch (err) {
      if (notifyError && err.status !== 401) {
        this.toast('error', err.indeterminate ? 'Status uncertain' : 'Action failed', err.message || 'Request failed.');
      }
      throw err;
    } finally {
      this.removePending(key);
      this.refreshDrawerFor(vmName);
    }
  }

  async runCheckpointOp(kind, vmName, { id, cpName, notifyError = true } = {}) {
    const key = String(vmName).toLowerCase();
    if (this.state.pending.has(key)) return null;
    const hostId = this.getHostId();
    this.addPending(key);
    try {
      let res;
      let title;
      if (kind === 'create') {
        res = await api(
          'POST',
          this.hostApi(`/vms/${encodeURIComponent(vmName)}/checkpoints`, hostId),
          { name: cpName || '' },
          { timeoutMs: VM_LONG_OPERATION_TIMEOUT_MS },
        );
        title = 'Checkpoint created';
      } else if (kind === 'apply') {
        res = await api(
          'POST',
          this.hostApi(
            `/vms/${encodeURIComponent(vmName)}/checkpoints/${encodeURIComponent(id)}/restore`,
            hostId,
          ),
          {},
          { timeoutMs: VM_LONG_OPERATION_TIMEOUT_MS },
        );
        title = 'Checkpoint applied';
      } else {
        res = await api(
          'DELETE',
          this.hostApi(
            `/vms/${encodeURIComponent(vmName)}/checkpoints/${encodeURIComponent(id)}`,
            hostId,
          ),
          {},
          { timeoutMs: VM_LONG_OPERATION_TIMEOUT_MS },
        );
        title = 'Checkpoint deleted';
      }
      this.toast('success', title, kind === 'create' ? '' : res?.message || '');
      return res;
    } catch (err) {
      if (notifyError && err.status !== 401) {
        this.toast(
          'error',
          err.indeterminate ? 'Status uncertain' : 'Checkpoint operation failed',
          err.message || 'Request failed.',
        );
      }
      throw err;
    } finally {
      this.removePending(key);
      this.refreshDrawerFor(vmName);
    }
  }

  async runDeleteVm(vmName, deleteVhds, { notifyError = true } = {}) {
    const key = String(vmName).toLowerCase();
    if (this.state.pending.has(key)) return null;
    const hostId = this.getHostId();
    this.addPending(key);
    try {
      const res = await api(
        'DELETE',
        this.hostApi(`/vms/${encodeURIComponent(vmName)}`, hostId),
        { deleteVhds: Boolean(deleteVhds) },
        { timeoutMs: VM_LONG_OPERATION_TIMEOUT_MS },
      );
      this.toast('success', 'VM deleted', res?.message || `VM '${vmName}' was deleted.`);
      if (
        this.getHostId() === hostId &&
        this.state.drawerVm &&
        String(this.state.drawerVm).toLowerCase() === key
      ) {
        this.closeDrawer();
      }
      return res;
    } catch (err) {
      if (notifyError && err.status !== 401) {
        this.toast('error', err.indeterminate ? 'Status uncertain' : "Couldn't delete VM", err.message || 'Request failed.');
      }
      throw err;
    } finally {
      this.removePending(key);
    }
  }

  // ---- dialog konfirmasi & aksi --------------------------------------------
  askAction(act, vmName) {
    if (this.state.me?.role !== 'admin') return;
    if (CONFIRM_ACTIONS.includes(act)) {
      this.openConfirm({ kind: 'action', action: act, vmName });
    } else {
      this.runVmAction(vmName, act).catch(() => {});
    }
  }

  askApplyCheckpoint(vmName, cpId, cpLabel) {
    const name = this.findVm(vmName)?.name || vmName;
    this.openConfirm({ kind: 'applyCheckpoint', vmName: name, cpId, cpLabel });
  }

  askDeleteCheckpoint(vmName, cpId, cpLabel) {
    const name = this.findVm(vmName)?.name || vmName;
    this.openConfirm({ kind: 'deleteCheckpoint', vmName: name, cpId, cpLabel });
  }

  askDeleteVm(vmName) {
    const name = this.findVm(vmName)?.name || vmName;
    this.openConfirm({ kind: 'deleteVm', vmName: name });
  }

  async confirmModal(deleteVhds = false) {
    const { modal, modalBusy } = this.state;
    if (!modal || modalBusy) return;
    if (!['action', 'applyCheckpoint', 'deleteCheckpoint', 'deleteVm', 'bulkAction'].includes(modal.kind)) return;
    this.set({ modalBusy: true, modal: { ...modal, error: null } });
    try {
      if (modal.kind === 'action') {
        await this.runVmAction(modal.vmName, modal.action, { notifyError: false });
      } else if (modal.kind === 'bulkAction') {
        await this.executeBulkAction(modal.action, modal.vmNames);
      } else if (modal.kind === 'applyCheckpoint') {
        await this.runCheckpointOp('apply', modal.vmName, { id: modal.cpId, notifyError: false });
      } else if (modal.kind === 'deleteCheckpoint') {
        await this.runCheckpointOp('delete', modal.vmName, { id: modal.cpId, notifyError: false });
      } else if (modal.kind === 'deleteVm') {
        await this.runDeleteVm(modal.vmName, deleteVhds, { notifyError: false });
      }
      if (this.state.modal === modal || this.state.modal?.kind === modal.kind) {
        this.set({ modal: null, modalBusy: false });
      }
    } catch (err) {
      if (err?.status === 401) {
        this.set({ modalBusy: false });
        return;
      }
      const message = err?.message || 'Request failed.';
      const current = this.state.modal;
      if (!current) return;
      if (current.kind !== 'deleteVm') {
        this.toast('error', err?.indeterminate ? 'Status uncertain' : 'Action failed', message);
      }
      this.set({
        modalBusy: false,
        modal: { ...current, error: message },
      });
    }
  }

  async createVm(payload) {
    if (this.state.me?.role !== 'admin') return false;
    const modal = this.state.modal;
    if (!modal || modal.kind !== 'create' || this.state.modalBusy) return false;
    const hostId = this.getHostId();
    this.set({ modalBusy: true, modal: { ...modal, error: null } });
    try {
      const res = await api('POST', this.hostApi('/vms/jobs', hostId), payload);
      const job = res?.job || null;
      if (job) this.upsertJob({ ...job, hostId: job.hostId || hostId }, { notify: false });
      this.toast(
        'info',
        'VM deployment started',
        `VM '${payload.name}' is being created in the background. You'll be notified when it finishes.`,
      );
      this.set({ modal: null, modalBusy: false });
      return true;
    } catch (err) {
      if (err.status === 401) {
        this.set({ modalBusy: false });
        return false;
      }
      const cur = this.state.modal;
      if (cur && cur.kind === 'create') {
        this.set({ modal: { ...cur, error: err.message || "Couldn't create the VM." }, modalBusy: false });
      } else {
        this.set({ modalBusy: false });
      }
      return false;
    }
  }

  async updateVmConfig(vmName, payload) {
    if (this.state.me?.role !== 'admin') return false;
    const modal = this.state.modal;
    if (!modal || modal.kind !== 'config' || this.state.modalBusy) return false;
    const hostId = this.getHostId();
    this.set({ modalBusy: true, modal: { ...modal, error: null } });
    try {
      const res = await api(
        'PATCH',
        this.hostApi(`/vms/${encodeURIComponent(vmName)}/config`, hostId),
        payload,
        { timeoutMs: VM_LONG_OPERATION_TIMEOUT_MS },
      );
      const newName = res?.vmName || vmName;
      this.toast('success', 'Configuration saved', `'${newName}' was updated.`);
      this.set({ modal: null, modalBusy: false });
      if (String(newName).toLowerCase() !== String(vmName).toLowerCase()) {
        const wasOpen =
          this.state.drawerVm &&
          String(this.state.drawerVm).toLowerCase() === String(vmName).toLowerCase();
        if (wasOpen) {
          const seq = ++this.detailSeq;
          this.set({
            drawerVm: newName,
            details: { vmName: newName, loading: true, error: null, data: null, seq },
            lastDrawerSig: this.drawerSignature(newName),
          });
          this.syncUrl();
          this.fetchDetails(newName);
          this.fetchVmMetrics(newName);
        }
        this.refreshAll().catch(() => {});
      } else {
        this.refreshDrawerFor(vmName);
      }
      return true;
    } catch (err) {
      if (err.status === 401) {
        this.set({ modalBusy: false });
        return false;
      }
      const cur = this.state.modal;
      if (cur && cur.kind === 'config') {
        this.set({
          modal: { ...cur, error: err.message || "Couldn't save the configuration." },
          modalBusy: false,
        });
      } else {
        this.set({ modalBusy: false });
      }
      return false;
    }
  }

  async resizeDisk(vmName, diskKey, sizeGB) {
    if (this.state.me?.role !== 'admin') return false;
    const modal = this.state.modal;
    if (!modal || modal.kind !== 'resizeDisk' || this.state.modalBusy) return false;
    const hostId = this.getHostId();
    this.set({ modalBusy: true, modal: { ...modal, error: null } });
    try {
      await api(
        'POST',
        this.hostApi(`/vms/${encodeURIComponent(vmName)}/disks/resize`, hostId),
        { ...diskKey, sizeGB: Number(sizeGB) },
        { timeoutMs: VM_LONG_OPERATION_TIMEOUT_MS },
      );
      this.toast('success', 'Disk resized', `Disk on '${vmName}' was resized.`);
      this.set({ modal: null, modalBusy: false });
      this.refreshDrawerFor(vmName);
      return true;
    } catch (err) {
      if (err.status === 401) {
        this.set({ modalBusy: false });
        return false;
      }
      const cur = this.state.modal;
      if (cur && cur.kind === 'resizeDisk') {
        this.set({
          modal: { ...cur, error: err.message || "Couldn't resize the disk." },
          modalBusy: false,
        });
      } else {
        this.set({ modalBusy: false });
      }
      return false;
    }
  }

  async makeDiskStandalone() {
    if (this.state.me?.role !== 'admin') return false;
    const modal = this.state.modal;
    if (!modal || modal.kind !== 'makeStandalone' || this.state.modalBusy) return false;
    const { vmName, disk } = modal;
    const hostId = this.getHostId();
    this.set({ modalBusy: true, modal: { ...modal, error: null } });
    try {
      await api(
        'POST',
        this.hostApi(`/vms/${encodeURIComponent(vmName)}/disks/standalone`, hostId),
        {
          controllerType: disk.controllerType,
          controllerNumber: disk.controllerNumber,
          controllerLocation: disk.controllerLocation,
        },
        { timeoutMs: 1800000 },
      );
      this.toast('success', 'Disk is now standalone', `Disk on '${vmName}' no longer depends on its image.`);
      this.set({ modal: null, modalBusy: false });
      this.refreshDrawerFor(vmName);
      if (this.state.images.loaded) this.loadImages();
      return true;
    } catch (err) {
      if (err.status === 401) {
        this.set({ modalBusy: false });
        return false;
      }
      const cur = this.state.modal;
      if (cur && cur.kind === 'makeStandalone') {
        this.set({
          modal: { ...cur, error: err.message || "Couldn't make the disk standalone." },
          modalBusy: false,
        });
      } else {
        this.set({ modalBusy: false });
      }
      return false;
    }
  }

  async createCheckpoint(vmName, cpName) {
    const modal = this.state.modal;
    if (!modal || modal.kind !== 'checkpoint' || this.state.modalBusy) return;
    this.set({ modalBusy: true, modal: { ...modal, error: null } });
    try {
      await this.runCheckpointOp('create', vmName, { cpName, notifyError: false });
      this.set({ modal: null, modalBusy: false });
    } catch (err) {
      if (err.status === 401) {
        this.set({ modalBusy: false });
        return;
      }
      const cur = this.state.modal;
      if (cur && cur.kind === 'checkpoint') {
        this.set({ modal: { ...cur, error: err.message || "Couldn't create the checkpoint." }, modalBusy: false });
      } else {
        this.set({ modalBusy: false });
      }
    }
  }
}

export const store = new AppStore();

configureApi({
  hasSession: () => Boolean(store.state.me),
  onUnauthorized: () => store.sessionLost('Your session has expired. Please sign in again.'),
});
