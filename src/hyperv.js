import { spawn } from 'node:child_process';
import readline from 'node:readline';
import path from 'node:path';

const POWERSHELL = 'powershell.exe';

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
    adapters: toArray(vm?.adapters).map(normalizeAdapter),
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
  };
  return { host, vms: toArray(data?.vms).map(normalizeVm) };
}

function normalizeDetails(data) {
  const vm = normalizeVm(data);
  return {
    ...vm,
    automaticCheckpointsEnabled: Boolean(data?.automaticCheckpointsEnabled),
    checkpointType: String(data?.checkpointType ?? ''),
    automaticStartAction: String(data?.automaticStartAction ?? ''),
    automaticStopAction: String(data?.automaticStopAction ?? ''),
    disks: toArray(data?.disks).map((d) => ({
      controllerType: String(d?.controllerType ?? ''),
      controllerNumber: num(d?.controllerNumber),
      controllerLocation: num(d?.controllerLocation),
      path: String(d?.path ?? ''),
      exists: Boolean(d?.exists),
      size: d?.size == null ? null : num(d.size),
      fileSize: d?.fileSize == null ? null : num(d.fileSize),
      vhdType: d?.vhdType == null ? null : String(d.vhdType),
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
 */
class Agent {
  constructor(scriptPath) {
    this.scriptPath = scriptPath;
    this.child = null;
    this.pending = new Map();
    this.nextId = 1;
    this.stderr = '';
    this.lastLine = '';
  }

  _spawn() {
    if (this.child) return this.child;
    const child = spawn(
      POWERSHELL,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath],
      { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
    );
    this.child = child;
    this.stderr = '';
    this.lastLine = '';

    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => this._onLine(line));
    child.stderr.on('data', (chunk) => {
      this.stderr = (this.stderr + chunk.toString('utf8')).slice(-4000);
    });
    child.stdin.on('error', () => {});
    child.on('error', (err) => this._onExit(child, `Gagal menjalankan PowerShell: ${err.message}`));
    child.on('exit', (code, signal) => {
      const detail = this.stderr.trim() || this.lastLine.trim();
      const reason = `Agent PowerShell berhenti (kode ${code ?? signal ?? '?'})${detail ? `: ${detail}` : ''}`;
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
    const pending = this.pending.get(msg.id);
    if (!pending) return;
    this.pending.delete(msg.id);
    clearTimeout(pending.timer);
    if (msg.ok) pending.resolve(msg.data);
    else pending.reject(new Error(msg.error || 'Kesalahan PowerShell tidak diketahui.'));
  }

  _onExit(child, reason) {
    if (this.child !== child) return;
    this.child = null;
    for (const [, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
    }
    this.pending.clear();
  }

  request(cmd, args, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      let child;
      try {
        child = this._spawn();
      } catch (err) {
        reject(err);
        return;
      }
      const id = this.nextId++;
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`Timeout menunggu respon agent PowerShell (${cmd}).`));
          try {
            this.kill('Agent PowerShell dihentikan karena timeout.');
          } catch {}
        }
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        child.stdin.write(JSON.stringify({ id, cmd, args }) + '\n');
      } catch (err) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(new Error(`Gagal mengirim perintah ke agent PowerShell: ${err.message}`));
      }
    });
  }

  kill(reason = 'Agent PowerShell dihentikan.') {
    const child = this.child;
    this.child = null;
    for (const [, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
    }
    this.pending.clear();
    if (child) {
      try {
        child.kill();
      } catch {}
    }
  }

  dispose() {
    this.kill('Server dihentikan.');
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
      reject(new Error('Operasi timeout — proses PowerShell dihentikan. Periksa status VM sebelum mencoba lagi.'));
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
      reject(new Error(`Gagal menjalankan PowerShell: ${err.message}`));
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
        const detail = stderr.trim() || stdout.trim().slice(-600) || 'Tidak ada output.';
        reject(new Error(`Operasi gagal dijalankan (kode ${code ?? '?'}): ${detail}`));
        return;
      }
      if (parsed.ok) {
        resolve(parsed.data || {});
      } else {
        reject(new Error(parsed.error || 'Operasi gagal.'));
      }
    });
  });
}

export class HyperVService {
  constructor(scriptsDir) {
    this.agent = new Agent(path.join(scriptsDir, 'agent.ps1'));
    this.opsScript = path.join(scriptsDir, 'ops.ps1');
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
    }));
  }

  async action(vmName, action) {
    return this.agent.request('action', { vmName, action }, 60000);
  }

  async gracefulRestart(vmName) {
    return runOpsScript(this.opsScript, { op: 'restart', vmName, timeoutSec: 120 }, 240000);
  }

  async checkpoint(op, { vmName, name, id }) {
    const payload = { op: `checkpoint-${op}`, vmName, name, id };
    const timeout = op === 'create' ? 300000 : 300000;
    return runOpsScript(this.opsScript, payload, timeout);
  }

  async createVm(spec) {
    return runOpsScript(this.opsScript, { op: 'create-vm', spec }, 180000);
  }

  async deleteVm(vmName, deleteVhds = false) {
    return runOpsScript(this.opsScript, { op: 'delete-vm', vmName, deleteVhds: Boolean(deleteVhds) }, 120000);
  }

  dispose() {
    this.agent.dispose();
  }
}
