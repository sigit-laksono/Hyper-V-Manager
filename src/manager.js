import { EventEmitter } from 'node:events';
import { VERSION } from './config.js';
import {
  CHECKPOINT_ID_MAX_LENGTH,
  CHECKPOINT_NAME_MAX_LENGTH,
  CPU_COUNT_MAX,
  CPU_COUNT_MIN,
  DISK_MAX_GB,
  DISK_MIN_GB,
  ISO_PATH_MAX_LENGTH,
  MEMORY_MAX_MB,
  MEMORY_MIN_MB,
  STORAGE_PATH_MAX_LENGTH,
  SWITCH_NAME_MAX_LENGTH,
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

  return {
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
}

export class Manager extends EventEmitter {
  constructor({ service, audit, config, demo = false }) {
    super();
    this.service = service;
    this.audit = audit;
    this.config = config;
    this.demo = Boolean(demo);
    this.host = null;
    this.vms = [];
    this.lastUpdatedAt = null;
    this.agentOk = false;
    this.agentError = null;
    this.locks = new Map();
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
      host: this.host,
      vms: this.vms,
      locks: Object.fromEntries(this.locks.entries()),
      updatedAt: this.lastUpdatedAt,
      demo: this.demo,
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
    return String(vmName).toLowerCase();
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
    return { ok: true, message: result?.message || 'Berhasil.' };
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
