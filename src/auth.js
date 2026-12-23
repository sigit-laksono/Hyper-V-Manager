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
    throw new Error(`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    throw new Error(`Password must be at most ${PASSWORD_MAX_LENGTH} characters.`);
  }
  if (username && password.toLowerCase() === String(username).toLowerCase()) {
    throw new Error("Password can't be the same as the username.");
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

const USER_LOCK_RETRY_MS = 25;
const USER_LOCK_TIMEOUT_MS = 10_000;
const USER_LOCK_STALE_MS = 30_000;

function sleepSync(ms) {
  if (!(ms > 0)) return;
  const waitArray = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(waitArray, 0, 0, ms);
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function findInUsers(users, username) {
  const key = String(username || '').toLowerCase();
  return users.find((u) => u.username.toLowerCase() === key) || null;
}

function countAdminsIn(users) {
  return users.filter((u) => u.role === 'admin').length;
}

export class UserStore {
  constructor(file, options = {}) {
    this.file = file;
    this.users = [];
    this.mtimeMs = -1;
    this.lockFile = `${file}.lock`;
    this.lockRetryMs = Number.isFinite(options.lockRetryMs)
      ? Math.max(1, options.lockRetryMs)
      : USER_LOCK_RETRY_MS;
    this.lockTimeoutMs = Number.isFinite(options.lockTimeoutMs)
      ? Math.max(0, options.lockTimeoutMs)
      : USER_LOCK_TIMEOUT_MS;
    this.lockStaleMs = Number.isFinite(options.lockStaleMs)
      ? Math.max(1000, options.lockStaleMs)
      : USER_LOCK_STALE_MS;
    this.load();
  }

  /**
   * Memuat ulang users.json bila file diubah proses lain (mis. cli.js)
   * sehingga pengguna/peran baru langsung berlaku tanpa restart server.
   */
  load(force = false) {
    let stat;
    try {
      stat = fs.statSync(this.file);
    } catch {
      this.users = [];
      this.mtimeMs = -1;
      return;
    }
    if (!force && stat.mtimeMs === this.mtimeMs) return;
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
      throw new Error(`Couldn't read user data (${this.file}): ${err.message}`, { cause: err });
    }
  }

  /**
   * Baca metadata lock untuk stale recovery. Konten disertakan dalam signature
   * agar lock baru yang kebetulan punya ukuran/mtime sama tidak ikut terhapus.
   */
  _readLockInfo() {
    try {
      const raw = fs.readFileSync(this.lockFile, 'utf8');
      const stat = fs.statSync(this.lockFile);
      let meta = null;
      try {
        meta = JSON.parse(raw);
      } catch {}
      return {
        raw,
        stat,
        meta,
        signature: `${stat.mtimeMs}:${stat.size}:${raw}`,
      };
    } catch {
      return null;
    }
  }

  _isAbandonedLock(info) {
    if (!info) return false;
    const pid = Number(info.meta?.pid);
    if (Number.isInteger(pid) && pid > 0) {
      // PID hidup tidak dianggap stale walaupun lambat: lebih baik timeout
      // daripada dua proses sama-sama menulis. PID mati berarti lock yatim.
      return !isProcessAlive(pid);
    }
    return Date.now() - info.stat.mtimeMs >= this.lockStaleMs;
  }

  /**
   * Rebut lock yatim secara berseri. Guard `.reap` mencegah dua proses sama-sama
   * menghapus lock, lalu signature diperiksa ulang sebelum lock disentuh.
   */
  _clearAbandonedLock() {
    const before = this._readLockInfo();
    if (!before || !this._isAbandonedLock(before)) return false;

    const reaperFile = `${this.lockFile}.reap`;
    let reaperFd = null;
    try {
      reaperFd = fs.openSync(reaperFile, 'wx');
      fs.writeFileSync(
        reaperFd,
        JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }),
        'utf8',
      );
    } catch {
      if (reaperFd != null) {
        try {
          fs.closeSync(reaperFd);
        } catch {}
      }
      // Reaper yang ikut mati tidak boleh memblokir recovery selamanya.
      try {
        const stat = fs.statSync(reaperFile);
        if (Date.now() - stat.mtimeMs >= this.lockStaleMs) fs.unlinkSync(reaperFile);
      } catch {}
      return false;
    }

    try {
      const current = this._readLockInfo();
      if (!current || current.signature !== before.signature || !this._isAbandonedLock(current)) {
        return false;
      }
      fs.unlinkSync(this.lockFile);
      return true;
    } catch {
      return false;
    } finally {
      try {
        fs.closeSync(reaperFd);
      } catch {}
      try {
        fs.unlinkSync(reaperFile);
      } catch {}
    }
  }

  _acquireLock() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const startedAt = Date.now();
    for (;;) {
      const token = `${process.pid}:${Date.now()}:${crypto.randomBytes(8).toString('hex')}`;
      let fd = null;
      let created = false;
      try {
        fd = fs.openSync(this.lockFile, 'wx');
        created = true;
        fs.writeFileSync(
          fd,
          JSON.stringify({ pid: process.pid, token, createdAt: new Date().toISOString() }),
          'utf8',
        );
        return token;
      } catch (err) {
        if (created) {
          try {
            fs.unlinkSync(this.lockFile);
          } catch {}
        }
        if (err?.code !== 'EEXIST') throw err;
      } finally {
        if (fd != null) {
          try {
            fs.closeSync(fd);
          } catch {}
        }
      }

      if (Date.now() - startedAt >= this.lockTimeoutMs) break;
      const cleared = this._clearAbandonedLock();
      if (!cleared) {
        const remaining = this.lockTimeoutMs - (Date.now() - startedAt);
        sleepSync(Math.min(this.lockRetryMs, Math.max(1, remaining)));
      }
    }
    throw new UserStoreError(
      'User data is in use by another process. Try again in a moment.',
      503,
      'STORE_BUSY',
    );
  }

  _releaseLock(token) {
    try {
      const info = this._readLockInfo();
      if (!info || info.meta?.token !== token) return;
      fs.unlinkSync(this.lockFile);
    } catch {
      // Best-effort: stale recovery akan menangani lock yang tertinggal.
    }
  }

  _writeUsers() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.${crypto.randomBytes(8).toString('hex')}.tmp`;
    const payload = { users: this.users };
    try {
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
      fs.renameSync(tmp, this.file);
    } finally {
      try {
        fs.unlinkSync(tmp);
      } catch {}
    }
    try {
      this.mtimeMs = fs.statSync(this.file).mtimeMs;
    } catch {
      this.mtimeMs = -1;
    }
  }

  /**
   * Semua mutasi dilakukan sebagai transaksi read-modify-write di bawah lock
   * lintas proses. File dibaca ulang agar update proses lain tidak tertimpa.
   */
  _mutate(mutator) {
    const token = this._acquireLock();
    try {
      this.load(true);
      const result = mutator(this.users);
      this._writeUsers();
      return result;
    } finally {
      this._releaseLock(token);
    }
  }

  /** Dipertahankan untuk kompatibilitas internal; tetap memakai lock. */
  save() {
    const token = this._acquireLock();
    try {
      this._writeUsers();
    } finally {
      this._releaseLock(token);
    }
  }

  list() {
    this.load();
    return this.users.map((u) => ({ username: u.username, role: u.role, createdAt: u.createdAt }));
  }

  find(username) {
    this.load();
    return findInUsers(this.users, username);
  }

  add(username, role, password) {
    const name = String(username || '').trim();
    if (!validateUsername(name)) {
      throw new UserStoreError(
        'Username must be 2-32 characters and contain only letters, digits, dots, underscores or hyphens.',
        400,
        'INVALID_INPUT',
      );
    }
    if (!ROLES.includes(role)) {
      throw new UserStoreError(`Role must be one of: ${ROLES.join(', ')}.`, 400, 'INVALID_INPUT');
    }
    try {
      validatePassword(password, name);
    } catch (err) {
      throw new UserStoreError(err.message, 400, 'INVALID_INPUT');
    }
    return this._mutate((users) => {
      if (findInUsers(users, name)) {
        throw new UserStoreError(`User '${name}' already exists.`, 409, 'CONFLICT');
      }
      const now = new Date().toISOString();
      const user = {
        username: name,
        role,
        passwordHash: hashPassword(password),
        createdAt: now,
        passwordChangedAt: now,
      };
      users.push(user);
      return { username: user.username, role: user.role, createdAt: user.createdAt };
    });
  }

  setPassword(username, password) {
    this._mutate((users) => {
      const user = findInUsers(users, username);
      if (!user) {
        throw new UserStoreError(`User '${username}' not found.`, 404, 'NOT_FOUND');
      }
      try {
        validatePassword(password, user.username);
      } catch (err) {
        throw new UserStoreError(err.message, 400, 'INVALID_INPUT');
      }
      user.passwordHash = hashPassword(password);
      user.passwordChangedAt = new Date().toISOString();
    });
  }

  setRole(username, role) {
    if (!ROLES.includes(role)) {
      throw new UserStoreError(`Role must be one of: ${ROLES.join(', ')}.`, 400, 'INVALID_INPUT');
    }
    this._mutate((users) => {
      const user = findInUsers(users, username);
      if (!user) {
        throw new UserStoreError(`User '${username}' not found.`, 404, 'NOT_FOUND');
      }
      if (user.role === 'admin' && role !== 'admin' && countAdminsIn(users) <= 1) {
        throw new UserStoreError("Can't change the role of the last administrator.", 409, 'CONFLICT');
      }
      user.role = role;
    });
  }

  remove(username) {
    return this._mutate((users) => {
      const user = findInUsers(users, username);
      if (!user) {
        throw new UserStoreError(`User '${username}' not found.`, 404, 'NOT_FOUND');
      }
      if (user.role === 'admin' && countAdminsIn(users) <= 1) {
        throw new UserStoreError("Can't delete the last administrator.", 409, 'CONFLICT');
      }
      const index = users.indexOf(user);
      if (index >= 0) users.splice(index, 1);
      return true;
    });
  }

  countAdmins() {
    this.load();
    return countAdminsIn(this.users);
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
