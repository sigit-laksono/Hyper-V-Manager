import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const FILE_VERSION = 1;

/**
 * Daftar lokasi storage kustom per host. Lokasi default tidak disimpan di sini
 * karena nilainya berada di konfigurasi Hyper-V host (Set-VMHost).
 *
 * Tanpa `filePath`, data hanya disimpan di memori (dipakai test dan Manager mandiri).
 */
export class StorageLocationStore {
  constructor({ filePath = null } = {}) {
    this.filePath = filePath ? path.resolve(filePath) : null;
    this.hosts = new Map();
    if (this.filePath) this._load();
  }

  _load() {
    let raw;
    try {
      raw = fs.readFileSync(this.filePath, 'utf8');
    } catch (err) {
      if (err?.code === 'ENOENT') return;
      throw new Error(`Couldn't read ${this.filePath}: ${err.message}`, { cause: err });
    }
    if (!raw.trim()) return;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (err) {
      throw new Error(`${this.filePath} is not valid JSON: ${err.message}`, { cause: err });
    }
    const hosts = data && typeof data === 'object' ? data.hosts : null;
    if (!hosts || typeof hosts !== 'object' || Array.isArray(hosts)) return;
    for (const [hostId, items] of Object.entries(hosts)) {
      if (!Array.isArray(items)) continue;
      const list = [];
      for (const item of items) {
        const id = String(item?.id ?? '').trim();
        const label = String(item?.label ?? '').trim();
        const rootPath = String(item?.rootPath ?? '').trim();
        if (!id || !label || !rootPath) continue;
        list.push({ id, label, rootPath, createdAt: String(item?.createdAt ?? '') });
      }
      this.hosts.set(hostId, list);
    }
  }

  _save() {
    if (!this.filePath) return;
    const hosts = {};
    for (const [hostId, list] of this.hosts) {
      if (list.length > 0) hosts[hostId] = list;
    }
    const payload = JSON.stringify({ version: FILE_VERSION, hosts }, null, 2);
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, payload, 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  list(hostId) {
    return (this.hosts.get(String(hostId)) || []).map((item) => ({ ...item }));
  }

  find(hostId, id) {
    const key = String(id ?? '');
    const found = (this.hosts.get(String(hostId)) || []).find((item) => item.id === key);
    return found ? { ...found } : null;
  }

  add(hostId, { label, rootPath }) {
    const key = String(hostId);
    const list = this.hosts.get(key) || [];
    const entry = {
      id: `loc-${crypto.randomBytes(4).toString('hex')}`,
      label,
      rootPath,
      createdAt: new Date().toISOString(),
    };
    const next = [...list, entry];
    this.hosts.set(key, next);
    try {
      this._save();
    } catch (err) {
      this.hosts.set(key, list);
      throw err;
    }
    return { ...entry };
  }

  remove(hostId, id) {
    const key = String(hostId);
    const list = this.hosts.get(key) || [];
    const next = list.filter((item) => item.id !== String(id ?? ''));
    if (next.length === list.length) return false;
    this.hosts.set(key, next);
    try {
      this._save();
    } catch (err) {
      this.hosts.set(key, list);
      throw err;
    }
    return true;
  }
}

/** Pembanding path Windows: tanpa beda huruf besar/kecil dan tanpa separator di ujung. */
export function pathKey(value) {
  return String(value ?? '')
    .trim()
    .replace(/\//g, '\\')
    .replace(/\\+$/, '')
    .toLowerCase();
}

/** True bila dua root sama atau salah satunya berada di dalam yang lain. */
export function rootsOverlap(a, b) {
  const left = pathKey(a);
  const right = pathKey(b);
  if (!left || !right) return false;
  return left === right || left.startsWith(`${right}\\`) || right.startsWith(`${left}\\`);
}

export function storageLocationPaths(rootPath) {
  const root = String(rootPath ?? '').trim().replace(/[\\/]+$/, '');
  if (!root) {
    return { rootPath: '', virtualMachinePath: '', virtualHardDiskPath: '', imagePath: '' };
  }
  return {
    rootPath: root,
    virtualMachinePath: `${root}\\VMs`,
    virtualHardDiskPath: `${root}\\Virtual Hard Disks`,
    imagePath: `${root}\\Images`,
  };
}
