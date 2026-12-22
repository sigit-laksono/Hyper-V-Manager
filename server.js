#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, ensureDataDir, USERS_FILE, AUDIT_FILE, SCRIPTS_DIR, PUBLIC_DIR, VERSION } from './src/config.js';
import { UserStore, SessionStore, generatePassword } from './src/auth.js';
import { AuditLog } from './src/audit.js';
import { HyperVService } from './src/hyperv.js';
import { DemoService } from './src/demo.js';
import { Manager, cleanError } from './src/manager.js';
import { createRequestHandler } from './src/app.js';

const nodeMajor = Number.parseInt(process.versions.node.split('.')[0], 10);
if (!Number.isFinite(nodeMajor) || nodeMajor < 20) {
  console.error(`HyperV Web Manager membutuhkan Node.js 20 atau lebih baru (terdeteksi v${process.versions.node}).`);
  console.error('Instal atau upgrade Node.js dari https://nodejs.org lalu jalankan lagi.');
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { demo: false, help: false, host: undefined, port: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--demo' || a === '-d') opts.demo = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (a.startsWith('--port=')) opts.port = a.slice('--port='.length);
    else if (a === '--port') opts.port = argv[++i];
    else if (a.startsWith('--host=')) opts.host = a.slice('--host='.length);
    else if (a === '--host') opts.host = argv[++i];
  }
  return opts;
}

function printHelp() {
  console.log(`HyperV Web Manager v${VERSION}

Pemakaian:
  node server.js [opsi]

Opsi:
  --demo             Jalankan dengan data VM tiruan (tanpa Hyper-V / hak admin)
  --port <angka>     Port HTTP (default: 8787, atau nilai di config.json)
  --host <alamat>    Alamat bind (default: 0.0.0.0 = bisa diakses dari jaringan)
  -h, --help         Tampilkan bantuan ini

Manajemen pengguna:
  node cli.js user add <username> --role admin|viewer [--password <pw> | --generate]
  node cli.js user list
  node cli.js user passwd <username> [--password <pw> | --generate]
  node cli.js user role <username> <admin|viewer>
  node cli.js user remove <username>

Tanpa --password, CLI meminta password secara tersembunyi atau membacanya dari
env HV_PASSWORD; --password menampilkan peringatan keamanan. --generate membuat
password acak. Mengganti password langsung memutus sesi aktif pengguna terkait.

Untuk produksi di Windows, jalankan lewat start.ps1 (otomatis meminta hak
Administrator dan membuka firewall untuk jaringan Private/Domain).`);
}

function lanAddresses() {
  const out = [];
  try {
    const ifaces = os.networkInterfaces();
    for (const list of Object.values(ifaces)) {
      for (const addr of list || []) {
        if (addr.family === 'IPv4' && !addr.internal) out.push(addr.address);
      }
    }
  } catch {}
  return [...new Set(out)];
}

function printUrls(host, port) {
  const urls = [];
  if (host === '0.0.0.0' || host === '::') {
    urls.push(`http://localhost:${port}`);
    for (const ip of lanAddresses()) urls.push(`http://${ip}:${port}`);
  } else if (host === '127.0.0.1' || host === 'localhost') {
    urls.push(`http://localhost:${port}`);
  } else {
    urls.push(`http://${host}:${port}`);
  }
  for (const url of urls) console.log(`  ➜  ${url}`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  const distIndex = path.join(PUBLIC_DIR, 'index.html');
  if (!fs.existsSync(distIndex)) {
    console.error('');
    console.error(`  Frontend belum di-build: ${distIndex} tidak ditemukan.`);
    console.error('  Jalankan "npm install" (sekali) lalu "npm run build", kemudian jalankan server lagi.');
    console.error('');
    process.exit(1);
  }

  ensureDataDir();
  const overrides = {};
  if (opts.host !== undefined) overrides.host = opts.host;
  if (opts.port !== undefined) overrides.port = Number.parseInt(opts.port, 10);
  const config = loadConfig(overrides);
  const demo = opts.demo;

  if ((config.host === '0.0.0.0' || config.host === '::') && !config.cookieSecure) {
    console.warn('');
    console.warn(`  [PERINGATAN] Server terikat ke ${config.host} dengan cookieSecure=false.`);
    console.warn('                HTTP tidak terenkripsi; gunakan hanya di LAN tepercaya atau di belakang reverse proxy HTTPS.');
  }

  let users;
  try {
    users = new UserStore(USERS_FILE);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }

  let firstRun = null;
  if (users.list().length === 0) {
    const password = generatePassword(14);
    users.add('admin', 'admin', password);
    firstRun = { username: 'admin', password };
  }

  const sessions = new SessionStore(config.sessionTtlHours * 3600 * 1000);
  const audit = new AuditLog(AUDIT_FILE, {
    maxBytes: config.auditMaxBytes,
    maxFiles: config.auditMaxFiles,
  });
  const service = demo ? new DemoService() : new HyperVService(SCRIPTS_DIR);
  const manager = new Manager({ service, audit, config, demo });

  console.log('');
  console.log(`  HyperV Web Manager v${VERSION}${demo ? '  [MODE DEMO]' : ''}`);
  console.log('  ------------------------------------------------');
  printUrls(config.host, config.port);
  console.log(`  Data & log: ${AUDIT_FILE}`);
  console.log('');

  if (firstRun) {
    console.log('  ┌──────────────────────────────────────────────────────────────┐');
    console.log('  │  AKUN ADMIN PERTAMA KALI DIBUAT                              │');
    console.log('  │                                                              │');
    console.log(`  │  Username : ${firstRun.username.padEnd(48)}│`);
    console.log(`  │  Password : ${firstRun.password.padEnd(48)}│`);
    console.log('  │                                                              │');
    console.log('  │  Simpan password ini! Buat akun lain dengan:                 │');
    console.log('  │    node cli.js user add <nama> --role admin|viewer           │');
    console.log('  └──────────────────────────────────────────────────────────────┘');
    console.log('');
  }

  if (demo) {
    console.log('  Mode DEMO aktif: data VM adalah tiruan, tidak menyentuh Hyper-V.');
  } else {
    try {
      const info = await service.ping();
      if (!info.moduleLoaded) {
        console.warn(`  [PERINGATAN] Modul Hyper-V gagal dimuat: ${info.moduleError || 'tidak diketahui'}`);
      } else if (!info.capabilities?.canManage) {
        console.warn('  [PERINGATAN] Server berjalan TANPA hak Administrator / Hyper-V Administrators.');
        console.warn('                Kontrol VM akan gagal. Jalankan lewat start.ps1 atau "Run as administrator".');
      } else {
        console.log('  Terhubung ke modul Hyper-V. Siap mengelola VM.');
      }
    } catch (err) {
      console.warn(`  [PERINGATAN] Gagal memeriksa PowerShell/Hyper-V: ${cleanError(err)}`);
    }
  }
  console.log('  Tekan Ctrl+C untuk menghentikan server.');
  console.log('');

  const { handler, close: closeApp } = createRequestHandler({ config, users, sessions, audit, manager, demo });
  const server = http.createServer(handler);
  // Cukup panjang untuk operasi VM (restart/checkpoint), tetap terbatas.
  server.requestTimeout = 15 * 60 * 1000;
  server.headersTimeout = 65000;
  server.keepAliveTimeout = 65000;

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`  Port ${config.port} sudah dipakai aplikasi lain. Gunakan --port <port lain> atau ubah config.json.`);
    } else if (err.code === 'EACCES') {
      console.error(`  Tidak ada izin membuka port ${config.port}. Coba port lain (>1024) atau jalankan sebagai Administrator.`);
    } else {
      console.error('  Server error:', err.message);
    }
    process.exit(1);
  });

  server.listen(config.port, config.host, () => {
    manager.start();
    console.log(`  Server berjalan. Buka browser ke alamat di atas.`);
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('\n  Menghentikan server...');
    try {
      manager.stop();
      closeApp();
      const finish = () => {
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 1500).unref();
      };
      Promise.resolve(audit.flush()).catch(() => {}).finally(finish);
    } catch {
      process.exit(0);
    }
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('SIGBREAK', shutdown);
}

main().catch((err) => {
  console.error('Gagal memulai server:', err?.message || err);
  process.exit(1);
});
