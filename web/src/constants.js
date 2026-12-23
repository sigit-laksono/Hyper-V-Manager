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

// Batas form Buat VM/Edit Konfigurasi, selaras dengan src/limits.js di server.
export const MEMORY_MIN_MB = 32;
export const MEMORY_MAX_MB = 4194304;
export const NOTES_MAX_LENGTH = 1000;

export const SECURE_BOOT_TEMPLATE_OPTIONS = [
  { value: 'MicrosoftWindows', label: 'Microsoft Windows' },
  { value: 'MicrosoftUEFICertificateAuthority', label: 'Microsoft UEFI Certificate Authority (Linux)' },
  { value: 'OpenSourceShieldedVM', label: 'Open Source Shielded VM' },
];

export const BOOT_DEVICE_OPTIONS = [
  { value: 'HardDrive', label: 'Hard Drive' },
  { value: 'DvdDrive', label: 'DVD Drive' },
  { value: 'Network', label: 'Network' },
];

export const AUTOMATIC_START_OPTIONS = [
  { value: 'None', label: 'None (tidak ada)' },
  { value: 'StartIfRunning', label: 'Start if running' },
  { value: 'Start', label: 'Start' },
];

export const AUTOMATIC_STOP_OPTIONS = [
  { value: 'TurnOff', label: 'Turn Off' },
  { value: 'Save', label: 'Save' },
  { value: 'ShutDown', label: 'Shut Down' },
];

export const CHECKPOINT_TYPE_OPTIONS = [
  { value: 'Production', label: 'Production' },
  { value: 'ProductionOnly', label: 'Production Only' },
  { value: 'Standard', label: 'Standard' },
  { value: 'Disabled', label: 'Disabled' },
];

export const SECURE_BOOT_TEMPLATE_LABELS = Object.fromEntries(
  SECURE_BOOT_TEMPLATE_OPTIONS.map((item) => [item.value, item.label]),
);
export const BOOT_DEVICE_LABELS = Object.fromEntries(
  BOOT_DEVICE_OPTIONS.map((item) => [item.value, item.label]),
);

export function secureBootTemplateLabel(value) {
  return SECURE_BOOT_TEMPLATE_LABELS[value] || value || '-';
}

export function bootDeviceLabel(value) {
  return BOOT_DEVICE_LABELS[value] || value || '-';
}

// tone dipakai untuk kelas warna tile/ikon (lihat app.css: .tone-*)
export const STATE_META = {
  Running: { label: 'Berjalan', badge: 'success', tone: 'green', dot: 'success', icon: Play },
  Starting: { label: 'Memulai…', badge: 'info', tone: 'blue', dot: 'accent', icon: RotateCw, spin: true },
  Resuming: { label: 'Melanjutkan…', badge: 'info', tone: 'blue', dot: 'accent', icon: RotateCw, spin: true },
  Off: { label: 'Mati', badge: 'neutral', tone: 'gray', dot: 'neutral', icon: Server },
  Stopped: { label: 'Berhenti', badge: 'neutral', tone: 'gray', dot: 'neutral', icon: Server },
  Stopping: { label: 'Menghentikan…', badge: 'warning', tone: 'amber', dot: 'warning', icon: RotateCw, spin: true },
  Paused: { label: 'Dijeda', badge: 'warning', tone: 'amber', dot: 'warning', icon: Pause },
  PausedCritical: { label: 'Dijeda (kritis)', badge: 'warning', tone: 'amber', dot: 'warning', icon: Pause },
  Pausing: { label: 'Menjeda…', badge: 'warning', tone: 'amber', dot: 'warning', icon: RotateCw, spin: true },
  Saved: { label: 'Tersimpan', badge: 'info', tone: 'gray', dot: 'accent', icon: Save },
  SavedCritical: { label: 'Tersimpan (kritis)', badge: 'info', tone: 'gray', dot: 'accent', icon: Save },
  Saving: { label: 'Menyimpan…', badge: 'info', tone: 'gray', dot: 'accent', icon: RotateCw, spin: true },
};

export function stateMeta(state) {
  return (
    STATE_META[state] || {
      label: String(state || 'Tidak diketahui'),
      badge: 'neutral',
      tone: 'gray',
      dot: 'neutral',
      icon: Server,
    }
  );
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

export const ROLE_OPTIONS = [
  { value: 'admin', label: ROLE_LABELS.admin },
  { value: 'viewer', label: ROLE_LABELS.viewer },
];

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
  'vm.config': 'mengubah konfigurasi',
  'vm.delete': 'menghapus VM',
  'checkpoint.create': 'membuat checkpoint',
  'checkpoint.apply': 'menerapkan checkpoint',
  'checkpoint.delete': 'menghapus checkpoint',
  'user.add': 'menambahkan pengguna',
  'user.role': 'mengubah peran',
  'user.password_reset': 'mereset password',
  'user.remove': 'menghapus pengguna',
  'auth.password_change': 'mengganti password',
};
