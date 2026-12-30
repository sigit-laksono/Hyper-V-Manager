import { AgentError } from '../src/hyperv.js';

const MB = 1024 * 1024;
const GB = 1024 * 1024 * 1024;

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function error(code, message) {
  return new AgentError(code, message);
}

function storageSettings(rootPath) {
  const root = String(rootPath || '').replace(/[\\/]+$/, '');
  return {
    rootPath: root,
    virtualMachinePath: `${root}\\VMs`,
    virtualHardDiskPath: `${root}\\Virtual Hard Disks`,
    imagePath: `${root}\\Images`,
    isManagedRoot: Boolean(root),
    volume: { name: 'D:', label: 'VMs', total: 500 * GB, free: 320 * GB, used: 180 * GB },
  };
}

function seedVms(hostId) {
  const now = new Date('2026-01-01T00:00:00.000Z').toISOString();
  return [
    {
      name: 'Web-01',
      generation: 2,
      state: 'Running',
      stateBeforePause: 'Running',
      cpuCount: 2,
      memoryStartupMB: 2048,
      dynamic: false,
      minMB: 512,
      maxMB: 2048,
      switchName: 'Default Switch',
      mac: `00155D${String(hostId).replace(/[^0-9a-f]/gi, '').padEnd(6, '0').slice(0, 6)}01`.toUpperCase(),
      ips: ['192.168.10.21'],
      notes: 'Web server (uji)',
      guestOs: 'Windows Server 2022',
      guestOsType: 'windows',
      diskGB: 40,
      isoPath: null,
      adapterName: 'Ethernet',
      automaticCheckpointsEnabled: true,
      checkpointType: 'Production',
      automaticStartAction: 'StartIfRunning',
      automaticStopAction: 'Save',
      secureBoot: true,
      secureBootTemplate: 'MicrosoftWindows',
      bootOrder: ['HardDrive', 'DvdDrive'],
      uptimeMs: 3600000,
      checkpoints: [
        {
          id: `${hostId}-cp-baseline`,
          name: 'Baseline',
          snapshotType: 'Standard',
          creationTime: now,
          parentId: null,
        },
      ],
      createdAt: now,
    },
    {
      name: 'Db-01',
      generation: 2,
      state: 'Off',
      stateBeforePause: 'Off',
      cpuCount: 4,
      memoryStartupMB: 4096,
      dynamic: true,
      minMB: 1024,
      maxMB: 8192,
      switchName: 'Default Switch',
      mac: `00155D${String(hostId).replace(/[^0-9a-f]/gi, '').padEnd(6, '0').slice(0, 6)}02`.toUpperCase(),
      ips: ['192.168.10.22'],
      notes: 'Database server (uji)',
      diskGB: 80,
      isoPath: null,
      adapterName: 'Ethernet',
      automaticCheckpointsEnabled: true,
      checkpointType: 'Production',
      automaticStartAction: 'StartIfRunning',
      automaticStopAction: 'Save',
      secureBoot: true,
      secureBootTemplate: 'MicrosoftWindows',
      bootOrder: ['HardDrive', 'DvdDrive'],
      uptimeMs: 0,
      checkpoints: [],
      createdAt: now,
    },
  ];
}

/**
 * Layanan Hyper-V tiruan untuk uji multi-host. Setiap instance punya
 * state VM sendiri sehingga dua host uji dapat menguji isolasi state/lock.
 */
export class FakeVmService {
  constructor(hostConfig = {}, options = {}) {
    this.hostConfig = hostConfig;
    this.hostId = String(hostConfig.id || 'fake');
    this.displayName = String(hostConfig.name || hostConfig.id || 'Fake Host');
    this.computerName = String(hostConfig.computerName || this.displayName);
    this.actionDelayMs = Math.max(0, Number(options.actionDelayMs) || Number(hostConfig.actionDelayMs) || 0);
    this.seed = 0;
    this.checkpointSeq = 1;
    this.storageSettings = storageSettings(`D:\\Hyper-V\\${this.hostId}`);
    this.extraImages = new Map();
    this.preparedRoots = new Map();
    this.lastCreateSpec = null;
    this.vms = new Map();
    for (const vm of seedVms(this.hostId)) {
      this.vms.set(vm.name.toLowerCase(), vm);
    }
  }

  async _delay() {
    if (this.actionDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.actionDelayMs));
    }
  }

  _find(vmName) {
    const vm = this.vms.get(String(vmName || '').toLowerCase());
    if (!vm) throw error('NOT_FOUND', `VM '${vmName}' not found.`);
    return vm;
  }

  _view(vm) {
    const running = vm.state === 'Running';
    const assigned = running ? (vm.dynamic ? vm.minMB : vm.memoryStartupMB) * MB : 0;
    const hasGuestData = running || vm.state === 'Paused' || vm.state === 'Saved';
    return {
      id: `fake-${this.hostId}-${vm.name}`,
      name: vm.name,
      state: vm.state,
      status: running ? 'Operating normally' : 'Stopped',
      cpuUsage: running ? 18 : 0,
      memoryAssigned: assigned,
      memoryDemand: running ? Math.round(assigned * 0.6) : 0,
      memoryStartup: vm.memoryStartupMB * MB,
      memoryMinimum: vm.minMB * MB,
      memoryMaximum: vm.maxMB * MB,
      dynamicMemoryEnabled: Boolean(vm.dynamic),
      processorCount: vm.cpuCount,
      uptimeMs: running ? vm.uptimeMs : 0,
      generation: vm.generation,
      version: '9.0',
      notes: vm.notes || '',
      guestOs: hasGuestData ? vm.guestOs || '' : '',
      guestOsType: hasGuestData ? vm.guestOsType || '' : '',
      adapters: (Array.isArray(vm.adapters) && vm.adapters.length > 0
        ? vm.adapters
        : [
            {
              name: vm.adapterName || 'Ethernet',
              switchName: vm.switchName || '',
              macAddress: vm.mac || '',
            },
          ]
      ).map((adapter, index) => ({
        name: adapter.name || (index === 0 ? 'Ethernet' : `Network Adapter ${index + 1}`),
        switchName: adapter.switchName || '',
        macAddress: adapter.macAddress || (index === 0 ? vm.mac || '' : ''),
        status: running ? 'Ok' : 'Disconnected',
        isConnected: running,
        ipAddresses: running ? [...(vm.ips || [])] : [],
      })),
    };
  }

  _details(vm) {
    const view = this._view(vm);
    const gen2 = Number(vm.generation) === 2;
    return {
      ...view,
      automaticCheckpointsEnabled: Boolean(vm.automaticCheckpointsEnabled),
      checkpointType: vm.checkpointType || 'Production',
      automaticStartAction: vm.automaticStartAction || 'StartIfRunning',
      automaticStopAction: vm.automaticStopAction || 'Save',
      secureBoot: gen2 ? Boolean(vm.secureBoot) : false,
      secureBootTemplate: gen2 ? String(vm.secureBootTemplate || '') : '',
      bootOrder: gen2 ? [...(vm.bootOrder || [])] : [],
      disks: [
        {
          controllerType: 'SCSI',
          controllerNumber: 0,
          controllerLocation: 0,
          path: `D:\\Uji\\${this.hostId}\\${vm.name}.vhdx`,
          exists: true,
          size: Number(vm.diskGB) * GB,
          fileSize: Math.round(Number(vm.diskGB) * GB * 0.35),
          vhdType: 'Dynamic',
        },
      ],
      dvdDrives: vm.isoPath
        ? [{ controllerNumber: 1, controllerLocation: 0, path: vm.isoPath }]
        : [],
      checkpoints: clone(vm.checkpoints).map((cp) => ({ ...cp })),
    };
  }

  async ping() {
    return {
      moduleLoaded: true,
      moduleError: null,
      capabilities: { psVersion: 'test', elevated: true, hyperVAdminGroup: true, canManage: true, user: 'test' },
    };
  }

  async snapshot() {
    this.seed += 1;
    const vms = [...this.vms.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((vm) => this._view(vm));
    return {
      host: {
        computerName: this.computerName,
        osCaption: 'Windows Server 2022 (Uji)',
        osVersion: '10.0.20348',
        logicalProcessors: 8,
        cpuLoad: 12 + (this.seed % 5),
        memoryTotal: 16 * GB,
        memoryFree: 8 * GB,
        lastBootUpTime: new Date(Date.now() - 86400000).toISOString(),
        vmmsStatus: 'Running',
        storage: [
          { name: 'C:', label: 'System', total: 200 * GB, free: 120 * GB, used: 80 * GB },
          { name: 'D:', label: 'VMs', total: 500 * GB, free: 320 * GB, used: 180 * GB },
        ],
      },
      vms,
    };
  }

  async details(vmName) {
    return this._details(this._find(vmName));
  }

  async switches() {
    return [
      { name: 'Default Switch', switchType: 'External', netAdapter: 'Ethernet', allowManagementOS: true },
    ];
  }

  async action(vmName, action) {
    const vm = this._find(vmName);
    await this._delay();
    switch (action) {
      case 'start':
        vm.state = 'Running';
        vm.uptimeMs = 0;
        return { message: `VM '${vm.name}' dijalankan.` };
      case 'shutdown':
      case 'turnoff':
        vm.state = 'Off';
        vm.uptimeMs = 0;
        return { message: `VM '${vm.name}' dimatikan.` };
      case 'restart':
      case 'reset':
      case 'resume':
        vm.state = 'Running';
        return { message: `VM '${vm.name}' dijalankan kembali.` };
      case 'pause':
        vm.state = 'Paused';
        return { message: `VM '${vm.name}' dijeda.` };
      case 'save':
        vm.state = 'Saved';
        return { message: `State VM '${vm.name}' disimpan.` };
      default:
        throw error('INVALID_INPUT', `Unknown action '${action}'.`);
    }
  }

  async gracefulRestart(vmName) {
    const vm = this._find(vmName);
    await this._delay();
    vm.state = 'Running';
    return { message: `VM '${vm.name}' di-restart.` };
  }

  async checkpoint(op, { vmName, name, id } = {}) {
    const vm = this._find(vmName);
    await this._delay();
    if (op === 'create') {
      const cp = {
        id: `${this.hostId}-cp-${this.checkpointSeq++}`,
        name: String(name || '').trim() || `Checkpoint ${new Date().toISOString()}`,
        snapshotType: vm.checkpointType || 'Production',
        creationTime: new Date().toISOString(),
        parentId: vm.checkpoints.length ? vm.checkpoints[vm.checkpoints.length - 1].id : null,
      };
      vm.checkpoints.push(cp);
      return { message: `Checkpoint '${cp.name}' was created.`, checkpointName: cp.name, checkpointId: cp.id };
    }
    const idx = vm.checkpoints.findIndex((cp) => String(cp.id) === String(id));
    if (idx === -1) throw error('NOT_FOUND', `Checkpoint '${id}' not found.`);
    if (op === 'apply') {
      const cp = vm.checkpoints[idx];
      return { message: `Checkpoint '${cp.name}' diterapkan.` };
    }
    if (op === 'delete') {
      const [cp] = vm.checkpoints.splice(idx, 1);
      return { message: `Checkpoint '${cp.name}' was deleted.` };
    }
    throw error('INVALID_INPUT', `Unknown checkpoint operation '${op}'.`);
  }

  async getStorageSettings() {
    return { ...this.storageSettings };
  }

  _rootKey(rootPath) {
    return String(rootPath || '').replace(/[\\/]+$/, '').toLowerCase();
  }

  _imagesFor(rootPath) {
    const key = this._rootKey(rootPath);
    if (!key || key === this._rootKey(this.storageSettings.rootPath)) {
      const imagePath = this.storageSettings.imagePath;
      return {
        imagePath,
        images: [
          {
            id: 'ubuntu-server-24.04-lts/disk.vhdx',
            name: 'ubuntu-server-24.04-lts',
            path: `${imagePath}\\ubuntu-server-24.04-lts\\disk.vhdx`,
            sizeBytes: 6 * GB,
            diskSizeGB: 60,
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
          ...(this.extraImages.get(key || this._rootKey(this.storageSettings.rootPath)) || []),
        ],
      };
    }
    return {
      imagePath: `${String(rootPath).replace(/[\\/]+$/, '')}\\Images`,
      images: clone(this.extraImages.get(key) || []),
    };
  }

  async getImages(rootPath = '') {
    await this._delay();
    return this._imagesFor(rootPath);
  }

  async prepareStorageLocation(rootPath) {
    await this._delay();
    const root = String(rootPath || '').trim().replace(/[\\/]+$/, '');
    if (!/^[A-Za-z]:/.test(root)) throw error('INVALID_INPUT', 'Folder root harus berupa path absolut.');
    const letter = root[0].toUpperCase();
    if (letter === 'E') throw error('INVALID_INPUT', 'Drive E: terlalu kecil untuk lokasi VM (minimal 10 GB).');
    const volume = { name: `${letter}:`, label: 'Fake', total: 1000 * GB, free: 400 * GB, used: 600 * GB };
    this.preparedRoots.set(this._rootKey(root), { rootPath: root, volume });
    return { rootPath: root, volume };
  }

  async getStorageLocationFacts(rootPaths) {
    await this._delay();
    return (rootPaths || []).map((rootPath) => {
      const found = this.preparedRoots.get(this._rootKey(rootPath));
      return { rootPath, exists: Boolean(found), volume: found ? found.volume : null };
    });
  }

  async getStorageLocationUsage(rootPath) {
    await this._delay();
    const key = this._rootKey(rootPath);
    const vmNames = [...this.vms.values()]
      .filter((vm) => vm.storageRoot && this._rootKey(vm.storageRoot) === key)
      .map((vm) => vm.name);
    return { vmNames };
  }

  async replicateImage({ imageId, sourceRoot, targetRoot }) {
    await this._delay();
    const source = this._imagesFor(sourceRoot).images.find((item) => item.id === imageId);
    if (!source) throw error('NOT_FOUND', `Image '${imageId}' tidak ditemukan di folder Images.`);
    const targetKey = this._rootKey(targetRoot);
    if (this._imagesFor(targetRoot).images.some((item) => item.id === imageId)) {
      throw error('CONFLICT', `Image '${source.name}' sudah ada di lokasi tujuan.`);
    }
    const list = this.extraImages.get(targetKey) || [];
    list.push({
      ...clone(source),
      path: `${String(targetRoot).replace(/[\\/]+$/, '')}\\Images\\${imageId.replace(/\//g, '\\')}`,
    });
    this.extraImages.set(targetKey, list);
    return { message: `Image '${source.name}' disalin ke '${targetRoot}'.` };
  }

  async setStorageSettings(rootPath) {
    await this._delay();
    this.storageSettings = storageSettings(rootPath);
    return {
      message: `Default storage locations were updated to '${this.storageSettings.rootPath}'.`,
      settings: { ...this.storageSettings },
    };
  }

  async createVm(spec) {
    await this._delay();
    this.lastCreateSpec = clone(spec);
    const key = String(spec.name || '').toLowerCase();
    if (this.vms.has(key)) throw error('CONFLICT', `A VM named '${spec.name}' already exists.`);
    const vm = {
      name: spec.name,
      generation: spec.generation,
      state: spec.startAfterCreate ? 'Running' : 'Off',
      cpuCount: spec.cpuCount,
      memoryStartupMB: spec.memoryMB,
      dynamic: Boolean(spec.dynamicMemory),
      minMB: spec.dynamicMemory ? spec.memoryMinMB : spec.memoryMB,
      maxMB: spec.dynamicMemory ? spec.memoryMaxMB : spec.memoryMB,
      switchName:
        (Array.isArray(spec.networkAdapters) && spec.networkAdapters[0]?.switchName) ||
        spec.switchName ||
        '',
      adapterName: 'Ethernet',
      adapters: Array.isArray(spec.networkAdapters)
        ? spec.networkAdapters.map((adapter, index) => ({
            name: index === 0 ? 'Ethernet' : `Network Adapter ${index + 1}`,
            switchName: adapter.switchName || '',
            macAddress: '',
          }))
        : undefined,
      mac: `00155D${String(this.vms.size + 10).padStart(6, '0')}`,
      ips: [],
      notes: '',
      diskGB: spec.diskGB,
      isoPath: spec.isoPath || null,
      automaticCheckpointsEnabled: true,
      checkpointType: 'Production',
      automaticStartAction: 'StartIfRunning',
      automaticStopAction: 'Save',
      secureBoot: spec.generation === 2 ? spec.secureBoot !== false : false,
      secureBootTemplate: spec.secureBootTemplate || '',
      bootOrder: spec.generation === 2 ? ['HardDrive', 'DvdDrive'] : [],
      uptimeMs: 0,
      checkpoints: [],
      createdAt: new Date().toISOString(),
      storageRoot: spec.locationRoot || '',
    };
    this.vms.set(key, vm);
    return { vmName: vm.name, message: `VM '${vm.name}' was created.` };
  }

  async updateVmConfig(vmName, patch = {}) {
    const vm = this._find(vmName);
    await this._delay();
    const oldKey = vm.name.toLowerCase();
    let newName = vm.name;
    if (patch.renameTo) {
      const targetKey = String(patch.renameTo).toLowerCase();
      if (targetKey !== oldKey && this.vms.has(targetKey)) {
        throw error('CONFLICT', `A VM named '${patch.renameTo}' already exists.`);
      }
      this.vms.delete(oldKey);
      vm.name = patch.renameTo;
      newName = vm.name;
      this.vms.set(vm.name.toLowerCase(), vm);
    }
    if (patch.cpuCount !== undefined) vm.cpuCount = patch.cpuCount;
    if (patch.memoryMB !== undefined) vm.memoryStartupMB = patch.memoryMB;
    if (patch.dynamicMemory !== undefined) vm.dynamic = Boolean(patch.dynamicMemory);
    if (patch.memoryMinMB !== undefined) vm.minMB = patch.memoryMinMB;
    if (patch.memoryMaxMB !== undefined) vm.maxMB = patch.memoryMaxMB;
    if (patch.notes !== undefined) vm.notes = patch.notes;
    if (patch.automaticStartAction !== undefined) vm.automaticStartAction = patch.automaticStartAction;
    if (patch.automaticStopAction !== undefined) vm.automaticStopAction = patch.automaticStopAction;
    if (patch.automaticCheckpointsEnabled !== undefined) {
      vm.automaticCheckpointsEnabled = Boolean(patch.automaticCheckpointsEnabled);
    }
    if (patch.checkpointType !== undefined) vm.checkpointType = patch.checkpointType;
    if (Array.isArray(patch.networkAdapters)) {
      const current = Array.isArray(vm.adapters) && vm.adapters.length > 0
        ? vm.adapters
        : [{ name: vm.adapterName || 'Ethernet', switchName: vm.switchName || '', macAddress: vm.mac || '' }];
      const next = [];
      let counter = current.length + 1;
      for (const desired of patch.networkAdapters) {
        if (desired.name) {
          const existing = current.find(
            (adapter) => String(adapter.name).toLowerCase() === String(desired.name).toLowerCase(),
          );
          if (!existing) throw error('NOT_FOUND', `Adapter '${desired.name}' not found.`);
          next.push({ ...existing, switchName: desired.switchName || '' });
        } else {
          next.push({
            name: `Network Adapter ${counter}`,
            switchName: desired.switchName || '',
            macAddress: '',
          });
          counter += 1;
        }
      }
      vm.adapters = next;
      vm.adapterName = next[0]?.name || 'Ethernet';
      vm.switchName = next[0]?.switchName || '';
    }
    if (patch.adapterName !== undefined) vm.adapterName = patch.adapterName;
    if (patch.switchName !== undefined) vm.switchName = patch.switchName;
    if (patch.isoPath !== undefined) vm.isoPath = patch.isoPath || null;
    if (patch.secureBoot !== undefined) vm.secureBoot = Boolean(patch.secureBoot);
    if (patch.secureBootTemplate !== undefined) vm.secureBootTemplate = patch.secureBootTemplate;
    if (patch.bootOrder !== undefined) vm.bootOrder = [...patch.bootOrder];
    return { message: `VM '${newName}' settings were updated.`, vmName: newName };
  }

  async deleteVm(vmName, deleteVhds = false) {
    const vm = this._find(vmName);
    await this._delay();
    this.vms.delete(vm.name.toLowerCase());
    return {
      message: `VM '${vm.name}' was deleted${deleteVhds ? ' with its disk files' : ''}.`,
    };
  }

  dispose() {}
}
