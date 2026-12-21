import test from 'node:test';
import assert from 'node:assert/strict';
import { deepEqual, reconcileLocks, reconcileVmList } from '../web/src/reconcile.js';

test('deepEqual membandingkan objek polos dan Date', () => {
  assert.equal(deepEqual({ a: 1, b: [1, { c: 2 }] }, { a: 1, b: [1, { c: 2 }] }), true);
  assert.equal(deepEqual({ a: 1 }, { a: 2 }), false);
  assert.equal(deepEqual(new Date(1000), new Date(1000)), true);
  assert.equal(deepEqual(new Date(1000), new Date(2000)), false);
});

test('reconcileVmList mempertahankan referensi yang tidak berubah', () => {
  const prev = [
    { name: 'VM-A', state: 'Running' },
    { name: 'VM-B', state: 'Off' },
  ];
  assert.equal(reconcileVmList(prev, prev.map((vm) => ({ ...vm }))), prev);

  const next = [
    { name: 'VM-A', state: 'Running' },
    { name: 'VM-B', state: 'Running' },
  ];
  const merged = reconcileVmList(prev, next);
  assert.notEqual(merged, prev);
  assert.equal(merged[0], prev[0]);
  assert.notEqual(merged[1], prev[1]);
  assert.equal(merged[1].state, 'Running');
});

test('reconcileLocks mempertahankan referensi lock yang sama', () => {
  const lock = { username: 'admin', actionLabel: 'Mulai' };
  const prev = { 'vm-a': lock };
  assert.equal(reconcileLocks(prev, { 'vm-a': { ...lock } }), prev);

  const merged = reconcileLocks(prev, { 'vm-a': { ...lock }, 'vm-b': lock });
  assert.notEqual(merged, prev);
  assert.equal(merged['vm-a'], lock);
  assert.equal(merged['vm-b'], lock);
});
