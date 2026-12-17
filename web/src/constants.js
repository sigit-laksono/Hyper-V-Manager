import {
  Play,
  Power,
  PowerOff,
  RotateCw,
  RotateCcw,
  Zap,
  Pause,
  Save,
  Server,
} from 'lucide-react';

// tone dipakai untuk kelas warna tile/ikon (lihat app.css: .tone-*)
export const STATE_META = {
  Running: { label: 'Running', badge: 'success', tone: 'green', icon: Play },
  Starting: { label: 'Starting…', badge: 'info', tone: 'cyan', icon: RotateCw, spin: true },
  Resuming: { label: 'Resuming…', badge: 'info', tone: 'cyan', icon: RotateCw, spin: true },
  Off: { label: 'Off', badge: 'neutral', tone: 'gray', icon: Server },
  Stopped: { label: 'Stopped', badge: 'neutral', tone: 'gray', icon: Server },
  Stopping: { label: 'Stopping…', badge: 'warning', tone: 'amber', icon: RotateCw, spin: true },
  Paused: { label: 'Paused', badge: 'warning', tone: 'amber', icon: Pause },
  PausedCritical: { label: 'Paused (critical)', badge: 'warning', tone: 'amber', icon: Pause },
  Pausing: { label: 'Pausing…', badge: 'warning', tone: 'amber', icon: RotateCw, spin: true },
  Saved: { label: 'Saved', badge: 'info', tone: 'cyan', icon: Save },
  SavedCritical: { label: 'Saved (critical)', badge: 'info', tone: 'cyan', icon: Save },
  Saving: { label: 'Saving…', badge: 'info', tone: 'cyan', icon: RotateCw, spin: true },
};

export function stateMeta(state) {
  return STATE_META[state] || { label: String(state || 'Unknown'), badge: 'neutral', tone: 'gray', icon: Server };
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
  restart: { label: 'Restart', icon: RotateCw, variant: 'secondary', buttonVariant: 'ghost', tone: 'blue' },
  reset: { label: 'Reset', icon: Zap, variant: 'destructive', buttonVariant: 'destructive', tone: 'red' },
  pause: { label: 'Pause', icon: Pause, variant: 'secondary', buttonVariant: 'ghost', tone: 'amber' },
  resume: { label: 'Resume', icon: Play, variant: 'primary', buttonVariant: 'primary', tone: 'green' },
  save: { label: 'Save', icon: Save, variant: 'secondary', buttonVariant: 'ghost', tone: 'cyan' },
};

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

export const CONFIRM_ACTIONS = ['shutdown', 'turnoff', 'restart', 'reset'];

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

export { RotateCcw };
