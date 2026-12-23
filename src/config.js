import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_JSON = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export const ROOT = path.resolve(__dirname, '..');
export const PUBLIC_DIR = path.join(ROOT, 'dist');
export const DATA_DIR = process.env.HV_DATA_DIR
  ? path.resolve(process.env.HV_DATA_DIR)
  : path.join(ROOT, 'data');
export const SCRIPTS_DIR = path.join(ROOT, 'scripts');
export const CONFIG_FILE = process.env.HV_CONFIG_FILE
  ? path.resolve(process.env.HV_CONFIG_FILE)
  : path.join(ROOT, 'config.json');
export const USERS_FILE = path.join(DATA_DIR, 'users.json');
export const AUDIT_FILE = path.join(DATA_DIR, 'audit.log');
export const VERSION = String(PACKAGE_JSON.version ?? '');

export const DEFAULT_CONFIG = {
  host: '0.0.0.0',
  port: 8787,
  pollIntervalMs: 3000,
  metricsIntervalMs: 15000,
  sessionTtlHours: 12,
  cookieSecure: false,
  trustProxy: false,
  trustedProxies: [],
  auditMaxBytes: 5 * 1024 * 1024,
  auditMaxFiles: 3,
};

export const DEFAULT_HOST = Object.freeze({
  id: 'local',
  name: 'Local Hyper-V',
  type: 'local',
});

const HOST_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
const HOST_TYPES = Object.freeze(['local', 'winrm']);

function normalizeHostConfig(raw, index) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`hosts[${index}] must be an object.`);
  }
  const id = String(raw.id ?? '').trim();
  if (!HOST_ID_RE.test(id)) {
    throw new Error(
      `hosts[${index}].id '${id || '(empty)'}' is invalid (1-32 letters, digits, _ or -, starting with a letter or digit).`,
    );
  }
  const type = String(raw.type ?? 'local').trim().toLowerCase();
  if (!HOST_TYPES.includes(type)) {
    throw new Error(`hosts[${index}].type '${type}' is unknown (use local or winrm).`);
  }
  const name = String(raw.name ?? '').trim() || (type === 'local' ? DEFAULT_HOST.name : id);
  const host = { id, name, type };
  if (type === 'winrm') {
    const computerName = String(raw.computerName ?? '').trim();
    if (!computerName) throw new Error(`hosts[${index}].computerName is required for winrm hosts.`);
    host.computerName = computerName;
    host.useSsl = Boolean(raw.useSsl);
    if (raw.port !== undefined && raw.port !== null && raw.port !== '') {
      const port = clampInt(raw.port, 1, 65535, 5985);
      host.port = port;
    }
    if (raw.username !== undefined && raw.username !== null && String(raw.username).trim()) {
      host.username = String(raw.username).trim();
    }
    if (raw.password !== undefined && raw.password !== null && raw.password !== '') {
      host.password = String(raw.password);
    }
    if (raw.passwordEnv !== undefined && raw.passwordEnv !== null && String(raw.passwordEnv).trim()) {
      host.passwordEnv = String(raw.passwordEnv).trim();
    }
    if (raw.authentication !== undefined && raw.authentication !== null && String(raw.authentication).trim()) {
      host.authentication = String(raw.authentication).trim();
    }
  }
  if (raw.pollIntervalMs !== undefined && raw.pollIntervalMs !== null && raw.pollIntervalMs !== '') {
    host.pollIntervalMs = clampInt(raw.pollIntervalMs, 1000, 60000, undefined);
  }
  return host;
}

export function normalizeHostConfigs(rawHosts) {
  if (!Array.isArray(rawHosts) || rawHosts.length === 0) {
    return [{ ...DEFAULT_HOST }];
  }
  const hosts = rawHosts.map((raw, index) => normalizeHostConfig(raw, index));
  const seen = new Set();
  for (const host of hosts) {
    const key = host.id.toLowerCase();
    if (seen.has(key)) throw new Error(`Duplicate host id '${host.id}' in config.json.`);
    seen.add(key);
  }
  return hosts;
}

function normalizeTrustedProxies(value) {
  const list = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : [];
  return list.map((item) => String(item).trim()).filter(Boolean);
}

export function ensureDataDir(dataDir = DATA_DIR) {
  fs.mkdirSync(dataDir, { recursive: true });
}

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * Loads config.json (creating it with defaults on first run) and merges it
 * with defaults + CLI overrides.
 */
export function loadConfig(overrides = {}, options = {}) {
  const configFile = options.configFile ?? CONFIG_FILE;
  const dataDir = options.dataDir ?? DATA_DIR;
  ensureDataDir(dataDir);
  let fileConfig = {};
  if (fs.existsSync(configFile)) {
    try {
      fileConfig = JSON.parse(fs.readFileSync(configFile, 'utf8'));
      if (!fileConfig || typeof fileConfig !== 'object' || Array.isArray(fileConfig)) {
        throw new Error('file content must be a JSON object');
      }
    } catch (err) {
      throw new Error(`Couldn't read config.json: ${err.message}`, { cause: err });
    }
  } else {
    try {
      fs.writeFileSync(configFile, JSON.stringify(DEFAULT_CONFIG, null, 2) + '\n', 'utf8');
    } catch {
      // Kapabilitas tulis bukan hal fatal di sini; server tetap bisa jalan dengan default.
    }
  }

  const merged = { ...DEFAULT_CONFIG, ...fileConfig, ...overrides };
  merged.host = typeof merged.host === 'string' && merged.host.trim() ? merged.host.trim() : DEFAULT_CONFIG.host;
  merged.port = clampInt(merged.port, 1, 65535, DEFAULT_CONFIG.port);
  merged.pollIntervalMs = clampInt(merged.pollIntervalMs, 1000, 60000, DEFAULT_CONFIG.pollIntervalMs);
  merged.metricsIntervalMs = clampInt(
    merged.metricsIntervalMs,
    5000,
    300000,
    DEFAULT_CONFIG.metricsIntervalMs,
  );
  merged.sessionTtlHours = clampInt(merged.sessionTtlHours, 1, 24 * 30, DEFAULT_CONFIG.sessionTtlHours);
  merged.cookieSecure = Boolean(merged.cookieSecure);
  merged.trustProxy = Boolean(merged.trustProxy);
  merged.trustedProxies = normalizeTrustedProxies(merged.trustedProxies);
  merged.auditMaxBytes = clampInt(merged.auditMaxBytes, 64 * 1024, 100 * 1024 * 1024, DEFAULT_CONFIG.auditMaxBytes);
  merged.auditMaxFiles = clampInt(merged.auditMaxFiles, 1, 20, DEFAULT_CONFIG.auditMaxFiles);
  try {
    merged.hosts = normalizeHostConfigs(merged.hosts);
  } catch (err) {
    throw new Error(`Couldn't read config.json: ${err.message}`, { cause: err });
  }
  const requestedDefault = String(merged.defaultHostId ?? '').trim();
  const matchedDefault = merged.hosts.find((h) => h.id === requestedDefault);
  merged.defaultHostId = matchedDefault ? matchedDefault.id : merged.hosts[0].id;
  return merged;
}
