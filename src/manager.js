import { EventEmitter } from 'node:events';
import { VERSION } from './config.js';
import {
  METRICS_INTERVAL_MS,
  MetricsStore,
  parseRangeParam,
} from './metrics.js';
import {
  ADAPTER_NAME_MAX_LENGTH,
  AUTOMATIC_START_ACTIONS,
  AUTOMATIC_STOP_ACTIONS,
  BOOT_DEVICES,
  BOOT_ORDER_MAX_ITEMS,
  CHECKPOINT_ID_MAX_LENGTH,
  CHECKPOINT_NAME_MAX_LENGTH,
  CHECKPOINT_TYPES,
  CPU_COUNT_MAX,
  CPU_COUNT_MIN,
  DISK_MAX_GB,
  DISK_MIN_GB,
  ISO_PATH_MAX_LENGTH,
  MEMORY_MAX_MB,
  MEMORY_MIN_MB,
  NOTES_MAX_LENGTH,
  SECURE_BOOT_TEMPLATES,
  STORAGE_PATH_MAX_LENGTH,
  SWITCH_NAME_MAX_LENGTH,
  SWITCH_TYPES,
  VM_NAME_MAX_LENGTH,
} from './limits.js';

export const ACTIONS = ['start', 'shutdown', 'turnoff', 'restart', 'reset', 'pause', 'resume', 'save'];

export const ACTION_LABELS = {
  start: 'Start',
  shutdown: 'Shutdown',
  turnoff: 'Turn Off',
  restart: 'Restart',
  reset: 'Reset',
  pause: 'Pause',
  resume: 'Resume',
  save: 'Save',
};

export const ALLOWED_STATES = {
  start: ['Off', 'Saved'],
  shutdown: ['Running'],
  turnoff: ['Running', 'Paused', 'Saved'],
  restart: ['Running'],
  reset: ['Running', 'Paused'],
  pause: ['Running'],
  resume: ['Paused'],
  save: ['Running', 'Paused'],
};

const ALL_VM_STATES = Object.freeze([
  'Off',
  'Stopped',
  'Running',
  'Paused',
  'PausedCritical',
  'Saved',
  'SavedCritical',
  'Starting',
  'Stopping',
  'Saving',
  'Pausing',
  'Resuming',
]);

export const CONFIG_FIELDS = Object.freeze([
  'cpuCount',
  'memoryMB',
  'dynamicMemory',
  'memoryMinMB',
  'memoryMaxMB',
  'notes',
  'automaticStartAction',
  'automaticStopAction',
  'automaticCheckpointsEnabled',
  'checkpointType',
  'adapterName',
  'switchName',
  'isoPath',
  'renameTo',
  'secureBoot',
  'secureBootTemplate',
  'bootOrder',
]);

export const ALLOWED_CONFIG_STATES = Object.freeze({
  cpuCount: ['Off'],
  memoryMB: ['Off'],
  dynamicMemory: ['Off'],
  memoryMinMB: ['Off'],
  memoryMaxMB: ['Off'],
  notes: [...ALL_VM_STATES],
  automaticStartAction: [...ALL_VM_STATES],
  automaticStopAction: [...ALL_VM_STATES],
  automaticCheckpointsEnabled: [...ALL_VM_STATES],
  checkpointType: [...ALL_VM_STATES],
  adapterName: [...ALL_VM_STATES],
  switchName: [...ALL_VM_STATES],
  isoPath: [...ALL_VM_STATES],
  renameTo: ['Off'],
  secureBoot: ['Off'],
  secureBootTemplate: ['Off'],
  bootOrder: ['Off'],
});

export const FIRMWARE_CONFIG_FIELDS = Object.freeze([
  'secureBoot',
  'secureBootTemplate',
  'bootOrder',
]);

export class UserError extends Error {
  constructor(message, status = 400, extra = {}) {
    super(message);
    this.name = 'UserError';
    this.status = status;
    Object.assign(this, extra);
  }
}

const PERMISSION_RE = /required permission|access is denied|akses ditolak|0x80070005|unauthorized operation|cannot find the file specified.*permission/i;

export function cleanError(err) {
  let msg = (err && err.message ? err.message : String(err ?? 'Kesalahan tidak diketahui.')).trim();
  msg = msg.replace(/\r?\n+/g, ' ').replace(/\s{2,}/g, ' ');
  const isPermission = err?.code === 'PERMISSION' || PERMISSION_RE.test(msg);
  if (isPermission && !msg.includes('Jalankan server sebagai Administrator')) {
    msg += ' Jalankan server sebagai Administrator (gunakan start.ps1) agar dapat mengelola Hyper-V.';
  }
  if (!msg) msg = 'Kesalahan tidak diketahui.';
  return msg;
}

const CODE_HTTP_STATUS = Object.freeze({
  INVALID_INPUT: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PERMISSION: 403,
  TIMEOUT: 504,
  AGENT_TIMEOUT: 504,
  AGENT_BUSY: 503,
  AGENT_EXITED: 503,
  INTERNAL: 500,
});

export function httpStatusForError(err, fallback = 500) {
  if (err instanceof UserError && Number.isInteger(err.status)) return err.status;
  if (err?.code && Object.prototype.hasOwnProperty.call(CODE_HTTP_STATUS, err.code)) {
    return CODE_HTTP_STATUS[err.code];
  }
  if (Number.isInteger(err?.status)) return err.status;
  return fallback;
}

export function statusForError(err, fallback = 500) {
  return httpStatusForError(err, fallback);
}

function errorExtra(err) {
  const extra = {};
  if (err?.code) extra.code = err.code;
  if (err?.indeterminate) extra.indeterminate = true;
  return extra;
}

function indeterminateMessage(err, message) {
  if (!(err?.indeterminate || err?.code === 'INDETERMINATE')) return message;
  if (/verifikasi status|periksa status/i.test(message)) return message;
  return `${message} Status operasi tidak pasti; verifikasi status VM sebelum mencoba lagi.`;
}

export function validateCreateSpec(input) {
  if (!input || typeof input !== 'object') throw new UserError('Data VM tidak valid.', 400);
  const name = String(input.name ?? '').trim();
  if (!name) throw new UserError('Nama VM wajib diisi.', 400);
  if (name.length > VM_NAME_MAX_LENGTH) {
    throw new UserError(`Nama VM maksimal ${VM_NAME_MAX_LENGTH} karakter.`, 400);
  }
  if (/[\\/:*?"<>|]/.test(name)) throw new UserError('Nama VM mengandung karakter yang tidak diizinkan (\\ / : * ? " < > |).', 400);
  if (/^\.+$/.test(name)) throw new UserError('Nama VM tidak boleh hanya berisi titik.', 400);

  const generation = Number(input.generation);
  if (generation !== 1 && generation !== 2) throw new UserError('Generasi VM harus 1 atau 2.', 400);

  const cpuCount = Number(input.cpuCount);
  if (!Number.isInteger(cpuCount) || cpuCount < CPU_COUNT_MIN || cpuCount > CPU_COUNT_MAX) {
    throw new UserError(`Jumlah CPU virtual harus berupa angka bulat antara ${CPU_COUNT_MIN} dan ${CPU_COUNT_MAX}.`, 400);
  }

  const memoryMB = Number(input.memoryMB);
  if (!Number.isFinite(memoryMB) || memoryMB < MEMORY_MIN_MB || memoryMB > MEMORY_MAX_MB) {
    throw new UserError(`Memori startup tidak valid (minimal ${MEMORY_MIN_MB} MB, maksimal ${MEMORY_MAX_MB} MB).`, 400);
  }
  if (!Number.isInteger(memoryMB)) throw new UserError('Memori startup harus berupa angka bulat (MB).', 400);

  const diskGB = Number(input.diskGB);
  if (!Number.isInteger(diskGB) || diskGB < DISK_MIN_GB || diskGB > DISK_MAX_GB) {
    throw new UserError(`Ukuran disk harus berupa angka bulat antara ${DISK_MIN_GB} dan ${DISK_MAX_GB} GB.`, 400);
  }

  const dynamicMemory = Boolean(input.dynamicMemory);
  let memoryMinMB = memoryMB;
  let memoryMaxMB = memoryMB;
  if (dynamicMemory) {
    memoryMinMB = Number(input.memoryMinMB);
    memoryMaxMB = Number(input.memoryMaxMB);
    if (!Number.isInteger(memoryMinMB) || !Number.isInteger(memoryMaxMB)) {
      throw new UserError('Memori minimum dan maksimum harus berupa angka bulat (MB).', 400);
    }
    if (memoryMinMB < MEMORY_MIN_MB) throw new UserError(`Memori minimum dinamis minimal ${MEMORY_MIN_MB} MB.`, 400);
    if (memoryMaxMB > MEMORY_MAX_MB) {
      throw new UserError(`Memori maksimum dinamis maksimal ${MEMORY_MAX_MB} MB.`, 400);
    }
    if (memoryMaxMB < memoryMinMB) throw new UserError('Memori maksimum harus lebih besar atau sama dengan memori minimum.', 400);
    if (memoryMB < memoryMinMB || memoryMB > memoryMaxMB) {
      throw new UserError('Memori startup harus berada di antara memori minimum dan maksimum.', 400);
    }
  }

  const storagePath = String(input.storagePath ?? '').trim();
  if (storagePath.length > STORAGE_PATH_MAX_LENGTH) throw new UserError('Lokasi penyimpanan terlalu panjang.', 400);
  const switchName = String(input.switchName ?? '').trim();
  if (switchName.length > SWITCH_NAME_MAX_LENGTH) throw new UserError('Nama switch terlalu panjang.', 400);
  const isoPath = String(input.isoPath ?? '').trim();
  if (isoPath.length > ISO_PATH_MAX_LENGTH) throw new UserError('Lokasi ISO terlalu panjang.', 400);

  let secureBoot;
  let secureBootTemplate = '';
  const hasSecureBootInput = input.secureBoot !== undefined && input.secureBoot !== null;
  const hasSecureBootTemplateInput =
    input.secureBootTemplate !== undefined &&
    input.secureBootTemplate !== null &&
    String(input.secureBootTemplate).trim() !== '';
  if (generation === 1 && (hasSecureBootInput || hasSecureBootTemplateInput)) {
    throw new UserError('Pengaturan Secure Boot hanya berlaku untuk VM Generasi 2.', 400);
  }
  if (generation === 2) {
    if (hasSecureBootInput) {
      if (typeof input.secureBoot !== 'boolean') {
        throw new UserError('Nilai Secure Boot harus berupa boolean.', 400);
      }
      secureBoot = input.secureBoot;
    }
    if (hasSecureBootTemplateInput) {
      const template = String(input.secureBootTemplate).trim();
      if (!SECURE_BOOT_TEMPLATES.includes(template)) {
        throw new UserError(
          `Template Secure Boot harus salah satu dari: ${SECURE_BOOT_TEMPLATES.join(', ')}.`,
          400,
        );
      }
      secureBootTemplate = template;
    }
  }

  const spec = {
    name,
    generation,
    cpuCount,
    memoryMB,
    dynamicMemory,
    memoryMinMB,
    memoryMaxMB,
    diskGB,
    storagePath,
    switchName,
    isoPath,
    startAfterCreate: Boolean(input.startAfterCreate),
  };
  if (secureBoot !== undefined) spec.secureBoot = secureBoot;
  if (secureBootTemplate) spec.secureBootTemplate = secureBootTemplate;
  return spec;
}

function requireBooleanField(value, label) {
  if (typeof value !== 'boolean') throw new UserError(`${label} harus berupa boolean.`, 400);
  return value;
}

function requireStringField(value, label) {
  if (typeof value !== 'string') throw new UserError(`${label} harus berupa teks.`, 400);
  return value;
}

function requireIntegerInRange(value, min, max, label) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new UserError(`${label} harus berupa angka bulat antara ${min} dan ${max}.`, 400);
  }
  return value;
}

export function validateVmConfig(input, { generation = 2 } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new UserError('Data konfigurasi VM tidak valid.', 400);
  }
  const keys = Object.keys(input).filter((key) => input[key] !== undefined);
  if (keys.length === 0) throw new UserError('Tidak ada perubahan yang diminta.', 400);
  const unknown = keys.filter((key) => !CONFIG_FIELDS.includes(key));
  if (unknown.length > 0) {
    throw new UserError(`Field konfigurasi tidak dikenal: ${unknown.join(', ')}.`, 400);
  }
  const firmwareKeys = keys.filter((key) => FIRMWARE_CONFIG_FIELDS.includes(key));
  if (firmwareKeys.length > 0 && Number(generation) !== 2) {
    throw new UserError('Pengaturan firmware/boot hanya berlaku untuk VM Generasi 2.', 400);
  }
  const has = (key) => Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined;
  const out = {};

  if (has('cpuCount')) {
    out.cpuCount = requireIntegerInRange(input.cpuCount, CPU_COUNT_MIN, CPU_COUNT_MAX, 'Jumlah CPU virtual');
  }
  if (has('memoryMB')) {
    out.memoryMB = requireIntegerInRange(input.memoryMB, MEMORY_MIN_MB, MEMORY_MAX_MB, 'Memori startup');
  }
  if (has('dynamicMemory')) {
    out.dynamicMemory = requireBooleanField(input.dynamicMemory, 'Memori dinamis');
  }
  if (has('memoryMinMB')) {
    out.memoryMinMB = requireIntegerInRange(input.memoryMinMB, MEMORY_MIN_MB, MEMORY_MAX_MB, 'Memori minimum');
  }
  if (has('memoryMaxMB')) {
    out.memoryMaxMB = requireIntegerInRange(input.memoryMaxMB, MEMORY_MIN_MB, MEMORY_MAX_MB, 'Memori maksimum');
  }
  const minMB = has('memoryMinMB') ? out.memoryMinMB : null;
  const maxMB = has('memoryMaxMB') ? out.memoryMaxMB : null;
  const startupMB = has('memoryMB') ? out.memoryMB : null;
  if (minMB != null && maxMB != null && maxMB < minMB) {
    throw new UserError('Memori maksimum harus lebih besar atau sama dengan memori minimum.', 400);
  }
  if (startupMB != null && minMB != null && startupMB < minMB) {
    throw new UserError('Memori startup harus lebih besar atau sama dengan memori minimum.', 400);
  }
  if (startupMB != null && maxMB != null && startupMB > maxMB) {
    throw new UserError('Memori startup harus lebih kecil atau sama dengan memori maksimum.', 400);
  }
  if (has('notes')) {
    const notes = requireStringField(input.notes, 'Catatan').trim();
    if (notes.length > NOTES_MAX_LENGTH) {
      throw new UserError(`Catatan maksimal ${NOTES_MAX_LENGTH} karakter.`, 400);
    }
    out.notes = notes;
  }
  if (has('automaticStartAction')) {
    const value = requireStringField(input.automaticStartAction, 'Aksi start otomatis').trim();
    if (!AUTOMATIC_START_ACTIONS.includes(value)) {
      throw new UserError(`Aksi start otomatis harus salah satu dari: ${AUTOMATIC_START_ACTIONS.join(', ')}.`, 400);
    }
    out.automaticStartAction = value;
  }
  if (has('automaticStopAction')) {
    const value = requireStringField(input.automaticStopAction, 'Aksi stop otomatis').trim();
    if (!AUTOMATIC_STOP_ACTIONS.includes(value)) {
      throw new UserError(`Aksi stop otomatis harus salah satu dari: ${AUTOMATIC_STOP_ACTIONS.join(', ')}.`, 400);
    }
    out.automaticStopAction = value;
  }
  if (has('automaticCheckpointsEnabled')) {
    out.automaticCheckpointsEnabled = requireBooleanField(
      input.automaticCheckpointsEnabled,
      'Checkpoint otomatis',
    );
  }
  if (has('checkpointType')) {
    const value = requireStringField(input.checkpointType, 'Jenis checkpoint').trim();
    if (!CHECKPOINT_TYPES.includes(value)) {
      throw new UserError(`Jenis checkpoint harus salah satu dari: ${CHECKPOINT_TYPES.join(', ')}.`, 400);
    }
    out.checkpointType = value;
  }
  if (has('adapterName')) {
    const adapterName = requireStringField(input.adapterName, 'Nama adapter').trim();
    if (adapterName.length > ADAPTER_NAME_MAX_LENGTH) {
      throw new UserError(`Nama adapter maksimal ${ADAPTER_NAME_MAX_LENGTH} karakter.`, 400);
    }
    out.adapterName = adapterName;
  }
  if (has('switchName')) {
    const switchName = requireStringField(input.switchName, 'Nama switch').trim();
    if (switchName.length > SWITCH_NAME_MAX_LENGTH) {
      throw new UserError(`Nama switch maksimal ${SWITCH_NAME_MAX_LENGTH} karakter.`, 400);
    }
    out.switchName = switchName;
  }
  if (out.adapterName && !has('switchName')) {
    throw new UserError('switchName wajib diisi saat memilih adapterName.', 400);
  }
  if (has('isoPath')) {
    const isoPath = requireStringField(input.isoPath, 'Lokasi ISO').trim();
    if (isoPath.length > ISO_PATH_MAX_LENGTH) {
      throw new UserError(`Lokasi ISO maksimal ${ISO_PATH_MAX_LENGTH} karakter.`, 400);
    }
    out.isoPath = isoPath;
  }
  if (has('renameTo')) {
    const renameTo = requireStringField(input.renameTo, 'Nama VM baru').trim();
    if (!renameTo) throw new UserError('Nama VM baru wajib diisi.', 400);
    if (renameTo.length > VM_NAME_MAX_LENGTH) {
      throw new UserError(`Nama VM maksimal ${VM_NAME_MAX_LENGTH} karakter.`, 400);
    }
    if (/[\\/:*?"<>|]/.test(renameTo)) {
      throw new UserError('Nama VM mengandung karakter yang tidak diizinkan (\\ / : * ? " < > |).', 400);
    }
    if (/^\.+$/.test(renameTo)) throw new UserError('Nama VM tidak boleh hanya berisi titik.', 400);
    out.renameTo = renameTo;
  }
  if (has('secureBoot')) {
    out.secureBoot = requireBooleanField(input.secureBoot, 'Secure Boot');
  }
  if (has('secureBootTemplate')) {
    const template = requireStringField(input.secureBootTemplate, 'Template Secure Boot').trim();
    if (!SECURE_BOOT_TEMPLATES.includes(template)) {
      throw new UserError(
        `Template Secure Boot harus salah satu dari: ${SECURE_BOOT_TEMPLATES.join(', ')}.`,
        400,
      );
    }
    out.secureBootTemplate = template;
  }
  if (has('bootOrder')) {
    if (!Array.isArray(input.bootOrder)) {
      throw new UserError('Urutan boot harus berupa array perangkat boot.', 400);
    }
    if (input.bootOrder.length < 1 || input.bootOrder.length > BOOT_ORDER_MAX_ITEMS) {
      throw new UserError(`Urutan boot harus berisi 1 sampai ${BOOT_ORDER_MAX_ITEMS} perangkat.`, 400);
    }
    const normalized = [];
    for (const item of input.bootOrder) {
      if (typeof item !== 'string' || !BOOT_DEVICES.includes(item)) {
        throw new UserError(`Perangkat boot harus salah satu dari: ${BOOT_DEVICES.join(', ')}.`, 400);
      }
      if (normalized.includes(item)) {
        throw new UserError('Perangkat boot tidak boleh duplikat.', 400);
      }
      normalized.push(item);
    }
    out.bootOrder = normalized;
  }
  return out;
}

function requireSwitchName(value, label = 'Nama switch') {
  const name = requireStringField(value, label).trim();
  if (!name) throw new UserError(`${label} wajib diisi.`, 400);
  if (name.length > SWITCH_NAME_MAX_LENGTH) {
    throw new UserError(`${label} maksimal ${SWITCH_NAME_MAX_LENGTH} karakter.`, 400);
  }
  if (/[\\/:*?"<>|]/.test(name)) {
    throw new UserError(`${label} mengandung karakter yang tidak diizinkan (\\ / : * ? " < > |).`, 400);
  }
  if (/^\.+$/.test(name)) throw new UserError(`${label} tidak boleh hanya berisi titik.`, 400);
  if (/^\s|\s$/.test(name)) throw new UserError(`${label} tidak boleh diawali atau diakhiri spasi.`, 400);
  return name;
}

function requireNonNegativeInt(value, label) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 64) {
    throw new UserError(`${label} tidak valid.`, 400);
  }
  return value;
}

export function validateDiskResize(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new UserError('Data resize disk tidak valid.', 400);
  }
  const controllerType = requireStringField(input.controllerType, 'Tipe controller').trim().toUpperCase();
  if (controllerType !== 'IDE' && controllerType !== 'SCSI') {
    throw new UserError('Tipe controller disk harus IDE atau SCSI.', 400);
  }
  const controllerNumber = requireNonNegativeInt(input.controllerNumber, 'Nomor controller');
  const controllerLocation = requireNonNegativeInt(input.controllerLocation, 'Lokasi controller');
  const sizeGB = requireIntegerInRange(input.sizeGB, DISK_MIN_GB, DISK_MAX_GB, 'Ukuran disk');
  return { controllerType, controllerNumber, controllerLocation, sizeGB };
}

export function validateSwitchSpec(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new UserError('Data virtual switch tidak valid.', 400);
  }
  const name = requireSwitchName(input.name);
  const switchType = requireStringField(input.switchType, 'Tipe switch').trim();
  if (!SWITCH_TYPES.includes(switchType)) {
    throw new UserError(`Tipe switch harus salah satu dari: ${SWITCH_TYPES.join(', ')}.`, 400);
  }
  const netAdapterName = requireStringField(input.netAdapterName ?? '', 'Nama network adapter').trim();
  if (netAdapterName.length > SWITCH_NAME_MAX_LENGTH) {
    throw new UserError(`Nama network adapter maksimal ${SWITCH_NAME_MAX_LENGTH} karakter.`, 400);
  }
  let allowManagementOS;
  if (input.allowManagementOS !== undefined && input.allowManagementOS !== null) {
    allowManagementOS = requireBooleanField(input.allowManagementOS, 'AllowManagementOS');
  }
  const notes = requireStringField(input.notes ?? '', 'Catatan').trim();
  if (notes.length > NOTES_MAX_LENGTH) {
    throw new UserError(`Catatan switch maksimal ${NOTES_MAX_LENGTH} karakter.`, 400);
  }
  if (switchType === 'External' && !netAdapterName) {
    throw new UserError('Switch External memerlukan nama network adapter fisik host.', 400);
  }
  if (switchType !== 'External' && netAdapterName) {
    throw new UserError('Network adapter hanya dipakai untuk switch bertipe External.', 400);
  }
  const spec = { name, switchType };
  if (switchType === 'External') {
    spec.netAdapterName = netAdapterName;
    if (allowManagementOS !== undefined) spec.allowManagementOS = allowManagementOS;
  }
  if (notes) spec.notes = notes;
  return spec;
}

export function validateSwitchPatch(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new UserError('Data konfigurasi switch tidak valid.', 400);
  }
  const keys = Object.keys(input).filter((key) => input[key] !== undefined);
  if (keys.length === 0) throw new UserError('Tidak ada perubahan yang diminta.', 400);
  const allowed = ['renameTo', 'allowManagementOS', 'netAdapterName', 'notes'];
  const unknown = keys.filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    throw new UserError(`Field konfigurasi switch tidak dikenal: ${unknown.join(', ')}.`, 400);
  }
  const out = {};
  if (input.renameTo !== undefined) out.renameTo = requireSwitchName(input.renameTo, 'Nama switch baru');
  if (input.allowManagementOS !== undefined) {
    out.allowManagementOS = requireBooleanField(input.allowManagementOS, 'AllowManagementOS');
  }
  if (input.netAdapterName !== undefined) {
    const adapter = requireStringField(input.netAdapterName, 'Nama network adapter').trim();
    if (!adapter) throw new UserError('Nama network adapter wajib diisi.', 400);
    if (adapter.length > SWITCH_NAME_MAX_LENGTH) {
      throw new UserError(`Nama network adapter maksimal ${SWITCH_NAME_MAX_LENGTH} karakter.`, 400);
    }
    out.netAdapterName = adapter;
  }
  if (input.notes !== undefined) {
    const notes = requireStringField(input.notes, 'Catatan').trim();
    if (notes.length > NOTES_MAX_LENGTH) {
      throw new UserError(`Catatan switch maksimal ${NOTES_MAX_LENGTH} karakter.`, 400);
    }
    out.notes = notes;
  }
  return out;
}

export function summarizeConfigChanges(patch) {
  const parts = [];
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'notes') parts.push('notes=diubah');
    else if (key === 'renameTo') parts.push(`nama=${value}`);
    else if (key === 'isoPath') parts.push(value ? `isoPath=${value}` : 'isoPath=dilepas');
    else if (Array.isArray(value)) parts.push(`${key}=${value.join(',')}`);
    else parts.push(`${key}=${value}`);
  }
  return parts.join('; ').slice(0, 500);
}

export class Manager extends EventEmitter {
  constructor({ service, audit, config, metrics = null, hostId = null }) {
    super();
    this.service = service;
    this.audit = audit;
    this.config = config;
    this.hostId = hostId || null;
    this.metrics = metrics || new MetricsStore({ intervalMs: config?.metricsIntervalMs ?? METRICS_INTERVAL_MS });
    this.host = null;
    this.vms = [];
    this.lastUpdatedAt = null;
    this.agentOk = false;
    this.agentError = null;
    this.locks = new Map();
    this.switchBusy = false;
    this.pendingNames = new Set();
    this.lastFingerprint = '';
    this.pollTimer = null;
    this.pollPromise = null;
    this.demand = 0;
    this.stopped = false;
  }

  start() {
    this.stopped = false;
    const shouldPoll = this.demand > 0 && !this.pollTimer;
    this._syncPollTimer(shouldPoll);
  }

  setDemand(count) {
    const next = Number.isFinite(Number(count)) ? Math.max(0, Math.floor(Number(count))) : 0;
    const prev = this.demand;
    this.demand = next;
    if (this.stopped) return;
    this._syncPollTimer(prev <= 0 && next > 0);
  }

  _syncPollTimer(triggerImmediate = false) {
    if (this.stopped || this.demand <= 0) {
      if (this.pollTimer) clearInterval(this.pollTimer);
      this.pollTimer = null;
      return;
    }
    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => {
        this.poll().catch(() => {});
      }, this.config.pollIntervalMs);
      if (typeof this.pollTimer.unref === 'function') this.pollTimer.unref();
    }
    if (triggerImmediate) this.poll().catch(() => {});
  }

  stop() {
    this.stopped = true;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    if (this.service && typeof this.service.dispose === 'function') this.service.dispose();
  }

  getState() {
    return {
      hostId: this.hostId,
      host: this.host,
      vms: this.vms,
      locks: Object.fromEntries(this.locks.entries()),
      updatedAt: this.lastUpdatedAt,
      agentOk: this.agentOk,
      agentError: this.agentError,
      version: VERSION,
    };
  }

  _fingerprint(state) {
    return JSON.stringify([state.host, state.vms, state.locks, state.agentOk, state.agentError]);
  }

  _broadcastState(force = false) {
    const state = this.getState();
    const fp = this._fingerprint(state);
    if (!force && fp === this.lastFingerprint) return;
    this.lastFingerprint = fp;
    this.emit('state', state);
  }

  poll(force = false) {
    if (this.stopped) return Promise.resolve();
    if (this.pollPromise) return this.pollPromise;
    const p = (async () => {
      try {
        const data = await this.service.snapshot();
        this.host = data.host;
        this.vms = data.vms;
        this.agentOk = true;
        this.agentError = null;
        this.lastUpdatedAt = new Date().toISOString();
        // Sampel hanya dicatat dari snapshot yang sukses dan sudah ter-throttle
        // oleh MetricsStore, jadi poll 3 dtk tidak membanjiri ring buffer.
        this.metrics.record(this.host, this.vms);
      } catch (err) {
        this.agentOk = false;
        this.agentError = cleanError(err);
        this.lastUpdatedAt = new Date().toISOString();
      }
      this._broadcastState(force);
    })();
    this.pollPromise = p;
    p.then(
      () => {
        if (this.pollPromise === p) this.pollPromise = null;
      },
      () => {
        if (this.pollPromise === p) this.pollPromise = null;
      },
    );
    return p;
  }

  getMetrics(rangeParam, { vmName = null, now = Date.now() } = {}) {
    const parsed = parseRangeParam(rangeParam, { maxMs: this.metrics.maxRangeMs });
    if (!parsed.ok) {
      const err = new UserError(parsed.reason, 400, { code: 'INVALID_INPUT' });
      throw err;
    }
    if (vmName != null) {
      const name = this._findVm(vmName).name;
      return { vmName: name, ...this.metrics.queryVm(name, parsed.ms, now) };
    }
    return this.metrics.queryHost(parsed.ms, now);
  }

  async refresh() {
    while (this.pollPromise) {
      try {
        await this.pollPromise;
      } catch {}
    }
    return this.poll(true);
  }

  _findVm(vmName) {
    const key = String(vmName ?? '').toLowerCase();
    const vm = this.vms.find((v) => v.name.toLowerCase() === key);
    if (!vm) throw new UserError(`VM '${vmName}' tidak ditemukan.`, 404);
    return vm;
  }

  _lockKey(vmName) {
    const key = String(vmName).toLowerCase();
    return this.hostId ? `${this.hostId}:${key}` : key;
  }

  _acquireLock(vmName, action, actionLabel, user) {
    const key = this._lockKey(vmName);
    const existing = this.locks.get(key);
    if (existing) {
      throw new UserError(
        `VM '${vmName}' sedang diproses oleh ${existing.username} (${existing.actionLabel}). Tunggu hingga selesai.`,
        409,
        { lock: existing },
      );
    }
    const lock = {
      vmName,
      action,
      actionLabel,
      username: user.username,
      role: user.role,
      startedAt: new Date().toISOString(),
    };
    this.locks.set(key, lock);
    this._broadcastState(true);
    return lock;
  }

  _releaseLock(vmName) {
    const key = this._lockKey(vmName);
    if (this.locks.delete(key)) this._broadcastState(true);
  }

  async _executeLocked({ vmName, lockAction, lockLabel, user, ip, auditAction, auditDetail = null, run }) {
    const vm = this._findVm(vmName);
    const canonical = vm.name;
    this._acquireLock(canonical, lockAction, lockLabel, user);
    let result = null;
    let failure = null;
    try {
      result = await run(canonical);
    } catch (err) {
      failure = err;
    }

    let failureMessage = null;
    if (failure) {
      failureMessage = indeterminateMessage(failure, cleanError(failure));
      this.audit.add({
        user: user.username,
        role: user.role,
        host: this.hostId || null,
        action: auditAction,
        target: canonical,
        detail: auditDetail,
        result: 'error',
        message: failureMessage,
        ip,
      });
    } else {
      this.audit.add({
        user: user.username,
        role: user.role,
        host: this.hostId || null,
        action: auditAction,
        target: canonical,
        detail: auditDetail || result?.checkpointName || null,
        result: 'ok',
        message: result?.message || 'Berhasil.',
        ip,
      });
    }

    try {
      await this.refresh();
    } catch {}
    this._releaseLock(canonical);
    this.emit('vmChanged', canonical);

    if (failure) {
      throw new UserError(
        failureMessage || cleanError(failure),
        httpStatusForError(failure, 500),
        errorExtra(failure),
      );
    }
    const response = { ok: true, message: result?.message || 'Berhasil.' };
    if (result?.vmName) response.vmName = result.vmName;
    return response;
  }

  async performAction(vmName, action, user, ip) {
    if (!ACTIONS.includes(action)) throw new UserError(`Aksi '${action}' tidak dikenal.`, 400);
    const vm = this._findVm(vmName);
    const allowed = ALLOWED_STATES[action] || [];
    if (!allowed.includes(vm.state)) {
      throw new UserError(
        `Aksi '${ACTION_LABELS[action] || action}' tidak dapat dilakukan saat VM '${vm.name}' berstatus ${vm.state}.`,
        409,
      );
    }
    return this._executeLocked({
      vmName,
      lockAction: action,
      lockLabel: ACTION_LABELS[action] || action,
      user,
      ip,
      auditAction: `vm.${action}`,
      run: (canonical) =>
        action === 'restart'
          ? this.service.gracefulRestart(canonical)
          : this.service.action(canonical, action),
    });
  }

  async createCheckpoint(vmName, name, user, ip) {
    const vm = this._findVm(vmName);
    const cpName = typeof name === 'string' ? name.trim() : '';
    if (cpName.length > CHECKPOINT_NAME_MAX_LENGTH) {
      throw new UserError(`Nama checkpoint maksimal ${CHECKPOINT_NAME_MAX_LENGTH} karakter.`, 400);
    }
    return this._executeLocked({
      vmName: vm.name,
      lockAction: 'checkpoint-create',
      lockLabel: 'Buat Checkpoint',
      user,
      ip,
      auditAction: 'checkpoint.create',
      auditDetail: cpName || null,
      run: (canonical) => this.service.checkpoint('create', { vmName: canonical, name: cpName || undefined }),
    });
  }

  async applyCheckpoint(vmName, checkpointId, user, ip) {
    const vm = this._findVm(vmName);
    const id = String(checkpointId || '').trim();
    if (!id || id.length > CHECKPOINT_ID_MAX_LENGTH) throw new UserError('ID checkpoint tidak valid.', 400);
    return this._executeLocked({
      vmName: vm.name,
      lockAction: 'checkpoint-apply',
      lockLabel: 'Terapkan Checkpoint',
      user,
      ip,
      auditAction: 'checkpoint.apply',
      run: (canonical) => this.service.checkpoint('apply', { vmName: canonical, id }),
    });
  }

  async deleteCheckpoint(vmName, checkpointId, user, ip) {
    const vm = this._findVm(vmName);
    const id = String(checkpointId || '').trim();
    if (!id || id.length > CHECKPOINT_ID_MAX_LENGTH) throw new UserError('ID checkpoint tidak valid.', 400);
    return this._executeLocked({
      vmName: vm.name,
      lockAction: 'checkpoint-delete',
      lockLabel: 'Hapus Checkpoint',
      user,
      ip,
      auditAction: 'checkpoint.delete',
      run: (canonical) => this.service.checkpoint('delete', { vmName: canonical, id }),
    });
  }

  async updateVmConfig(vmName, input, user, ip) {
    const vm = this._findVm(vmName);
    const patch = validateVmConfig(input, { generation: vm.generation });
    if (patch.renameTo && patch.renameTo.toLowerCase() === vm.name.toLowerCase()) {
      throw new UserError('Nama VM baru harus berbeda dari nama saat ini.', 400);
    }
    const hostLp = Number(this.host?.logicalProcessors) || 0;
    if (patch.cpuCount && hostLp > 0 && patch.cpuCount > hostLp) {
      throw new UserError(
        `Jumlah CPU virtual (${patch.cpuCount}) melebihi jumlah prosesor logis host (${hostLp}).`,
        400,
      );
    }
    for (const field of Object.keys(patch)) {
      const allowed = ALLOWED_CONFIG_STATES[field] || [];
      if (!allowed.includes(vm.state)) {
        throw new UserError(
          `Perubahan '${field}' pada VM '${vm.name}' hanya dapat dilakukan saat VM Off (status: ${vm.state}).`,
          409,
        );
      }
    }
    return this._executeLocked({
      vmName,
      lockAction: 'config',
      lockLabel: 'Ubah Konfigurasi',
      user,
      ip,
      auditAction: 'vm.config',
      auditDetail: summarizeConfigChanges(patch),
      run: (canonical) => this.service.updateVmConfig(canonical, patch),
    });
  }

  async createVm(input, user, ip) {
    const spec = validateCreateSpec(input);
    const key = spec.name.toLowerCase();
    if (this.pendingNames.has(key)) {
      throw new UserError(`VM dengan nama '${spec.name}' sedang dalam proses pembuatan.`, 409);
    }
    const hostLp = Number(this.host?.logicalProcessors) || 0;
    if (hostLp > 0 && spec.cpuCount > hostLp) {
      throw new UserError(`Jumlah CPU virtual (${spec.cpuCount}) melebihi jumlah prosesor logis host (${hostLp}).`, 400);
    }
    this.pendingNames.add(key);
    try {
      let result;
      try {
        result = await this.service.createVm(spec);
      } catch (err) {
        const message = indeterminateMessage(err, cleanError(err));
        this.audit.add({
          user: user.username,
          role: user.role,
          host: this.hostId || null,
          action: 'vm.create',
          target: spec.name,
          result: 'error',
          message,
          ip,
        });
        await this.refresh().catch(() => {});
        throw new UserError(message, httpStatusForError(err, 500), errorExtra(err));
      }
      this.audit.add({
        user: user.username,
        role: user.role,
        host: this.hostId || null,
        action: 'vm.create',
        target: spec.name,
        result: 'ok',
        message: result?.message || `VM '${spec.name}' dibuat.`,
        ip,
      });
      await this.refresh().catch(() => {});
      this.emit('vmChanged', spec.name);
      return { ok: true, message: result?.message || `VM '${spec.name}' dibuat.`, vmName: spec.name };
    } finally {
      this.pendingNames.delete(key);
    }
  }

  async deleteVm(vmName, deleteVhds, user, ip) {
    const vm = this._findVm(vmName);
    if (vm.state !== 'Off') {
      throw new UserError(`VM '${vm.name}' harus dalam keadaan Off sebelum dihapus (status: ${vm.state}).`, 409);
    }
    return this._executeLocked({
      vmName: vm.name,
      lockAction: 'delete',
      lockLabel: 'Hapus VM',
      user,
      ip,
      auditAction: 'vm.delete',
      run: (canonical) => this.service.deleteVm(canonical, Boolean(deleteVhds)),
    });
  }

  async resizeDisk(vmName, input, user, ip) {
    const vm = this._findVm(vmName);
    const disk = validateDiskResize(input);
    if (vm.state !== 'Off') {
      throw new UserError(
        `Disk VM '${vm.name}' hanya dapat di-resize saat VM Off (status: ${vm.state}).`,
        409,
      );
    }
    return this._executeLocked({
      vmName: vm.name,
      lockAction: 'resize-disk',
      lockLabel: 'Resize Disk',
      user,
      ip,
      auditAction: 'vm.resize-disk',
      auditDetail: `disk=${disk.controllerType}:${disk.controllerNumber}:${disk.controllerLocation}; sizeGB=${disk.sizeGB}`,
      run: (canonical) => this.service.resizeDisk(canonical, disk),
    });
  }

  async _executeSwitchOp({ action, target, detail = null, user, ip, run }) {
    if (this.switchBusy) {
      throw new UserError('Operasi virtual switch lain sedang berjalan. Tunggu hingga selesai.', 409);
    }
    this.switchBusy = true;
    let result = null;
    let failure = null;
    try {
      result = await run();
    } catch (err) {
      failure = err;
    }
    let failureMessage = null;
    if (failure) {
      failureMessage = indeterminateMessage(failure, cleanError(failure));
      this.audit.add({
        user: user.username,
        role: user.role,
        host: this.hostId || null,
        action,
        target,
        detail,
        result: 'error',
        message: failureMessage,
        ip,
      });
    } else {
      this.audit.add({
        user: user.username,
        role: user.role,
        host: this.hostId || null,
        action,
        target,
        detail,
        result: 'ok',
        message: result?.message || 'Berhasil.',
        ip,
      });
    }
    try {
      await this.refresh();
    } catch {}
    this.switchBusy = false;
    this.emit('switchesChanged');
    if (failure) {
      throw new UserError(
        failureMessage || cleanError(failure),
        httpStatusForError(failure, 500),
        errorExtra(failure),
      );
    }
    return { ok: true, message: result?.message || 'Berhasil.', switchName: result?.switchName };
  }

  async createSwitch(input, user, ip) {
    const spec = validateSwitchSpec(input);
    return this._executeSwitchOp({
      action: 'switch.create',
      target: spec.name,
      detail: `${spec.switchType}${spec.netAdapterName ? `; adapter=${spec.netAdapterName}` : ''}`,
      user,
      ip,
      run: () => this.service.createSwitch(spec),
    });
  }

  async updateSwitch(name, input, user, ip) {
    const currentName = requireSwitchName(name);
    const patch = validateSwitchPatch(input);
    if (patch.renameTo && patch.renameTo.toLowerCase() === currentName.toLowerCase()) {
      throw new UserError('Nama switch baru harus berbeda dari nama saat ini.', 400);
    }
    return this._executeSwitchOp({
      action: 'switch.update',
      target: currentName,
      detail: summarizeConfigChanges(patch),
      user,
      ip,
      run: () => this.service.updateSwitch(currentName, patch),
    });
  }

  async deleteSwitch(name, user, ip) {
    const switchName = requireSwitchName(name);
    return this._executeSwitchOp({
      action: 'switch.delete',
      target: switchName,
      user,
      ip,
      run: () => this.service.deleteSwitch(switchName),
    });
  }

  async getNetAdapters() {
    try {
      return await this.service.netAdapters();
    } catch (err) {
      throw new UserError(cleanError(err), httpStatusForError(err, 500), errorExtra(err));
    }
  }

  async getDetails(vmName) {
    try {
      return await this.service.details(vmName);
    } catch (err) {
      throw new UserError(cleanError(err), httpStatusForError(err, 500), errorExtra(err));
    }
  }

  async getSwitches() {
    try {
      return await this.service.switches();
    } catch (err) {
      throw new UserError(cleanError(err), httpStatusForError(err, 500), errorExtra(err));
    }
  }
}
