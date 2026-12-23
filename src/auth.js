import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const ROLES = ['admin', 'viewer'];
const USERNAME_RE = /^[a-zA-Z0-9._-]{2,32}$/;

export function validateUsername(username) {
  return USERNAME_RE.test(String(username || ''));
}

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 200;

export class UserStoreError extends Error {
  constructor(message, status = 400, code = 'INVALID_INPUT') {
    super(message);
    this.name = 'UserStoreError';
    this.status = status;
    this.code = code;
  }
}

export function validatePassword(password, username = '') {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) {
    throw new Error(`Password minimal ${PASSWORD_MIN_LENGTH} karakter.`);
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    throw new Error(`Password maksimal ${PASSWORD_MAX_LENGTH} karakter.`);
  }
  if (username && password.toLowerCase() === String(username).toLowerCase()) {
    throw new Error('Password tidak boleh sama dengan username.');
  }
}

/**
 * Stamp kredensial yang dipakai untuk memvalidasi sesi aktif.
 * Berubah otomatis saat passwordHash berganti, dan tetap kompatibel dengan
 * users.json lama yang belum punya field passwordChangedAt (fallback createdAt).
 */
export function credentialVersion(user) {
  if (!user || typeof user !== 'object') return null;
  const hash = typeof user.passwordHash === 'string' ? user.passwordHash : '';
  const changedAt = user.passwordChangedAt || user.createdAt || '';
  if (!hash && !changedAt) return null;
  const digest = crypto.createHash('sha256').update(hash).digest('hex').slice(0, 16);
  return `${changedAt}:${digest}`;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  try {
    const parts = String(stored || '').split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    if (salt.length === 0 || expected.length === 0) return false;
    const actual = crypto.scryptSync(String(password ?? ''), salt, expected.length);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function generatePassword(length = 14) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(length * 2);
  let out = '';
  for (let i = 0; out.length < length && i < bytes.length; i++) {
    const idx = bytes[i] % alphabet.length;
    out += alphabet[idx];
  }
  // Pastikan ada campuran karakter agar tidak lemah.
  if (!/[A-Z]/.test(out) || !/[a-z]/.test(out) || !/[0-9]/.test(out)) {
    return generatePassword(length);
  }
  return out;
}

export class UserStore {
  constructor(file) {
    this.file = file;
    this.users = [];
    this.mtimeMs = -1;
    this.load();
  }

  /**
   * Memuat ulang users.json bila file diubah proses lain (mis. cli.js)
   * sehingga pengguna/peran baru langsung berlaku tanpa restart server.
   */
  load() {
    let stat;
    try {
      stat = fs.statSync(this.file);
    } catch {
      this.users = [];
      this.mtimeMs = -1;
      return;
    }
    if (stat.mtimeMs === this.mtimeMs) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const list = Array.isArray(raw) ? raw : Array.isArray(raw?.users) ? raw.users : [];
      this.users = list
        .filter((u) => u && typeof u.username === 'string' && typeof u.passwordHash === 'string')
        .map((u) => ({
          username: u.username,
          role: ROLES.includes(u.role) ? u.role : 'viewer',
          passwordHash: u.passwordHash,
          createdAt: u.createdAt || new Date().toISOString(),
          passwordChangedAt: u.passwordChangedAt || u.createdAt || null,
        }));
      this.mtimeMs = stat.mtimeMs;
    } catch (err) {
      throw new Error(`Gagal membaca data pengguna (${this.file}): ${err.message}`, { cause: err });
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    const payload = { users: this.users };
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, this.file);
    try {
      this.mtimeMs = fs.statSync(this.file).mtimeMs;
    } catch {
      this.mtimeMs = -1;
    }
  }

  list() {
    this.load();
    return this.users.map((u) => ({ username: u.username, role: u.role, createdAt: u.createdAt }));
  }

  find(username) {
    this.load();
    const key = String(username || '').toLowerCase();
    return this.users.find((u) => u.username.toLowerCase() === key) || null;
  }

  add(username, role, password) {
    const name = String(username || '').trim();
    if (!validateUsername(name)) {
      throw new UserStoreError(
        'Username harus 2-32 karakter dan hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung.',
        400,
        'INVALID_INPUT',
      );
    }
    if (!ROLES.includes(role)) {
      throw new UserStoreError(`Peran harus salah satu dari: ${ROLES.join(', ')}.`, 400, 'INVALID_INPUT');
    }
    if (this.find(name)) {
      throw new UserStoreError(`Pengguna '${name}' sudah ada.`, 409, 'CONFLICT');
    }
    try {
      validatePassword(password, name);
    } catch (err) {
      throw new UserStoreError(err.message, 400, 'INVALID_INPUT');
    }
    const now = new Date().toISOString();
    const user = {
      username: name,
      role,
      passwordHash: hashPassword(password),
      createdAt: now,
      passwordChangedAt: now,
    };
    this.users.push(user);
    this.save();
    return { username: user.username, role: user.role, createdAt: user.createdAt };
  }

  setPassword(username, password) {
    const user = this.find(username);
    if (!user) {
      throw new UserStoreError(`Pengguna '${username}' tidak ditemukan.`, 404, 'NOT_FOUND');
    }
    try {
      validatePassword(password, user.username);
    } catch (err) {
      throw new UserStoreError(err.message, 400, 'INVALID_INPUT');
    }
    user.passwordHash = hashPassword(password);
    user.passwordChangedAt = new Date().toISOString();
    this.save();
  }

  setRole(username, role) {
    const user = this.find(username);
    if (!user) {
      throw new UserStoreError(`Pengguna '${username}' tidak ditemukan.`, 404, 'NOT_FOUND');
    }
    if (!ROLES.includes(role)) {
      throw new UserStoreError(`Peran harus salah satu dari: ${ROLES.join(', ')}.`, 400, 'INVALID_INPUT');
    }
    if (user.role === 'admin' && role !== 'admin' && this.countAdmins() <= 1) {
      throw new UserStoreError('Tidak dapat menurunkan peran admin terakhir.', 409, 'CONFLICT');
    }
    user.role = role;
    this.save();
  }

  remove(username) {
    const user = this.find(username);
    if (!user) {
      throw new UserStoreError(`Pengguna '${username}' tidak ditemukan.`, 404, 'NOT_FOUND');
    }
    if (user.role === 'admin' && this.countAdmins() <= 1) {
      throw new UserStoreError('Tidak dapat menghapus admin terakhir.', 409, 'CONFLICT');
    }
    this.users = this.users.filter((u) => u !== user);
    this.save();
    return true;
  }

  countAdmins() {
    return this.users.filter((u) => u.role === 'admin').length;
  }
}

export class SessionStore {
  constructor(ttlMs) {
    this.ttlMs = ttlMs;
    this.sessions = new Map();
  }

  create(user) {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const session = {
      token,
      username: user.username,
      role: user.role,
      authStamp: credentialVersion(user),
      createdAt: now,
      expiresAt: now + this.ttlMs,
    };
    this.sessions.set(token, session);
    return session;
  }

  get(token) {
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      this.sessions.delete(token);
      return null;
    }
    return session;
  }

  destroy(token) {
    return this.sessions.delete(token);
  }

  updateAuth(token, user) {
    const session = this.get(token);
    if (!session) return null;
    session.authStamp = credentialVersion(user);
    session.role = user.role;
    return session;
  }

  destroyForUser(username, exceptToken = null) {
    const key = String(username || '').toLowerCase();
    let count = 0;
    for (const [token, session] of this.sessions) {
      if (exceptToken && token === exceptToken) continue;
      if (session.username.toLowerCase() === key) {
        this.sessions.delete(token);
        count++;
      }
    }
    return count;
  }

  cleanup() {
    const now = Date.now();
    for (const [token, session] of this.sessions) {
      if (session.expiresAt <= now) this.sessions.delete(token);
    }
  }

  size() {
    return this.sessions.size;
  }
}
