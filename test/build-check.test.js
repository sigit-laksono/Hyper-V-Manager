import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeTempDir, removeTempDir } from './helpers.js';

const CHECK_SCRIPT = path.resolve('scripts/check-dist.mjs');
const hasGit = spawnSync('git', ['--version'], { encoding: 'utf8' }).status === 0;
const skip = hasGit ? false : 'git tidak tersedia';

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result;
}

function makeRepo(t) {
  const dir = makeTempDir('hv-dist-check-');
  t.after(() => removeTempDir(dir));
  git(dir, ['init', '--quiet']);
  git(dir, ['config', 'user.name', 'Test']);
  git(dir, ['config', 'user.email', 'test@example.invalid']);
  fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'dist', 'index.html'), '<script src="/assets/app.js"></script>');
  git(dir, ['add', 'dist/index.html']);
  git(dir, ['commit', '--quiet', '-m', 'baseline']);
  return dir;
}

function runCheck(cwd) {
  return spawnSync(process.execPath, [CHECK_SCRIPT], { cwd, encoding: 'utf8' });
}

test('BUILD-01: check-dist lolos saat dist bersih', { skip }, (t) => {
  const dir = makeRepo(t);
  const result = runCheck(dir);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /bersih/i);
});

test('BUILD-01: check-dist gagal untuk aset dist untracked', { skip }, (t) => {
  const dir = makeRepo(t);
  fs.writeFileSync(path.join(dir, 'dist', 'assets-baru.js'), 'console.log("baru");');
  const result = runCheck(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /untracked/i);
  assert.match(result.stderr, /assets-baru\.js/);
});

test('BUILD-01: check-dist gagal untuk aset dist tracked yang berubah', { skip }, (t) => {
  const dir = makeRepo(t);
  fs.writeFileSync(path.join(dir, 'dist', 'index.html'), '<script src="/assets/baru.js"></script>');
  const result = runCheck(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /index\.html/);
});