#!/usr/bin/env node
import { ensureDataDir, USERS_FILE, AUDIT_FILE } from './src/config.js';
import { UserStore, generatePassword, ROLES } from './src/auth.js';
import { AuditLog } from './src/audit.js';

function printHelp() {
  console.log(`HyperV Web Manager user management

Usage:
  node cli.js user list
  node cli.js user add <username> --role admin|viewer [--password <password> | --generate]
  node cli.js user passwd <username> [--password <password> | --generate]
  node cli.js user role <username> <admin|viewer>
  node cli.js user remove <username>

Without --password, the password is prompted for interactively (masked), or
read from the HV_PASSWORD environment variable for automation. Use --generate
to create a strong random password. Using --password prints a warning because
the password is visible in the process list and shell history.

Changing a password immediately ends that user's active sessions.`);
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
    } else if (a === '--generate' || a === '-g') {
      flags.generate = true;
    } else if (a === '-h' || a === '--help') {
      flags.help = true;
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function readHiddenPassword(promptText) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stderr = process.stderr;

    if (!stdin.isTTY) {
      let data = '';
      stdin.setEncoding('utf8');
      const onData = (chunk) => {
        data += chunk;
      };
      const onEnd = () => {
        stdin.removeListener('data', onData);
        stdin.removeListener('error', onError);
        const password = data.replace(/\r?\n$/, '');
        if (!password) reject(new Error('Password is required.'));
        else resolve(password);
      };
      const onError = (err) => {
        stdin.removeListener('data', onData);
        stdin.removeListener('end', onEnd);
        reject(err);
      };
      stdin.on('data', onData);
      stdin.once('end', onEnd);
      stdin.once('error', onError);
      stdin.resume();
      return;
    }

    stderr.write(promptText);
    let password = '';
    const wasRaw = Boolean(stdin.isRaw);
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();

    const cleanup = () => {
      stdin.removeListener('data', onData);
      process.removeListener('SIGINT', onSigint);
      try {
        stdin.setRawMode(wasRaw);
      } catch {}
      stdin.pause();
    };

    const onSigint = () => {
      cleanup();
      stderr.write('\n');
      reject(new Error('Cancelled.'));
    };

    const onData = (chunk) => {
      for (const ch of String(chunk)) {
        if (ch === '\u0003') {
          onSigint();
          return;
        }
        if (ch === '\r' || ch === '\n') {
          cleanup();
          stderr.write('\n');
          if (!password) reject(new Error('Password is required.'));
          else resolve(password);
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (password.length > 0) {
            password = password.slice(0, -1);
            stderr.write('\b \b');
          }
          continue;
        }
        if (ch < ' ') continue;
        password += ch;
        stderr.write('*');
      }
    };

    stdin.on('data', onData);
    process.once('SIGINT', onSigint);
  });
}

async function resolvePassword(flags, username) {
  if (flags.password !== undefined) {
    process.stderr.write(
      'Warning: --password is visible in the process list and shell history. Use the interactive prompt or the HV_PASSWORD environment variable instead.\n'
    );
    return { password: flags.password, generated: false };
  }
  if (process.env.HV_PASSWORD !== undefined) {
    return { password: process.env.HV_PASSWORD, generated: false };
  }
  if (flags.generate) {
    return { password: generatePassword(14), generated: true };
  }
  const password = await readHiddenPassword(`Password for '${username}': `);
  return { password, generated: false };
}

const CLI_AUDIT_ACTIONS = {
  add: 'user.add',
  passwd: 'user.passwd',
  password: 'user.passwd',
  role: 'user.role',
  remove: 'user.remove',
  delete: 'user.remove',
  rm: 'user.remove',
};

async function writeCliAudit(audit, { action, target, detail = null, result = 'ok', message = '' }) {
  if (!audit || !action) return;
  try {
    audit.add({
      user: process.env.USERNAME || process.env.USER || 'cli',
      role: 'system',
      action,
      target: target ? String(target).slice(0, 64) : '-',
      detail: detail ? String(detail).slice(0, 120) : null,
      result,
      message: String(message || '').slice(0, 500),
    });
    await audit.flush();
  } catch {
    // Audit best-effort: kegagalan audit tidak boleh menutupi hasil perintah CLI.
  }
}

async function main() {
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
  const auditAction = CLI_AUDIT_ACTIONS[command] || null;
  let auditDetail = null;
  let audit;
  try {
    // CLI hanya append ke log aktif; rotasi dimiliki oleh proses server agar
    // tidak ada dua proses yang berebut rename file yang sama.
    audit = new AuditLog(AUDIT_FILE, { rotate: false });
  } catch {
    audit = null;
  }

  try {
    if (command === 'list') {
      const list = store.list();
      if (list.length === 0) {
        console.log('No users yet.');
        return;
      }
      console.log('Registered users:');
      for (const u of list) {
        console.log(`  - ${u.username.padEnd(20)} ${u.role.padEnd(8)} created ${u.createdAt}`);
      }
      return;
    }

    if (command === 'add') {
      if (!username) throw new Error('Username is required.');
      const role = flags.role || 'admin';
      if (!ROLES.includes(role)) throw new Error(`Invalid role '${role}'. Use admin or viewer.`);
      auditDetail = role;
      const { password, generated } = await resolvePassword(flags, username);
      const user = store.add(username, role, password);
      console.log(`User '${user.username}' (${user.role}) created.`);
      if (generated) {
        console.log('');
        console.log(`  Password: ${password}`);
        console.log('  Save this password now. It will not be shown again.');
      }
      await writeCliAudit(audit, {
        action: 'user.add',
        target: user.username,
        detail: role,
        result: 'ok',
        message: `User '${user.username}' (${user.role}) added.`,
      });
      return;
    }

    if (command === 'passwd' || command === 'password') {
      if (!username) throw new Error('Username is required.');
      const { password, generated } = await resolvePassword(flags, username);
      store.setPassword(username, password);
      console.log(`Password for '${username}' changed.`);
      if (generated) {
        console.log('');
        console.log(`  New password: ${password}`);
        console.log('  Save this password now. It will not be shown again.');
      }
      console.log("The user's active sessions have been ended; they must sign in again.");
      await writeCliAudit(audit, {
        action: 'user.passwd',
        target: username,
        result: 'ok',
        message: `Password for '${username}' changed; active sessions ended.`,
      });
      return;
    }

    if (command === 'role') {
      if (!username) throw new Error('Username is required.');
      const role = positional[2] || flags.role;
      if (!role) throw new Error('New role is required: admin or viewer.');
      const nextRole = role.toLowerCase();
      auditDetail = nextRole;
      store.setRole(username, nextRole);
      console.log(`Role for '${username}' is now ${nextRole}.`);
      await writeCliAudit(audit, {
        action: 'user.role',
        target: username,
        detail: nextRole,
        result: 'ok',
        message: `Role for '${username}' changed to ${nextRole}.`,
      });
      return;
    }

    if (command === 'remove' || command === 'delete' || command === 'rm') {
      if (!username) throw new Error('Username is required.');
      store.remove(username);
      console.log(`User '${username}' removed.`);
      await writeCliAudit(audit, {
        action: 'user.remove',
        target: username,
        result: 'ok',
        message: `User '${username}' removed.`,
      });
      return;
    }

    throw new Error(`Unknown command '${command}'. Run with --help for usage.`);
  } catch (err) {
    if (auditAction) {
      await writeCliAudit(audit, {
        action: auditAction,
        target: username,
        detail: auditDetail,
        result: 'error',
        message: err.message,
      });
    }
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(`Error: ${err?.message || err}`);
  process.exit(1);
});
