/* HyperV Web Manager - frontend (vanilla JS, tanpa dependency) */

const appEl = document.getElementById('app');

// ---------------------------------------------------------------------------
// Ikon (inline SVG, gaya stroke 24x24)
// ---------------------------------------------------------------------------
const ICONS = {
  server:
    '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6"/>',
  play: '<path d="M7 4.5v15l12-7.5-12-7.5Z" fill="currentColor" stroke="none"/>',
  power: '<path d="M12 3v9"/><path d="M6.4 6.4a8 8 0 1 0 11.2 0"/>',
  powerOff: '<path d="M12 3v9"/><path d="M6.4 6.4a8 8 0 1 0 11.2 0"/><path d="M3 3l18 18"/>',
  rotate: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
  rotateCcw: '<path d="M3 12a9 9 0 1 0 2.64-6.36"/><path d="M3 3v6h6"/>',
  zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>',
  pause:
    '<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/>',
  save: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
  trash:
    '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
  camera:
    '<path d="M14.5 4h-5L8 6H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-4l-1.5-2Z"/><circle cx="12" cy="13" r="3.5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/>',
  users:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  memory:
    '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10v4M10 10v4M14 10v4M18 10v4"/>',
  disk: '<path d="M22 12H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11Z"/><path d="M6 16h.01M10 16h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  network:
    '<rect x="9" y="2" width="6" height="6" rx="1.5"/><rect x="2" y="16" width="6" height="6" rx="1.5"/><rect x="16" y="16" width="6" height="6" rx="1.5"/><path d="M12 8v3M5 16v-1.5A1.5 1.5 0 0 1 6.5 13h11a1.5 1.5 0 0 1 1.5 1.5V16"/>',
  alert:
    '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.2 2.4 2.4 4.6-4.9"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  logout:
    '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
};

function icon(name, size = 18, cls = '') {
  const body = ICONS[name] || ICONS.info;
  return `<svg class="icon ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

// ---------------------------------------------------------------------------
// Utilitas
// ---------------------------------------------------------------------------
const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC_MAP[c]);
const $ = (sel) => document.querySelector(sel);
const MB = 1024 * 1024;
const GB = 1024 * MB;

function fmtBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 MB';
  if (n >= 1024 * GB) return `${(n / (1024 * GB)).toFixed(1)} TB`;
  if (n >= GB) return `${(n / GB).toFixed(n >= 10 * GB ? 1 : 2)} GB`;
  if (n >= MB) return `${Math.round(n / MB)} MB`;
  return `${Math.round(n / 1024)} KB`;
}

function fmtUptime(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '—';
  const totalMin = Math.floor(n / 60000);
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  if (d > 0) return `${d} hari ${h} jam`;
  if (h > 0) return `${h} jam ${m} mnt`;
  if (m > 0) return `${m} mnt`;
  return 'kurang dari 1 mnt';
}

function fmtDateTime(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return d.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return d.toLocaleString();
  }
}

function fmtTime(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return d.toLocaleTimeString('id-ID', { hour12: false });
  } catch {
    return d.toLocaleTimeString();
  }
}

function fmtRelative(value) {
  const t = new Date(value).getTime();
  if (!Number.isFinite(t)) return '—';
  const sec = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (sec < 10) return 'baru saja';
  if (sec < 60) return `${sec} dtk lalu`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} mnt lalu`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} jam lalu`;
  return fmtDateTime(value);
}

function clampPct(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
}

function titleCase(s) {
  const str = String(s ?? '');
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : str;
}

// ---------------------------------------------------------------------------
// State aplikasi
// ---------------------------------------------------------------------------
const S = {
  me: null,
  demo: false,
  version: '',
  state: { host: null, vms: [], locks: {}, updatedAt: null, demo: false, agentOk: false, agentError: null },
  presence: { online: 0, connections: 0, users: [] },
  activity: [],
  query: '',
  filter: 'all',
  conn: 'connecting',
  drawerVm: null,
  details: { vmName: null, loading: false, error: null, data: null, seq: 0 },
  modal: null,
  pending: new Set(),
  switches: { loaded: false, loading: false, error: null, list: [] },
  lastDrawerSig: '',
  es: null,
  sessionLostFlag: false,
  retryTimer: null,
  modalBusy: false,
};

const ROLE_LABELS = { admin: 'Administrator', viewer: 'Viewer (hanya lihat)' };

// ---------------------------------------------------------------------------
// Lapisan API
// ---------------------------------------------------------------------------
class ApiError extends Error {
  constructor(message, status = 0, lock = null) {
    super(message);
    this.status = status;
    this.lock = lock;
  }
}

async function api(method, url, body) {
  const opts = { method, credentials: 'same-origin', headers: { 'X-Requested-With': 'hyperv-web' } };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    throw new ApiError('Tidak dapat terhubung ke server. Periksa koneksi jaringan Anda.', 0);
  }
  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    if (res.status === 401 && url !== '/api/login' && S.me) {
      sessionLost('Sesi Anda telah berakhir. Silakan masuk kembali.');
    }
    throw new ApiError(data?.error || `Permintaan gagal (HTTP ${res.status}).`, res.status, data?.lock || null);
  }
  return data;
}

// ---------------------------------------------------------------------------
// Toast
// ---------------------------------------------------------------------------
function toast(type, title, msg = '', timeout = 5000) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const ico = type === 'success' ? 'checkCircle' : type === 'error' ? 'alert' : 'info';
  el.innerHTML = `
    <span class="toast-ico">${icon(ico, 18)}</span>
    <div class="toast-body">
      <div class="toast-title">${esc(title)}</div>
      ${msg ? `<div class="toast-msg">${esc(msg)}</div>` : ''}
    </div>
    <button class="toast-x" type="button" aria-label="Tutup notifikasi">${icon('x', 14)}</button>`;
  const remove = () => {
    if (!el.isConnected) return;
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'opacity .18s, transform .18s';
    setTimeout(() => el.remove(), 190);
  };
  el.querySelector('.toast-x').addEventListener('click', remove);
  root.appendChild(el);
  while (root.children.length > 4) root.firstElementChild.remove();
  if (timeout > 0) setTimeout(remove, timeout);
}

// ---------------------------------------------------------------------------
// Metadata state VM & aksi
// ---------------------------------------------------------------------------
const STATE_META = {
  Running: { label: 'Running', tone: 'green', badge: 'badge-green', icon: 'play' },
  Starting: { label: 'Starting…', tone: 'cyan', badge: 'badge-cyan', icon: 'rotateCcw', spin: true },
  Resuming: { label: 'Resuming…', tone: 'cyan', badge: 'badge-cyan', icon: 'rotateCcw', spin: true },
  Off: { label: 'Off', tone: 'gray', badge: 'badge-gray', icon: 'server' },
  Stopped: { label: 'Stopped', tone: 'gray', badge: 'badge-gray', icon: 'server' },
  Stopping: { label: 'Stopping…', tone: 'amber', badge: 'badge-amber', icon: 'rotateCcw', spin: true },
  Paused: { label: 'Paused', tone: 'amber', badge: 'badge-amber', icon: 'pause' },
  PausedCritical: { label: 'Paused (critical)', tone: 'amber', badge: 'badge-amber', icon: 'pause' },
  Pausing: { label: 'Pausing…', tone: 'amber', badge: 'badge-amber', icon: 'rotateCcw', spin: true },
  Saved: { label: 'Saved', tone: 'cyan', badge: 'badge-cyan', icon: 'save' },
  SavedCritical: { label: 'Saved (critical)', tone: 'cyan', badge: 'badge-cyan', icon: 'save' },
  Saving: { label: 'Saving…', tone: 'cyan', badge: 'badge-cyan', icon: 'rotateCcw', spin: true },
};

function stateMeta(state) {
  return STATE_META[state] || { label: String(state || 'Unknown'), tone: 'gray', badge: 'badge-gray', icon: 'server' };
}

const BUCKETS = {
  running: ['Running', 'Starting', 'Resuming'],
  paused: ['Paused', 'PausedCritical', 'Pausing'],
  saved: ['Saved', 'SavedCritical', 'Saving'],
  off: ['Off', 'Stopped', 'Stopping'],
};

function bucketOf(state) {
  for (const key of Object.keys(BUCKETS)) {
    if (BUCKETS[key].includes(state)) return key;
  }
  return 'other';
}

const FILTERS = [
  { key: 'all', label: 'Semua' },
  { key: 'running', label: 'Berjalan' },
  { key: 'paused', label: 'Dijeda' },
  { key: 'saved', label: 'Tersimpan' },
  { key: 'off', label: 'Mati' },
];

const ACTION_UI = {
  start: { label: 'Start', icon: 'play', tone: 'green', btn: 'btn-primary' },
  shutdown: { label: 'Shutdown', icon: 'power', tone: 'amber', btn: 'btn-ghost' },
  turnoff: { label: 'Turn Off', icon: 'powerOff', tone: 'red', btn: 'btn-danger-ghost' },
  restart: { label: 'Restart', icon: 'rotate', tone: 'blue', btn: 'btn-ghost' },
  reset: { label: 'Reset', icon: 'zap', tone: 'red', btn: 'btn-danger-ghost' },
  pause: { label: 'Pause', icon: 'pause', tone: 'amber', btn: 'btn-ghost' },
  resume: { label: 'Resume', icon: 'play', tone: 'green', btn: 'btn-primary' },
  save: { label: 'Save', icon: 'save', tone: 'cyan', btn: 'btn-ghost' },
};

const CARD_ACTIONS = {
  Off: ['start'],
  Running: ['shutdown', 'restart', 'pause', 'save'],
  Paused: ['resume', 'save', 'turnoff', 'reset'],
  Saved: ['start', 'turnoff'],
};

const DRAWER_ACTIONS = {
  Off: ['start'],
  Running: ['restart', 'shutdown', 'pause', 'save', 'reset'],
  Paused: ['resume', 'save', 'turnoff', 'reset'],
  Saved: ['start', 'turnoff'],
};

function getLock(vmName) {
  const locks = S.state.locks || {};
  return locks[String(vmName).toLowerCase()] || null;
}

function isBusy(vmName) {
  return Boolean(getLock(vmName)) || S.pending.has(String(vmName).toLowerCase());
}

function findVm(vmName) {
  const key = String(vmName ?? '').toLowerCase();
  return (S.state.vms || []).find((v) => String(v.name).toLowerCase() === key) || null;
}

function confirmInfo(action, vmName) {
  const n = `<b>${esc(vmName)}</b>`;
  switch (action) {
    case 'shutdown':
      return {
        title: 'Shutdown VM?',
        icon: 'power',
        danger: false,
        confirmLabel: 'Kirim Shutdown',
        html: `Perintah shutdown akan dikirim ke sistem operasi di dalam VM ${n}. Simpan pekerjaan di dalam guest terlebih dahulu bila perlu.`,
      };
    case 'turnoff':
      return {
        title: 'Matikan Paksa (Turn Off)?',
        icon: 'powerOff',
        danger: true,
        confirmLabel: 'Turn Off',
        html: `VM ${n} akan dimatikan segera tanpa shutdown dari sistem operasi guest. <b>Data yang belum tersimpan bisa hilang.</b>`,
      };
    case 'restart':
      return {
        title: 'Restart VM?',
        icon: 'rotate',
        danger: true,
        confirmLabel: 'Restart',
        html: `VM ${n} akan di-shutdown dengan rapi lalu dinyalakan kembali. Layanan di dalam VM akan berhenti sementara.`,
      };
    case 'reset':
      return {
        title: 'Reset VM?',
        icon: 'zap',
        danger: true,
        confirmLabel: 'Reset',
        html: `Reset pada VM ${n} setara menekan tombol reset fisik — sistem operasi guest tidak mendapat kesempatan shutdown. <b>Data yang belum tersimpan bisa hilang.</b>`,
      };
    default:
      return {
        title: 'Lanjutkan aksi?',
        icon: 'alert',
        danger: false,
        confirmLabel: 'Lanjutkan',
        html: `Aksi <b>${esc(ACTION_UI[action]?.label || action)}</b> akan dijalankan pada VM ${n}.`,
      };
  }
}

// ---------------------------------------------------------------------------
// Layar login
// ---------------------------------------------------------------------------
function renderLogin(info = '') {
  teardownLive();
  S.me = null;
  S.modal = null;
  S.drawerVm = null;
  document.body.classList.remove('no-scroll');
  appEl.innerHTML = `
  <div class="login-wrap">
    <div class="login-card">
      <div class="login-brand">
        <div class="brand-mark big">${icon('server', 26)}</div>
        <div>
          <h1>HyperV Web Manager</h1>
          <p>Panel kendali Hyper-V dari browser — real-time &amp; multi-pengguna</p>
        </div>
      </div>
      <div class="login-alert ${info ? 'is-info' : ''}" id="login-alert" ${info ? '' : 'hidden'}>${esc(info)}</div>
      <form class="login-form" id="login-form" novalidate>
        <label class="field">
          <span>Username</span>
          <input id="login-username" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required autofocus>
        </label>
        <label class="field">
          <span>Password</span>
          <span class="pw-wrap">
            <input id="login-password" name="password" type="password" autocomplete="current-password" required>
            <button type="button" class="pw-toggle" data-ui="toggle-pw" aria-label="Tampilkan password">${icon('eye', 18)}</button>
          </span>
        </label>
        <button type="submit" class="btn btn-primary btn-lg" id="login-submit">${icon('logout', 18)} Masuk</button>
      </form>
      <div class="login-foot">${icon('lock', 14)}<span>Terhubung ke <span class="mono">${esc(location.host)}</span>. Gunakan HTTPS / reverse proxy bila diakses dari internet.</span></div>
    </div>
    <div class="login-credit">HyperV Web Manager v${esc(S.version || '1.0.0')} · butuh hak Administrator di server Hyper-V</div>
  </div>`;
  setTimeout(() => {
    const u = $('#login-username');
    if (u) u.focus();
  }, 0);
}

function setLoginAlert(msg) {
  const el = $('#login-alert');
  if (!el) return;
  el.classList.remove('is-info');
  el.textContent = msg;
  el.hidden = false;
}

async function doLogin(form) {
  const username = form.username.value.trim();
  const password = form.password.value;
  if (!username || !password) {
    setLoginAlert('Username dan password wajib diisi.');
    return;
  }
  const btn = $('#login-submit');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Memeriksa…';
  }
  try {
    const res = await api('POST', '/api/login', { username, password });
    S.me = res.user;
    S.demo = Boolean(res.demo);
    S.version = res.version || '';
    resetSessionState();
    enterApp();
  } catch (err) {
    setLoginAlert(err.message || 'Login gagal.');
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `${icon('logout', 18)} Masuk`;
    }
    const pw = $('#login-password');
    if (pw) {
      pw.value = '';
      pw.focus();
    }
  }
}

function resetSessionState() {
  S.state = { host: null, vms: [], locks: {}, updatedAt: null, demo: S.demo, agentOk: false, agentError: null };
  S.presence = { online: 0, connections: 0, users: [] };
  S.activity = [];
  S.query = '';
  S.filter = 'all';
  S.conn = 'connecting';
  S.drawerVm = null;
  S.details = { vmName: null, loading: false, error: null, data: null, seq: 0 };
  S.modal = null;
  S.modalBusy = false;
  S.pending = new Set();
  S.switches = { loaded: false, loading: false, error: null, list: [] };
  S.lastDrawerSig = '';
  S.sessionLostFlag = false;
}

// ---------------------------------------------------------------------------
// Kerangka aplikasi
// ---------------------------------------------------------------------------
function renderShell() {
  const statSkeleton = Array.from({ length: 4 })
    .map(
      () => `<div class="stat-card">
        <div class="skeleton" style="width:42px;height:42px;border-radius:12px;flex:none"></div>
        <div class="stat-body">
          <div class="skeleton skeleton-line" style="width:45%"></div>
          <div class="skeleton skeleton-line" style="width:70%;height:22px"></div>
          <div class="skeleton skeleton-line" style="width:55%;margin-bottom:0"></div>
        </div>
      </div>`,
    )
    .join('');

  appEl.innerHTML = `
  <header class="topbar">
    <div class="brand">
      <div class="brand-mark">${icon('server', 22)}</div>
      <div style="min-width:0">
        <div class="brand-title">HyperV Web Manager</div>
        <div class="brand-sub" id="brand-sub">Menghubungkan ke host…</div>
      </div>
    </div>
    <div class="topbar-right">
      <span class="pill pill-users" id="pill-users"></span>
      <span class="pill pill-conn is-connecting" id="pill-conn"><span class="dot"></span><span>Menyambung…</span></span>
      <span class="chip-demo" id="chip-demo" hidden>Mode Demo</span>
      <div class="user-menu">
        <div class="user-avatar" id="user-avatar"></div>
        <div class="user-info">
          <div class="user-name" id="user-name"></div>
          <div class="user-role" id="user-role"></div>
        </div>
        <button class="icon-btn" type="button" data-ui="logout" title="Keluar" aria-label="Keluar">${icon('logout', 18)}</button>
      </div>
    </div>
  </header>
  <main class="main">
    <div id="banner-root"></div>
    <section class="stats" id="stats-root" aria-label="Ringkasan host">${statSkeleton}</section>
    <div class="content-grid">
      <section class="vm-section">
        <div class="toolbar">
          <label class="search-box">${icon('search', 17)}<input id="vm-search" type="search" placeholder="Cari nama VM…" autocomplete="off" spellcheck="false" aria-label="Cari VM" value="${esc(S.query)}"></label>
          <div class="chips" id="chips-root" role="group" aria-label="Filter status VM"></div>
          <div class="toolbar-right">
            <span class="updated" id="updated-root"></span>
            <button class="btn btn-primary" type="button" data-ui="open-create" id="btn-create">${icon('plus', 17)} Buat VM</button>
          </div>
        </div>
        <div class="vm-grid" id="vm-grid"></div>
      </section>
      <aside class="activity-panel" aria-label="Aktivitas">
        <div class="panel-head">
          <div class="panel-title">${icon('activity', 17)} Aktivitas <span class="live-tag"><span class="dot"></span>LIVE</span></div>
        </div>
        <div class="activity-list" id="activity-root"></div>
      </aside>
    </div>
  </main>
  <div id="drawer-root"></div>
  <div id="modal-root"></div>
  <div class="toast-root" id="toast-root" aria-live="polite"></div>`;
}

let rafPending = false;
function scheduleRender() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    renderDynamic();
  });
}

function renderDynamic() {
  if (!S.me) return;
  renderTopbar();
  renderBanner();
  renderStats();
  renderChips();
  renderGrid();
  renderActivity();
  renderDrawer();
}

function renderTopbar() {
  const host = S.state.host;
  const sub = $('#brand-sub');
  if (sub) {
    sub.textContent = host
      ? `${host.computerName || 'Host'} · ${host.osCaption || 'Hyper-V'}`
      : S.state.agentError
        ? 'Host Hyper-V tidak terhubung'
        : 'Menghubungkan ke host…';
  }

  const users = Array.isArray(S.presence?.users) ? S.presence.users : [];
  const pu = $('#pill-users');
  if (pu) {
    pu.innerHTML = `${icon('users', 14)}<span>${Number(S.presence?.online) || 0} online</span>`;
    pu.title = users.length ? users.map((u) => `${u.username} (${u.role})`).join(', ') : 'Tidak ada pengguna online';
  }

  const pc = $('#pill-conn');
  if (pc) {
    const map = {
      online: ['is-online', 'Live'],
      connecting: ['is-connecting', 'Menyambung…'],
      offline: ['is-offline', 'Terputus'],
    };
    const [cls, txt] = map[S.conn] || map.connecting;
    pc.className = `pill pill-conn ${cls}`;
    pc.innerHTML = `<span class="dot"></span><span>${txt}</span>`;
  }

  const cd = $('#chip-demo');
  if (cd) cd.hidden = !(S.demo || S.state.demo);

  if (S.me) {
    const av = $('#user-avatar');
    if (av) av.textContent = String(S.me.username || '?').slice(0, 2).toUpperCase();
    const un = $('#user-name');
    if (un) un.textContent = S.me.username;
    const ur = $('#user-role');
    if (ur) ur.textContent = ROLE_LABELS[S.me.role] || S.me.role;
  }

  const btnCreate = $('#btn-create');
  if (btnCreate) btnCreate.hidden = S.me?.role !== 'admin';

  const upd = $('#updated-root');
  if (upd) upd.textContent = S.state.updatedAt ? `Diperbarui ${fmtTime(S.state.updatedAt)}` : '';
}

function renderBanner() {
  const root = $('#banner-root');
  if (!root) return;
  let html = '';
  if (!S.state.agentOk && S.state.agentError) {
    html += `<div class="banner banner-danger" role="alert">
      <span class="banner-ico">${icon('alert', 18)}</span>
      <span><span class="banner-title">Hyper-V tidak dapat diakses.</span>${esc(S.state.agentError)}</span>
    </div>`;
  }
  if (S.demo || S.state.demo) {
    html += `<div class="banner banner-info">
      <span class="banner-ico">${icon('info', 18)}</span>
      <span><span class="banner-title">Mode Demo.</span>Data VM di bawah adalah tiruan untuk mencoba tampilan — tidak ada VM sungguhan yang berubah. Jalankan tanpa <span class="mono">--demo</span> (dan sebagai Administrator) untuk mengelola Hyper-V asli.</span>
    </div>`;
  }
  if (S.me?.role === 'viewer') {
    html += `<div class="banner banner-info">
      <span class="banner-ico">${icon('eye', 18)}</span>
      <span><span class="banner-title">Mode lihat saja.</span>Akun Anda (viewer) hanya dapat memantau status VM dan aktivitas. Semua tombol kendali disembunyikan.</span>
    </div>`;
  }
  root.innerHTML = html;
}

function renderStats() {
  const root = $('#stats-root');
  if (!root) return;
  const host = S.state.host || null;
  const vms = S.state.vms || [];
  const counts = { running: 0, paused: 0, saved: 0, off: 0, other: 0 };
  for (const vm of vms) counts[bucketOf(vm.state)]++;
  const total = vms.length;
  const memTotal = Number(host?.memoryTotal) || 0;
  const memFree = Number(host?.memoryFree) || 0;
  const memUsed = memTotal > 0 ? Math.max(0, memTotal - memFree) : 0;
  const memPct = memTotal > 0 ? clampPct((memUsed / memTotal) * 100) : 0;
  const cpuPct = host && host.cpuLoad != null ? clampPct(host.cpuLoad) : null;
  const memSub = memTotal > 0 ? `dari ${fmtBytes(memTotal)} · tersedia ${fmtBytes(memFree)}` : 'Menunggu data host…';
  const cpuSub = host?.logicalProcessors ? `${host.logicalProcessors} prosesor logis · ${clampPct(100 - (cpuPct ?? 0))}% idle` : 'Menunggu data host…';

  root.innerHTML = `
    <div class="stat-card tone-blue">
      <div class="stat-icon">${icon('server', 21)}</div>
      <div class="stat-body">
        <div class="stat-label">Total VM</div>
        <div class="stat-value">${total}</div>
        <div class="stat-sub">${counts.running} berjalan · ${counts.off} mati</div>
      </div>
    </div>
    <div class="stat-card tone-green">
      <div class="stat-icon">${icon('play', 21)}</div>
      <div class="stat-body">
        <div class="stat-label">VM Berjalan</div>
        <div class="stat-value">${counts.running}</div>
        <div class="stat-sub">${counts.paused} dijeda · ${counts.saved} tersimpan</div>
      </div>
    </div>
    <div class="stat-card tone-amber">
      <div class="stat-icon">${icon('cpu', 21)}</div>
      <div class="stat-body">
        <div class="stat-label">Beban CPU Host</div>
        <div class="stat-value">${cpuPct == null ? '—' : `${cpuPct}%`}</div>
        <div class="stat-bar"><div class="bar"><span style="width:${cpuPct ?? 0}%"></span></div></div>
        <div class="stat-sub">${esc(cpuSub)}</div>
      </div>
    </div>
    <div class="stat-card tone-cyan">
      <div class="stat-icon">${icon('memory', 21)}</div>
      <div class="stat-body">
        <div class="stat-label">Memori Host Terpakai</div>
        <div class="stat-value">${memTotal > 0 ? fmtBytes(memUsed) : '—'}</div>
        <div class="stat-bar"><div class="bar"><span style="width:${memPct}%"></span></div></div>
        <div class="stat-sub">${esc(memSub)}</div>
      </div>
    </div>`;
}

function renderChips() {
  const root = $('#chips-root');
  if (!root) return;
  const vms = S.state.vms || [];
  const counts = { all: vms.length, running: 0, paused: 0, saved: 0, off: 0 };
  for (const vm of vms) {
    const b = bucketOf(vm.state);
    if (b in counts) counts[b]++;
  }
  root.innerHTML = FILTERS.map((f) => {
    const active = S.filter === f.key;
    return `<button class="chip-filter ${active ? 'is-active' : ''}" type="button" data-ui="filter" data-filter="${f.key}" aria-pressed="${active}">${f.label}<span class="chip-count">${counts[f.key]}</span></button>`;
  }).join('');
}

// ---------------------------------------------------------------------------
// Grid VM
// ---------------------------------------------------------------------------
function vmCard(vm) {
  const meta = stateMeta(vm.state);
  const lock = getLock(vm.name);
  const pendingLocal = S.pending.has(String(vm.name).toLowerCase());
  const busy = Boolean(lock) || pendingLocal;
  const isAdmin = S.me?.role === 'admin';
  const actions = CARD_ACTIONS[vm.state] || [];

  const cpuPct = vm.state === 'Running' ? clampPct(vm.cpuUsage) : 0;
  const cpuText = vm.state === 'Running' ? `${cpuPct}%` : vm.state === 'Paused' || vm.state === 'PausedCritical' ? 'Dijeda' : '—';
  const memBase = Number(vm.dynamicMemoryEnabled ? vm.memoryMaximum : vm.memoryStartup) || 0;
  const memAssigned = Number(vm.memoryAssigned) || 0;
  const memPct = memBase > 0 ? clampPct((memAssigned / memBase) * 100) : 0;
  const memText = memAssigned > 0 ? `${fmtBytes(memAssigned)}${memBase > 0 ? ` / ${fmtBytes(memBase)}` : ''}` : '—';

  const adapters = Array.isArray(vm.adapters) ? vm.adapters : [];
  const switchNames = [...new Set(adapters.map((a) => a.switchName).filter(Boolean))];
  const ips = adapters.flatMap((a) => (Array.isArray(a.ipAddresses) ? a.ipAddresses : []));
  let metaHtml = '';
  if (switchNames.length) metaHtml += `<span>${icon('network', 13)} ${esc(switchNames.join(', '))}</span>`;
  if (ips.length) {
    metaHtml += ips
      .slice(0, 3)
      .map((ip) => `<span class="pill-soft tone-blue meta-ip">${esc(ip)}</span>`)
      .join('');
  } else if (vm.state === 'Running') {
    metaHtml += `<span>Tidak ada IP</span>`;
  }
  if (Number(vm.uptimeMs) > 0) metaHtml += `<span>${icon('clock', 13)} ${esc(fmtUptime(vm.uptimeMs))}</span>`;
  if (!metaHtml) metaHtml = `<span>Generasi ${vm.generation}</span>`;

  const nameAttr = esc(vm.name);
  let actionHtml = '';
  if (isAdmin) {
    for (const act of actions) {
      const a = ACTION_UI[act];
      if (!a) continue;
      actionHtml += `<button class="act-btn tone-${a.tone}" type="button" data-act="${act}" data-vm="${nameAttr}" title="${a.label}" aria-label="${a.label} ${nameAttr}" ${busy ? 'disabled' : ''}>${icon(a.icon, 17)}</button>`;
    }
    actionHtml += `<button class="act-btn tone-purple" type="button" data-ui="open-checkpoint" data-vm="${nameAttr}" title="Buat Checkpoint" aria-label="Buat checkpoint ${nameAttr}" ${busy ? 'disabled' : ''}>${icon('camera', 17)}</button>`;
  } else {
    actionHtml = `<span class="muted-note">Hanya lihat</span>`;
  }

  let busyHtml = '';
  if (busy) {
    let text;
    if (lock) {
      text =
        lock.username === S.me?.username
          ? `<span>Memproses ${esc(lock.actionLabel)}…</span>`
          : `<span>${esc(lock.actionLabel)} oleh <b>${esc(lock.username)}</b> sedang berjalan…</span>`;
    } else {
      text = `<span>Mengirim permintaan…</span>`;
    }
    busyHtml = `<div class="vm-busy"><span class="spinner"></span>${text}</div>`;
  }

  return `<article class="vm-card ${busy ? 'is-busy' : ''}" data-vm="${nameAttr}">
    <div class="vm-card-top">
      <div class="vm-ident" data-ui="open-drawer" data-vm="${nameAttr}" role="button" tabindex="0" title="Lihat detail ${nameAttr}">
        <div class="state-tile tone-${meta.tone}">${icon(meta.icon, 20, meta.spin ? 'spin' : '')}</div>
        <div class="vm-title-wrap">
          <h3 class="vm-name">${nameAttr}</h3>
          <div class="vm-sub">Gen ${vm.generation} · ${vm.processorCount} vCPU · ${fmtBytes(vm.memoryStartup)}</div>
        </div>
      </div>
      <span class="badge ${meta.badge}"><span class="dot"></span>${esc(meta.label)}</span>
    </div>
    <div class="vm-metrics">
      <div>
        <div class="metric-head"><span>CPU</span><b>${esc(cpuText)}</b></div>
        <div class="bar"><span style="width:${cpuPct}%"></span></div>
      </div>
      <div>
        <div class="metric-head"><span>Memori</span><b>${esc(memText)}</b></div>
        <div class="bar"><span style="width:${memPct}%"></span></div>
      </div>
    </div>
    <div class="vm-meta">${metaHtml}</div>
    ${busyHtml}
    <div class="vm-actions">
      <div class="action-icons">${actionHtml}</div>
      <button class="act-btn" type="button" data-ui="open-drawer" data-vm="${nameAttr}" title="Detail VM" aria-label="Detail ${nameAttr}">${icon('chevronRight', 18)}</button>
    </div>
  </article>`;
}

function vmCardSkeleton() {
  return `<div class="vm-card">
    <div class="vm-card-top">
      <div style="display:flex;gap:11px;align-items:center;flex:1">
        <div class="skeleton" style="width:40px;height:40px;border-radius:12px;flex:none"></div>
        <div style="flex:1">
          <div class="skeleton skeleton-line" style="width:60%;margin-bottom:7px"></div>
          <div class="skeleton skeleton-line" style="width:42%;height:10px;margin-bottom:0"></div>
        </div>
      </div>
      <div class="skeleton" style="width:70px;height:24px;border-radius:999px"></div>
    </div>
    <div class="skeleton skeleton-line" style="height:8px;margin:2px 0"></div>
    <div class="skeleton skeleton-line" style="width:70%;height:12px;margin-bottom:4px"></div>
    <div class="skeleton skeleton-line" style="width:100%;height:1px;margin:8px 0 4px"></div>
    <div style="display:flex;gap:6px">
      <div class="skeleton" style="width:34px;height:34px;border-radius:10px"></div>
      <div class="skeleton" style="width:34px;height:34px;border-radius:10px"></div>
      <div class="skeleton" style="width:34px;height:34px;border-radius:10px"></div>
    </div>
  </div>`;
}

function renderGrid() {
  const root = $('#vm-grid');
  if (!root) return;
  const all = [...(S.state.vms || [])].sort((a, b) => String(a.name).localeCompare(String(b.name)));

  if (!all.length) {
    if (!S.state.agentOk && S.state.agentError) {
      root.innerHTML = `<div class="vm-empty">
        <div class="vm-empty-ico">${icon('alert', 26)}</div>
        <h3>Tidak dapat memuat daftar VM</h3>
        <p>${esc(S.state.agentError)}</p>
      </div>`;
      return;
    }
    if (!S.state.updatedAt) {
      root.innerHTML = Array.from({ length: 4 })
        .map(vmCardSkeleton)
        .join('');
      return;
    }
    const isAdmin = S.me?.role === 'admin';
    root.innerHTML = `<div class="vm-empty">
      <div class="vm-empty-ico">${icon('server', 26)}</div>
      <h3>Belum ada VM di host ini</h3>
      <p>${isAdmin ? 'Mulai dengan membuat VM baru, atau buat VM melalui Hyper-V Manager di server.' : 'Hubungi Administrator untuk membuat VM baru.'}</p>
      ${isAdmin ? `<button class="btn btn-primary" type="button" data-ui="open-create">${icon('plus', 17)} Buat VM</button>` : ''}
    </div>`;
    return;
  }

  const q = S.query.trim().toLowerCase();
  const filtered = all.filter((vm) => {
    if (S.filter !== 'all' && bucketOf(vm.state) !== S.filter) return false;
    if (q && !String(vm.name).toLowerCase().includes(q)) return false;
    return true;
  });

  if (!filtered.length) {
    root.innerHTML = `<div class="vm-empty">
      <div class="vm-empty-ico">${icon('search', 26)}</div>
      <h3>Tidak ada VM yang cocok</h3>
      <p>Tidak ada VM yang sesuai dengan pencarian atau filter status yang dipilih.</p>
      <button class="btn btn-ghost" type="button" data-ui="reset-filter">${icon('refresh', 16)} Reset filter</button>
    </div>`;
    return;
  }

  root.innerHTML = filtered.map(vmCard).join('');
}

// ---------------------------------------------------------------------------
// Panel aktivitas
// ---------------------------------------------------------------------------
const ACTIVITY_PHRASE = {
  'vm.start': 'menjalankan VM',
  'vm.shutdown': 'mengirim shutdown ke',
  'vm.turnoff': 'mematikan paksa',
  'vm.restart': 'me-restart',
  'vm.reset': 'me-reset',
  'vm.pause': 'menjeda',
  'vm.resume': 'melanjutkan',
  'vm.save': 'menyimpan state',
  'vm.create': 'membuat VM',
  'vm.delete': 'menghapus VM',
  'checkpoint.create': 'membuat checkpoint',
  'checkpoint.apply': 'menerapkan checkpoint',
  'checkpoint.delete': 'menghapus checkpoint',
};

function activityView(entry) {
  const action = String(entry.action || '');
  const isError = entry.result === 'error';
  const isAuth = action.startsWith('auth.');
  let ico = 'server';
  let html = '';
  if (action === 'auth.login') {
    ico = 'shield';
    html = `<b>${esc(entry.user)}</b> masuk ke aplikasi`;
  } else if (action === 'auth.login_failed') {
    ico = 'alert';
    html = `<b>${esc(entry.target || entry.user)}</b> gagal login`;
  } else if (action === 'auth.logout') {
    ico = 'logout';
    html = `<b>${esc(entry.user)}</b> keluar dari aplikasi`;
  } else {
    const phrase = ACTIVITY_PHRASE[action];
    if (phrase) {
      if (isError) ico = 'alert';
      else if (action.startsWith('checkpoint.')) ico = 'camera';
      else if (action === 'vm.delete') ico = 'trash';
      else if (action === 'vm.start' || action === 'vm.resume') ico = 'play';
      else if (action === 'vm.pause') ico = 'pause';
      else if (action === 'vm.save') ico = 'save';
      else if (action === 'vm.restart') ico = 'rotate';
      else if (action === 'vm.reset') ico = 'zap';
      else if (action === 'vm.shutdown' || action === 'vm.turnoff') ico = 'power';
      let detail = '';
      if (action === 'checkpoint.create' && entry.detail) detail = ` <span class="cp-detail">“${esc(entry.detail)}”</span>`;
      html = `<b>${esc(entry.user)}</b> ${phrase} <b>${esc(entry.target)}</b>${detail}`;
    } else {
      ico = 'info';
      html = `<b>${esc(entry.user)}</b> ${esc(action)} <b>${esc(entry.target || '')}</b>`;
    }
  }
  const cls = `activity-item ${isError ? 'is-error' : ''} ${isAuth ? 'is-auth' : ''}`;
  const role = entry.role && entry.role !== 'guest' && !isAuth ? ` · ${esc(entry.role)}` : '';
  const msg = isError && entry.message ? `<div class="activity-msg">${esc(entry.message)}</div>` : '';
  const time = fmtRelative(entry.ts);
  return `<div class="${cls}">
    <div class="activity-ico">${icon(ico, 15)}</div>
    <div class="activity-body">
      <div class="activity-text">${html}${role}</div>
      ${msg}
      <div class="activity-time" title="${esc(fmtDateTime(entry.ts))}">${esc(time)}</div>
    </div>
  </div>`;
}

function renderActivity() {
  const root = $('#activity-root');
  if (!root) return;
  const list = Array.isArray(S.activity) ? S.activity : [];
  if (!list.length) {
    root.innerHTML = `<div class="activity-empty">Belum ada aktivitas.<br>Aksi pengguna akan muncul di sini secara real-time.</div>`;
    return;
  }
  root.innerHTML = list.map(activityView).join('');
}

// ---------------------------------------------------------------------------
// Panel detail VM (drawer)
// ---------------------------------------------------------------------------
function kvItem(label, valueHtml, span2 = false) {
  return `<div class="kv ${span2 ? 'span-2' : ''}"><div class="kv-label">${label}</div><div class="kv-value">${valueHtml}</div></div>`;
}

function drawerDetailsHtml(vmName, data, live) {
  const busy = isBusy(vmName);
  const isAdmin = S.me?.role === 'admin';
  const nameAttr = esc(vmName);

  // ---- checkpoint ----
  const cps = (Array.isArray(data.checkpoints) ? [...data.checkpoints] : []).sort(
    (a, b) => new Date(b.creationTime).getTime() - new Date(a.creationTime).getTime(),
  );
  const cpRows = cps.length
    ? cps
        .map((cp) => {
          const idAttr = esc(cp.id);
          const labelAttr = esc(cp.name || 'Checkpoint');
          const actions = isAdmin
            ? `<div class="cp-actions">
                <button class="btn btn-ghost btn-sm" type="button" data-ui="apply-checkpoint" data-vm="${nameAttr}" data-id="${idAttr}" data-label="${labelAttr}" ${busy ? 'disabled' : ''}>${icon('rotateCcw', 14)} Terapkan</button>
                <button class="btn btn-danger-ghost btn-sm" type="button" data-ui="delete-checkpoint" data-vm="${nameAttr}" data-id="${idAttr}" data-label="${labelAttr}" ${busy ? 'disabled' : ''}>${icon('trash', 14)} Hapus</button>
              </div>`
            : '';
          return `<div class="cp-item">
            <div class="cp-ico">${icon('camera', 15)}</div>
            <div class="cp-main">
              <div class="cp-name">${esc(cp.name || 'Checkpoint')}</div>
              <div class="cp-meta">
                <span class="pill-soft">${esc(cp.snapshotType || 'Standard')}</span>
                <span title="${esc(fmtDateTime(cp.creationTime))}">${esc(fmtDateTime(cp.creationTime))}</span>
              </div>
            </div>
            ${actions}
          </div>`;
        })
        .join('')
    : `<div class="empty-hint">Belum ada checkpoint untuk VM ini.</div>`;

  const cpSection = `<div class="detail-section">
    <div class="detail-section-head">
      <div class="detail-section-title">${icon('camera', 14)} Checkpoint (${cps.length})</div>
      ${
        isAdmin
          ? `<button class="btn btn-ghost btn-sm" type="button" data-ui="open-checkpoint" data-vm="${nameAttr}" ${busy ? 'disabled' : ''}>${icon('plus', 14)} Buat Checkpoint</button>`
          : ''
      }
    </div>
    <div class="section-hint">Checkpoint otomatis: <b>${data.automaticCheckpointsEnabled ? 'Aktif' : 'Nonaktif'}</b> · Jenis: ${esc(data.checkpointType || '—')}</div>
    <div class="list-rows">${cpRows}</div>
  </div>`;

  // ---- disk & dvd ----
  const disks = Array.isArray(data.disks) ? data.disks : [];
  const dvds = (Array.isArray(data.dvdDrives) ? data.dvdDrives : []).filter((d) => d && d.path);
  const diskRows = disks
    .map((d) => {
      const ctrl = `${d.controllerType || 'Controller'} ${d.controllerNumber ?? '?'}:${d.controllerLocation ?? '?'}`;
      const bits = [`<span class="pill-soft">${esc(ctrl)}</span>`];
      if (d.vhdType) bits.push(`<span>${esc(d.vhdType)}</span>`);
      if (d.size != null) bits.push(`<span>${fmtBytes(d.size)}</span>`);
      if (d.exists) {
        if (d.fileSize != null) bits.push(`<span>Ukuran file: ${fmtBytes(d.fileSize)}</span>`);
      } else {
        bits.push(`<span class="badge badge-red"><span class="dot"></span>File tidak ditemukan</span>`);
      }
      return `<div class="disk-item">
        <div class="disk-main">
          <div class="disk-path">${esc(d.path || '(tanpa path)')}</div>
          <div class="disk-meta">${bits.join('')}</div>
        </div>
      </div>`;
    })
    .join('');
  const dvdRows = dvds
    .map((d) => {
      const ctrl = `${d.controllerNumber ?? '?'}:${d.controllerLocation ?? '?'}`;
      return `<div class="disk-item">
        <div class="disk-main">
          <div class="disk-path">${esc(d.path)}</div>
          <div class="disk-meta"><span class="pill-soft">DVD ${esc(ctrl)}</span><span>ISO terpasang</span></div>
        </div>
      </div>`;
    })
    .join('');
  const diskSection = `<div class="detail-section">
    <div class="detail-section-head">
      <div class="detail-section-title">${icon('disk', 14)} Disk &amp; DVD</div>
    </div>
    <div class="list-rows">
      ${diskRows || `<div class="empty-hint">Tidak ada hard disk virtual yang terpasang.</div>`}
      ${dvdRows}
    </div>
    ${!dvdRows && diskRows ? `<div class="section-hint">Tidak ada ISO yang terpasang di drive DVD.</div>` : ''}
  </div>`;

  // ---- jaringan ----
  const adapters = Array.isArray(data.adapters) ? data.adapters : [];
  const netRows = adapters.length
    ? adapters
        .map((a) => {
          const ips = Array.isArray(a.ipAddresses) ? a.ipAddresses : [];
          const ipHtml = ips.length
            ? ips.map((ip) => `<span class="ip-chip">${esc(ip)}</span>`).join('')
            : `<span>Tidak ada IP</span>`;
          return `<div class="net-item">
            <div class="net-ico">${icon('network', 15)}</div>
            <div class="net-main">
              <div class="net-name">${esc(a.name || 'Adapter')} ${a.isConnected ? '<span class="badge badge-green"><span class="dot"></span>Terhubung</span>' : '<span class="badge badge-gray"><span class="dot"></span>Tidak terhubung</span>'}</div>
              <div class="net-meta">
                <span>Switch: <b>${esc(a.switchName || '—')}</b></span>
                <span>MAC: <span class="mono">${esc(a.macAddress || '—')}</span></span>
                <span>${esc(a.status || '')}</span>
              </div>
              <div class="net-meta">${ipHtml}</div>
            </div>
          </div>`;
        })
        .join('')
    : `<div class="empty-hint">Tidak ada adapter jaringan.</div>`;
  const netSection = `<div class="detail-section">
    <div class="detail-section-head">
      <div class="detail-section-title">${icon('network', 14)} Jaringan (${adapters.length})</div>
    </div>
    <div class="list-rows">${netRows}</div>
  </div>`;

  // ---- informasi umum ----
  const isRunning = live.state === 'Running';
  const memVal = live.dynamicMemoryEnabled
    ? `Dinamis ${fmtBytes(live.memoryMinimum)} – ${fmtBytes(live.memoryMaximum)}${live.memoryAssigned > 0 ? ` · terpasang ${fmtBytes(live.memoryAssigned)}` : ''}`
    : `Statis ${fmtBytes(live.memoryStartup)}${live.memoryAssigned > 0 ? ` · terpasang ${fmtBytes(live.memoryAssigned)}` : ''}`;
  const infoSection = `<div class="detail-section">
    <div class="detail-section-head">
      <div class="detail-section-title">${icon('info', 14)} Informasi</div>
    </div>
    <div class="kv-grid">
      ${kvItem('Status', esc(live.status || '—'))}
      ${kvItem('Uptime', esc(fmtUptime(live.uptimeMs)))}
      ${kvItem('CPU', `${live.processorCount} vCPU${isRunning ? ` · pemakaian ${clampPct(live.cpuUsage)}%` : ''}`)}
      ${kvItem('Versi', esc(live.version || '—'))}
      ${kvItem('Memori', esc(memVal), true)}
      ${kvItem('Generasi', `Generasi ${live.generation}`)}
      ${kvItem('Aksi start otomatis', esc(live.automaticStartAction || '—'))}
      ${kvItem('Aksi stop otomatis', esc(live.automaticStopAction || '—'))}
      ${kvItem('ID VM', `<span class="mono">${esc(live.id || '—')}</span>`, true)}
      ${live.notes ? kvItem('Catatan', esc(live.notes), true) : ''}
    </div>
  </div>`;

  return infoSection + cpSection + diskSection + netSection;
}

function renderDrawer() {
  const root = $('#drawer-root');
  if (!root) return;
  if (!S.drawerVm) {
    if (root.innerHTML) root.innerHTML = '';
    delete root.dataset.vm;
    syncBodyScroll();
    return;
  }

  const name = S.drawerVm;
  const vm = findVm(name);
  const matched = S.details.vmName === name;
  const data = matched ? S.details.data : null;
  const loading = matched ? S.details.loading : false;
  const error = matched ? S.details.error : null;
  const live = data ? { ...data, ...(vm || {}) } : vm || null;
  const displayName = live?.name || name;
  const state = live?.state || '';
  const meta = live ? stateMeta(state) : { label: 'Memuat…', tone: 'gray', badge: 'badge-gray', icon: 'rotateCcw', spin: true };
  const lock = getLock(name);
  const pendingLocal = S.pending.has(name.toLowerCase());
  const busy = Boolean(lock) || pendingLocal;
  const isAdmin = S.me?.role === 'admin';
  const nameAttr = esc(displayName);

  syncBodyScroll();
  const prevBody = root.querySelector('.drawer-body');
  const sameVm = root.dataset.vm === name;
  const prevScroll = prevBody && sameVm ? prevBody.scrollTop : 0;

  let actionsHtml = '';
  if (isAdmin) {
    if (live) {
      const acts = DRAWER_ACTIONS[state] || [];
      for (const act of acts) {
        const a = ACTION_UI[act];
        if (!a) continue;
        actionsHtml += `<button class="btn ${a.btn || 'btn-ghost'} btn-sm" type="button" data-act="${act}" data-vm="${nameAttr}" ${busy ? 'disabled' : ''}>${icon(a.icon, 15)} ${a.label}</button>`;
      }
      actionsHtml += `<button class="btn btn-ghost btn-sm" type="button" data-ui="open-checkpoint" data-vm="${nameAttr}" ${busy ? 'disabled' : ''}>${icon('camera', 15)} Checkpoint</button>`;
      if (state === 'Off') {
        actionsHtml += `<button class="btn btn-danger-ghost btn-sm" type="button" data-ui="delete-vm" data-vm="${nameAttr}" ${busy ? 'disabled' : ''}>${icon('trash', 15)} Hapus VM</button>`;
      }
    }
  } else {
    actionsHtml = `<span class="readonly-badge">${icon('eye', 14)} Hanya lihat</span>`;
  }

  let busyHtml = '';
  if (busy) {
    let text;
    if (lock) {
      text =
        lock.username === S.me?.username
          ? `<span>Memproses ${esc(lock.actionLabel)}…</span>`
          : `<span>${esc(lock.actionLabel)} oleh <b>${esc(lock.username)}</b> sedang berjalan…</span>`;
    } else {
      text = `<span>Mengirim permintaan…</span>`;
    }
    busyHtml = `<div class="vm-busy"><span class="spinner"></span>${text}</div>`;
  }

  let bodyHtml = busyHtml;
  if (!data && (loading || !matched || !error)) {
    bodyHtml += `<div class="detail-section">
      <div class="skeleton skeleton-line" style="width:35%"></div>
      <div class="skeleton-grid">
        <div class="skeleton skeleton-block"></div>
        <div class="skeleton skeleton-block"></div>
        <div class="skeleton skeleton-block"></div>
        <div class="skeleton skeleton-block"></div>
      </div>
    </div>
    <div class="detail-section">
      <div class="skeleton skeleton-line" style="width:28%"></div>
      <div class="skeleton skeleton-line" style="width:92%"></div>
      <div class="skeleton skeleton-line" style="width:70%"></div>
      <div class="skeleton skeleton-line" style="width:50%;margin-bottom:0"></div>
    </div>`;
  } else if (!data && error) {
    bodyHtml += `<div class="detail-section">
      <div class="drawer-error">
        ${icon('alert', 28)}
        <div>${esc(error)}</div>
        <button class="btn btn-ghost btn-sm" type="button" data-ui="retry-details" data-vm="${nameAttr}">${icon('refresh', 15)} Coba Lagi</button>
      </div>
    </div>`;
  } else if (data) {
    bodyHtml += drawerDetailsHtml(name, data, live);
  }

  root.dataset.vm = name;
  root.innerHTML = `
    <div class="drawer-backdrop" data-ui="close-drawer"></div>
    <aside class="drawer" role="dialog" aria-modal="true" aria-label="Detail VM ${nameAttr}">
      <div class="drawer-head">
        <div class="drawer-title-row">
          <div class="state-tile tone-${meta.tone}">${icon(meta.icon, 20, meta.spin ? 'spin' : '')}</div>
          <div class="drawer-title">
            <h2>${nameAttr}</h2>
            <div class="drawer-sub">
              <span class="badge ${meta.badge}"><span class="dot"></span>${esc(meta.label)}</span>
              ${
                live
                  ? `<span>Generasi ${live.generation}</span><span>·</span><span>${live.processorCount} vCPU</span><span>·</span><span>${fmtBytes(live.memoryStartup)}</span>`
                  : ''
              }
            </div>
          </div>
          <button class="icon-btn" type="button" data-ui="close-drawer" title="Tutup" aria-label="Tutup panel detail">${icon('x', 18)}</button>
        </div>
        <div class="drawer-actions">${actionsHtml}</div>
      </div>
      <div class="drawer-body">${bodyHtml}</div>
    </aside>`;

  const nb = root.querySelector('.drawer-body');
  if (nb && prevScroll > 0) nb.scrollTop = prevScroll;
}

function drawerSignature(vmName) {
  const vm = findVm(vmName);
  const lock = getLock(vmName);
  return `${vm?.state || 'missing'}#${lock ? `${lock.action}|${lock.username}|${lock.startedAt}` : ''}`;
}

function openDrawer(vmName) {
  const name = findVm(vmName)?.name || vmName;
  if (S.drawerVm === name && S.details.vmName === name && !S.details.error) {
    renderDrawer();
    return;
  }
  S.drawerVm = name;
  S.details = { vmName: name, loading: true, error: null, data: null, seq: S.details.seq + 1 };
  S.lastDrawerSig = drawerSignature(name);
  renderDrawer();
  fetchDetails(name);
}

function closeDrawer() {
  S.drawerVm = null;
  S.lastDrawerSig = '';
  renderDrawer();
}

async function fetchDetails(vmName) {
  const seq = S.details.seq + 1;
  if (S.details.vmName !== vmName) {
    S.details = { vmName, loading: true, error: null, data: null, seq };
  } else {
    S.details.seq = seq;
    S.details.loading = true;
    S.details.error = null;
  }
  scheduleRender();
  try {
    const res = await api('GET', `/api/vms/${encodeURIComponent(vmName)}/details`);
    if (S.details.seq !== seq || S.drawerVm !== vmName) return;
    S.details.data = res.details;
    S.details.error = null;
  } catch (err) {
    if (S.details.seq !== seq || S.drawerVm !== vmName) return;
    if (err.status === 401) return;
    if (err.status === 404) {
      toast('info', 'VM tidak ditemukan', err.message || `VM '${vmName}' sudah tidak ada.`);
      if (S.drawerVm === vmName) closeDrawer();
      return;
    }
    S.details.error = err.message || 'Gagal memuat detail VM.';
  } finally {
    if (S.details.seq === seq && S.drawerVm === vmName) {
      S.details.loading = false;
      scheduleRender();
    }
  }
}

function refreshDrawerIfNeeded() {
  if (!S.drawerVm) return;
  const name = S.drawerVm;
  if (S.pending.has(String(name).toLowerCase())) return;
  if (!S.details.vmName || S.details.vmName.toLowerCase() !== name.toLowerCase()) return;
  const sig = drawerSignature(name);
  if (sig !== S.lastDrawerSig) {
    S.lastDrawerSig = sig;
    if (!S.details.loading) fetchDetails(S.details.vmName || name);
  }
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------
function syncBodyScroll() {
  document.body.classList.toggle('no-scroll', Boolean(S.drawerVm || S.modal));
}

function showConfirm({ title, icon: ico = 'alert', danger = false, confirmLabel = 'Lanjutkan', html, onConfirm }) {
  S.modal = { type: 'confirm', title, icon: ico, danger, confirmLabel, html, onConfirm };
  S.modalBusy = false;
  renderModal();
}

function closeModal() {
  if (S.modalBusy) return;
  S.modal = null;
  S.modalBusy = false;
  renderModal();
}

function renderModal() {
  const root = $('#modal-root');
  if (!root) return;
  if (!S.modal) {
    if (root.innerHTML) root.innerHTML = '';
    syncBodyScroll();
    return;
  }
  let html = '';
  let focusSel = '';
  if (S.modal.type === 'confirm') {
    html = confirmModalHtml(S.modal);
    focusSel = '#modal-confirm-btn';
  } else if (S.modal.type === 'create') {
    html = createModalHtml();
    focusSel = '#f-name';
  } else if (S.modal.type === 'checkpoint') {
    html = checkpointModalHtml(S.modal);
    focusSel = '#cp-name';
  }
  root.innerHTML = html;
  syncBodyScroll();
  if (focusSel) {
    setTimeout(() => {
      const el = $(focusSel);
      if (el && !el.disabled) el.focus();
    }, 0);
  }
}

function confirmModalHtml(m) {
  return `<div class="modal-backdrop" data-ui="close-modal"></div>
  <div class="modal modal-sm" role="dialog" aria-modal="true" aria-label="${esc(m.title)}">
    <div class="modal-body">
      <div class="confirm-body">
        <div class="confirm-icon ${m.danger ? 'danger' : ''}">${icon(m.icon || 'alert', 20)}</div>
        <div style="min-width:0;flex:1">
          <h3 style="margin:0;font-size:16px;font-weight:700">${esc(m.title)}</h3>
          <p>${m.html}</p>
        </div>
      </div>
      <div class="form-alert" id="modal-confirm-error" hidden></div>
      <div class="modal-foot">
        <button class="btn btn-ghost" type="button" data-ui="close-modal">Batal</button>
        <button class="btn ${m.danger ? 'btn-danger' : 'btn-primary'}" type="button" id="modal-confirm-btn" data-ui="confirm-ok">${esc(m.confirmLabel || 'Lanjutkan')}</button>
      </div>
    </div>
  </div>`;
}

function switchSelectHtml() {
  const sw = S.switches;
  if (sw.loading && !sw.loaded && !sw.error) {
    return `<select id="f-switch" disabled><option>Memuat virtual switch…</option></select>`;
  }
  const opts = [
    `<option value="">— Tanpa koneksi jaringan —</option>`,
    ...(sw.list || []).map(
      (s) => `<option value="${esc(s.name)}">${esc(s.name)}${s.switchType ? ` (${esc(s.switchType)})` : ''}</option>`,
    ),
  ].join('');
  return `<select id="f-switch" name="switchName">${opts}</select>${switchErrorHtml()}`;
}

function switchErrorHtml() {
  if (!S.switches.error) return '';
  return `<div class="field-hint is-error" id="sw-error">${esc(S.switches.error)} <button type="button" class="btn btn-subtle btn-sm" data-ui="reload-switches">Coba lagi</button></div>`;
}

function updateSwitchField() {
  const sel = $('#f-switch');
  if (!sel) return;
  const wrap = sel.parentElement;
  if (!wrap) return;
  const oldErr = wrap.querySelector('#sw-error');
  if (oldErr) oldErr.remove();
  if (S.switches.loading) {
    sel.disabled = true;
    sel.innerHTML = `<option>Memuat virtual switch…</option>`;
    return;
  }
  const cur = sel.value;
  sel.disabled = false;
  sel.innerHTML = [
    `<option value="">— Tanpa koneksi jaringan —</option>`,
    ...(S.switches.list || []).map(
      (s) => `<option value="${esc(s.name)}">${esc(s.name)}${s.switchType ? ` (${esc(s.switchType)})` : ''}</option>`,
    ),
  ].join('');
  if (cur && [...sel.options].some((o) => o.value === cur)) sel.value = cur;
  if (S.switches.error) wrap.insertAdjacentHTML('beforeend', switchErrorHtml());
}

function createModalHtml() {
  const hostLp = Number(S.state.host?.logicalProcessors) || 0;
  const defaultCpu = Math.max(1, Math.min(2, hostLp || 2));
  return `<div class="modal-backdrop" data-ui="close-modal"></div>
  <div class="modal modal-lg" role="dialog" aria-modal="true" aria-label="Buat VM Baru">
    <div class="modal-head">
      <h3>Buat VM Baru</h3>
      <button class="icon-btn" type="button" data-ui="close-modal" aria-label="Tutup">${icon('x', 18)}</button>
    </div>
    <form id="create-form" class="modal-form" novalidate>
      <div class="modal-body form-grid">
        <div class="form-alert span-2" id="create-error" hidden></div>
        <label class="field span-2">
          <span>Nama VM <em>*</em></span>
          <input id="f-name" name="name" type="text" maxlength="100" placeholder="contoh: Web-Server-02" autocomplete="off" spellcheck="false" required>
          <div class="field-hint">Tanpa karakter \\ / : * ? &quot; &lt; &gt; |</div>
        </label>
        <label class="field">
          <span>Generasi <em>*</em></span>
          <select id="f-gen" name="generation">
            <option value="2" selected>Generasi 2 (UEFI)</option>
            <option value="1">Generasi 1 (BIOS)</option>
          </select>
        </label>
        <label class="field">
          <span>CPU virtual <em>*</em></span>
          <input id="f-cpu" name="cpuCount" type="number" min="1" max="${hostLp || 240}" step="1" value="${defaultCpu}" required>
          ${hostLp ? `<div class="field-hint">Host memiliki ${hostLp} prosesor logis</div>` : ''}
        </label>
        <label class="field">
          <span>Memori startup (MB) <em>*</em></span>
          <input id="f-mem" name="memoryMB" type="number" min="32" step="1" value="4096" required>
        </label>
        <label class="field">
          <span>Ukuran disk (GB) <em>*</em></span>
          <input id="f-disk" name="diskGB" type="number" min="1" max="65536" step="1" value="60" required>
        </label>
        <label class="field check span-2">
          <input type="checkbox" id="f-dynamic" name="dynamicMemory">
          <span>Memori dinamis (Dynamic Memory)</span>
        </label>
        <div class="dyn-fields span-2" id="dyn-fields" hidden>
          <label class="field">
            <span>Memori minimum (MB)</span>
            <input id="f-mem-min" name="memoryMinMB" type="number" min="32" step="1" value="1024">
          </label>
          <label class="field">
            <span>Memori maksimum (MB)</span>
            <input id="f-mem-max" name="memoryMaxMB" type="number" min="32" step="1" value="8192">
          </label>
        </div>
        <label class="field span-2">
          <span>Lokasi penyimpanan</span>
          <input id="f-storage" name="storagePath" type="text" placeholder="Kosongkan untuk lokasi default Hyper-V" autocomplete="off" spellcheck="false">
          <div class="field-hint">Folder tempat file VM dan disk virtual (VHDX) akan dibuat.</div>
        </label>
        <label class="field span-2">
          <span>Virtual switch</span>
          ${switchSelectHtml()}
        </label>
        <label class="field span-2">
          <span>File ISO installer (opsional)</span>
          <input id="f-iso" name="isoPath" type="text" placeholder="D:\\ISO\\windows.iso" autocomplete="off" spellcheck="false">
          <div class="field-hint">ISO dipasang ke drive DVD VM. Untuk VM Generasi 2, ISO harus mendukung boot UEFI.</div>
        </label>
        <label class="field check span-2">
          <input type="checkbox" id="f-start" name="startAfterCreate" checked>
          <span>Nyalakan VM setelah dibuat</span>
        </label>
      </div>
      <div class="modal-foot" style="padding: 0 20px 20px">
        <button class="btn btn-ghost" type="button" data-ui="close-modal">Batal</button>
        <button class="btn btn-primary" type="submit" id="create-submit">${icon('plus', 16)} Buat VM</button>
      </div>
    </form>
  </div>`;
}

function checkpointModalHtml(m) {
  const vm = findVm(m.vmName);
  const running = vm && (vm.state === 'Running' || vm.state === 'Paused' || vm.state === 'PausedCritical');
  return `<div class="modal-backdrop" data-ui="close-modal"></div>
  <div class="modal modal-sm" role="dialog" aria-modal="true" aria-label="Buat Checkpoint">
    <div class="modal-head">
      <h3>Buat Checkpoint</h3>
      <button class="icon-btn" type="button" data-ui="close-modal" aria-label="Tutup">${icon('x', 18)}</button>
    </div>
    <form id="checkpoint-form" class="modal-form" novalidate>
      <div class="modal-body">
        <div class="form-alert" id="checkpoint-error" hidden></div>
        <p class="modal-text">Checkpoint (snapshot) akan dibuat untuk VM <b>${esc(m.vmName)}</b>.${running ? ' Karena VM sedang aktif, VM akan dijeda sesaat selama proses checkpoint.' : ''} Gunakan checkpoint sebelum perubahan berisiko (update, instalasi, migrasi).</p>
        <label class="field">
          <span>Nama checkpoint (opsional)</span>
          <input id="cp-name" name="cpName" type="text" maxlength="100" placeholder="Kosongkan untuk nama otomatis" autocomplete="off">
        </label>
      </div>
      <div class="modal-foot" style="padding: 0 20px 20px">
        <button class="btn btn-ghost" type="button" data-ui="close-modal">Batal</button>
        <button class="btn btn-primary" type="submit" id="cp-submit">${icon('camera', 15)} Buat Checkpoint</button>
      </div>
    </form>
  </div>`;
}

function setModalError(id, msg) {
  const el = document.getElementById(id);
  if (!el) {
    toast('error', 'Gagal', msg);
    return;
  }
  el.textContent = msg;
  el.hidden = false;
  el.scrollIntoView({ block: 'nearest' });
}

function openCreateModal() {
  if (S.me?.role !== 'admin') return;
  S.modal = { type: 'create', error: null };
  S.modalBusy = false;
  renderModal();
  if (!S.switches.loaded && !S.switches.loading) loadSwitches();
}

function openCheckpointModal(vmName) {
  if (S.me?.role !== 'admin') return;
  const name = findVm(vmName)?.name || vmName;
  S.modal = { type: 'checkpoint', vmName: name, error: null };
  S.modalBusy = false;
  renderModal();
}

async function loadSwitches() {
  if (S.switches.loading) return;
  S.switches.loading = true;
  S.switches.error = null;
  if (S.modal?.type === 'create') updateSwitchField();
  try {
    const res = await api('GET', '/api/switches');
    S.switches.list = Array.isArray(res?.switches) ? res.switches : [];
    S.switches.loaded = true;
  } catch (err) {
    if (err.status === 401) return;
    S.switches.error = err.message || 'Gagal memuat daftar virtual switch.';
  } finally {
    S.switches.loading = false;
    if (S.modal?.type === 'create') updateSwitchField();
  }
}

// ---------------------------------------------------------------------------
// Operasi VM (aksi, checkpoint, hapus, buat)
// ---------------------------------------------------------------------------
function refreshDrawerFor(vmName) {
  if (!S.me || !S.drawerVm) return;
  if (String(S.drawerVm).toLowerCase() !== String(vmName).toLowerCase()) return;
  if (!S.details.vmName) return;
  if (!S.details.loading) fetchDetails(S.details.vmName);
}

async function runVmAction(vmName, act, { notifyError = true } = {}) {
  const key = String(vmName).toLowerCase();
  if (S.pending.has(key)) return null;
  S.pending.add(key);
  scheduleRender();
  try {
    const res = await api('POST', `/api/vms/${encodeURIComponent(vmName)}/actions`, { action: act });
    const label = ACTION_UI[act]?.label || act;
    toast('success', `${label} berhasil`, res?.message || `Aksi ${label} pada ${vmName} selesai.`);
    return res;
  } catch (err) {
    if (notifyError && err.status !== 401) toast('error', 'Aksi gagal', err.message || 'Permintaan gagal.');
    throw err;
  } finally {
    S.pending.delete(key);
    scheduleRender();
    refreshDrawerFor(vmName);
  }
}

async function runCheckpointOp(kind, vmName, { id, cpName, notifyError = true } = {}) {
  const key = String(vmName).toLowerCase();
  if (S.pending.has(key)) return null;
  S.pending.add(key);
  scheduleRender();
  try {
    let res;
    let title;
    if (kind === 'create') {
      res = await api('POST', `/api/vms/${encodeURIComponent(vmName)}/checkpoints`, { name: cpName || '' });
      title = 'Checkpoint dibuat';
    } else if (kind === 'apply') {
      res = await api('POST', `/api/vms/${encodeURIComponent(vmName)}/checkpoints/${encodeURIComponent(id)}/restore`, {});
      title = 'Checkpoint diterapkan';
    } else {
      res = await api('DELETE', `/api/vms/${encodeURIComponent(vmName)}/checkpoints/${encodeURIComponent(id)}`, {});
      title = 'Checkpoint dihapus';
    }
    toast('success', title, res?.message || '');
    return res;
  } catch (err) {
    if (notifyError && err.status !== 401) toast('error', 'Operasi checkpoint gagal', err.message || 'Permintaan gagal.');
    throw err;
  } finally {
    S.pending.delete(key);
    scheduleRender();
    refreshDrawerFor(vmName);
  }
}

async function runDeleteVm(vmName, deleteVhds, { notifyError = true } = {}) {
  const key = String(vmName).toLowerCase();
  if (S.pending.has(key)) return null;
  S.pending.add(key);
  scheduleRender();
  try {
    const res = await api('DELETE', `/api/vms/${encodeURIComponent(vmName)}`, { deleteVhds: Boolean(deleteVhds) });
    toast('success', 'VM dihapus', res?.message || `VM '${vmName}' dihapus.`);
    if (S.drawerVm && String(S.drawerVm).toLowerCase() === key) closeDrawer();
    return res;
  } catch (err) {
    if (notifyError && err.status !== 401) toast('error', 'Gagal menghapus VM', err.message || 'Permintaan gagal.');
    throw err;
  } finally {
    S.pending.delete(key);
    scheduleRender();
  }
}

function askApplyCheckpoint(vmName, cpId, cpLabel) {
  const name = findVm(vmName)?.name || vmName;
  showConfirm({
    title: 'Terapkan Checkpoint?',
    icon: 'rotateCcw',
    danger: true,
    confirmLabel: 'Terapkan',
    html: `VM <b>${esc(name)}</b> akan dikembalikan ke checkpoint <b>${esc(cpLabel || 'Checkpoint')}</b>. Jika VM sedang berjalan, Hyper-V akan me-restart-nya. <b>Perubahan setelah checkpoint akan hilang.</b>`,
    onConfirm: async () => {
      await runCheckpointOp('apply', name, { id: cpId, notifyError: false });
    },
  });
}

function askDeleteCheckpoint(vmName, cpId, cpLabel) {
  const name = findVm(vmName)?.name || vmName;
  showConfirm({
    title: 'Hapus Checkpoint?',
    icon: 'trash',
    danger: true,
    confirmLabel: 'Hapus',
    html: `Checkpoint <b>${esc(cpLabel || 'Checkpoint')}</b> akan dihapus dari VM <b>${esc(name)}</b>. Data disk yang terkait checkpoint tersebut akan digabungkan/dibuang dan tidak dapat dikembalikan.`,
    onConfirm: async () => {
      await runCheckpointOp('delete', name, { id: cpId, notifyError: false });
    },
  });
}

function askDeleteVm(vmName) {
  const name = findVm(vmName)?.name || vmName;
  showConfirm({
    title: 'Hapus VM?',
    icon: 'trash',
    danger: true,
    confirmLabel: 'Hapus VM',
    html: `VM <b>${esc(name)}</b> beserta konfigurasinya akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.
      <span style="display:block;margin-top:10px">
        <label class="field check"><input type="checkbox" id="delete-vhds"><span>Hapus juga file disk virtual (VHDX/VHD) milik VM</span></label>
      </span>`,
    onConfirm: async () => {
      const delVhds = Boolean(document.getElementById('delete-vhds')?.checked);
      await runDeleteVm(name, delVhds, { notifyError: false });
    },
  });
}

async function handleModalConfirm() {
  if (!S.modal || S.modal.type !== 'confirm' || S.modalBusy) return;
  const modal = S.modal;
  S.modalBusy = true;
  const btn = $('#modal-confirm-btn');
  const origHtml = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Memproses…';
  }
  document.querySelectorAll('#modal-root [data-ui="close-modal"]').forEach((b) => {
    b.disabled = true;
  });
  try {
    await modal.onConfirm();
    if (S.modal === modal) {
      S.modalBusy = false;
      closeModal();
    }
  } catch (err) {
    if (S.modal !== modal) return;
    S.modalBusy = false;
    if (err?.status === 401) return;
    const errEl = $('#modal-confirm-error');
    if (errEl) {
      errEl.textContent = err?.message || 'Permintaan gagal.';
      errEl.hidden = false;
    } else {
      toast('error', 'Gagal', err?.message || 'Permintaan gagal.');
    }
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
    document.querySelectorAll('#modal-root [data-ui="close-modal"]').forEach((b) => {
      b.disabled = false;
    });
  }
}

async function submitCreate(form) {
  if (S.me?.role !== 'admin' || !S.modal || S.modal.type !== 'create') return;
  const modal = S.modal;
  const el = (n) => form.elements.namedItem(n);
  const errEl = $('#create-error');
  if (errEl) errEl.hidden = true;

  const name = String(el('name')?.value || '').trim();
  if (!name) {
    setModalError('create-error', 'Nama VM wajib diisi.');
    el('name')?.focus();
    return;
  }
  const dynamicMemory = Boolean(el('dynamicMemory')?.checked);
  const switchEl = el('switchName');
  const payload = {
    name,
    generation: Number(el('generation')?.value),
    cpuCount: Number(el('cpuCount')?.value),
    memoryMB: Number(el('memoryMB')?.value),
    diskGB: Number(el('diskGB')?.value),
    dynamicMemory,
    storagePath: String(el('storagePath')?.value || '').trim(),
    switchName: switchEl && !switchEl.disabled ? String(switchEl.value || '') : '',
    isoPath: String(el('isoPath')?.value || '').trim(),
    startAfterCreate: Boolean(el('startAfterCreate')?.checked),
  };
  if (dynamicMemory) {
    payload.memoryMinMB = Number(el('memoryMinMB')?.value);
    payload.memoryMaxMB = Number(el('memoryMaxMB')?.value);
  }

  const btn = $('#create-submit');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Membuat VM…';
  }
  try {
    const res = await api('POST', '/api/vms', payload);
    toast('success', 'VM dibuat', res?.message || `VM '${name}' berhasil dibuat.`);
    if (S.modal === modal) {
      S.modalBusy = false;
      closeModal();
    }
  } catch (err) {
    if (err.status === 401) return;
    if (S.modal === modal) setModalError('create-error', err.message || 'Gagal membuat VM.');
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `${icon('plus', 16)} Buat VM`;
    }
  }
}

async function submitCheckpoint(form) {
  if (S.me?.role !== 'admin' || !S.modal || S.modal.type !== 'checkpoint') return;
  const modal = S.modal;
  const el = (n) => form.elements.namedItem(n);
  const cpName = String(el('cpName')?.value || '').trim();
  const errEl = $('#checkpoint-error');
  if (errEl) errEl.hidden = true;
  const btn = $('#cp-submit');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Membuat…';
  }
  try {
    await runCheckpointOp('create', modal.vmName, { cpName, notifyError: false });
    if (S.modal === modal) {
      S.modalBusy = false;
      closeModal();
    }
  } catch (err) {
    if (err.status === 401) return;
    if (S.modal === modal) setModalError('checkpoint-error', err.message || 'Gagal membuat checkpoint.');
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `${icon('camera', 15)} Buat Checkpoint`;
    }
  }
}

async function doLogout() {
  try {
    await api('POST', '/api/logout', {});
  } catch {
    // tetap lanjut ke layar login
  }
  renderLogin('Anda telah keluar.');
}

// ---------------------------------------------------------------------------
// Event real-time (SSE)
// ---------------------------------------------------------------------------
function setConn(status) {
  if (S.conn === status) return;
  S.conn = status;
  scheduleRender();
}

function teardownLive() {
  if (S.es) {
    try {
      S.es.close();
    } catch {}
    S.es = null;
  }
  if (S.retryTimer) {
    clearTimeout(S.retryTimer);
    S.retryTimer = null;
  }
  S.conn = 'connecting';
}

function sessionLost(reason) {
  if (S.sessionLostFlag) return;
  S.sessionLostFlag = true;
  renderLogin(reason || 'Sesi Anda telah berakhir. Silakan masuk kembali.');
}

function parseEvent(e, fn) {
  let data;
  try {
    data = JSON.parse(e.data);
  } catch {
    return;
  }
  fn(data);
}

function applyState(st) {
  if (!st || typeof st !== 'object') return;
  S.state = {
    host: st.host ?? null,
    vms: Array.isArray(st.vms) ? st.vms : [],
    locks: st.locks && typeof st.locks === 'object' && !Array.isArray(st.locks) ? st.locks : {},
    updatedAt: st.updatedAt ?? null,
    demo: Boolean(st.demo),
    agentOk: Boolean(st.agentOk),
    agentError: st.agentError ?? null,
  };
  if (st.demo) S.demo = true;
  refreshDrawerIfNeeded();
  scheduleRender();
}

function applyPresence(p) {
  if (!p || typeof p !== 'object') return;
  S.presence = {
    online: Number(p.online) || 0,
    connections: Number(p.connections) || 0,
    users: Array.isArray(p.users) ? p.users : [],
  };
  scheduleRender();
}

function addActivity(entry) {
  if (!entry || !entry.id) return;
  if (S.activity.some((e) => e.id === entry.id)) return;
  S.activity.unshift(entry);
  if (S.activity.length > 120) S.activity.length = 120;
  scheduleRender();
}

function onVmEvent(ev) {
  const vmName = ev?.vmName;
  if (!vmName || !S.drawerVm) return;
  if (String(S.drawerVm).toLowerCase() !== String(vmName).toLowerCase()) return;
  if (S.pending.has(String(vmName).toLowerCase())) return;
  if (S.details.vmName && !S.details.loading) fetchDetails(S.details.vmName);
}

function connectEvents() {
  if (!S.me || S.es) return;
  setConn('connecting');
  const es = new EventSource('/api/events');
  S.es = es;
  es.onopen = () => {
    if (S.es === es) setConn('online');
  };
  es.onerror = () => {
    if (S.es !== es) return;
    if (es.readyState === EventSource.CLOSED) {
      S.es = null;
      setConn('offline');
      scheduleReconnect();
    } else {
      setConn('connecting');
    }
  };
  es.addEventListener('state', (e) => parseEvent(e, applyState));
  es.addEventListener('presence', (e) => parseEvent(e, applyPresence));
  es.addEventListener('activity', (e) => parseEvent(e, addActivity));
  es.addEventListener('vm-event', (e) => parseEvent(e, onVmEvent));
  es.addEventListener('expired', () => {
    if (S.es === es) {
      try {
        es.close();
      } catch {}
      S.es = null;
    }
    sessionLost('Sesi Anda telah berakhir. Silakan masuk kembali.');
  });
}

function scheduleReconnect() {
  if (!S.me || S.retryTimer) return;
  S.retryTimer = setTimeout(async () => {
    S.retryTimer = null;
    if (!S.me) return;
    try {
      const me = await api('GET', '/api/me');
      if (!S.me || !me?.user) return;
      S.me = me.user;
      connectEvents();
      refreshAll().catch(() => {});
    } catch (err) {
      if (err.status === 401) return;
      scheduleReconnect();
    }
  }, 3000);
}

async function refreshAll() {
  const [st, act] = await Promise.all([api('GET', '/api/state'), api('GET', '/api/activity?limit=100')]);
  if (!S.me) return;
  if (st && typeof st === 'object') {
    if (st.presence) applyPresence(st.presence);
    applyState(st);
  }
  S.activity = Array.isArray(act?.entries) ? act.entries : [];
  scheduleRender();
}

function enterApp() {
  renderShell();
  renderDynamic();
  connectEvents();
  refreshAll().catch((err) => {
    if (err.status !== 401 && S.me) toast('error', 'Gagal memuat data awal', err.message || 'Periksa koneksi ke server.');
  });
}

// ---------------------------------------------------------------------------
// Delegasi event & boot
// ---------------------------------------------------------------------------
async function handleUi(ui, el) {
  switch (ui) {
    case 'logout':
      await doLogout();
      break;
    case 'toggle-pw': {
      const input = $('#login-password');
      if (!input) break;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      el.setAttribute('aria-label', show ? 'Sembunyikan password' : 'Tampilkan password');
      input.focus();
      break;
    }
    case 'filter':
      S.filter = el.dataset.filter || 'all';
      renderChips();
      renderGrid();
      break;
    case 'reset-filter':
      S.filter = 'all';
      S.query = '';
      {
        const inp = $('#vm-search');
        if (inp) inp.value = '';
      }
      renderChips();
      renderGrid();
      break;
    case 'open-drawer':
      if (el.dataset.vm) openDrawer(el.dataset.vm);
      break;
    case 'close-drawer':
      closeDrawer();
      break;
    case 'retry-details':
      if (S.drawerVm) {
        S.lastDrawerSig = drawerSignature(S.drawerVm);
        fetchDetails(S.drawerVm);
      }
      break;
    case 'open-create':
      openCreateModal();
      break;
    case 'close-modal':
      closeModal();
      break;
    case 'confirm-ok':
      handleModalConfirm();
      break;
    case 'open-checkpoint':
      if (el.dataset.vm) openCheckpointModal(el.dataset.vm);
      break;
    case 'apply-checkpoint':
      askApplyCheckpoint(el.dataset.vm, el.dataset.id, el.dataset.label || '');
      break;
    case 'delete-checkpoint':
      askDeleteCheckpoint(el.dataset.vm, el.dataset.id, el.dataset.label || '');
      break;
    case 'delete-vm':
      askDeleteVm(el.dataset.vm);
      break;
    case 'reload-switches':
      if (!S.switches.loading) loadSwitches();
      break;
    default:
      break;
  }
}

function onDocumentClick(e) {
  const target = e.target;
  if (!target || typeof target.closest !== 'function') return;

  const actEl = target.closest('[data-act]');
  if (actEl) {
    if (actEl.disabled) return;
    e.preventDefault();
    const act = actEl.dataset.act;
    const vmName = actEl.dataset.vm;
    if (!act || !vmName || S.me?.role !== 'admin') return;
    if (['shutdown', 'turnoff', 'restart', 'reset'].includes(act)) {
      const info = confirmInfo(act, vmName);
      showConfirm({
        ...info,
        onConfirm: async () => {
          await runVmAction(vmName, act, { notifyError: false });
        },
      });
    } else {
      runVmAction(vmName, act).catch(() => {});
    }
    return;
  }

  const uiEl = target.closest('[data-ui]');
  if (uiEl) {
    if (uiEl.disabled) return;
    handleUi(uiEl.dataset.ui, uiEl);
  }
}

function onDocumentSubmit(e) {
  const form = e.target;
  if (!form || !form.id) return;
  if (form.id === 'login-form') {
    e.preventDefault();
    doLogin(form);
  } else if (form.id === 'create-form') {
    e.preventDefault();
    submitCreate(form);
  } else if (form.id === 'checkpoint-form') {
    e.preventDefault();
    submitCheckpoint(form);
  }
}

function onDocumentInput(e) {
  const t = e.target;
  if (t && t.id === 'vm-search') {
    S.query = t.value;
    renderChips();
    renderGrid();
  }
}

function onDocumentChange(e) {
  const t = e.target;
  if (!t || !t.id) return;
  if (t.id === 'f-dynamic') {
    const dyn = $('#dyn-fields');
    if (dyn) dyn.hidden = !t.checked;
    if (t.checked) {
      const mem = Number($('#f-mem')?.value) || 4096;
      const minEl = $('#f-mem-min');
      const maxEl = $('#f-mem-max');
      if (minEl && (!minEl.value || Number(minEl.value) > mem)) minEl.value = String(Math.max(32, Math.floor(mem / 2)));
      if (maxEl && (!maxEl.value || Number(maxEl.value) < mem)) maxEl.value = String(Math.max(mem * 2, 1024));
    }
  }
}

function onDocumentKeydown(e) {
  if (e.key === 'Escape') {
    if (S.modal) {
      if (!S.modalBusy) {
        closeModal();
        e.preventDefault();
      }
    } else if (S.drawerVm) {
      closeDrawer();
      e.preventDefault();
    }
    return;
  }
  if (e.key === 'Enter' || e.key === ' ') {
    const t = e.target;
    if (t && typeof t.matches === 'function' && t.matches('[data-ui="open-drawer"]')) {
      e.preventDefault();
      if (t.dataset.vm) openDrawer(t.dataset.vm);
    }
  }
}

let eventsBound = false;
function bindGlobalEvents() {
  if (eventsBound) return;
  eventsBound = true;
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('submit', onDocumentSubmit);
  document.addEventListener('input', onDocumentInput);
  document.addEventListener('change', onDocumentChange);
  document.addEventListener('keydown', onDocumentKeydown);
  // Segarkan label waktu relatif (aktivitas, "diperbarui") secara berkala.
  setInterval(() => {
    if (S.me) {
      renderActivity();
      const upd = $('#updated-root');
      if (upd && S.state.updatedAt) upd.textContent = `Diperbarui ${fmtTime(S.state.updatedAt)}`;
    }
  }, 30000);
}

async function boot() {
  bindGlobalEvents();
  try {
    const me = await api('GET', '/api/me');
    S.me = me.user;
    S.demo = Boolean(me.demo);
    S.version = me.version || '';
    resetSessionState();
    enterApp();
  } catch (err) {
    if (err.status === 401) {
      renderLogin();
      return;
    }
    appEl.innerHTML = `<div class="login-wrap">
      <div class="login-card">
        <div class="login-brand">
          <div class="brand-mark big">${icon('server', 26)}</div>
          <div><h1>HyperV Web Manager</h1><p>Gagal terhubung ke server</p></div>
        </div>
        <div class="login-alert">${esc(err.message || 'Tidak dapat terhubung ke server.')}</div>
        <button class="btn btn-primary btn-lg" type="button" id="boot-retry">${icon('refresh', 17)} Coba Lagi</button>
      </div>
    </div>`;
    const b = $('#boot-retry');
    if (b) b.addEventListener('click', () => boot());
  }
}

boot();

