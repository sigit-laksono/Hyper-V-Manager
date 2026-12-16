import { EventEmitter } from 'node:events';
import { VERSION } from './config.js';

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
  if (PERMISSION_RE.test(msg) && !msg.includes('Jalankan server sebagai Administrator')) {
    msg += ' — Jalankan server sebagai Administrator (gunakan start.ps1) agar dapat mengelola Hyper-V.';
  }
  if (!msg) msg = 'Kesalahan tidak diketahui.';
  return msg;
}

export function validateCreateSpec(input) {
  if (!input || typeof input !== 'object') throw new UserError('Data VM tidak valid.', 400);
  const name = String(input.name ?? '').trim();
  if (!name) throw new UserError('Nama VM wajib diisi.', 400);
  if (name.length > 100) throw new UserError('Nama VM maksimal 100 karakter.', 400);
  if (/[\\/:*?"<>|]/.test(name)) throw new UserError('Nama VM mengandung karakter yang tidak diizinkan (\\ / : * ? " < > |).', 400);
  if (/^\.+$/.test(name)) throw new UserError('Nama VM tidak boleh hanya berisi titik.', 400);

  const generation = Number(input.generation);
  if (generation !== 1 && generation !== 2) throw new UserError('Generasi VM harus 1 atau 2.', 400);

  const cpuCount = Number(input.cpuCount);
  if (!Number.isInteger(cpuCount) || cpuCount < 1 || cpuCount > 240) {
    throw new UserError('Jumlah CPU virtual harus berupa angka bulat antara 1 dan 240.', 400);
  }

  const memoryMB = Number(input.memoryMB);
  if (!Number.isFinite(memoryMB) || memoryMB < 32 || memoryMB > 4194304) {
    throw new UserError('Memori startup tidak valid (minimal 32 MB).', 400);
  }
  if (!Number.isInteger(memoryMB)) throw new UserError('Memori startup harus berupa angka bulat (MB).', 400);

  const diskGB = Number(input.diskGB);
  if (!Number.isInteger(diskGB) || diskGB < 1 || diskGB > 65536) {
    throw new UserError('Ukuran disk harus berupa angka bulat antara 1 dan 65536 GB.', 400);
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
    if (memoryMinMB < 32) throw new UserError('Memori minimum dinamis minimal 32 MB.', 400);
    if (memoryMaxMB < memoryMinMB) throw new UserError('Memori maksimum harus lebih besar atau sama dengan memori minimum.', 400);
    if (memoryMB < memoryMinMB || memoryMB > memoryMaxMB) {
      throw new UserError('Memori startup harus berada di antara memori minimum dan maksimum.', 400);
    }
  }

  const storagePath = String(input.storagePath ?? '').trim();
  if (storagePath.length > 500) throw new UserError('Lokasi penyimpanan terlalu panjang.', 400);
  const switchName = String(input.switchName ?? '').trim();
  if (switchName.length > 100) throw new UserError('Nama switch terlalu panjang.', 400);
  const isoPath = String(input.isoPath ?? '').trim();
  if (isoPath.length > 500) throw new UserError('Lokasi ISO terlalu panjang.', 400);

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
    this.stopped = false;
  }

  start() {
    this.poll().catch(() => {});
    this.pollTimer = setInterval(() => {
      this.poll().catch(() => {});
    }, this.config.pollIntervalMs);
    if (typeof this.pollTimer.unref === 'function') this.pollTimer.unref();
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
    if (this.pollPromise) {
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

    if (failure) {
      this.audit.add({
        user: user.username,
        role: user.role,
        action: auditAction,
        target: canonical,
        detail: auditDetail,
        result: 'error',
        message: cleanError(failure),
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
      const status = failure instanceof UserError ? failure.status : 500;
      throw new UserError(cleanError(failure), status);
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
    if (cpName.length > 100) throw new UserError('Nama checkpoint maksimal 100 karakter.', 400);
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
    if (!id || id.length > 80) throw new UserError('ID checkpoint tidak valid.', 400);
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
    if (!id || id.length > 80) throw new UserError('ID checkpoint tidak valid.', 400);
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
        this.audit.add({
          user: user.username,
          role: user.role,
          action: 'vm.create',
          target: spec.name,
          result: 'error',
          message: cleanError(err),
          ip,
        });
        await this.refresh().catch(() => {});
        throw new UserError(cleanError(err), 500);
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
      const msg = cleanError(err);
      throw new UserError(msg, /tidak ditemukan/i.test(msg) ? 404 : 500);
    }
  }

  async getSwitches() {
    try {
      return await this.service.switches();
    } catch (err) {
      throw new UserError(cleanError(err), 500);
    }
  }
}
