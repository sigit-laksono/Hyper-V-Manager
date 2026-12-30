import { spawn } from 'node:child_process';
import readline from 'node:readline';
import path from 'node:path';

const POWERSHELL = 'powershell.exe';
const WRITE_COMMANDS = new Set(['action']);
const DEFAULT_MAX_QUEUE = 32;
const SPAWN_BACKOFF_MS = [0, 1000, 2000, 5000];
const DEFAULT_READ_HARD_GRACE_MS = 30000;

export class AgentError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'AgentError';
    this.code = code;
    Object.assign(this, extra);
  }
}

function toArray(value) {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeAdapter(adapter) {
  return {
    name: String(adapter?.name ?? ''),
    switchName: String(adapter?.switchName ?? ''),
    macAddress: String(adapter?.macAddress ?? ''),
    status: String(adapter?.status ?? ''),
    isConnected: Boolean(adapter?.isConnected),
    ipAddresses: toArray(adapter?.ipAddresses).map(String),
  };
}

function normalizeHostAdapter(adapter) {
  if (!adapter || typeof adapter !== 'object') return null;
  return {
    name: String(adapter?.name ?? ''),
    interfaceIndex: num(adapter?.interfaceIndex),
    status: String(adapter?.status ?? ''),
    macAddress: String(adapter?.macAddress ?? ''),
    ipAddress: String(adapter?.ipAddress ?? ''),
    prefixLength: num(adapter?.prefixLength),
    isApipa: Boolean(adapter?.isApipa),
    addresses: toArray(adapter?.addresses).map((item) => ({
      address: String(item?.address ?? ''),
      prefixLength: num(item?.prefixLength),
      origin: String(item?.origin ?? ''),
    })),
    gateway: String(adapter?.gateway ?? ''),
    dnsServers: toArray(adapter?.dnsServers).map(String),
    dhcpEnabled: Boolean(adapter?.dhcpEnabled),
    udp67Listeners: toArray(adapter?.udp67Listeners).map((item) => ({
      address: String(item?.address ?? ''),
      pid: num(item?.pid),
    })),
  };
}

function normalizeVm(vm) {
  return {
    id: String(vm?.id ?? ''),
    name: String(vm?.name ?? ''),
    state: String(vm?.state ?? 'Unknown'),
    status: String(vm?.status ?? ''),
    cpuUsage: num(vm?.cpuUsage),
    memoryAssigned: num(vm?.memoryAssigned),
    memoryDemand: num(vm?.memoryDemand),
    memoryStartup: num(vm?.memoryStartup),
    memoryMinimum: num(vm?.memoryMinimum),
    memoryMaximum: num(vm?.memoryMaximum),
    dynamicMemoryEnabled: Boolean(vm?.dynamicMemoryEnabled),
    processorCount: num(vm?.processorCount),
    uptimeMs: num(vm?.uptimeMs),
    generation: num(vm?.generation),
    version: String(vm?.version ?? ''),
    notes: String(vm?.notes ?? ''),
    guestOs: String(vm?.guestOs ?? ''),
    guestOsType: String(vm?.guestOsType ?? ''),
    adapters: toArray(vm?.adapters).map(normalizeAdapter),
  };
}

function normalizeStorageVolume(volume) {
  const total = Math.max(0, Number(volume?.total) || 0);
  const freeRaw = Number(volume?.free);
  const free = total > 0 ? Math.min(total, Math.max(0, Number.isFinite(freeRaw) ? freeRaw : 0)) : 0;
  return {
    name: String(volume?.name ?? ''),
    label: String(volume?.label ?? ''),
    total,
    free,
    used: total > 0 ? total - free : 0,
  };
}

export function normalizeStorageSettings(data) {
  const rootPath = String(data?.rootPath ?? '');
  const fallbackImagePath = rootPath
    ? `${rootPath.replace(/[\\/]+$/, '')}\\Images`
    : '';
  return {
    rootPath,
    virtualMachinePath: String(data?.virtualMachinePath ?? ''),
    virtualHardDiskPath: String(data?.virtualHardDiskPath ?? ''),
    imagePath: String(data?.imagePath || fallbackImagePath),
    isManagedRoot: Boolean(data?.isManagedRoot) && rootPath !== '',
    volume: data?.volume ? normalizeStorageVolume(data.volume) : null,
  };
}

export function normalizeImageCatalog(data) {
  return {
    imagePath: String(data?.imagePath ?? ''),
    images: toArray(data?.images).map((image) => ({
      id: String(image?.id ?? ''),
      name: String(image?.name ?? ''),
      path: String(image?.path ?? ''),
      sizeBytes: Math.max(0, num(image?.sizeBytes)),
      diskSizeGB: Math.max(0, num(image?.diskSizeGB)),
      updatedAt: image?.updatedAt ? String(image.updatedAt) : null,
    isReadOnly: Boolean(image?.isReadOnly),
    usedBy: toArray(image?.usedBy).map((vm) => String(vm ?? '').trim()).filter(Boolean),
    })),
  };
}

export function normalizeSnapshot(data) {
  const hostRaw = data?.host || {};
  const host = {
    computerName: String(hostRaw.computerName ?? ''),
    osCaption: String(hostRaw.osCaption ?? ''),
    osVersion: String(hostRaw.osVersion ?? ''),
    logicalProcessors: num(hostRaw.logicalProcessors),
    cpuLoad: hostRaw.cpuLoad == null ? null : num(hostRaw.cpuLoad),
    memoryTotal: num(hostRaw.memoryTotal),
    memoryFree: num(hostRaw.memoryFree),
    lastBootUpTime: hostRaw.lastBootUpTime ? String(hostRaw.lastBootUpTime) : null,
    vmmsStatus: String(hostRaw.vmmsStatus ?? ''),
    // Fallback array kosong agar UI menyembunyikan ringkasan storage dengan sopan.
    storage: toArray(hostRaw.storage)
      .filter((volume) => volume && Number(volume.total) > 0)
      .map(normalizeStorageVolume),
  };
  return { host, vms: toArray(data?.vms).map(normalizeVm) };
}

export function normalizeDetails(data) {
  const vm = normalizeVm(data);
  return {
    ...vm,
    automaticCheckpointsEnabled: Boolean(data?.automaticCheckpointsEnabled),
    checkpointType: String(data?.checkpointType ?? ''),
    automaticStartAction: String(data?.automaticStartAction ?? ''),
    automaticStopAction: String(data?.automaticStopAction ?? ''),
    secureBoot: Boolean(data?.secureBoot),
    secureBootTemplate: String(data?.secureBootTemplate ?? ''),
    bootOrder: toArray(data?.bootOrder)
      .map((device) => String(device ?? '').trim())
      .filter(Boolean),
    disks: toArray(data?.disks).map((d) => ({
      controllerType: String(d?.controllerType ?? ''),
      controllerNumber: num(d?.controllerNumber),
      controllerLocation: num(d?.controllerLocation),
      path: String(d?.path ?? ''),
      exists: Boolean(d?.exists),
      size: d?.size == null ? null : num(d.size),
      fileSize: d?.fileSize == null ? null : num(d.fileSize),
      vhdType: d?.vhdType == null ? null : String(d.vhdType),
      parentPath: d?.parentPath ? String(d.parentPath) : null,
    })),
    dvdDrives: toArray(data?.dvdDrives).map((d) => ({
      controllerNumber: num(d?.controllerNumber),
      controllerLocation: num(d?.controllerLocation),
      path: d?.path ? String(d.path) : null,
    })),
    checkpoints: toArray(data?.checkpoints).map((c) => ({
      id: String(c?.id ?? ''),
      name: String(c?.name ?? ''),
      snapshotType: String(c?.snapshotType ?? ''),
      creationTime: c?.creationTime ? String(c.creationTime) : null,
      parentId: c?.parentId ? String(c.parentId) : null,
    })),
  };
}

/**
 * Persistent PowerShell process running scripts/agent.ps1.
 * Keeps the Hyper-V module loaded so polling is fast.
 *
 * Request dijalankan berurutan lewat antrean. Timeout baru dihitung saat
 * request benar-benar dikirim ke proses PowerShell, bukan saat masuk antrean.
 */
export class Agent {
  constructor(scriptPath, options = {}) {
    this.scriptPath = scriptPath;
    this.spawnProcess = options.spawn ?? spawn;
    this.now = options.now ?? Date.now;
    this.maxQueue = options.maxQueue ?? DEFAULT_MAX_QUEUE;
    this.backoffMs = options.backoffMs ?? SPAWN_BACKOFF_MS;
    this.readHardGraceMs = options.readHardGraceMs ?? DEFAULT_READ_HARD_GRACE_MS;
    this.writeCommands = options.writeCommands ?? WRITE_COMMANDS;
    this.child = null;
    this.queue = [];
    this.running = null;
    this.nextId = 1;
    this.stderr = '';
    this.lastLine = '';
    this.healthy = false;
    this.spawnFailures = 0;
    this.nextSpawnAt = 0;
    this.disposed = false;
  }

  _recordSpawnFailure() {
    this.spawnFailures += 1;
    const idx = Math.min(this.spawnFailures - 1, Math.max(0, this.backoffMs.length - 1));
    const delay = Number(this.backoffMs[idx]) || 0;
    this.nextSpawnAt = delay > 0 ? this.now() + delay : 0;
  }

  _spawn() {
    if (this.disposed) throw new AgentError('AGENT_EXITED', 'Server stopped.');
    if (this.child) return this.child;
    const now = this.now();
    if (this.nextSpawnAt > now) {
      const waitSec = Math.max(1, Math.ceil((this.nextSpawnAt - now) / 1000));
      throw new AgentError(
        'AGENT_BUSY',
        `PowerShell agent is waiting to restart (about ${waitSec}s).`,
      );
    }
    let child;
    try {
      child = this.spawnProcess(
        POWERSHELL,
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath],
        { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
      );
    } catch (err) {
      this._recordSpawnFailure();
      throw new AgentError('AGENT_EXITED', `Couldn't start PowerShell: ${err.message}`);
    }
    this.child = child;
    this.stderr = '';
    this.lastLine = '';
    this.healthy = false;

    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => this._onLine(line));
    child.stderr.on('data', (chunk) => {
      this.stderr = (this.stderr + chunk.toString('utf8')).slice(-4000);
    });
    child.stdin.on('error', () => {});
    child.on('error', (err) =>
      this._onExit(child, `Couldn't start PowerShell: ${err.message}`, { code: 'AGENT_EXITED' }),
    );
    child.on('exit', (code, signal) => {
      const detail = this.stderr.trim() || this.lastLine.trim();
      const reason = `PowerShell agent exited (code ${code ?? signal ?? '?'})${detail ? `: ${detail}` : ''}`;
      this._onExit(child, reason);
    });
    return child;
  }

  _onLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return;
    this.lastLine = trimmed;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      // Output non-protokol dari PowerShell (mis. peringatan) diabaikan.
      return;
    }
    if (!msg || msg.id == null) return;
    const entry = this.running;
    if (!entry || entry.id !== msg.id) return;
    if (entry.timer) clearTimeout(entry.timer);
    if (entry.hardTimer) clearTimeout(entry.hardTimer);
    entry.timer = null;
    entry.hardTimer = null;
    this.running = null;
    this.healthy = true;
    this.spawnFailures = 0;
    this.nextSpawnAt = 0;
    if (!entry.settled) {
      entry.settled = true;
      entry.status = 'done';
      if (msg.ok) entry.resolve(msg.data);
      else entry.reject(new AgentError(msg.code || 'INTERNAL', msg.error || 'Unknown PowerShell error.'));
    }
    this._drain();
  }

  _onTimeout(entry) {
    if (entry.settled) return;
    entry.settled = true;
    entry.timer = null;
    if (entry.isWrite) {
      entry.reject(
        new AgentError(
          'INDETERMINATE',
          `Timed out waiting for the PowerShell agent (${entry.cmd}). The outcome is unknown; check the VM state before trying again.`,
          { indeterminate: true, command: entry.cmd },
        ),
      );
      return;
    }
    entry.reject(
      new AgentError('AGENT_TIMEOUT', `Timed out waiting for the PowerShell agent (${entry.cmd}).`, {
        command: entry.cmd,
      }),
    );
    if (this.running === entry && !this.disposed) {
      entry.hardTimer = setTimeout(() => this._onHardTimeout(entry), this.readHardGraceMs);
    }
  }

  _onHardTimeout(entry) {
    entry.hardTimer = null;
    if (this.running !== entry) return;
    if (entry.isWrite) {
      // Operasi tulis mungkin masih berjalan di host; jangan restart paksa.
      entry.hardTimer = setTimeout(() => this._onHardTimeout(entry), this.readHardGraceMs);
      return;
    }
    const child = this.child;
    this.child = null;
    this.running = null;
    if (child) {
      try {
        child.kill();
      } catch {}
    }
    this._drain();
  }

  _onExit(child, reason, options = {}) {
    if (this.child !== child) return;
    this.child = null;
    if (this.healthy) {
      this.spawnFailures = 0;
      this.nextSpawnAt = 0;
    } else {
      this._recordSpawnFailure();
    }
    this.healthy = false;

    const running = this.running;
    this.running = null;
    if (running) {
      if (running.timer) clearTimeout(running.timer);
      if (running.hardTimer) clearTimeout(running.hardTimer);
      running.timer = null;
      running.hardTimer = null;
      if (!running.settled) {
        running.settled = true;
        running.status = 'done';
        if (running.isWrite) {
          running.reject(
            new AgentError(
              'INDETERMINATE',
              `${reason} The outcome is unknown; check the VM state before trying again.`,
              { indeterminate: true, command: running.cmd },
            ),
          );
        } else {
          running.reject(new AgentError(options.code || 'AGENT_EXITED', reason, { command: running.cmd }));
        }
      }
    }

    if (this.queue.length) {
      const queued = this.queue.splice(0);
      for (const entry of queued) {
        if (entry.settled) continue;
        entry.settled = true;
        entry.status = 'done';
        entry.reject(new AgentError('AGENT_EXITED', reason, { command: entry.cmd }));
      }
    }
  }

  request(cmd, args, timeoutMs = 15000, options = {}) {
    return new Promise((resolve, reject) => {
      if (this.disposed) {
        reject(new AgentError('AGENT_EXITED', 'Server stopped.', { command: cmd }));
        return;
      }
      if (this.queue.length >= this.maxQueue) {
        reject(
          new AgentError('AGENT_BUSY', `PowerShell agent is busy; the queue is full (${cmd}).`, {
            command: cmd,
          }),
        );
        return;
      }
      const isWrite = options.write != null ? Boolean(options.write) : this.writeCommands.has(cmd);
      const entry = {
        id: this.nextId++,
        cmd,
        args,
        timeoutMs,
        isWrite,
        resolve,
        reject,
        status: 'queued',
        settled: false,
        timer: null,
        hardTimer: null,
      };
      this.queue.push(entry);
      this._drain();
    });
  }

  _drain() {
    if (this.running || this.disposed) return;
    if (!this.queue.length) return;
    let child;
    try {
      child = this._spawn();
    } catch (err) {
      const queued = this.queue.splice(0);
      for (const entry of queued) {
        if (entry.settled) continue;
        entry.settled = true;
        entry.status = 'done';
        entry.reject(err);
      }
      return;
    }
    const entry = this.queue.shift();
    entry.status = 'running';
    this.running = entry;
    entry.timer = setTimeout(() => this._onTimeout(entry), entry.timeoutMs);
    try {
      child.stdin.write(JSON.stringify({ id: entry.id, cmd: entry.cmd, args: entry.args }) + '\n');
    } catch (err) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.timer = null;
      if (this.running === entry) this.running = null;
      if (!entry.settled) {
        entry.settled = true;
        entry.status = 'done';
        entry.reject(
          new AgentError('AGENT_EXITED', `Couldn't send the command to the PowerShell agent: ${err.message}`, {
            command: entry.cmd,
          }),
        );
      }
      this._drain();
    }
  }

  kill(reason = 'PowerShell agent stopped.') {
    const child = this.child;
    this.child = null;
    const entries = [];
    if (this.running) {
      entries.push(this.running);
      this.running = null;
    }
    entries.push(...this.queue.splice(0));
    for (const entry of entries) {
      if (entry.timer) clearTimeout(entry.timer);
      if (entry.hardTimer) clearTimeout(entry.hardTimer);
      entry.timer = null;
      entry.hardTimer = null;
      if (entry.settled) continue;
      entry.settled = true;
      entry.status = 'done';
      if (entry.isWrite) {
        entry.reject(
          new AgentError(
            'INDETERMINATE',
            `${reason} The outcome is unknown; check the VM state before trying again.`,
            { indeterminate: true, command: entry.cmd },
          ),
        );
      } else {
        entry.reject(new AgentError('AGENT_EXITED', reason, { command: entry.cmd }));
      }
    }
    if (child) {
      try {
        child.kill();
      } catch {}
    }
  }

  dispose() {
    this.disposed = true;
    this.kill('Server stopped.');
  }
}

/**
 * Runs a one-shot PowerShell script. Parameters are passed as a single
 * base64-encoded JSON payload to avoid any command-line quoting/injection.
 */
function runOpsScript(scriptPath, payload, timeoutMs) {
  return new Promise((resolve, reject) => {
    const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
    const child = spawn(
      POWERSHELL,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-PayloadBase64', b64],
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
    );
    let stdout = '';
    let stderr = '';
    let finished = false;

    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      try {
        child.kill();
      } catch {}
      reject(
        new AgentError(
          'INDETERMINATE',
          'The operation timed out and the PowerShell process was stopped. The outcome is unknown; check the VM state before trying again.',
          { indeterminate: true },
        ),
      );
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > 2_000_000) stdout = stdout.slice(-1_000_000);
    });
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-4000);
    });
    child.on('error', (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      reject(new AgentError('INTERNAL', `Couldn't start PowerShell: ${err.message}`));
    });
    child.on('close', (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      const lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      let parsed = null;
      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          const obj = JSON.parse(lines[i]);
          if (obj && typeof obj === 'object') {
            parsed = obj;
            break;
          }
        } catch {}
      }
      if (!parsed) {
        const detail = stderr.trim() || stdout.trim().slice(-600) || 'No output.';
        reject(new AgentError('INTERNAL', `Couldn't run the operation (code ${code ?? '?'}): ${detail}`));
        return;
      }
      if (parsed.ok) {
        resolve(parsed.data || {});
      } else {
        reject(new AgentError(parsed.code || 'INTERNAL', parsed.error || 'The operation failed.'));
      }
    });
  });
}

/**
 * Menjalankan script PowerShell lokal yang di dalamnya memanggil host remote
 * lewat WinRM (Invoke-Command). Payload/connection dikirim base64 agar tidak
 * ada masalah quoting; password host tidak pernah ditulis ke log/argumen shell
 * selain sebagai bagian dari base64 sementara proses.
 */
function runWinrmScript(winrmScript, connection, scriptPath, payload, timeoutMs, { write = false } = {}) {
  return new Promise((resolve, reject) => {
    const connB64 = Buffer.from(JSON.stringify(connection || {}), 'utf8').toString('base64');
    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
    const child = spawn(
      POWERSHELL,
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        winrmScript,
        '-ScriptPath',
        scriptPath,
        '-PayloadBase64',
        payloadB64,
        '-ConnectionBase64',
        connB64,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
    );
    let stdout = '';
    let stderr = '';
    let finished = false;

    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      try {
        child.kill();
      } catch {}
      if (write) {
        reject(
          new AgentError(
            'INDETERMINATE',
            'The remote operation timed out and the PowerShell process was stopped. The outcome is unknown; check the VM state before trying again.',
            { indeterminate: true },
          ),
        );
      } else {
        reject(new AgentError('TIMEOUT', 'Timed out waiting for the remote host over WinRM.'));
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > 2_000_000) stdout = stdout.slice(-1_000_000);
    });
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-4000);
    });
    child.on('error', (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      reject(new AgentError('INTERNAL', `Couldn't start PowerShell: ${err.message}`));
    });
    child.on('close', (code, signal) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      const lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      let parsed = null;
      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          const obj = JSON.parse(lines[i]);
          if (obj && typeof obj === 'object') {
            parsed = obj;
            break;
          }
        } catch {}
      }
      if (!parsed) {
        const detail = stderr.trim() || stdout.trim().slice(-600) || `code ${code ?? signal ?? '?'}`;
        reject(new AgentError('INTERNAL', `Couldn't run the remote operation: ${detail}`));
        return;
      }
      if (parsed.ok) {
        resolve(parsed.data ?? {});
      } else {
        reject(new AgentError(parsed.code || 'INTERNAL', parsed.error || 'The remote operation failed.'));
      }
    });
  });
}

class WinrmAgent {
  constructor(connection, winrmScript, agentScript) {
    this.connection = connection;
    this.winrmScript = winrmScript;
    this.agentScript = agentScript;
    this.disposed = false;
  }

  async request(cmd, args, timeoutMs = 15000, options = {}) {
    if (this.disposed) throw new AgentError('AGENT_EXITED', 'Server stopped.', { command: cmd });
    const write = options.write != null ? Boolean(options.write) : cmd === 'action';
    const data = await runWinrmScript(
      this.winrmScript,
      this.connection,
      this.agentScript,
      { id: 1, cmd, args },
      timeoutMs,
      { write },
    );
    return data;
  }

  dispose() {
    this.disposed = true;
  }
}

export class HyperVService {
  constructor(scriptsDir, options = {}) {
    this.scriptsDir = scriptsDir;
    this.agent = options.agent || new Agent(path.join(scriptsDir, 'agent.ps1'), options.agentOptions);
    this.opsScript = path.join(scriptsDir, 'ops.ps1');
    this.runOps =
      options.runOps || ((payload, timeoutMs, opts) => runOpsScript(this.opsScript, payload, timeoutMs, opts));
  }

  async ping() {
    return this.agent.request('ping', {}, 20000);
  }

  async snapshot() {
    const data = await this.agent.request('snapshot', {}, 20000);
    return normalizeSnapshot(data);
  }

  async details(vmName) {
    const data = await this.agent.request('details', { vmName }, 30000);
    return normalizeDetails(data);
  }

  async switches() {
    const data = await this.agent.request('switches', {}, 15000);
    return toArray(data).map((s) => ({
      name: String(s?.name ?? ''),
      switchType: String(s?.switchType ?? ''),
      netAdapter: String(s?.netAdapter ?? ''),
      allowManagementOS: Boolean(s?.allowManagementOS),
      notes: String(s?.notes ?? ''),
      hostAdapter: normalizeHostAdapter(s?.hostAdapter),
    }));
  }

  async adapterMap() {
    const data = await this.agent.request('adaptermap', {}, 15000);
    return toArray(data).map((item) => ({
      vmName: String(item?.vmName ?? ''),
      name: String(item?.name ?? ''),
      macAddress: String(item?.macAddress ?? ''),
      switchName: String(item?.switchName ?? ''),
    }));
  }

  async natRules() {
    const data = await this.agent.request('natrules', {}, 15000);
    return toArray(data).map((rule) => ({
      name: String(rule?.name ?? ''),
      active: Boolean(rule?.active),
      prefix: String(rule?.prefix ?? ''),
    }));
  }

  async configureHostNetwork(
    name,
    {
      ipAddress,
      prefixLength,
      dhcpEnabled = false,
      natEnabled = false,
      natRuleName = '',
      dnsForwarderEnabled = false,
    },
  ) {
    return this.runOps(
      {
        op: 'switch-host-network',
        name,
        ipAddress,
        prefixLength,
        dhcpEnabled: Boolean(dhcpEnabled),
        natEnabled: Boolean(natEnabled),
        natRuleName: String(natRuleName ?? ''),
        dnsForwarderEnabled: Boolean(dnsForwarderEnabled),
      },
      120000,
      { write: true },
    );
  }

  async removeHostNat(natRuleName) {
    return this.runOps(
      {
        op: 'switch-nat-remove',
        natRuleName,
      },
      120000,
      { write: true },
    );
  }

  async netAdapters() {
    const data = await this.agent.request('netadapters', {}, 15000);
    return toArray(data).map((a) => ({
      name: String(a?.name ?? ''),
      interfaceDescription: String(a?.interfaceDescription ?? ''),
      status: String(a?.status ?? ''),
      linkSpeed: String(a?.linkSpeed ?? ''),
      macAddress: String(a?.macAddress ?? ''),
    }));
  }

  async createSwitch(spec) {
    return this.runOps({ op: 'switch-create', ...spec }, 120000, { write: true });
  }

  async updateSwitch(name, config) {
    return this.runOps({ op: 'switch-update', name, config }, 120000, { write: true });
  }

  async deleteSwitch(name) {
    return this.runOps({ op: 'switch-delete', name }, 120000, { write: true });
  }

  async resizeDisk(vmName, disk) {
    return this.runOps({ op: 'resize-disk', vmName, ...disk }, 300000, { write: true });
  }

  async makeDiskStandalone(vmName, disk) {
    return this.runOps({ op: 'disk-make-standalone', vmName, ...disk }, 1800000, { write: true });
  }

  async action(vmName, action) {
    return this.agent.request('action', { vmName, action }, 60000);
  }

  async gracefulRestart(vmName) {
    return this.runOps({ op: 'restart', vmName, timeoutSec: 120 }, 240000, { write: true });
  }

  async checkpoint(op, { vmName, name, id }) {
    const payload = { op: `checkpoint-${op}`, vmName, name, id };
    const timeout = op === 'create' ? 300000 : 300000;
    return this.runOps(payload, timeout, { write: true });
  }

  async createVm(spec) {
    return this.runOps({ op: 'create-vm', spec }, 1800000, { write: true });
  }

  async getStorageSettings() {
    const data = await this.runOps({ op: 'storage-settings-get' }, 30000, { write: false });
    return normalizeStorageSettings(data);
  }

  async getImages(rootPath = '') {
    const root = String(rootPath ?? '').trim();
    const payload = root ? { op: 'image-list', rootPath: root } : { op: 'image-list' };
    const data = await this.runOps(payload, 30000, { write: false });
    return normalizeImageCatalog(data);
  }

  async prepareStorageLocation(rootPath) {
    const data = await this.runOps({ op: 'storage-location-prepare', rootPath }, 120000, { write: true });
    return {
      rootPath: String(data?.rootPath ?? rootPath ?? ''),
      volume: data?.volume ? normalizeStorageVolume(data.volume) : null,
    };
  }

  async getStorageLocationFacts(rootPaths) {
    const roots = toArray(rootPaths).map((item) => String(item ?? ''));
    const data = await this.runOps({ op: 'storage-location-facts', rootPaths: roots }, 30000, { write: false });
    return toArray(data?.locations ?? data).map((item) => ({
      rootPath: String(item?.rootPath ?? ''),
      exists: Boolean(item?.exists),
      volume: item?.volume ? normalizeStorageVolume(item.volume) : null,
    }));
  }

  async getStorageLocationUsage(rootPath) {
    const data = await this.runOps({ op: 'storage-location-usage', rootPath }, 60000, { write: false });
    return {
      vmNames: toArray(data?.vmNames)
        .map((name) => String(name ?? '').trim())
        .filter(Boolean),
    };
  }

  async replicateImage({ imageId, sourceRoot, targetRoot }) {
    const data = await this.runOps(
      { op: 'image-replicate', imageId, sourceRoot, targetRoot },
      1800000,
      { write: true },
    );
    return { message: String(data?.message ?? '') };
  }

  async setStorageSettings(rootPath) {
    const data = await this.runOps(
      { op: 'storage-settings-set', rootPath },
      120000,
      { write: true },
    );
    return {
      message: String(data?.message ?? ''),
      settings: normalizeStorageSettings(data?.settings),
    };
  }

  async updateVmConfig(vmName, config) {
    return this.runOps({ op: 'config-vm', vmName, config }, 240000, { write: true });
  }

  async deleteVm(vmName, deleteVhds = false) {
    return this.runOps({ op: 'delete-vm', vmName, deleteVhds: deleteVhds === true }, 120000, { write: true });
  }

  dispose() {
    this.agent.dispose();
  }
}

function winrmConnection(hostConfig = {}) {
  return {
    computerName: String(hostConfig.computerName || ''),
    useSsl: Boolean(hostConfig.useSsl),
    ...(hostConfig.port ? { port: Number(hostConfig.port) } : {}),
    ...(hostConfig.username ? { username: String(hostConfig.username) } : {}),
    ...(hostConfig.password != null ? { password: String(hostConfig.password) } : {}),
    ...(hostConfig.passwordEnv ? { passwordEnv: String(hostConfig.passwordEnv) } : {}),
    ...(hostConfig.authentication ? { authentication: String(hostConfig.authentication) } : {}),
  };
}

export class WinrmService extends HyperVService {
  constructor(hostConfig, scriptsDir) {
    const connection = winrmConnection(hostConfig);
    const winrmScript = path.join(scriptsDir, 'winrm.ps1');
    const agentScript = path.join(scriptsDir, 'agent.ps1');
    const opsScript = path.join(scriptsDir, 'ops.ps1');
    super(scriptsDir, {
      agent: new WinrmAgent(connection, winrmScript, agentScript),
      runOps: (payload, timeoutMs, opts = {}) =>
        runWinrmScript(winrmScript, connection, opsScript, payload, timeoutMs, {
          write: opts.write !== false,
        }),
    });
    this.hostConfig = hostConfig;
  }
}
