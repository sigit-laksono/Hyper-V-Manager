import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAccessPage,
  DEFAULT_PAGE,
  normalizePage,
  pageHash,
  readPageFromHash,
} from '../web/src/navigation.js';

test('readPageFromHash membaca halaman valid dan fallback ke dashboard', () => {
  assert.equal(DEFAULT_PAGE, 'dashboard');
  assert.equal(readPageFromHash('#dashboard'), 'dashboard');
  assert.equal(readPageFromHash('#vms'), 'vms');
  assert.equal(readPageFromHash('#users'), 'users');
  assert.equal(readPageFromHash('#settings'), 'settings');
  assert.equal(readPageFromHash('#images'), 'images');
  assert.equal(readPageFromHash('#/users'), 'users');
  assert.equal(readPageFromHash('#tidak-ada'), 'dashboard');
  assert.equal(readPageFromHash(''), 'dashboard');
});

test('pageHash menormalkan halaman tidak dikenal ke dashboard', () => {
  assert.equal(pageHash('dashboard'), '#dashboard');
  assert.equal(pageHash('vms'), '#vms');
  assert.equal(pageHash('users'), '#users');
  assert.equal(pageHash('settings'), '#settings');
  assert.equal(pageHash('images'), '#images');
  assert.equal(pageHash('bogus'), '#dashboard');
  assert.equal(pageHash(undefined), '#dashboard');
});

test('normalizePage membatasi halaman Pengguna hanya untuk admin', () => {
  assert.equal(canAccessPage('users', 'admin'), true);
  assert.equal(canAccessPage('users', 'viewer'), false);
  assert.equal(canAccessPage('settings', 'admin'), true);
  assert.equal(canAccessPage('settings', 'viewer'), false);
  assert.equal(canAccessPage('images', 'admin'), true);
  assert.equal(canAccessPage('images', 'viewer'), false);
  assert.equal(canAccessPage('dashboard', 'viewer'), true);
  assert.equal(canAccessPage('vms', 'viewer'), true);
  assert.equal(canAccessPage('bogus', 'admin'), false);

  assert.equal(normalizePage('users', 'admin'), 'users');
  assert.equal(normalizePage('users', 'viewer'), 'dashboard');
  assert.equal(normalizePage('users', ''), 'dashboard');
  assert.equal(normalizePage('settings', 'admin'), 'settings');
  assert.equal(normalizePage('settings', 'viewer'), 'dashboard');
  assert.equal(normalizePage('settings', ''), 'dashboard');
  assert.equal(normalizePage('images', 'admin'), 'images');
  assert.equal(normalizePage('images', 'viewer'), 'dashboard');
  assert.equal(normalizePage('vms', 'viewer'), 'vms');
  assert.equal(normalizePage('bogus', 'admin'), 'dashboard');
});
