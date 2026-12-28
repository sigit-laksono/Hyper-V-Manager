// Perhitungan ringkasan host untuk kartu statistik dan grafik tren.
// Dipisah dari komponen JSX agar bisa diuji tanpa build frontend.

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clampPct(value) {
  return Math.max(0, Math.min(100, Math.round(finite(value, 0))));
}

/**
 * Persentase memori host terpakai dari satu sampel metrik.
 * Sampel menyimpan `memoryUsed` dan `memoryTotal` dalam byte.
 */
export function hostMemoryUsedPct(point) {
  const total = finite(point?.memoryTotal, 0);
  if (total <= 0) return 0;
  return clampPct((finite(point?.memoryUsed, 0) / total) * 100);
}

/**
 * Judul volume storage: hindari "C: C:" saat label sama dengan huruf drive.
 */
export function storageVolumeTitle(volume) {
  const drive = String(volume?.name || '').trim();
  const label = String(volume?.label || '').trim();
  if (!label) return drive || 'Volume';
  if (!drive || drive.toLowerCase() === label.toLowerCase()) return label;
  return `${drive} ${label}`;
}

/**
 * Persentase pemakaian volume; `used` diturunkan dari total-free bila tidak ada.
 */
export function storageUsedPct(volume) {
  const total = Math.max(0, finite(volume?.total, 0));
  if (total <= 0) return 0;
  const free = Math.min(total, Math.max(0, finite(volume?.free, 0)));
  const usedRaw = Number(volume?.used);
  const used = Number.isFinite(usedRaw) ? Math.min(total, Math.max(0, usedRaw)) : total - free;
  return clampPct((used / total) * 100);
}

/**
 * Sisa ruang bebas volume dalam byte; `used` diutamakan bila tersedia.
 */
export function storageFreeBytes(volume) {
  const total = Math.max(0, finite(volume?.total, 0));
  if (total <= 0) return 0;
  const usedRaw = Number(volume?.used);
  const used = Number.isFinite(usedRaw)
    ? Math.min(total, Math.max(0, usedRaw))
    : total - Math.min(total, Math.max(0, finite(volume?.free, 0)));
  return Math.max(0, total - used);
}