import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HyperVService,
  normalizeStorageSettings,
} from '../src/hyperv.js';
import {
  Manager,
  UserError,
  validateStorageRootInput,
} from '../src/manager.js';
import { STORAGE_ROOT_MAX_LENGTH } from '../src/limits.js';

function makeAudit() {
  return {
    entries: [],
    add(entry) {
      this.entries.push(entry);
    },
  };
}

const admin = { username: 'admin', role: 'admin' };

test('validateStorageRootInput merapikan root dan menolak input tidak valid', () => {
  assert.equal(validateStorageRootInput({ rootPath: '  D:\\Hyper-V  ' }), 'D:\\Hyper-V');
  assert.throws(
    () => validateStorageRootInput(null),
    (err) => err instanceof UserError && err.status === 400,
  );
  assert.throws(
    () => validateStorageRootInput({ rootPath: '   ' }),
    (err) => err instanceof UserError && /required/i.test(err.message),
  );
  assert.throws(
    () => validateStorageRootInput({ rootPath: 42 }),
    (err) => err instanceof UserError && err.status === 400,
  );
  assert.throws(
    () => validateStorageRootInput({ rootPath: 'D:\\' + 'x'.repeat(STORAGE_ROOT_MAX_LENGTH) }),
    (err) => err instanceof UserError && /at most/i.test(err.message),
  );
  assert.throws(
    () => validateStorageRootInput({ rootPath: 'D:\\Hyper-V\u0000' }),
    (err) => err instanceof UserError && /characters/i.test(err.message),
  );
});

test('normalizeStorageSettings menormalkan path, volume, dan status root', () => {
  const settings = normalizeStorageSettings({
    rootPath: 'D:\\Hyper-V',
    virtualMachinePath: 'D:\\Hyper-V\\VMs',
    virtualHardDiskPath: 'D:\\Hyper-V\\Virtual Hard Disks',
    isManagedRoot: true,
    volume: { name: 'D:', label: 'Data', total: 1000, free: 400 },
  });
  assert.deepEqual(settings, {
    rootPath: 'D:\\Hyper-V',
    virtualMachinePath: 'D:\\Hyper-V\\VMs',
    virtualHardDiskPath: 'D:\\Hyper-V\\Virtual Hard Disks',
    imagePath: 'D:\\Hyper-V\\Images',
    isManagedRoot: true,
    volume: { name: 'D:', label: 'Data', total: 1000, free: 400, used: 600 },
  });

  const unmanaged = normalizeStorageSettings({
    virtualMachinePath: 'C:\\VM',
    virtualHardDiskPath: 'D:\\VHD',
    isManagedRoot: false,
  });
  assert.equal(unmanaged.rootPath, '');
  assert.equal(unmanaged.isManagedRoot, false);
  assert.equal(unmanaged.volume, null);
});

test('HyperVService membaca dan menulis pengaturan storage lewat operasi terstruktur', async () => {
  const calls = [];
  const service = new HyperVService('scripts', {
    agent: { request() {}, dispose() {} },
    runOps: async (payload, timeoutMs, options) => {
      calls.push({ payload, timeoutMs, options });
      if (payload.op === 'storage-settings-get') {
        return {
          rootPath: 'D:\\Hyper-V',
          virtualMachinePath: 'D:\\Hyper-V\\VMs',
          virtualHardDiskPath: 'D:\\Hyper-V\\Virtual Hard Disks',
          isManagedRoot: true,
        };
      }
      return {
        message: 'saved',
        settings: {
          rootPath: payload.rootPath,
          virtualMachinePath: `${payload.rootPath}\\VMs`,
          virtualHardDiskPath: `${payload.rootPath}\\Virtual Hard Disks`,
          isManagedRoot: true,
        },
      };
    },
  });

  const current = await service.getStorageSettings();
  assert.equal(current.virtualMachinePath, 'D:\\Hyper-V\\VMs');
  assert.deepEqual(calls[0], {
    payload: { op: 'storage-settings-get' },
    timeoutMs: 30000,
    options: { write: false },
  });

  const saved = await service.setStorageSettings('E:\\VMs');
  assert.equal(saved.message, 'saved');
  assert.equal(saved.settings.rootPath, 'E:\\VMs');
  assert.deepEqual(calls[1], {
    payload: { op: 'storage-settings-set', rootPath: 'E:\\VMs' },
    timeoutMs: 120000,
    options: { write: true },
  });
});

test('Manager meneruskan perubahan storage settings dan mencatat audit', async () => {
  const calls = [];
  const service = {
    async getStorageSettings() {
      return { rootPath: 'D:\\Hyper-V', isManagedRoot: true };
    },
    async setStorageSettings(rootPath) {
      calls.push(rootPath);
      return {
        message: `Storage root set to '${rootPath}'.`,
        settings: {
          rootPath,
          virtualMachinePath: `${rootPath}\\VMs`,
          virtualHardDiskPath: `${rootPath}\\Virtual Hard Disks`,
          isManagedRoot: true,
        },
      };
    },
  };
  const audit = makeAudit();
  const manager = new Manager({ service, audit, config: { pollIntervalMs: 60000 } });
  try {
    assert.equal((await manager.getStorageSettings()).rootPath, 'D:\\Hyper-V');

    const result = await manager.updateStorageSettings(
      { rootPath: '  E:\\VMs  ' },
      admin,
      '127.0.0.1',
    );
    assert.equal(result.ok, true);
    assert.equal(result.settings.virtualHardDiskPath, 'E:\\VMs\\Virtual Hard Disks');
    assert.deepEqual(calls, ['E:\\VMs']);
    assert.equal(audit.entries.length, 1);
    assert.equal(audit.entries[0].action, 'settings.storage');
    assert.equal(audit.entries[0].target, 'E:\\VMs');
    assert.equal(audit.entries[0].result, 'ok');
    assert.match(audit.entries[0].detail, /Virtual Hard Disks/);
  } finally {
    manager.stop();
  }
});

test('Manager menolak perubahan storage settings bersamaan', async () => {
  const manager = new Manager({
    service: {
      async setStorageSettings() {
        return { settings: { rootPath: 'D:\\Hyper-V' } };
      },
    },
    audit: makeAudit(),
    config: { pollIntervalMs: 60000 },
  });
  manager.storageBusy = true;
  try {
    await assert.rejects(
      manager.updateStorageSettings({ rootPath: 'D:\\Hyper-V' }, admin, '127.0.0.1'),
      (err) => err instanceof UserError && err.status === 409,
    );
  } finally {
    manager.stop();
  }
});