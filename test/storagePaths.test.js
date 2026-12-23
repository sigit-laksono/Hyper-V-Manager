import test from 'node:test';
import assert from 'node:assert/strict';
import { storagePathsForRoot } from '../web/src/storagePaths.js';

test('storagePathsForRoot membentuk tiga path turunan dari root', () => {
  assert.deepEqual(storagePathsForRoot('D:\\Hyper-V'), {
    rootPath: 'D:\\Hyper-V',
    virtualMachinePath: 'D:\\Hyper-V\\VMs',
    virtualHardDiskPath: 'D:\\Hyper-V\\Virtual Hard Disks',
    imagePath: 'D:\\Hyper-V\\Images',
  });
});

test('storagePathsForRoot menormalkan trailing separator dan root drive', () => {
  assert.deepEqual(storagePathsForRoot('  E:\\Storage\\  '), {
    rootPath: 'E:\\Storage',
    virtualMachinePath: 'E:\\Storage\\VMs',
    virtualHardDiskPath: 'E:\\Storage\\Virtual Hard Disks',
    imagePath: 'E:\\Storage\\Images',
  });
  assert.deepEqual(storagePathsForRoot('D:\\'), {
    rootPath: 'D:\\',
    virtualMachinePath: 'D:\\VMs',
    virtualHardDiskPath: 'D:\\Virtual Hard Disks',
    imagePath: 'D:\\Images',
  });
});

test('storagePathsForRoot mengembalikan nilai kosong untuk input kosong', () => {
  assert.deepEqual(storagePathsForRoot(''), {
    rootPath: '',
    virtualMachinePath: '',
    virtualHardDiskPath: '',
    imagePath: '',
  });
});