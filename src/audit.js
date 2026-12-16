import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';

const MAX_MEMORY_ENTRIES = 500;

/**
 * Append-only audit log (data/audit.log, JSON Lines) with an in-memory ring
 * buffer for fast reads and real-time broadcasting.
 */
export class AuditLog extends EventEmitter {
  constructor(file) {
    super();
    this.file = file;
    this.entries = [];
    this.nextId = 1;
    this.load();
  }

  load() {
    if (!fs.existsSync(this.file)) return;
    try {
      const lines = fs.readFileSync(this.file, 'utf8').split(/\r?\n/);
      const start = Math.max(0, lines.length - 1 - MAX_MEMORY_ENTRIES);
      for (let i = start; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        try {
          const entry = JSON.parse(line);
          if (entry && typeof entry === 'object' && entry.id) {
            this.entries.push(entry);
            if (Number.isFinite(Number(entry.id))) {
              this.nextId = Math.max(this.nextId, Number(entry.id) + 1);
            }
          }
        } catch {
          // lewati baris rusak
        }
      }
      if (this.entries.length > MAX_MEMORY_ENTRIES) {
        this.entries = this.entries.slice(-MAX_MEMORY_ENTRIES);
      }
    } catch {
      // log tidak bisa dibaca: mulai dari kosong
    }
  }

  add({ user = '-', role = '-', action, target = '-', detail = null, result = 'ok', message = '', ip = null }) {
    const entry = {
      id: this.nextId++,
      ts: new Date().toISOString(),
      user,
      role,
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
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.appendFileSync(this.file, JSON.stringify(entry) + '\n', 'utf8');
    } catch {
      // Jangan gagalkan aksi VM hanya karena log tidak bisa ditulis.
    }
    this.emit('entry', entry);
    return entry;
  }

  list(limit = 100) {
    const n = Math.min(MAX_MEMORY_ENTRIES, Math.max(1, Number.parseInt(limit, 10) || 100));
    return this.entries.slice(-n).reverse();
  }
}
