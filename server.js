#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  loadConfig,
  ensureDataDir,
  DATA_DIR,
  USERS_FILE,
  AUDIT_FILE,
  SCRIPTS_DIR,
  PUBLIC_DIR,
  VERSION,
} from './src/config.js';
import { UserStore, SessionStore, generatePassword } from './src/auth.js';
import { AuditLog } from './src/audit.js';
import { cleanError } from './src/manager.js';
import { MultiHostManager } from './src/hosts.js';
import { createRequestHandler } from './src/app.js';
import { isSupportedNodeVersion, NODE_ENGINE_RANGE } from './src/node-version.js';

if (!isSupportedNodeVersion(process.versions.node)) {
  console.error(
    `HyperV Web Manager requires Node.js ${NODE_ENGINE_RANGE} (found v${process.versions.node}).`,
  );
  console.error('Install or upgrade Node.js from https://nodejs.org and run it again.');
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { help: false, host: undefined, port: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a.startsWith('--port=')) opts.port = a.slice('--port='.length);
    else if (a === '--port') opts.port = argv[++i];
    else if (a.startsWith('--host=')) opts.host = a.slice('--host='.length);
    else if (a === '--host') opts.host = argv[++i];
  }
  return opts;
}

function printHelp() {
  console.log(`HyperV Web Manager v${VERSION}

Usage:
  node server.js [options]

Options:
  --port <number>    HTTP port (default: 8787, or the value in config.json)
  --host <address>   Bind address (default: 0.0.0.0 = reachable from the network)
  -h, --help         Show this help

User management:
  node cli.js user add <username> --role admin|viewer [--password <pw> | --generate]
  node cli.js user list
  node cli.js user passwd <username> [--password <pw> | --generate]
  node cli.js user role <username> <admin|viewer>
  node cli.js user remove <username>

Without --password, the CLI prompts for the password (masked) or reads it from
the HV_PASSWORD env var; --password prints a security warning. --generate
creates a random password. Changing a password immediately ends that user's
active sessions.

For production on Windows, run via start.ps1 (it requests Administrator
rights and opens the firewall for Private/Domain networks).`);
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
    console.error(`  Frontend not built: ${distIndex} not found.`);
    console.error('  Run "npm install" (once), then "npm run build", and start the server again.');
    console.error('');
    process.exit(1);
  }

  ensureDataDir();
  const overrides = {};
  if (opts.host !== undefined) overrides.host = opts.host;
  if (opts.port !== undefined) overrides.port = Number.parseInt(opts.port, 10);
  const config = loadConfig(overrides);

  if ((config.host === '0.0.0.0' || config.host === '::') && !config.cookieSecure) {
    console.warn('');
    console.warn(`  [WARNING] Server is bound to ${config.host} with cookieSecure=false.`);
    console.warn('            HTTP is unencrypted; use only on a trusted LAN or behind an HTTPS reverse proxy.');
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
  const switchNetworkPath = path.join(DATA_DIR, 'switch-network.json');
  const storageLocationsPath = path.join(DATA_DIR, 'storage-locations.json');
  const manager = new MultiHostManager({
    config,
    audit,
    scriptsDir: SCRIPTS_DIR,
    switchNetworkPath,
    storageLocationsPath,
  });

  console.log('');
  console.log(`  HyperV Web Manager v${VERSION}`);
  console.log('  ------------------------------------------------');
  printUrls(config.host, config.port);
  console.log(`  Data & log: ${AUDIT_FILE}`);
  console.log(
    `  Host (${manager.getHosts().length}): ${manager
      .getHosts()
      .map((h) => `${h.name} [${h.type}]${h.isDefault ? '*' : ''}`)
      .join(', ')}`,
  );
  console.log('');

  if (firstRun) {
    console.log('  ┌──────────────────────────────────────────────────────────────┐');
    console.log('  │  INITIAL ADMIN ACCOUNT CREATED                               │');
    console.log('  │                                                              │');
    console.log(`  │  Username : ${firstRun.username.padEnd(48)}│`);
    console.log(`  │  Password : ${firstRun.password.padEnd(48)}│`);
    console.log('  │                                                              │');
    console.log('  │  Save this password! Create other accounts with:             │');
    console.log('  │    node cli.js user add <name> --role admin|viewer           │');
    console.log('  └──────────────────────────────────────────────────────────────┘');
    console.log('');
  }

  for (const hostConfig of manager.registry.list()) {
    const context = manager.contextFor(hostConfig.id);
    try {
      const info = await context.service.ping();
      if (!info.moduleLoaded) {
        console.warn(
          `  [WARNING] [${hostConfig.name}] Failed to load the Hyper-V module: ${info.moduleError || 'unknown error'}`,
        );
      } else if (!info.capabilities?.canManage) {
        console.warn(`  [WARNING] [${hostConfig.name}] Server is running WITHOUT Administrator / Hyper-V Administrators rights.`);
        console.warn('            VM controls will fail. Run via start.ps1 or "Run as administrator".');
      } else {
        console.log(`  [${hostConfig.name}] Connected to the Hyper-V module. Ready to manage VMs.`);
      }
    } catch (err) {
      console.warn(`  [WARNING] [${hostConfig.name}] Failed to check PowerShell/Hyper-V: ${cleanError(err)}`);
    }
  }
  console.log('  Press Ctrl+C to stop the server.');
  console.log('');

  const { handler, close: closeApp } = createRequestHandler({ config, users, sessions, audit, manager });
  const server = http.createServer(handler);
  // Cukup panjang untuk operasi VM (restart/checkpoint), tetap terbatas.
  server.requestTimeout = 15 * 60 * 1000;
  server.headersTimeout = 65000;
  server.keepAliveTimeout = 65000;

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`  Port ${config.port} is already in use. Use --port <other port> or change config.json.`);
    } else if (err.code === 'EACCES') {
      console.error(`  No permission to open port ${config.port}. Try another port (>1024) or run as Administrator.`);
    } else {
      console.error('  Server error:', err.message);
    }
    process.exit(1);
  });

  server.listen(config.port, config.host, () => {
    manager.start();
    console.log(`  Server running. Open one of the addresses above in a browser.`);
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('\n  Stopping server...');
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
  console.error('Failed to start server:', err?.message || err);
  process.exit(1);
});
