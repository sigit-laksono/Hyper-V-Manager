import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hostMemoryUsedPct,
  storageFreeBytes,
  storageUsedPct,
  storageVolumeTitle,
} from '../web/src/hostMetrics.js';

test('hostMemoryUsedPct menghitung memori TERPAKAI, bukan tersedia', () => {
  // 127,8 GB total, 79 GB terpakai -> 62%, bukan 38% (sisa).
  const total = 137195094016;
  const used = 84889960448;
  assert.equal(hostMemoryUsedPct({ memoryTotal: total, memoryUsed: used }), 62);
  assert.equal(hostMemoryUsedPct({ memoryTotal: total, memoryUsed: 0 }), 0);
  assert.equal(hostMemoryUsedPct({ memoryTotal: total, memoryUsed: total }), 100);
});

test('hostMemoryUsedPct aman untuk total nol atau data kosong', () => {
  assert.equal(hostMemoryUsedPct({ memoryTotal: 0, memoryUsed: 100 }), 0);
  assert.equal(hostMemoryUsedPct(null), 0);
  assert.equal(hostMemoryUsedPct({ memoryTotal: 'abc', memoryUsed: 10 }), 0);
});

test('storageVolumeTitle tidak mengulang huruf drive saat label sama', () => {
  assert.equal(storageVolumeTitle({ name: 'C:', label: 'C:' }), 'C:');
  assert.equal(storageVolumeTitle({ name: 'C:', label: '' }), 'C:');
  assert.equal(storageVolumeTitle({ name: 'D:', label: 'DATA1' }), 'D: DATA1');
  assert.equal(storageVolumeTitle({ name: 'F:', label: 'f:' }), 'f:');
  assert.equal(storageVolumeTitle({ name: '', label: '' }), 'Volume');
});

test('storageUsedPct menurunkan used dari total-free bila field tidak ada', () => {
  assert.equal(storageUsedPct({ total: 100, free: 40 }), 60);
  assert.equal(storageUsedPct({ total: 100, free: 40, used: 25 }), 25);
  assert.equal(storageUsedPct({ total: 0, free: 0 }), 0);
  assert.equal(storageUsedPct({ total: 100, free: 140 }), 0, 'free melebihi total dijepit');
});

test('storageFreeBytes konsisten dengan used atau free yang tersedia', () => {
  assert.equal(storageFreeBytes({ total: 100, free: 40 }), 40);
  assert.equal(storageFreeBytes({ total: 100, free: 40, used: 25 }), 75);
  assert.equal(storageFreeBytes({ total: 0, free: 0 }), 0);
  assert.equal(storageFreeBytes({ total: 100, free: 140 }), 100, 'free melebihi total dijepit');
});