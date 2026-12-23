// Perhitungan geometri grafik tren, dipisah dari komponen JSX agar bisa diuji
// dengan node:test tanpa build frontend.

export const CHART_VIEW_W = 100;
export const CHART_VIEW_H = 28;
export const CHART_VIEW_PAD = 1.5;

function finite(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function chartPath(points, valueKey, maxValue) {
  if (!Array.isArray(points) || points.length < 2) return '';
  const max = Math.max(1, finite(maxValue, 100));
  const stepX = (CHART_VIEW_W - CHART_VIEW_PAD * 2) / (points.length - 1);
  let d = '';
  let started = false;
  points.forEach((point, index) => {
    const raw = valueKey ? point?.[valueKey] : point;
    if (raw == null) return;
    const ratio = Math.min(1, Math.max(0, finite(raw, 0) / max));
    const x = CHART_VIEW_PAD + stepX * index;
    const y = CHART_VIEW_H - CHART_VIEW_PAD - ratio * (CHART_VIEW_H - CHART_VIEW_PAD * 2);
    d += `${started ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)} `;
    started = true;
  });
  return d.trim();
}

export function chartSummary(points, valueKey) {
  let min = null;
  let max = null;
  let last = null;
  for (const point of points || []) {
    const value = valueKey ? point?.[valueKey] : point;
    if (value == null) continue;
    const n = Number(value);
    if (!Number.isFinite(n)) continue;
    if (min == null || n < min) min = n;
    if (max == null || n > max) max = n;
    last = n;
  }
  return { min, max, last };
}

export function chartRangeLabel(points, valueKey, formatValue = (n) => String(n), unit = '') {
  const { min, max, last } = chartSummary(points, valueKey);
  if (min == null) return 'Belum ada sampel.';
  return `Rentang ${formatValue(min)}${unit} hingga ${formatValue(max)}${unit}; terakhir ${formatValue(last)}${unit}.`;
}
