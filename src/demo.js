import crypto from 'node:crypto';
import os from 'node:os';

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function demoError(code, message) {
  return Object.assign(new Error(message), { code });
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function autoCheckpointName() {
  const d = new Date();
  return `Otomatis - ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`;
}

/**
 * Implementasi tiruan (mock) dari HyperVService untuk mode demo / pengujian UI
 * tanpa perlu hak Administrator maupun Hyper-V.
 */
export class DemoService {
  constructor() {
    this.startedAt = Date.now();
    this.hostBoot = Date.now() - (2 * 24 + 5) * 3600 * 1000 - 17 * 60 * 1000;
    this.switchList = [
      { name: 'Default Switch', switchType: 'Internal', netAdapter: '', allowManagementOS: true },
      { name: 'Dikstra-Network', switchType: 'External', netAdapter: 'Intel(R) Ethernet Connection I219-LM', allowManagementOS: true },
    ];
    this.vms = [];
    this._seed();
  }

  _seed() {
    const now = Date.now();
    const add = (vm) => {
      const base = {
        id: crypto.randomUUID(),
        version: '9.0',
        bootAt: vm.state === 'Running' || vm.state === 'Paused' ? now - (Math.floor(Math.random() * 90000) + 600) * 1000 : null,
        checkpoints: [],
        isoPath: null,
        automaticCheckpointsEnabled: true,
        checkpointType: 'Production',
        automaticStartAction: 'StartIfRunning',
        automaticStopAction: 'Save',
        ...vm,
      };
      base.ips = base.ips || [];
      this.vms.push(base);
    };

    add({
      name: 'App-Backend-02',
      state: 'Running',
      generation: 2,
      cpuCount: 2,
      memoryStartupMB: 4096,
      dynamic: true,
      minMB: 1024,
      maxMB: 8192,
      switchName: 'Dikstra-Network',
      mac: '00155DAA0201',
      ips: ['192.168.10.42'],
      notes: 'Node.js API cluster - production',
      diskGB: 60,
      usedRatio: 0.46,
      cpuBase: 18,
      seed: 3,
    });
    add({
      name: 'Backup-Node',
      state: 'Saved',
      generation: 2,
      cpuCount: 2,
      memoryStartupMB: 4096,
      dynamic: false,
      minMB: 4096,
      maxMB: 4096,
      switchName: 'Default Switch',
      mac: '00155DAA0202',
      ips: ['172.27.240.55'],
      notes: 'Backup harian - state tersimpan',
      diskGB: 120,
      usedRatio: 0.61,
      cpuBase: 5,
      seed: 11,
    });
    add({
      name: 'DC-Primary',
      state: 'Running',
      generation: 2,
      cpuCount: 2,
      memoryStartupMB: 4096,
      dynamic: true,
      minMB: 2048,
      maxMB: 8192,
      switchName: 'Dikstra-Network',
      mac: '00155DAA0203',
      ips: ['192.168.10.21'],
      notes: 'Domain Controller & DNS utama',
      diskGB: 80,
      usedRatio: 0.38,
      cpuBase: 7,
      seed: 7,
      checkpoints: [
        { id: crypto.randomUUID(), name: 'Sebelum Update Windows', snapshotType: 'Production', creationTime: new Date(now - 2 * 24 * 3600 * 1000).toISOString(), parentId: null },
        { id: crypto.randomUUID(), name: 'Bersih setelah instalasi', snapshotType: 'Standard', creationTime: new Date(now - 9 * 24 * 3600 * 1000).toISOString(), parentId: null },
      ],
    });
    add({
      name: 'Legacy-ERP',
      state: 'Off',
      generation: 1,
      cpuCount: 2,
      memoryStartupMB: 4096,
      dynamic: false,
      minMB: 4096,
      maxMB: 4096,
      switchName: 'Dikstra-Network',
      mac: '00155DAA0204',
      ips: ['192.168.10.60'],
      notes: 'ERP lama - Gen 1, dinyalakan hanya saat dibutuhkan',
      diskGB: 100,
      usedRatio: 0.72,
      cpuBase: 15,
      seed: 17,
    });
    add({
      name: 'SQL-Server-01',
      state: 'Running',
      generation: 2,
      cpuCount: 4,
      memoryStartupMB: 8192,
      dynamic: false,
      minMB: 8192,
      maxMB: 8192,
      switchName: 'Dikstra-Network',
      mac: '00155DAA0205',
      ips: ['192.168.10.31'],
      notes: 'SQL Server 2022 - database produksi',
      diskGB: 200,
      usedRatio: 0.57,
      cpuBase: 34,
      seed: 23,
      checkpoints: [
        { id: crypto.randomUUID(), name: 'Sebelum migrasi skema', snapshotType: 'Standard', creationTime: new Date(now - 1 * 24 * 3600 * 1000).toISOString(), parentId: null },
      ],
    });
    add({
      name: 'Ubuntu-Build',
      state: 'Paused',
      generation: 2,
      cpuCount: 2,
      memoryStartupMB: 2048,
      dynamic: false,
      minMB: 2048,
      maxMB: 2048,
      switchName: 'Default Switch',
      mac: '00155DAA0206',
      ips: [],
      notes: 'Build server (Ubuntu 22.04) - dijeda',
      diskGB: 50,
      usedRatio: 0.44,
      cpuBase: 22,
      seed: 29,
    });
    add({
      name: 'Web-Frontend-01',
      state: 'Off',
      generation: 2,
      cpuCount: 2,
      memoryStartupMB: 2048,
      dynamic: false,
      minMB: 2048,
      maxMB: 2048,
      switchName: 'Dikstra-Network',
      mac: '00155DAA0207',
      ips: ['192.168.10.40'],
      notes: 'Nginx reverse proxy',
      diskGB: 40,
      usedRatio: 0.31,
      cpuBase: 10,
      seed: 31,
    });
  }

  _find(name) {
    const key = String(name || '').toLowerCase();
    const vm = this.vms.find((v) => v.name.toLowerCase() === key);
    if (!vm) throw demoError('NOT_FOUND', `VM '${name}' tidak ditemukan.`);
    return vm;
  }

  _vmView(vm, now = Date.now()) {
    const active = vm.state === 'Running' || vm.state === 'Paused';
    let cpuUsage = 0;
    if (vm.state === 'Running') {
      const wave = Math.sin((now + vm.seed * 997) / 4200) * 6;
      cpuUsage = Math.max(1, Math.min(100, Math.round(vm.cpuBase + wave + (Math.random() * 8 - 4))));
    }
    let memoryAssigned = 0;
    let memoryDemand = 0;
    if (active) {
      if (vm.dynamic) {
        const span = Math.max(0, vm.maxMB - vm.minMB);
        const wave = (Math.sin((now + vm.seed * 613) / 7000) + 1) / 2;
        const currentMB = Math.min(vm.maxMB, Math.max(vm.minMB, Math.round(vm.minMB + span * (0.25 + wave * 0.35))));
        memoryAssigned = currentMB * MB;
      } else {
        memoryAssigned = vm.memoryStartupMB * MB;
      }
      memoryDemand = Math.round(memoryAssigned * (vm.state === 'Paused' ? 0.3 : 0.55 + ((vm.seed * 7) % 20) / 100));
    }
    const uptimeMs = active && vm.bootAt ? Math.max(0, now - vm.bootAt) : 0;
    const connected = vm.state === 'Running' && Boolean(vm.switchName);
    return {
      id: vm.id,
      name: vm.name,
      state: vm.state,
      status: vm.state === 'Running' ? 'Operating normally' : vm.state === 'Paused' ? 'Paused' : vm.state === 'Saved' ? 'Saved' : 'Stopped',
      cpuUsage,
      memoryAssigned,
      memoryDemand,
      memoryStartup: vm.memoryStartupMB * MB,
      memoryMinimum: vm.minMB * MB,
      memoryMaximum: vm.maxMB * MB,
      dynamicMemoryEnabled: Boolean(vm.dynamic),
      processorCount: vm.cpuCount,
      uptimeMs,
      generation: vm.generation,
      version: vm.version,
      notes: vm.notes || '',
      adapters: [
        {
          name: 'Ethernet',
          switchName: vm.switchName || '',
          macAddress: vm.mac,
          status: connected ? 'Ok' : vm.switchName ? 'Media disconnected' : 'Disconnected',
          isConnected: connected,
          ipAddresses: connected ? [...(vm.ips || [])] : [],
        },
      ],
    };
  }

  _actionError(vm, action) {
    const state = vm.state;
    const allowed = {
      start: ['Off', 'Saved'],
      shutdown: ['Running'],
      turnoff: ['Running', 'Paused', 'Saved'],
      reset: ['Running', 'Paused'],
      pause: ['Running'],
      resume: ['Paused'],
      save: ['Running', 'Paused'],
    };
    return {
      allowed,
      check: () => {
        if (!allowed[action]) throw demoError('INVALID_INPUT', `Aksi '${action}' tidak dikenal.`);
        if (!allowed[action].includes(state)) {
          throw demoError('CONFLICT', `VM '${vm.name}' tidak dapat diproses dengan aksi '${action}' saat berstatus ${state}.`);
        }
      },
    };
  }

  async ping() {
    return {
      moduleLoaded: true,
      moduleError: null,
      capabilities: { psVersion: 'demo', elevated: true, hyperVAdminGroup: true, canManage: true, user: 'DEMO\\demo' },
    };
  }

  async snapshot() {
    const now = Date.now();
    const vms = [...this.vms].sort((a, b) => a.name.localeCompare(b.name)).map((vm) => this._vmView(vm, now));
    const assigned = vms.reduce((sum, vm) => sum + vm.memoryAssigned, 0);
    const total = 32 * GB;
    const free = Math.max(1 * GB, total - assigned - 2.5 * GB);
    const loadWave = Math.sin(now / 5000) * 5;
    const cpuLoad = Math.max(3, Math.min(100, Math.round(19 + loadWave + (vms.reduce((s, v) => s + v.cpuUsage, 0) / 8) * 0.25)));
    return {
      host: {
        computerName: `${os.hostname()} (Demo)`,
        osCaption: 'Microsoft Windows 11 Pro - Mode Demo',
        osVersion: '10.0.26100',
        logicalProcessors: os.cpus()?.length || 8,
        cpuLoad,
        memoryTotal: total,
        memoryFree: free,
        lastBootUpTime: new Date(this.hostBoot).toISOString(),
        vmmsStatus: 'Running',
      },
      vms,
    };
  }

  async details(vmName) {
    const vm = this._find(vmName);
    const view = this._vmView(vm);
    return {
      ...view,
      automaticCheckpointsEnabled: vm.automaticCheckpointsEnabled,
      checkpointType: vm.checkpointType,
      automaticStartAction: vm.automaticStartAction,
      automaticStopAction: vm.automaticStopAction,
      disks: [
        {
          controllerType: vm.generation === 1 ? 'IDE' : 'SCSI',
          controllerNumber: 0,
          controllerLocation: 0,
          path: `D:\\Hyper-V\\${vm.name}\\${vm.name}.vhdx`,
          exists: true,
          size: vm.diskGB * GB,
          fileSize: Math.round(vm.diskGB * GB * vm.usedRatio),
          vhdType: 'Dynamic',
        },
      ],
      dvdDrives: vm.isoPath
        ? [{ controllerNumber: 1, controllerLocation: 0, path: vm.isoPath }]
        : [{ controllerNumber: vm.generation === 1 ? 1 : 1, controllerLocation: 0, path: null }],
      checkpoints: vm.checkpoints.map((c) => ({ ...c })),
    };
  }

  async switches() {
    return this.switchList.map((s) => ({ ...s }));
  }

  async action(vmName, action) {
    const vm = this._find(vmName);
    this._actionError(vm, action).check();
    switch (action) {
      case 'start':
        await sleep(900);
        vm.state = 'Running';
        vm.bootAt = Date.now();
        return { message: `VM '${vm.name}' sedang dijalankan.` };
      case 'shutdown':
        await sleep(1000);
        vm.state = 'Off';
        vm.bootAt = null;
        return { message: `Perintah shutdown dikirim ke '${vm.name}'.` };
      case 'turnoff':
        await sleep(600);
        vm.state = 'Off';
        vm.bootAt = null;
        return { message: `VM '${vm.name}' dimatikan paksa.` };
      case 'reset':
        await sleep(900);
        vm.state = 'Running';
        vm.bootAt = Date.now();
        return { message: `VM '${vm.name}' di-reset.` };
      case 'pause':
        await sleep(500);
        vm.state = 'Paused';
        return { message: `VM '${vm.name}' dijeda.` };
      case 'resume':
        await sleep(500);
        vm.state = 'Running';
        return { message: `VM '${vm.name}' dilanjutkan.` };
      case 'save':
        await sleep(900);
        vm.state = 'Saved';
        vm.bootAt = null;
        return { message: `State VM '${vm.name}' disimpan.` };
      default:
        throw demoError('INVALID_INPUT', `Aksi '${action}' tidak dikenal.`);
    }
  }

  async gracefulRestart(vmName) {
    const vm = this._find(vmName);
    if (vm.state !== 'Running') {
      throw demoError('CONFLICT', `VM '${vm.name}' tidak sedang berjalan (status: ${vm.state}).`);
    }
    await sleep(700);
    vm.state = 'Off';
    vm.bootAt = null;
    await sleep(700);
    vm.state = 'Running';
    vm.bootAt = Date.now();
    return { message: `VM '${vm.name}' di-restart.` };
  }

  async checkpoint(op, { vmName, name, id }) {
    const vm = this._find(vmName);
    if (op === 'create') {
      await sleep(800);
      let cpName = typeof name === 'string' ? name.trim() : '';
      if (cpName.length > 100) throw demoError('INVALID_INPUT', 'Nama checkpoint maksimal 100 karakter.');
      if (!cpName) cpName = autoCheckpointName();
      vm.checkpoints.unshift({
        id: crypto.randomUUID(),
        name: cpName,
        snapshotType: 'Standard',
        creationTime: new Date().toISOString(),
        parentId: null,
      });
      return { message: `Checkpoint '${cpName}' dibuat untuk VM '${vm.name}'.`, checkpointName: cpName };
    }
    const cp = vm.checkpoints.find((c) => c.id === String(id || ''));
    if (!cp) throw demoError('NOT_FOUND', 'Checkpoint tidak ditemukan (mungkin sudah dihapus oleh pengguna lain).');
    if (op === 'apply') {
      await sleep(1100);
      vm.bootAt = vm.state === 'Running' ? Date.now() : vm.bootAt;
      return { message: `Checkpoint '${cp.name}' diterapkan ke VM '${vm.name}'.` };
    }
    if (op === 'delete') {
      await sleep(600);
      vm.checkpoints = vm.checkpoints.filter((c) => c !== cp);
      return { message: `Checkpoint '${cp.name}' dihapus dari VM '${vm.name}'.` };
    }
    throw demoError('INVALID_INPUT', `Operasi checkpoint '${op}' tidak dikenal.`);
  }

  async createVm(spec) {
    const name = String(spec?.name || '').trim();
    if (!name) throw demoError('INVALID_INPUT', 'Nama VM wajib diisi.');
    if (this.vms.some((v) => v.name.toLowerCase() === name.toLowerCase())) {
      throw demoError('CONFLICT', `VM dengan nama '${name}' sudah ada.`);
    }
    const sw = String(spec?.switchName || '').trim();
    if (sw && !this.switchList.some((s) => s.name === sw)) {
      throw demoError('NOT_FOUND', `Virtual switch '${sw}' tidak ditemukan.`);
    }
    await sleep(1200);
    const bootNow = Boolean(spec.startAfterCreate);
    const vm = {
      id: crypto.randomUUID(),
      name,
      state: bootNow ? 'Running' : 'Off',
      generation: spec.generation === 1 ? 1 : 2,
      cpuCount: spec.cpuCount,
      memoryStartupMB: spec.memoryMB,
      dynamic: Boolean(spec.dynamicMemory),
      minMB: spec.dynamicMemory ? spec.memoryMinMB : spec.memoryMB,
      maxMB: spec.dynamicMemory ? spec.memoryMaxMB : spec.memoryMB,
      switchName: sw,
      mac: '00155D' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      ips: [],
      notes: '',
      diskGB: spec.diskGB,
      usedRatio: 0.02,
      cpuBase: 9,
      seed: Math.floor(Math.random() * 100),
      version: '9.0',
      bootAt: bootNow ? Date.now() : null,
      checkpoints: [],
      isoPath: spec.isoPath || null,
      automaticCheckpointsEnabled: true,
      checkpointType: 'Production',
      automaticStartAction: 'StartIfRunning',
      automaticStopAction: 'Save',
    };
    this.vms.push(vm);
    return { message: `VM '${name}' berhasil dibuat.`, vmName: name, vhdPath: `D:\\Hyper-V\\${name}\\${name}.vhdx` };
  }

  async deleteVm(vmName, deleteVhds = false) {
    const vm = this._find(vmName);
    if (vm.state !== 'Off') {
      throw demoError('CONFLICT', `VM '${vm.name}' harus dalam keadaan Off sebelum dihapus (status: ${vm.state}).`);
    }
    await sleep(900);
    this.vms = this.vms.filter((v) => v !== vm);
    return {
      message: `VM '${vm.name}' dihapus.${deleteVhds ? ' 1 file VHD dihapus.' : ''}`,
      vmName: vm.name,
      deletedFiles: deleteVhds ? 1 : 0,
      failedFiles: [],
    };
  }

  dispose() {}
}
