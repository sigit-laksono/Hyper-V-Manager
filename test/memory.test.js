import test from 'node:test';
import assert from 'node:assert/strict';
import { dynamicMemoryLimits, validateDynamicMemoryEn, vmMemoryInfo } from '../web/src/memory.js';

const MB = 1024 * 1024;
const GB = 1024 * MB;

test('vmMemoryInfo membaca nilai memori apa adanya dari properti Hyper-V', () => {
  const info = vmMemoryInfo({
    dynamicMemoryEnabled: true,
    memoryStartup: 4 * GB,
    memoryMinimum: 512 * MB,
    memoryMaximum: 1024 * GB,
    memoryAssigned: 2.11 * GB,
  });
  assert.deepEqual(info, {
    startup: 4 * GB,
    assigned: 2.11 * GB,
    minimum: 512 * MB,
    maximum: 1024 * GB,
    dynamic: true,
  });
});

test('vmMemoryInfo aman untuk data kosong dan tidak pernah negatif', () => {
  assert.deepEqual(vmMemoryInfo(null), {
    startup: 0,
    assigned: 0,
    minimum: 0,
    maximum: 0,
    dynamic: false,
  });
  assert.equal(vmMemoryInfo({ memoryStartup: -100, memoryAssigned: -5 }).startup, 0);
  assert.equal(vmMemoryInfo({ memoryStartup: -100, memoryAssigned: -5 }).assigned, 0);
});

test('dynamicMemoryLimits mengunci minimum 1024 MB dan maximum mengikuti memory', () => {
  assert.deepEqual(dynamicMemoryLimits(4096), { min: 1024, max: 4096 });
  assert.deepEqual(dynamicMemoryLimits(1024), { min: 1024, max: 1024 });
  assert.deepEqual(dynamicMemoryLimits(2048.9), { min: 1024, max: 2048 });
});

test('dynamicMemoryLimits menjaga maximum minimal 1024 MB dan aman untuk nilai tidak valid', () => {
  assert.deepEqual(dynamicMemoryLimits(512), { min: 1024, max: 1024 });
  assert.deepEqual(dynamicMemoryLimits(0), { min: 1024, max: 1024 });
  assert.deepEqual(dynamicMemoryLimits(''), { min: 1024, max: 1024 });
  assert.deepEqual(dynamicMemoryLimits(undefined), { min: 1024, max: 1024 });
});

test('validateDynamicMemoryEn memvalidasi rentang dynamic memory', () => {
  assert.equal(validateDynamicMemoryEn(4096, 1024, 4096), '');
  assert.match(validateDynamicMemoryEn(512, 1024, 1024), /Startup memory/);
  assert.match(validateDynamicMemoryEn(4096, 1024, 2048), /Startup memory/);
  assert.match(validateDynamicMemoryEn(4096, 1024, 5000000), /Maximum memory/);
  assert.match(validateDynamicMemoryEn(4096, 16, 4096), /Minimum memory/);
  assert.match(validateDynamicMemoryEn(4096.5, 1024, 4096.5), /whole numbers/);
});
