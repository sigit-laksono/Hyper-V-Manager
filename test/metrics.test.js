import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MetricsStore,
  parseRangeParam,
  METRICS_MAX_RANGE_MS,
} from '../src/metrics.js';

const GB = 1024 ** 3;

function makeHost(overrides = {}) {
  return { cpuLoad: 40, memoryTotal: 32 * GB, memoryFree: 8 * GB, ...overrides };
}

function makeVm(name, overrides = {}) {
  return { name, cpuUsage: 20, memoryAssigned: 2 * GB, state: 'Running', ...overrides };
}

test('MetricsStore menyimpan sampel sesuai interval dan membatasi ukuran', () => {
  const store = new MetricsStore({ intervalMs: 15000, maxSamples: 4 });
  const t0 = 1_000_000;
  assert.equal(store.record(makeHost(), [makeVm('A')], t0), true);
  assert.equal(store.record(makeHost(), [makeVm('A')], t0 + 5000), false, 'di bawah interval diabaikan');
  assert.equal(store.record(makeHost(), [makeVm('A')], t0 + 15000), true);
  for (let i = 2; i < 8; i++) store.record(makeHost(), [makeVm('A')], t0 + i * 15000);
  assert.equal(store.hostPoints.length, 4, 'ring buffer dibatasi maxSamples');
  assert.equal(store.vmPoints.get('a').points.length, 4);
  assert.equal(store.size.vms, 1);
});

test('MetricsStore menjaga batas maksimal 1 jam sampel dengan interval default', () => {
  const store = new MetricsStore();
  assert.equal(store.maxSamples, 240);
  assert.equal(store.intervalMs, 15000);
  assert.equal(store.maxSamples * store.intervalMs, METRICS_MAX_RANGE_MS);
});

test('MetricsStore membersihkan VM yang sudah hilang dari snapshot', () => {
  const store = new MetricsStore({ intervalMs: 1000 });
  store.record(makeHost(), [makeVm('A'), makeVm('B')], 1000);
  assert.equal(store.size.vms, 2);
  store.record(makeHost(), [makeVm('A')], 2000);
  assert.equal(store.size.vms, 1);
  assert.equal(store.vmPoints.has('b'), false);
  assert.equal(store.vmPoints.has('a'), true);
  assert.equal(store.queryVm('B', 60000, 2000).found, false);
});

test('MetricsStore query rentang memfilter titik berdasarkan waktu', () => {
  const store = new MetricsStore({ intervalMs: 1000, maxSamples: 500 });
  const now = 500_000;
  for (let i = 0; i < 10; i++) store.record(makeHost(), [makeVm('Vm-1')], now - i * 1000);
  const all = store.queryHost(60000, now);
  assert.equal(all.points.length, 10);
  assert.equal(all.intervalMs, 1000);
  const short = store.queryHost(3000, now);
  assert.ok(short.points.length <= 4, 'hanya titik dalam 3 dtk terakhir');
  assert.ok(short.points.every((p) => p.ts >= now - 3000));
  const vm = store.queryVm('vm-1', 60000, now);
  assert.equal(vm.found, true);
  assert.equal(vm.name, 'Vm-1');
  assert.equal(vm.points.length, 10);
});

test('MetricsStore membatasi jumlah VM yang dicatat', () => {
  const store = new MetricsStore({ intervalMs: 1000, maxVms: 2 });
  const vms = Array.from({ length: 5 }, (_, i) => makeVm(`Vm-${i}`));
  store.record(makeHost(), vms, 1000);
  assert.equal(store.size.vms, 2);
});

test('record menormalkan nilai host dan VM yang tidak valid', () => {
  const store = new MetricsStore({ intervalMs: 1000 });
  store.record(
    { cpuLoad: '75.6', memoryTotal: 10 * GB, memoryFree: 12 * GB },
    [{ name: 'Vm-1', cpuUsage: '55.4', memoryAssigned: -5 }],
    1000,
  );
  const host = store.hostPoints[0];
  assert.equal(host.cpuLoad, 76);
  assert.equal(host.memoryUsed, 0, 'free dijepit ke total');
  const vm = store.vmPoints.get('vm-1').points[0];
  assert.equal(vm.cpuUsage, 55);
  assert.deepEqual(Object.keys(vm).sort(), ['cpuUsage', 'ts']);
});

test('parseRangeParam menerima format s/m/h dan membatasi maksimal', () => {
  assert.deepEqual(parseRangeParam('15m'), { ok: true, ms: 900000, clamped: false });
  assert.deepEqual(parseRangeParam('1h'), { ok: true, ms: 3600000, clamped: false });
  assert.deepEqual(parseRangeParam('90s'), { ok: true, ms: 90000, clamped: false });
  assert.equal(parseRangeParam('').ms, 15 * 60000);
  assert.equal(parseRangeParam(null).ms, 15 * 60000);
  const big = parseRangeParam('10h');
  assert.equal(big.ok, true);
  assert.equal(big.clamped, true);
  assert.equal(big.ms, METRICS_MAX_RANGE_MS);
  for (const bad of ['abc', '0m', '-5m', '15x', '1.5h']) {
    assert.equal(parseRangeParam(bad).ok, false, `harus menolak ${bad}`);
  }
});
