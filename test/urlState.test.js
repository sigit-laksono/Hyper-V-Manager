import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSearch, defaultSortDir, readUrlState } from '../web/src/urlState.js';

test('readUrlState membaca parameter valid', () => {
  const state = readUrlState('?q=192.168&status=running&sort=cpu&dir=asc&vm=DC-Primary');
  assert.deepEqual(state, {
    q: '192.168',
    status: 'running',
    sort: 'cpu',
    dir: 'asc',
    vm: 'DC-Primary',
  });
});

test('readUrlState fallback untuk parameter tidak dikenal', () => {
  const state = readUrlState('?status=bogus&sort=bogus&dir=bogus&vm=');
  assert.deepEqual(state, {
    q: '',
    status: 'all',
    sort: 'name',
    dir: 'asc',
    vm: null,
  });
});

test('readUrlState memakai arah default sesuai jenis sorting', () => {
  assert.equal(readUrlState('?sort=cpu').dir, defaultSortDir('cpu'));
  assert.equal(readUrlState('?sort=cpu').dir, 'desc');
  assert.equal(readUrlState('?sort=name').dir, 'asc');
});

test('buildSearch menulis parameter penting dan meng-encode nama VM', () => {
  const search = buildSearch({
    q: 'a b',
    status: 'running',
    sort: 'cpu',
    dir: 'asc',
    vm: 'DC Primary',
  });
  assert.equal(search, '?q=a+b&status=running&sort=cpu&dir=asc&vm=DC+Primary');
  assert.equal(
    readUrlState(search).vm,
    'DC Primary',
  );
});

test('buildSearch menghilangkan nilai default', () => {
  assert.equal(
    buildSearch({ q: '', status: 'all', sort: 'name', dir: 'asc', vm: null }),
    '',
  );
  assert.equal(buildSearch({ sort: 'name', dir: 'desc', vm: 'x' }), '?dir=desc&vm=x');
  assert.equal(buildSearch({ sort: 'cpu', dir: 'desc' }), '?sort=cpu');
});

test('parameter host multi-host dibaca dan ditulis hanya saat diisi', () => {
  const state = readUrlState('?host=hv-02&vm=Web-01');
  assert.equal(state.host, 'hv-02');
  assert.equal(state.vm, 'Web-01');
  assert.equal(readUrlState('?vm=Web-01').host, undefined);
  assert.equal(buildSearch({ host: 'hv-02', vm: 'Web-01' }), '?vm=Web-01&host=hv-02');
  assert.equal(buildSearch({ host: '' }), '');
});
