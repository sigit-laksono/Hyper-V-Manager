import { createElement } from 'react';
import {
  api,
  configureApi,
  VM_ACTION_TIMEOUT_MS,
  VM_LONG_OPERATION_TIMEOUT_MS,
} from './api.js';
import { actionLabel, CONFIRM_ACTIONS } from './constants.js';
import { deepEqual, reconcileLocks, reconcileVmList } from './reconcile.js';

const emptyState = () => ({
  host: null,
  vms: [],
  locks: {},
  updatedAt: null,
  demo: false,
  agentOk: false,
  agentError: null,
});

const emptyDetails = () => ({ vmName: null, loading: false, error: null, data: null, seq: 0 });
const emptySwitches = () => ({ loaded: false, loading: false, error: null, list: [] });

const initialState = () => ({
  boot: 'loading',
  bootError: '',
  me: null,
  demo: false,
  version: '',
  loginInfo: '',
  loginError: '',
  loggingIn: false,
  state: emptyState(),
  presence: { online: 0, connections: 0, users: [] },
  activity: [],
  query: '',
  filter: 'all',
  conn: 'connecting',
  drawerVm: null,
  details: emptyDetails(),
  modal: null,
  modalBusy: false,
  pending: new Set(),
  switches: emptySwitches(),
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
    this.showToast = null;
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
  findVm(vmName) {
    const key = String(vmName ?? '').toLowerCase();
    return (this.state.state.vms || []).find((v) => String(v.name).toLowerCase() === key) || null;
  }

  getLock(vmName) {
    const locks = this.state.state.locks || {};
    return locks[String(vmName).toLowerCase()] || null;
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

  // ---- sesi & auth ---------------------------------------------------------
  resetSession() {
    this.detailSeq = 0;
    this.set({
      state: emptyState(),
      presence: { online: 0, connections: 0, users: [] },
      activity: [],
      query: '',
      filter: 'all',
      conn: 'connecting',
      drawerVm: null,
      details: emptyDetails(),
      modal: null,
      modalBusy: false,
      pending: new Set(),
      switches: emptySwitches(),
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
        demo: Boolean(me.demo),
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
      this.set({ boot: 'error', bootError: err.message || 'Tidak dapat terhubung ke server.' });
    }
  }

  async login(username, password) {
    if (this.state.loggingIn) return false;
    if (!username || !password) {
      this.set({ loginError: 'Username dan password wajib diisi.' });
      return false;
    }
    this.set({ loggingIn: true, loginError: '' });
    try {
      const res = await api('POST', '/api/login', { username, password });
      this.resetSession();
      this.set({
        me: res.user,
        demo: Boolean(res.demo),
        version: res.version || '',
        loggingIn: false,
        loginInfo: '',
        loginError: '',
      });
      this.enterApp();
      return true;
    } catch (err) {
      this.set({ loggingIn: false, loginError: err.message || 'Login gagal.' });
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
    this.set({
      me: null,
      loginInfo: 'Anda telah keluar.',
      loginError: '',
      loggingIn: false,
      modal: null,
      modalBusy: false,
      drawerVm: null,
    });
  }

  sessionLost(reason) {
    if (this.state.sessionLostFlag) return;
    this.teardownLive();
    this.set({
      sessionLostFlag: true,
      me: null,
      loginInfo: reason || 'Sesi Anda telah berakhir. Silakan masuk kembali.',
      loginError: '',
    });
  }

  enterApp() {
    this.connectEvents();
    this.refreshAll().catch((err) => {
      if (err.status !== 401 && this.state.me) {
        this.toast('error', 'Gagal memuat data awal', err.message || 'Periksa koneksi ke server.');
      }
    });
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
    es.addEventListener('state', (e) => this.parseEvent(e, (d) => this.applyState(d)));
    es.addEventListener('presence', (e) => this.parseEvent(e, (d) => this.applyPresence(d)));
    es.addEventListener('activity', (e) => this.parseEvent(e, (d) => this.addActivity(d)));
    es.addEventListener('vm-event', (e) => this.parseEvent(e, (d) => this.onVmEvent(d)));
    es.addEventListener('expired', () => {
      if (this.es === es) {
        try {
          es.close();
        } catch {}
        this.es = null;
      }
      this.sessionLost('Sesi Anda telah berakhir. Silakan masuk kembali.');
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
        this.set({ me: me.user });
        this.connectEvents();
        this.refreshAll().catch(() => {});
      } catch (err) {
        if (err.status === 401) return;
        this.scheduleReconnect();
      }
    }, delay);
  }

  applyState(st) {
    if (!st || typeof st !== 'object') return;
    const prevState = this.state.state || emptyState();
    const host = st.host ?? null;
    const incomingLocks = st.locks && typeof st.locks === 'object' && !Array.isArray(st.locks) ? st.locks : {};
    // Pertahankan referensi objek yang isinya sama supaya memo/selector tidak
    // menganggapnya berubah saat hanya sebagian kecil snapshot yang berubah.
    const nextState = {
      host: deepEqual(prevState.host, host) ? prevState.host : host,
      vms: reconcileVmList(prevState.vms, Array.isArray(st.vms) ? st.vms : []),
      locks: reconcileLocks(prevState.locks, incomingLocks),
      updatedAt: st.updatedAt ?? null,
      demo: Boolean(st.demo),
      agentOk: Boolean(st.agentOk),
      agentError: st.agentError ?? null,
    };
    this.set((prev) => ({ state: nextState, demo: prev.demo || nextState.demo }));
    this.refreshDrawerIfNeeded();
  }

  applyPresence(p) {
    if (!p || typeof p !== 'object') return;
    const nextPresence = {
      online: Number(p.online) || 0,
      connections: Number(p.connections) || 0,
      users: Array.isArray(p.users) ? p.users : [],
    };
    if (deepEqual(this.state.presence, nextPresence)) return;
    this.set({ presence: nextPresence });
  }

  addActivity(entry) {
    if (!entry || !entry.id) return;
    if (this.state.activity.some((e) => e.id === entry.id)) return;
    const activity = [entry, ...this.state.activity];
    if (activity.length > 120) activity.length = 120;
    this.set({ activity });
  }

  onVmEvent(ev) {
    const vmName = ev?.vmName;
    if (!vmName || !this.state.drawerVm) return;
    if (String(this.state.drawerVm).toLowerCase() !== String(vmName).toLowerCase()) return;
    if (this.state.pending.has(String(vmName).toLowerCase())) return;
    const { details } = this.state;
    if (details.vmName && !details.loading) this.fetchDetails(details.vmName);
  }

  async refreshAll() {
    const [st, act] = await Promise.all([api('GET', '/api/state'), api('GET', '/api/activity?limit=100')]);
    if (!this.state.me) return;
    if (st && typeof st === 'object') {
      // Saat SSE sudah tersambung, event presence dari stream lebih baru daripada snapshot HTTP ini.
      if (st.presence && this.state.conn !== 'online') this.applyPresence(st.presence);
      this.applyState(st);
    }
    this.set({ activity: Array.isArray(act?.entries) ? act.entries : [] });
  }

  // ---- filter & pencarian --------------------------------------------------
  setQuery(query) {
    this.set({ query });
  }

  setFilter(filter) {
    this.set({ filter });
  }

  resetFilter() {
    this.set({ query: '', filter: 'all' });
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
    const seq = ++this.detailSeq;
    this.set({
      drawerVm: name,
      details: { vmName: name, loading: true, error: null, data: null, seq },
      lastDrawerSig: this.drawerSignature(name),
    });
    this.fetchDetails(name);
  }

  closeDrawer() {
    this.set({
      drawerVm: null,
      lastDrawerSig: '',
      details: { ...emptyDetails(), seq: this.detailSeq },
    });
  }

  async fetchDetails(vmName) {
    const seq = ++this.detailSeq;
    const same = this.state.details.vmName === vmName;
    const prevData = same ? this.state.details.data : null;
    this.set({
      details: { vmName, loading: true, error: null, data: prevData, seq },
    });
    try {
      const res = await api('GET', `/api/vms/${encodeURIComponent(vmName)}/details`);
      if (this.state.details.seq !== seq || this.state.drawerVm !== vmName) return;
      this.set({
        details: { ...this.state.details, data: res.details, error: null },
      });
    } catch (err) {
      if (this.state.details.seq !== seq || this.state.drawerVm !== vmName) return;
      if (err.status === 401) return;
      if (err.status === 404) {
        this.toast('info', 'VM tidak ditemukan', err.message || `VM '${vmName}' sudah tidak ada.`);
        if (this.state.drawerVm === vmName) this.closeDrawer();
        return;
      }
      this.set({
        details: { ...this.state.details, error: err.message || 'Gagal memuat detail VM.' },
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
    this.set({ switches: { ...this.state.switches, loading: true, error: null } });
    try {
      const res = await api('GET', '/api/switches');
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
      this.set({
        switches: {
          ...this.state.switches,
          loading: false,
          error: err.message || 'Gagal memuat daftar virtual switch.',
        },
      });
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

  openCreateModal() {
    if (this.state.me?.role !== 'admin') return;
    this.set({ modal: { kind: 'create', error: null }, modalBusy: false });
    if (!this.state.switches.loaded && !this.state.switches.loading) this.loadSwitches();
  }

  openCheckpointModal(vmName) {
    if (this.state.me?.role !== 'admin') return;
    const name = this.findVm(vmName)?.name || vmName;
    this.set({ modal: { kind: 'checkpoint', vmName: name, error: null }, modalBusy: false });
  }

  setModalError(message) {
    const cur = this.state.modal;
    if (!cur) return;
    this.set({ modal: { ...cur, error: message } });
  }

  // ---- aksi VM -------------------------------------------------------------
  async runVmAction(vmName, act, { notifyError = true } = {}) {
    const key = String(vmName).toLowerCase();
    if (this.state.pending.has(key)) return null;
    this.addPending(key);
    try {
      const res = await api(
        'POST',
        `/api/vms/${encodeURIComponent(vmName)}/actions`,
        { action: act },
        { timeoutMs: VM_ACTION_TIMEOUT_MS },
      );
      const label = actionLabel(act);
      this.toast('success', `${label} berhasil`, res?.message || `Aksi ${label} pada ${vmName} selesai.`);
      return res;
    } catch (err) {
      if (notifyError && err.status !== 401) {
        this.toast('error', err.indeterminate ? 'Status tidak pasti' : 'Aksi gagal', err.message || 'Permintaan gagal.');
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
    this.addPending(key);
    try {
      let res;
      let title;
      if (kind === 'create') {
        res = await api(
          'POST',
          `/api/vms/${encodeURIComponent(vmName)}/checkpoints`,
          { name: cpName || '' },
          { timeoutMs: VM_LONG_OPERATION_TIMEOUT_MS },
        );
        title = 'Checkpoint dibuat';
      } else if (kind === 'apply') {
        res = await api(
          'POST',
          `/api/vms/${encodeURIComponent(vmName)}/checkpoints/${encodeURIComponent(id)}/restore`,
          {},
          { timeoutMs: VM_LONG_OPERATION_TIMEOUT_MS },
        );
        title = 'Checkpoint diterapkan';
      } else {
        res = await api(
          'DELETE',
          `/api/vms/${encodeURIComponent(vmName)}/checkpoints/${encodeURIComponent(id)}`,
          {},
          { timeoutMs: VM_LONG_OPERATION_TIMEOUT_MS },
        );
        title = 'Checkpoint dihapus';
      }
      this.toast('success', title, res?.message || '');
      return res;
    } catch (err) {
      if (notifyError && err.status !== 401) {
        this.toast(
          'error',
          err.indeterminate ? 'Status tidak pasti' : 'Operasi checkpoint gagal',
          err.message || 'Permintaan gagal.',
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
    this.addPending(key);
    try {
      const res = await api(
        'DELETE',
        `/api/vms/${encodeURIComponent(vmName)}`,
        { deleteVhds: Boolean(deleteVhds) },
        { timeoutMs: VM_LONG_OPERATION_TIMEOUT_MS },
      );
      this.toast('success', 'VM dihapus', res?.message || `VM '${vmName}' dihapus.`);
      if (this.state.drawerVm && String(this.state.drawerVm).toLowerCase() === key) this.closeDrawer();
      return res;
    } catch (err) {
      if (notifyError && err.status !== 401) {
        this.toast('error', err.indeterminate ? 'Status tidak pasti' : 'Gagal menghapus VM', err.message || 'Permintaan gagal.');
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
    if (!['action', 'applyCheckpoint', 'deleteCheckpoint', 'deleteVm'].includes(modal.kind)) return;
    this.set({ modalBusy: true, modal: { ...modal, error: null } });
    try {
      if (modal.kind === 'action') {
        await this.runVmAction(modal.vmName, modal.action, { notifyError: false });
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
      const message = err?.message || 'Permintaan gagal.';
      const current = this.state.modal;
      if (!current) return;
      if (current.kind !== 'deleteVm') {
        this.toast('error', err?.indeterminate ? 'Status tidak pasti' : 'Aksi gagal', message);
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
    this.set({ modalBusy: true, modal: { ...modal, error: null } });
    try {
      const res = await api('POST', '/api/vms', payload, {
        timeoutMs: VM_LONG_OPERATION_TIMEOUT_MS,
      });
      this.toast('success', 'VM dibuat', res?.message || `VM '${payload.name}' berhasil dibuat.`);
      this.set({ modal: null, modalBusy: false });
      return true;
    } catch (err) {
      if (err.status === 401) {
        this.set({ modalBusy: false });
        return false;
      }
      const cur = this.state.modal;
      if (cur && cur.kind === 'create') {
        this.set({ modal: { ...cur, error: err.message || 'Gagal membuat VM.' }, modalBusy: false });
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
        this.set({ modal: { ...cur, error: err.message || 'Gagal membuat checkpoint.' }, modalBusy: false });
      } else {
        this.set({ modalBusy: false });
      }
    }
  }
}

export const store = new AppStore();

configureApi({
  hasSession: () => Boolean(store.state.me),
  onUnauthorized: () => store.sessionLost('Sesi Anda telah berakhir. Silakan masuk kembali.'),
});
