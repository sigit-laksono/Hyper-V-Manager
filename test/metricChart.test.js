import test from 'node:test';
import assert from 'node:assert/strict';
import { chartPath, chartRangeLabel, chartSummary } from '../web/src/metricChart.js';

const VH = 28;
const PAD = 1.5;
const GRAPH_H = VH - PAD * 2;

function yAt(path, index) {
  const matches = [...path.matchAll(/[ML]([\d.]+) ([\d.]+)/g)];
  return Number(matches[index][2]);
}

test('chartPath mengembalikan path kosong bila titik kurang dari dua', () => {
  assert.equal(chartPath([], 'value', 100), '');
  assert.equal(chartPath([{ ts: 1, value: 5 }], 'value', 100), '');
  assert.equal(chartPath(null, 'value', 100), '');
});

test('chartPath memetakan nilai 0/50/100 ke bawah/tengah/atas', () => {
  const points = [
    { ts: 1, cpuLoad: 0 },
    { ts: 2, cpuLoad: 50 },
    { ts: 3, cpuLoad: 100 },
  ];
  const path = chartPath(points, 'cpuLoad', 100);
  const bottom = VH - PAD;
  assert.equal(yAt(path, 0), bottom);
  assert.equal(yAt(path, 1), bottom - GRAPH_H / 2);
  assert.equal(yAt(path, 2), PAD);
  assert.ok(path.startsWith('M'));
});

test('chartPath menjepit nilai di luar 0..max dan melewati nilai null', () => {
  const points = [
    { ts: 1, v: -20 },
    { ts: 2, v: null },
    { ts: 3, v: 250 },
  ];
  const path = chartPath(points, 'v', 100);
  const segments = [...path.matchAll(/[ML]/g)].length;
  assert.equal(segments, 2, 'titik null dilewati');
  assert.ok(path.includes('1.50'));

  const flat = chartPath([{ v: 500 }, { v: 900 }], 'v', 100);
  const ys = [...flat.matchAll(/[ML][\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
  assert.deepEqual(ys, [PAD, PAD], 'nilai di atas max dijepit ke atas');
});

test('chartSummary menghitung min, max, dan nilai terakhir', () => {
  const summary = chartSummary([{ v: 5 }, { v: 40 }, { v: 12 }, { v: null }], 'v');
  assert.deepEqual(summary, { min: 5, max: 40, last: 12 });
  assert.deepEqual(chartSummary([], 'v'), { min: null, max: null, last: null });
});

test('chartRangeLabel membentuk label aksesibel berbahasa Indonesia', () => {
  const label = chartRangeLabel([{ v: 10 }, { v: 90 }, { v: 30 }], 'v', (n) => String(n), '%');
  assert.equal(label, 'Rentang 10% hingga 90%; terakhir 30%.');
  assert.equal(chartRangeLabel([], 'v'), 'Belum ada sampel.');
});