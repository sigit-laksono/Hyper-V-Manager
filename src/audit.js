import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_CONFIG } from './config.js';

const MAX_MEMORY_ENTRIES = 500;
export const AUDIT_TAIL_BYTES = 512 * 1024;

function positiveNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function positiveInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Append-only audit log (data/audit.log, JSON Lines) with size-based rotation,
 * tail-only startup loading, an async write queue, and an in-memory ring
 * buffer for fast reads and real-time broadcasting.
 */
export class AuditLog extends EventEmitter {
  constructor(file, options = {}) {
    super();
    this.file = file;
    this.maxBytes = positiveNumber(
      options.maxBytes ?? DEFAULT_CONFIG.auditMaxBytes,
      DEFAULT_CONFIG.auditMaxBytes
    );
    // maxFiles = total file yang dipertahankan (aktif + backup .1 .. .N-1).
    this.maxFiles = positiveInt(
      options.maxFiles ?? DEFAULT_CONFIG.auditMaxFiles,
      DEFAULT_CONFIG.auditMaxFiles
    );
    this.rotate = options.rotate !== false;
    this.entries = [];
    this.nextId = 1;
    this.currentSize = 0;
    this._rotating = false;
    this._pendingWrites = 0;
    this._diskSignature = '0:0';
    this._queue = Promise.resolve();
    this.load();
  }

  _readTail(filePath = this.file, maxTailBytes = AUDIT_TAIL_BYTES) {
    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch {
      return { entries: [], maxId: 0, size: 0, mtimeMs: 0 };
    }
    if (!stat.isFile() || stat.size === 0) {
      return { entries: [], maxId: 0, size: stat.isFile() ? 0 : 0, mtimeMs: stat.mtimeMs };
    }
    const readBytes = Math.min(stat.size, maxTailBytes);
    const offset = stat.size - readBytes;
    const buffer = Buffer.allocUnsafe(readBytes);
    let fd;
    let total = 0;
    try {
      fd = fs.openSync(filePath, 'r');
      while (total < readBytes) {
        const n = fs.readSync(fd, buffer, total, readBytes - total, offset + total);
        if (n <= 0) break;
        total += n;
      }
    } catch {
      return { entries: [], maxId: 0, size: stat.size, mtimeMs: stat.mtimeMs };
    } finally {
      if (fd !== undefined) {
        try {
          fs.closeSync(fd);
        } catch {}
      }
    }
    const chunk = total === readBytes ? buffer : buffer.subarray(0, total);
    let lines = chunk.toString('utf8').split(/\r?\n/);
    // Offset dimulai di tengah file: baris pertama kemungkinan terpotong.
    if (offset > 0) lines = lines.slice(1);

    const entries = [];
    let maxId = 0;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      try {
        const entry = JSON.parse(line);
        if (entry && typeof entry === 'object' && entry.id) {
          entries.push(entry);
          const idNum = Number(entry.id);
          if (Number.isFinite(idNum)) maxId = Math.max(maxId, idNum);
        }
      } catch {
        // lewati baris rusak
      }
    }
    return { entries, maxId, size: stat.size, mtimeMs: stat.mtimeMs };
  }

  load() {
    this.entries = [];
    this.nextId = 1;
    let result;
    try {
      result = this._readTail(this.file);
    } catch {
      result = { entries: [], maxId: 0, size: 0, mtimeMs: 0 };
    }
    this.currentSize = result.size || 0;
    this._diskSignature = `${result.size || 0}:${result.mtimeMs || 0}`;
    this.entries = result.entries;
    if (this.entries.length > MAX_MEMORY_ENTRIES) {
      this.entries = this.entries.slice(-MAX_MEMORY_ENTRIES);
    }
    if (result.maxId) this.nextId = result.maxId + 1;

    // Bila file aktif kosong (mis. crash tepat setelah rotasi), ambil nextId
    // dari backup terbaru agar penomoran entri berikutnya tidak bentrok.
    if (this.nextId === 1) {
      const rotatedCount = Math.max(0, this.maxFiles - 1);
      for (let i = 1; i <= rotatedCount; i++) {
        const backup = this._readTail(`${this.file}.${i}`, 16 * 1024);
        if (backup.maxId) {
          this.nextId = backup.maxId + 1;
          break;
        }
      }
    }
  }

  _syncExternalIfIdle() {
    if (this._pendingWrites > 0) return;
    let sig = '0:0';
    try {
      const stat = fs.statSync(this.file);
      sig = `${stat.size}:${stat.mtimeMs}`;
    } catch {}
    if (sig !== this._diskSignature) this.load();
  }

  add({
    user = '-',
    role = '-',
    host = null,
    action,
    target = '-',
    detail = null,
    result = 'ok',
    message = '',
    ip = null,
  }) {
    // Ambil entri/nextId terbaru bila proses lain (mis. CLI) baru saja menulis.
    this._syncExternalIfIdle();
    const entry = {
      id: this.nextId++,
      ts: new Date().toISOString(),
      user,
      role,
      host: host || null,
      action,
      target,
      detail: detail || null,
      result,
      message: message || '',
      ip: ip || null,
    };
    this.entries.push(entry);
    if (this.entries.length > MAX_MEMORY_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_MEMORY_ENTRIES);
    }
    const line = JSON.stringify(entry) + '\n';
    this._pendingWrites += 1;
    this._queue = this._queue
      .then(() => this._writeLine(line))
      .catch(() => {
        // Jangan gagalkan aksi VM hanya karena log tidak bisa ditulis.
      })
      .finally(() => {
        this._pendingWrites -= 1;
      });
    this.emit('entry', entry);
    return entry;
  }

  async _currentFileSize() {
    try {
      return (await fs.promises.stat(this.file)).size;
    } catch {
      return 0;
    }
  }

  async _rotateFiles() {
    if (this._rotating) return false;
    this._rotating = true;
    try {
      const rotatedCount = Math.max(0, this.maxFiles - 1);
      if (rotatedCount === 0) {
        try {
          await fs.promises.unlink(this.file);
        } catch (err) {
          if (err.code !== 'ENOENT') throw err;
        }
      } else {
        const oldest = `${this.file}.${rotatedCount}`;
        try {
          await fs.promises.unlink(oldest);
        } catch (err) {
          if (err.code !== 'ENOENT') throw err;
        }
        for (let i = rotatedCount - 1; i >= 1; i--) {
          try {
            await fs.promises.rename(`${this.file}.${i}`, `${this.file}.${i + 1}`);
          } catch (err) {
            if (err.code !== 'ENOENT') throw err;
          }
        }
        try {
          await fs.promises.rename(this.file, `${this.file}.1`);
        } catch (err) {
          if (err.code !== 'ENOENT') throw err;
        }
      }
      this.currentSize = 0;
      return true;
    } finally {
      this._rotating = false;
    }
  }

  async _writeLine(line) {
    const bytes = Buffer.byteLength(line, 'utf8');
    try {
      await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
      let size = await this._currentFileSize();
      if (this.rotate && size > 0 && (size >= this.maxBytes || size + bytes > this.maxBytes)) {
        try {
          const rotated = await this._rotateFiles();
          size = rotated ? 0 : await this._currentFileSize();
        } catch {
          // Rotasi gagal (mis. file terkunci): tetap append agar entri tidak hilang.
          size = await this._currentFileSize();
        }
      }
      await fs.promises.appendFile(this.file, line, 'utf8');
      this.currentSize = size + bytes;
      try {
        const stat = await fs.promises.stat(this.file);
        this.currentSize = stat.size;
        this._diskSignature = `${stat.size}:${stat.mtimeMs}`;
      } catch {}
    } catch {
      // Jangan gagalkan aksi VM hanya karena log tidak bisa ditulis.
    }
  }

  flush() {
    const wait = async () => {
      let pending;
      do {
        pending = this._queue;
        await pending;
      } while (pending !== this._queue);
    };
    return wait();
  }

  list(limit = 100, options = {}) {
    this._syncExternalIfIdle();
    const n = Math.min(MAX_MEMORY_ENTRIES, Math.max(1, Number.parseInt(limit, 10) || 100));
    const hostFilter = options && options.host ? String(options.host) : null;
    const source = hostFilter
      ? this.entries.filter((entry) => String(entry.host || '') === hostFilter)
      : this.entries;
    return source.slice(-n).reverse();
  }
}
