import test from 'node:test';
import assert from 'node:assert/strict';
import { guestOsKind, vmVisualTone } from '../web/src/vmVisual.js';

test('vmVisualTone memetakan state VM ke tone ilustrasi kartu', () => {
  assert.equal(vmVisualTone('Running'), 'running');
  assert.equal(vmVisualTone('Starting'), 'running');
  assert.equal(vmVisualTone('Paused'), 'paused');
  assert.equal(vmVisualTone('Pausing'), 'paused');
  assert.equal(vmVisualTone('Saved'), 'saved');
  assert.equal(vmVisualTone('Saving'), 'saved');
  assert.equal(vmVisualTone('Off'), 'off');
  assert.equal(vmVisualTone('Stopped'), 'off');
  assert.equal(vmVisualTone('Unknown'), 'off');
  assert.equal(vmVisualTone(undefined), 'off');
});

test('guestOsKind hanya menerima windows dan linux', () => {
  assert.equal(guestOsKind('windows'), 'windows');
  assert.equal(guestOsKind('Windows'), 'windows');
  assert.equal(guestOsKind('linux'), 'linux');
  assert.equal(guestOsKind('Linux'), 'linux');
  assert.equal(guestOsKind('other'), '');
  assert.equal(guestOsKind(''), '');
  assert.equal(guestOsKind(undefined), '');
});
