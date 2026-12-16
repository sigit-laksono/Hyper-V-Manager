import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.resolve(__dirname, '..');
export const PUBLIC_DIR = path.join(ROOT, 'public');
export const DATA_DIR = path.join(ROOT, 'data');
export const SCRIPTS_DIR = path.join(ROOT, 'scripts');
export const CONFIG_FILE = path.join(ROOT, 'config.json');
export const USERS_FILE = path.join(DATA_DIR, 'users.json');
export const AUDIT_FILE = path.join(DATA_DIR, 'audit.log');
export const VERSION = '1.0.0';

export const DEFAULT_CONFIG = {
  host: '0.0.0.0',
  port: 8787,
  pollIntervalMs: 3000,
  sessionTtlHours: 12,
  cookieSecure: false,
  trustProxy: false,
};

export function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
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
export function loadConfig(overrides = {}) {
  ensureDataDir();
  let fileConfig = {};
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      fileConfig = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      if (!fileConfig || typeof fileConfig !== 'object' || Array.isArray(fileConfig)) {
        throw new Error('isi file harus berupa objek JSON');
      }
    } catch (err) {
      throw new Error(`Gagal membaca config.json: ${err.message}`);
    }
  } else {
    try {
      fs.writeFileSync(CONFIG_FILE, JSON.stringify(DEFAULT_CONFIG, null, 2) + '\n', 'utf8');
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
  return merged;
}
