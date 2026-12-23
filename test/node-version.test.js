import test from 'node:test';
import assert from 'node:assert/strict';
import { isSupportedNodeVersion, NODE_ENGINE_RANGE, parseNodeVersion } from '../src/node-version.js';

test('BUILD-02: rentang engine sama dengan kebutuhan Vite 8', () => {
  assert.equal(NODE_ENGINE_RANGE, '^20.19.0 || >=22.12.0');
  assert.deepEqual(parseNodeVersion('v20.19.0'), { major: 20, minor: 19, patch: 0 });
  assert.deepEqual(parseNodeVersion('22.12.1'), { major: 22, minor: 12, patch: 1 });
  assert.equal(parseNodeVersion('tidak-valid'), null);
});

test('BUILD-02: hanya versi minimum yang didukung diterima', () => {
  const supported = ['20.19.0', '20.20.0', '22.12.0', '22.14.0', '23.0.0', '24.1.0', '26.13.1'];
  const unsupported = ['18.20.0', '20.18.9', '20.0.0', '21.7.0', '22.11.9', '22.0.0', ''];
  for (const version of supported) {
    assert.equal(isSupportedNodeVersion(version), true, `${version} harus didukung`);
  }
  for (const version of unsupported) {
    assert.equal(isSupportedNodeVersion(version), false, `${version} tidak boleh didukung`);
  }
});