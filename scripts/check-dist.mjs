#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

const result = spawnSync('git', ['status', '--porcelain', '--', 'dist'], {
  cwd: process.cwd(),
  encoding: 'utf8',
});

if (result.error) {
  console.error(`Gagal menjalankan git status: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) {
  process.stderr.write(result.stderr || '');
  console.error('Gagal memeriksa status dist/.');
  process.exit(result.status || 1);
}

const changes = String(result.stdout || '')
  .split(/\r?\n/)
  .filter((line) => line.trim().length > 0);

if (changes.length > 0) {
  console.error('dist/ belum sinkron dengan hasil build atau masih memiliki file untracked:');
  for (const line of changes) console.error(`  ${line}`);
  console.error('Commit seluruh perubahan dan aset baru di dist/ setelah menjalankan build.');
  process.exit(1);
}

console.log('dist/ bersih: tidak ada perubahan tracked maupun file untracked.');