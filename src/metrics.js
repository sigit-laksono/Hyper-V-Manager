// Riwayat metrik in-memory (ring buffer) untuk host dan per VM.
// Sampel diambil dari snapshot poll yang sudah ada, jadi tidak ada query
// tambahan ke Hyper-V. Ukuran memori dibatasi jumlah sampel dan jumlah VM.

export const METRICS_INTERVAL_MS = 15000;
export const METRICS_MAX_SAMPLES = 240; // 240 x 15 dtk = 1 jam
export const METRICS_MAX_RANGE_MS = 60 * 60 * 1000;
export const METRICS_MAX_VMS = 150;

function toFinite(value, fallback = null) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function trimPoints(points, maxSamples) {
  if (points.length > maxSamples) points.splice(0, points.length - maxSamples);
}

// Sampel selalu tersimpan urut waktu; poll normal selalu naik, tetapi sampel
// dari pengujian bisa masuk tidak berurutan.
function insertPoint(points, point, maxSamples) {
  const last = points[points.length - 1];
  if (!last || point.ts >= last.ts) points.push(point);
  else {
    let index = points.length - 1;
    while (index > 0 && points[index - 1].ts > point.ts) index -= 1;
    points.splice(index, 0, point);
  }
  trimPoints(points, maxSamples);
}

const RANGE_UNITS = { s: 1000, m: 60000, h: 3600000 };

/**
 * Membaca parameter `range` (mis. `15m`, `1h`, `900` = detik).
 * Mengembalikan `{ ok: false, reason }` bila format tidak valid; rentang yang
 * melebihi maksimum dipotong ke `maxMs` alih-alih ditolak.
 */
export function parseRangeParam(value, { maxMs = METRICS_MAX_RANGE_MS, defaultMs = 15 * 60000 } = {}) {
  if (value == null || String(value).trim() === '') return { ok: true, ms: defaultMs, clamped: false };
  const raw = String(value).trim().toLowerCase();
  const match = raw.match(/^(\d{1,6})([smh])?$/);
  if (!match) return { ok: false, reason: 'Rentang metrik harus berupa angka dengan akhiran s, m, atau h (mis. 15m atau 1h).' };
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, reason: 'Rentang metrik harus lebih besar dari nol.' };
  }
  const unitMs = match[2] ? RANGE_UNITS[match[2]] : 1000;
  const requested = amount * unitMs;
  return {
    ok: true,
    ms: Math.min(requested, maxMs),
    clamped: requested > maxMs,
  };
}

/**
 * Ring buffer metrik host + per VM.
 * Sampel disimpan hanya jika jarak dari sampel terakhir sudah mencapai
 * `intervalMs` (kecuali `force`), sehingga poll 3 dtk tidak membanjiri buffer.
 */
export class MetricsStore {
  constructor({
    intervalMs = METRICS_INTERVAL_MS,
    maxSamples = METRICS_MAX_SAMPLES,
    maxRangeMs = METRICS_MAX_RANGE_MS,
    maxVms = METRICS_MAX_VMS,
  } = {}) {
    this.intervalMs = clamp(Math.floor(toFinite(intervalMs, METRICS_INTERVAL_MS)), 1000, 600000);
    this.maxSamples = clamp(Math.floor(toFinite(maxSamples, METRICS_MAX_SAMPLES)), 2, 5000);
    this.maxRangeMs = clamp(
      Math.floor(toFinite(maxRangeMs, METRICS_MAX_RANGE_MS)),
      this.intervalMs,
      24 * 60 * 60 * 1000,
    );
    this.maxVms = clamp(Math.floor(toFinite(maxVms, METRICS_MAX_VMS)), 1, 1000);
    this.lastSampleAt = 0;
    this.hostPoints = [];
    this.vmPoints = new Map(); // key: nama huruf kecil -> { name, points }
  }

  get size() {
    return { host: this.hostPoints.length, vms: this.vmPoints.size };
  }

  _range(rangeMs) {
    return clamp(
      Math.floor(toFinite(rangeMs, this.maxRangeMs)),
      this.intervalMs,
      this.maxRangeMs,
    );
  }

  _hostSample(host) {
    const memoryTotal = Math.max(0, Math.floor(toFinite(host?.memoryTotal, 0)));
    const memoryFree = clamp(Math.floor(toFinite(host?.memoryFree, 0)), 0, memoryTotal);
    const cpuRaw = toFinite(host?.cpuLoad, null);
    return {
      cpuLoad: cpuRaw == null ? null : clamp(Math.round(cpuRaw), 0, 100),
      memoryUsed: memoryTotal - memoryFree,
      memoryTotal,
    };
  }

  /**
   * Mencatat satu sampel host + VM.
   * @returns {boolean} true bila sampel benar-benar disimpan.
   */
  record(host, vms, at = Date.now(), { force = false } = {}) {
    const ts = toFinite(at, null);
    if (ts == null) return false;
    // Throttle hanya untuk waktu maju; jam yang mundur tidak boleh memblokir
    // pencatatan selamanya.
    if (
      !force &&
      this.lastSampleAt &&
      ts > this.lastSampleAt &&
      ts - this.lastSampleAt < this.intervalMs
    ) {
      return false;
    }

    insertPoint(this.hostPoints, { ts, ...this._hostSample(host) }, this.maxSamples);

    const list = (Array.isArray(vms) ? vms : [])
      .map((vm) => ({ name: String(vm?.name ?? '').trim(), vm }))
      .filter((item) => item.name)
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, this.maxVms);
    const seen = new Set();
    for (const { name, vm } of list) {
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      let entry = this.vmPoints.get(key);
      if (!entry) {
        entry = { name, points: [] };
        this.vmPoints.set(key, entry);
      }
      entry.name = name;
      insertPoint(
        entry.points,
        {
          ts,
          cpuUsage: clamp(Math.round(toFinite(vm?.cpuUsage, 0)), 0, 100),
        },
        this.maxSamples,
      );
    }
    // VM yang sudah tidak ada di snapshot dibersihkan agar buffer tidak tumbuh.
    for (const key of [...this.vmPoints.keys()]) {
      if (!seen.has(key)) this.vmPoints.delete(key);
    }

    this.lastSampleAt = Math.max(this.lastSampleAt, ts);
    return true;
  }

  queryHost(rangeMs, now = Date.now()) {
    const span = this._range(rangeMs);
    const from = now - span;
    return {
      rangeMs: span,
      intervalMs: this.intervalMs,
      points: this.hostPoints.filter((point) => point.ts >= from).map((point) => ({ ...point })),
    };
  }

  queryVm(vmName, rangeMs, now = Date.now()) {
    const span = this._range(rangeMs);
    const from = now - span;
    const key = String(vmName ?? '').trim().toLowerCase();
    const entry = key ? this.vmPoints.get(key) : null;
    return {
      rangeMs: span,
      intervalMs: this.intervalMs,
      found: Boolean(entry),
      name: entry?.name || null,
      points: entry ? entry.points.filter((point) => point.ts >= from).map((point) => ({ ...point })) : [],
    };
  }

  clear() {
    this.lastSampleAt = 0;
    this.hostPoints = [];
    this.vmPoints.clear();
  }
}