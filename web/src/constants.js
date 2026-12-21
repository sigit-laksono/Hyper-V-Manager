import {
  Play,
  Power,
  PowerOff,
  RotateCw,
  Zap,
  Pause,
  Save,
  Server,
} from 'lucide-react';

// Batas form Buat VM, selaras dengan src/limits.js di server.
export const MEMORY_MIN_MB = 32;
export const MEMORY_MAX_MB = 4194304;

// tone dipakai untuk kelas warna tile/ikon (lihat app.css: .tone-*)
export const STATE_META = {
  Running: { label: 'Berjalan', badge: 'success', tone: 'green', icon: Play },
  Starting: { label: 'Memulai…', badge: 'info', tone: 'blue', icon: RotateCw, spin: true },
  Resuming: { label: 'Melanjutkan…', badge: 'info', tone: 'blue', icon: RotateCw, spin: true },
  Off: { label: 'Mati', badge: 'neutral', tone: 'gray', icon: Server },
  Stopped: { label: 'Berhenti', badge: 'neutral', tone: 'gray', icon: Server },
  Stopping: { label: 'Menghentikan…', badge: 'warning', tone: 'amber', icon: RotateCw, spin: true },
  Paused: { label: 'Dijeda', badge: 'warning', tone: 'amber', icon: Pause },
  PausedCritical: { label: 'Dijeda (kritis)', badge: 'warning', tone: 'amber', icon: Pause },
  Pausing: { label: 'Menjeda…', badge: 'warning', tone: 'amber', icon: RotateCw, spin: true },
  Saved: { label: 'Tersimpan', badge: 'info', tone: 'gray', icon: Save },
  SavedCritical: { label: 'Tersimpan (kritis)', badge: 'info', tone: 'gray', icon: Save },
  Saving: { label: 'Menyimpan…', badge: 'info', tone: 'gray', icon: RotateCw, spin: true },
};

export function stateMeta(state) {
  return STATE_META[state] || { label: String(state || 'Tidak diketahui'), badge: 'neutral', tone: 'gray', icon: Server };
}

const BUCKETS = {
  running: ['Running', 'Starting', 'Resuming'],
  paused: ['Paused', 'PausedCritical', 'Pausing'],
  saved: ['Saved', 'SavedCritical', 'Saving'],
  off: ['Off', 'Stopped', 'Stopping'],
};

export function bucketOf(state) {
  for (const key of Object.keys(BUCKETS)) {
    if (BUCKETS[key].includes(state)) return key;
  }
  return 'other';
}

export const FILTERS = [
  { key: 'all', label: 'Semua' },
  { key: 'running', label: 'Berjalan' },
  { key: 'paused', label: 'Dijeda' },
  { key: 'saved', label: 'Tersimpan' },
  { key: 'off', label: 'Mati' },
];

export const ACTION_UI = {
  start: { label: 'Start', icon: Play, variant: 'primary', buttonVariant: 'primary', tone: 'green' },
  shutdown: { label: 'Shutdown', icon: Power, variant: 'secondary', buttonVariant: 'ghost', tone: 'amber' },
  turnoff: { label: 'Turn Off', icon: PowerOff, variant: 'destructive', buttonVariant: 'destructive', tone: 'red' },
  restart: { label: 'Restart', icon: RotateCw, variant: 'secondary', buttonVariant: 'ghost', tone: null },
  reset: { label: 'Reset', icon: Zap, variant: 'destructive', buttonVariant: 'destructive', tone: 'red' },
  pause: { label: 'Pause', icon: Pause, variant: 'secondary', buttonVariant: 'ghost', tone: 'amber' },
  resume: { label: 'Resume', icon: Play, variant: 'primary', buttonVariant: 'primary', tone: 'green' },
  save: { label: 'Save', icon: Save, variant: 'secondary', buttonVariant: 'ghost', tone: null },
};

export function actionLabel(act) {
  return ACTION_UI[act]?.label || act;
}

export const CARD_ACTIONS = {
  Off: ['start'],
  Running: ['shutdown', 'restart', 'pause', 'save'],
  Paused: ['resume', 'save', 'turnoff', 'reset'],
  Saved: ['start', 'turnoff'],
};

export const DRAWER_ACTIONS = {
  Off: ['start'],
  Running: ['restart', 'shutdown', 'pause', 'save', 'reset'],
  Paused: ['resume', 'save', 'turnoff', 'reset'],
  Saved: ['start', 'turnoff'],
};

export const CONFIRM_ACTIONS = ['shutdown', 'turnoff', 'restart', 'reset', 'save'];

export const ROLE_LABELS = { admin: 'Administrator', viewer: 'Viewer (hanya lihat)' };

export const ACTIVITY_PHRASE = {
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
