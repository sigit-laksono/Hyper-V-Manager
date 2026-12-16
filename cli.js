#!/usr/bin/env node
import { ensureDataDir, USERS_FILE } from './src/config.js';
import { UserStore, generatePassword, ROLES } from './src/auth.js';

function printHelp() {
  console.log(`Manajemen pengguna HyperV Web Manager

Pemakaian:
  node cli.js user list
  node cli.js user add <username> --role admin|viewer [--password <password>]
  node cli.js user passwd <username> [--password <password>]
  node cli.js user role <username> <admin|viewer>
  node cli.js user remove <username>

Jika --password tidak diberikan, password acak yang kuat akan dibuat dan ditampilkan.
Perubahan peran berlaku langsung; restart server untuk memutus semua sesi yang aktif.`);
}

function parse(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--role' || a === '--password') {
      flags[a.slice(2)] = argv[++i] ?? '';
    } else if (a.startsWith('--role=')) {
      flags.role = a.slice('--role='.length);
    } else if (a.startsWith('--password=')) {
      flags.password = a.slice('--password='.length);
    } else if (a === '-h' || a === '--help') {
      flags.help = true;
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function main() {
  let argv = process.argv.slice(2);
  if (argv[0] === 'user') argv = argv.slice(1);
  const { positional, flags } = parse(argv);
  if (flags.help || positional.length === 0) {
    printHelp();
    return;
  }
  ensureDataDir();
  let store;
  try {
    store = new UserStore(USERS_FILE);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }

  const command = positional[0].toLowerCase();
  const username = positional[1];

  try {
    if (command === 'list') {
      const list = store.list();
      if (list.length === 0) {
        console.log('Belum ada pengguna.');
        return;
      }
      console.log('Pengguna terdaftar:');
      for (const u of list) {
        console.log(`  - ${u.username.padEnd(20)} ${u.role.padEnd(8)} dibuat ${u.createdAt}`);
      }
      return;
    }

    if (command === 'add') {
      if (!username) throw new Error('Username wajib diisi.');
      const role = flags.role || 'admin';
      if (!ROLES.includes(role)) throw new Error(`Peran '${role}' tidak valid. Gunakan admin atau viewer.`);
      const password = flags.password || generatePassword(14);
      const user = store.add(username, role, password);
      console.log(`Pengguna '${user.username}' (${user.role}) berhasil dibuat.`);
      if (!flags.password) {
        console.log('');
        console.log(`  Password: ${password}`);
        console.log('  Simpan password ini sekarang — tidak akan ditampilkan lagi.');
      }
      return;
    }

    if (command === 'passwd' || command === 'password') {
      if (!username) throw new Error('Username wajib diisi.');
      const password = flags.password || generatePassword(14);
      store.setPassword(username, password);
      console.log(`Password untuk '${username}' berhasil diubah.`);
      if (!flags.password) {
        console.log('');
        console.log(`  Password baru: ${password}`);
        console.log('  Simpan password ini sekarang — tidak akan ditampilkan lagi.');
      }
      console.log('Catatan: sesi yang sedang aktif tetap berjalan sampai logout/kedaluwarsa. Restart server untuk memutus semua sesi.');
      return;
    }

    if (command === 'role') {
      if (!username) throw new Error('Username wajib diisi.');
      const role = positional[2] || flags.role;
      if (!role) throw new Error('Peran baru wajib diisi: admin atau viewer.');
      store.setRole(username, role.toLowerCase());
      console.log(`Peran '${username}' sekarang: ${role.toLowerCase()}.`);
      return;
    }

    if (command === 'remove' || command === 'delete' || command === 'rm') {
      if (!username) throw new Error('Username wajib diisi.');
      store.remove(username);
      console.log(`Pengguna '${username}' dihapus.`);
      return;
    }

    throw new Error(`Perintah '${command}' tidak dikenal. Jalankan dengan --help untuk bantuan.`);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

main();
