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
  sessionTtlHours: 12,
  cookieSecure: false,
  trustProxy: false,
  trustedProxies: [],
  auditMaxBytes: 5 * 1024 * 1024,
  auditMaxFiles: 3,
};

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
        throw new Error('isi file harus berupa objek JSON');
      }
    } catch (err) {
      throw new Error(`Gagal membaca config.json: ${err.message}`, { cause: err });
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
  merged.sessionTtlHours = clampInt(merged.sessionTtlHours, 1, 24 * 30, DEFAULT_CONFIG.sessionTtlHours);
  merged.cookieSecure = Boolean(merged.cookieSecure);
  merged.trustProxy = Boolean(merged.trustProxy);
  merged.trustedProxies = normalizeTrustedProxies(merged.trustedProxies);
  merged.auditMaxBytes = clampInt(merged.auditMaxBytes, 64 * 1024, 100 * 1024 * 1024, DEFAULT_CONFIG.auditMaxBytes);
  merged.auditMaxFiles = clampInt(merged.auditMaxFiles, 1, 20, DEFAULT_CONFIG.auditMaxFiles);
  return merged;
}
