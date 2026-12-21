import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { AuditLog } from '../src/audit.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'hv-task03-'));
}

function readEntries(file) {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

test('AuditLog.add langsung emit entry dan list tanpa menunggu disk', async () => {
  const dir = makeTempDir();
  try {
    const file = path.join(dir, 'audit.log');
    const audit = new AuditLog(file, { maxBytes: 1024, maxFiles: 2 });
    const events = [];
    audit.on('entry', (entry) => events.push(entry));
    const entry = audit.add({
      user: 'admin',
      role: 'admin',
      action: 'vm.start',
      target: 'Vm-1',
      message: 'Berhasil.',
    });
    assert.equal(events.length, 1);
    assert.equal(events[0], entry);
    assert.equal(audit.list()[0].id, entry.id);
    await audit.flush();
    const persisted = readEntries(file);
    assert.equal(persisted.length, 1);
    assert.equal(persisted[0].action, 'vm.start');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AuditLog list menyinkronkan entri dari proses lain dan nextId ikut menyesuaikan', async () => {
  const dir = makeTempDir();
  try {
    const file = path.join(dir, 'audit.log');
    const audit = new AuditLog(file, { maxBytes: 4096, maxFiles: 3 });
    const first = audit.add({ action: 'a', target: 'T-1' });
    assert.equal(first.id, 1);
    await audit.flush();

    // Simulasikan proses CLI yang append langsung ke file aktif.
    const external = {
      id: 2,
      ts: new Date().toISOString(),
      user: 'cli',
      role: 'system',
      action: 'user.add',
      target: 'operator',
      detail: null,
      result: 'ok',
      message: 'Pengguna ditambahkan.',
      ip: null,
    };
    fs.appendFileSync(file, JSON.stringify(external) + '\n', 'utf8');

    const list = audit.list();
    assert.equal(list[0].id, 2);
    assert.equal(list[0].action, 'user.add');
    assert.equal(list[1].id, 1);

    const third = audit.add({ action: 'c', target: 'T-3' });
    assert.equal(third.id, 3);
    await audit.flush();
    assert.equal(readEntries(file).at(-1).id, 3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AuditLog merotasi file sesuai maxBytes/maxFiles dan nextId benar setelah restart', async () => {
  const dir = makeTempDir();
  try {
    const file = path.join(dir, 'audit.log');
    const audit = new AuditLog(file, { maxBytes: 700, maxFiles: 4 });
    for (let i = 1; i <= 60; i++) {
      audit.add({
        user: 'admin',
        role: 'admin',
        action: 'vm.test',
        target: `Vm-${i}`,
        message: `Entri uji nomor ${i}.`,
      });
    }
    await audit.flush();

    for (const suffix of ['', '.1', '.2', '.3']) {
      assert.ok(fs.existsSync(file + suffix), `file ${path.basename(file + suffix)} harus ada`);
    }
    assert.equal(fs.existsSync(`${file}.4`), false, 'file rotasi melebihi maxFiles tidak boleh ada');

    const orderedFiles = [`${file}.3`, `${file}.2`, `${file}.1`, file];
    const allEntries = orderedFiles.flatMap((f) => readEntries(f));
    const ids = allEntries.map((entry) => entry.id);
    assert.ok(allEntries.length > 0);
    assert.ok(allEntries.length < 60, 'entri lama boleh terbuang oleh rotasi');
    assert.equal(ids.at(-1), 60);
    for (let i = 1; i < ids.length; i++) {
      assert.equal(ids[i], ids[i - 1] + 1, 'urutan id pada file rotasi harus berurutan');
    }
    for (const f of orderedFiles) {
      assert.ok(fs.statSync(f).size <= 700, `${path.basename(f)} tidak melebihi maxBytes`);
    }

    const reloaded = new AuditLog(file, { maxBytes: 700, maxFiles: 4 });
    assert.equal(reloaded.nextId, 61);
    assert.ok(reloaded.entries.length > 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AuditLog dengan maxFiles=1 hanya menyimpan file aktif', async () => {
  const dir = makeTempDir();
  try {
    const file = path.join(dir, 'audit.log');
    const audit = new AuditLog(file, { maxBytes: 320, maxFiles: 1 });
    for (let i = 1; i <= 10; i++) {
      audit.add({ action: 'test', target: `T-${i}`, message: 'x'.repeat(40) });
    }
    await audit.flush();
    assert.ok(fs.existsSync(file));
    assert.equal(fs.existsSync(`${file}.1`), false);
    const entries = readEntries(file);
    assert.ok(entries.length >= 1);
    assert.equal(entries.at(-1).id, 10);
    assert.equal(new AuditLog(file, { maxBytes: 320, maxFiles: 1 }).nextId, 11);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AuditLog.load hanya membaca ekor file besar dan mempertahankan nextId', () => {
  const dir = makeTempDir();
  try {
    const file = path.join(dir, 'audit.log');
    const lines = [];
    for (let i = 1; i <= 6000; i++) {
      lines.push(
        JSON.stringify({
          id: i,
          ts: '2024-01-01T00:00:00.000Z',
          user: 'admin',
          role: 'admin',
          action: 'test.bulk',
          target: `T-${i}`,
          detail: null,
          result: 'ok',
          message: 'baris audit untuk uji ekor file besar',
          ip: null,
        })
      );
    }
    fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8');
    assert.ok(fs.statSync(file).size > 512 * 1024);

    const originalReadFileSync = fs.readFileSync;
    let readFileCalled = false;
    fs.readFileSync = (...args) => {
      readFileCalled = true;
      throw new Error(`readFileSync tidak boleh dipakai load(): ${args[0]}`);
    };
    let audit;
    try {
      audit = new AuditLog(file);
    } finally {
      fs.readFileSync = originalReadFileSync;
    }
    assert.equal(readFileCalled, false);
    assert.equal(audit.entries.length, 500);
    assert.equal(audit.entries[0].id, 5501);
    assert.equal(audit.entries.at(-1).id, 6000);
    assert.equal(audit.nextId, 6001);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('AuditLog mempertahankan ring buffer maksimum 500 entri', async () => {
  const dir = makeTempDir();
  try {
    const file = path.join(dir, 'audit.log');
    const audit = new AuditLog(file, { rotate: false });
    for (let i = 1; i <= 520; i++) {
      audit.add({ action: 'test.ring', target: `T-${i}` });
    }
    assert.equal(audit.entries.length, 500);
    assert.equal(audit.entries[0].id, 21);
    assert.equal(audit.entries.at(-1).id, 520);
    assert.equal(audit.nextId, 521);
    const two = audit.list(2);
    assert.deepEqual(
      two.map((entry) => entry.id),
      [520, 519]
    );
    assert.equal(audit.list(-5).length, 1, 'limit negatif dijepit ke 1');
    assert.equal(audit.list(9999).length, 500, 'limit maksimal sebesar isi ring buffer');
    await audit.flush();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI mencatat add/role/passwd/remove dan kegagalan validasi tanpa membocorkan password', () => {
  const dir = makeTempDir();
  try {
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ type: 'module' }), 'utf8');
    for (const rel of ['cli.js', 'src/config.js', 'src/auth.js', 'src/audit.js']) {
      fs.copyFileSync(path.join(ROOT, rel), path.join(dir, rel));
    }
    const run = (args, password) => {
      const env = { ...process.env, HV_PASSWORD: password };
      return spawnSync(process.execPath, ['cli.js', ...args], {
        cwd: dir,
        env,
        encoding: 'utf8',
      });
    };

    const results = [
      run(['user', 'add', 'operator', '--role', 'viewer'], 'TesterPass1'),
      run(['user', 'passwd', 'operator'], 'NewPass456'),
      run(['user', 'remove', 'operator'], 'TesterPass1'),
      run(['user', 'add', 'operator', '--role', 'viewer'], 'TesterPass1'),
      run(['user', 'role', 'operator', 'admin'], 'TesterPass1'),
      run(['user', 'add', 'baduser', '--role', 'viewer'], 'short'),
    ];
    for (let i = 0; i < 5; i++) {
      assert.equal(results[i].status, 0, results[i].stderr);
    }
    assert.notEqual(results[5].status, 0);
    assert.match(results[5].stderr, /minimal 8 karakter/i);

    const auditFile = path.join(dir, 'data', 'audit.log');
    assert.ok(fs.existsSync(auditFile));
    const raw = fs.readFileSync(auditFile, 'utf8');
    const entries = readEntries(auditFile);
    assert.deepEqual(
      entries.map((entry) => [entry.action, entry.result]),
      [
        ['user.add', 'ok'],
        ['user.passwd', 'ok'],
        ['user.remove', 'ok'],
        ['user.add', 'ok'],
        ['user.role', 'ok'],
        ['user.add', 'error'],
      ]
    );
    assert.deepEqual(
      entries.map((entry) => entry.id),
      [1, 2, 3, 4, 5, 6]
    );
    assert.deepEqual(
      entries.map((entry) => entry.target),
      ['operator', 'operator', 'operator', 'operator', 'operator', 'baduser']
    );
    for (const entry of entries) {
      assert.equal(entry.role, 'system');
      assert.ok(entry.user);
    }
    assert.match(entries[5].message, /minimal 8 karakter/i);
    assert.equal(raw.includes('TesterPass1'), false);
    assert.equal(raw.includes('NewPass456'), false);
    assert.equal(raw.includes('scrypt$'), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
