import test from 'node:test';
import assert from 'node:assert/strict';
import { HyperVService, normalizeImageCatalog } from '../src/hyperv.js';
import { Manager, UserError, validateCreateSpec } from '../src/manager.js';
import { IMAGE_ID_MAX_LENGTH } from '../src/limits.js';

function makeAudit() {
  return { entries: [], add(entry) { this.entries.push(entry); } };
}

const validSpec = () => ({
  name: 'Ubuntu-01',
  generation: 2,
  cpuCount: 2,
  memoryMB: 4096,
  diskGB: 60,
  switchName: '',
  startAfterCreate: true,
});

test('normalizeImageCatalog menormalkan daftar image', () => {
  const catalog = normalizeImageCatalog({
    imagePath: 'D:\\Hyper-V\\Images',
    images: [
      {
        id: 'ubuntu/disk.vhdx',
        name: 'ubuntu',
        path: 'D:\\Hyper-V\\Images\\ubuntu\\disk.vhdx',
        sizeBytes: 123,
        diskSizeGB: 60,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  });
  assert.deepEqual(catalog.images[0], {
    id: 'ubuntu/disk.vhdx',
    name: 'ubuntu',
    path: 'D:\\Hyper-V\\Images\\ubuntu\\disk.vhdx',
    sizeBytes: 123,
    diskSizeGB: 60,
    updatedAt: '2026-01-01T00:00:00.000Z',
    isReadOnly: false,
    usedBy: [],
  });
});

test('validateCreateSpec menerima imageId dan menolak ID terlalu panjang', () => {
  const spec = validateCreateSpec({ ...validSpec(), imageId: 'ubuntu/disk.vhdx' });
  assert.equal(spec.imageId, 'ubuntu/disk.vhdx');
  assert.throws(
    () => validateCreateSpec({ ...validSpec(), imageId: 'x'.repeat(IMAGE_ID_MAX_LENGTH + 1) }),
    (err) => err instanceof UserError && err.status === 400,
  );
});

test('HyperVService membaca katalog image lewat operasi image-list', async () => {
  const calls = [];
  const service = new HyperVService('scripts', {
    agent: { request() {}, dispose() {} },
    runOps: async (payload, timeoutMs, options) => {
      calls.push({ payload, timeoutMs, options });
      return {
        imagePath: 'D:\\Hyper-V\\Images',
        images: [
          {
            id: 'ubuntu/disk.vhdx',
            name: 'ubuntu',
            path: 'D:\\Hyper-V\\Images\\ubuntu\\disk.vhdx',
            sizeBytes: 10,
            diskSizeGB: 60,
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      };
    },
  });
  const result = await service.getImages();
  assert.equal(result.images[0].id, 'ubuntu/disk.vhdx');
  assert.deepEqual(calls[0], {
    payload: { op: 'image-list' },
    timeoutMs: 30000,
    options: { write: false },
  });
});

test('Manager meneruskan getImages', async () => {
  const manager = new Manager({
    service: {
      async getImages() {
        return { imagePath: 'D:\\Hyper-V\\Images', images: [{ id: 'ubuntu/disk.vhdx' }] };
      },
    },
    audit: makeAudit(),
    config: { pollIntervalMs: 60000 },
  });
  try {
    const result = await manager.getImages();
    assert.equal(result.images[0].id, 'ubuntu/disk.vhdx');
  } finally {
    manager.stop();
  }
});

test('normalizeImageCatalog membawa status read-only dan daftar VM linked', () => {
  const catalog = normalizeImageCatalog({
    imagePath: 'D:\\Hyper-V\\Images',
    images: [
      { id: 'a.vhdx', name: 'a', isReadOnly: true, usedBy: ['Web-01', ' ', null, 'Web-02'] },
    ],
  });
  assert.equal(catalog.images[0].isReadOnly, true);
  assert.deepEqual(catalog.images[0].usedBy, ['Web-01', 'Web-02']);
});

test('validateCreateSpec: linked clone butuh image dan persetujuan risiko', () => {
  const base = { ...validSpec(), imageId: 'ubuntu/disk.vhdx' };
  assert.equal(validateCreateSpec(base).cloneMode, undefined);
  assert.equal(validateCreateSpec({ ...base, cloneMode: 'copy' }).cloneMode, undefined);

  const linked = validateCreateSpec({ ...base, cloneMode: 'linked', acknowledgeLinkedRisk: true });
  assert.equal(linked.cloneMode, 'linked');
  assert.equal('acknowledgeLinkedRisk' in linked, false);

  for (const bad of [
    { ...base, cloneMode: 'linked' },
    { ...base, cloneMode: 'linked', acknowledgeLinkedRisk: 'true' },
    { ...base, cloneMode: 'linked', acknowledgeLinkedRisk: false },
    { ...validSpec(), cloneMode: 'linked', acknowledgeLinkedRisk: true },
    { ...base, cloneMode: 'snapshot' },
    { ...base, cloneMode: 5 },
  ]) {
    assert.throws(() => validateCreateSpec(bad), (err) => err instanceof UserError && err.status === 400);
  }
});

test('HyperVService meneruskan makeDiskStandalone ke operasi disk-make-standalone', async () => {
  const calls = [];
  const service = new HyperVService('scripts', {
    agent: { request() {}, dispose() {} },
    runOps: async (payload, timeoutMs, options) => {
      calls.push({ payload, timeoutMs, options });
      return { message: 'ok' };
    },
  });
  await service.makeDiskStandalone('Web-01', { controllerType: 'SCSI', controllerNumber: 0, controllerLocation: 0 });
  assert.deepEqual(calls[0], {
    payload: {
      op: 'disk-make-standalone',
      vmName: 'Web-01',
      controllerType: 'SCSI',
      controllerNumber: 0,
      controllerLocation: 0,
    },
    timeoutMs: 1800000,
    options: { write: true },
  });
});