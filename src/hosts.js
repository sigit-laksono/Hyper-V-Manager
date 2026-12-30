import { EventEmitter } from 'node:events';
import path from 'node:path';
import { SCRIPTS_DIR, VERSION, normalizeHostConfigs, DEFAULT_HOST } from './config.js';
import { Manager, UserError } from './manager.js';
import { HyperVService, WinrmService } from './hyperv.js';
import { SwitchNetworkService } from './switch-network.js';
import { StorageLocationStore } from './storage-locations.js';

/**
 * Registry daftar host dari konfigurasi. Bila config lama tidak punya `hosts`,
 * otomatis membuat satu host lokal (`local`) agar tetap kompatibel.
 */
export class HostRegistry {
  constructor(config = {}) {
    let hosts;
    try {
      hosts = normalizeHostConfigs(config?.hosts);
    } catch (err) {
      throw new Error(`Invalid host configuration: ${err.message}`, { cause: err });
    }
    this.hosts = hosts;
    const requested = String(config?.defaultHostId ?? '').trim();
    const matched = hosts.find((host) => host.id === requested);
    this.defaultHostId = matched ? matched.id : hosts[0].id;
  }

  get size() {
    return this.hosts.length;
  }

  has(hostId) {
    return this.hosts.some((host) => host.id === hostId);
  }

  get(hostId) {
    const host = this.hosts.find((item) => item.id === hostId);
    if (!host) {
      throw new UserError(`Host '${hostId}' not found.`, 404, { code: 'NOT_FOUND' });
    }
    return host;
  }

  list() {
    return this.hosts.map((host) => ({ ...host }));
  }
}

/**
 * Membuat service Hyper-V sesuai tipe host: `local` (agent PowerShell lokal)
 * atau `winrm` (Invoke-Command ke host remote).
 */
export function createService(hostConfig, options = {}) {
  const scriptsDir = options.scriptsDir || SCRIPTS_DIR;
  const type = String(hostConfig?.type || 'local').toLowerCase();
  if (type === 'local') return new HyperVService(scriptsDir);
  if (type === 'winrm') return new WinrmService(hostConfig, scriptsDir);
  throw new Error(`Unknown host type '${hostConfig?.type}'.`);
}

function pickInjectedService(services, hostId) {
  if (!services) return null;
  if (services instanceof Map) return services.get(hostId) || null;
  if (typeof services === 'object' && Object.prototype.hasOwnProperty.call(services, hostId)) {
    return services[hostId] || null;
  }
  return null;
}

/**
 * Mengelola satu Manager per host. Event `state` dan `vmChanged` diteruskan
 * dengan envelope `hostId`; lock/error/polling tiap host terisolasi karena
 * masing-masing punya Manager dan service sendiri.
 */
export class MultiHostManager extends EventEmitter {
  constructor({
    config = {},
    audit,
    registry = null,
    services = null,
    serviceFactory = null,
    scriptsDir,
    switchNetwork = null,
    switchNetworkPath = null,
    storageLocations = null,
    storageLocationsPath = null,
    logger = console,
  } = {}) {
    super();
    this.config = config;
    this.audit = audit;
    this.registry = registry || new HostRegistry(config);
    this.defaultHostId = this.registry.defaultHostId;
    this.contexts = new Map();
    this.switchNetwork = null;
    this.switchNetworkLogger = logger;
    let localContext = null;
    const locationStore =
      storageLocations ||
      new StorageLocationStore({
        filePath: storageLocationsPath ? path.resolve(storageLocationsPath) : null,
      });
    this.storageLocations = locationStore;

    for (const hostConfig of this.registry.list()) {
      let service = pickInjectedService(services, hostConfig.id);
      if (!service) {
        const factory = serviceFactory || createService;
        service = factory(hostConfig, { scriptsDir: scriptsDir || SCRIPTS_DIR });
      }
      const hostConfigForManager = hostConfig.pollIntervalMs
        ? { ...config, pollIntervalMs: hostConfig.pollIntervalMs }
        : config;
      const manager = new Manager({
        service,
        audit,
        config: hostConfigForManager,
        hostId: hostConfig.id,
        storageLocations: locationStore,
      });
      manager.on('state', (state) => this.emit('state', state));
      manager.on('vmChanged', (vmName) =>
        this.emit('vmChanged', { hostId: hostConfig.id, vmName }),
      );
      manager.on('job', (job) =>
        this.emit('job', { ...job, hostId: job.hostId || hostConfig.id }),
      );
      const context = { config: hostConfig, service, manager };
      this.contexts.set(hostConfig.id, context);
      if (!localContext && String(hostConfig.type || 'local').toLowerCase() === 'local') {
        localContext = context;
      }
    }

    if (switchNetwork) {
      this.switchNetwork = switchNetwork;
    } else if (switchNetworkPath) {
      this.switchNetwork = new SwitchNetworkService({
        filePath: path.resolve(switchNetworkPath),
        localService: localContext?.service || null,
        logger,
      });
    }
    if (this.switchNetwork) {
      for (const context of this.contexts.values()) {
        if (context === localContext) context.manager.setSwitchNetwork(this.switchNetwork);
        else context.manager.setSwitchNetwork(null);
      }
    }
  }

  get isMultiHost() {
    return true;
  }

  get hostIds() {
    return [...this.contexts.keys()];
  }

  getDefaultHostId() {
    return this.defaultHostId;
  }

  managerFor(hostId) {
    const id = hostId == null || hostId === '' ? this.defaultHostId : String(hostId);
    const context = this.contexts.get(id);
    if (!context) {
      throw new UserError(`Host '${id}' not found.`, 404, { code: 'NOT_FOUND' });
    }
    return context.manager;
  }

  contextFor(hostId) {
    const id = hostId == null || hostId === '' ? this.defaultHostId : String(hostId);
    const context = this.contexts.get(id);
    if (!context) {
      throw new UserError(`Host '${id}' not found.`, 404, { code: 'NOT_FOUND' });
    }
    return context;
  }

  hostConfigFor(hostId) {
    return this.contextFor(hostId).config;
  }

  publicHost(hostConfig, managerState) {
    const state = managerState;
    const config = hostConfig;
    return {
      id: config.id,
      name: config.name,
      type: config.type,
      isDefault: config.id === this.defaultHostId,
      computerName: config.computerName || state?.host?.computerName || '',
      useSsl: config.type === 'winrm' ? Boolean(config.useSsl) : undefined,
      agentOk: Boolean(state?.agentOk),
      agentError: state?.agentError ?? null,
      vmCount: Array.isArray(state?.vms) ? state.vms.length : 0,
      updatedAt: state?.updatedAt ?? null,
      version: VERSION,
    };
  }

  getHosts() {
    return this.registry.list().map((hostConfig) => {
      const context = this.contexts.get(hostConfig.id);
      return this.publicHost(hostConfig, context?.manager.getState());
    });
  }

  start() {
    for (const { manager } of this.contexts.values()) manager.start();
    if (this.switchNetwork && !this.switchNetwork.started) {
      this.switchNetwork
        .start()
        .catch((err) =>
          this.switchNetworkLogger?.error?.(
            `[dhcp] Failed to start the built-in DHCP/DNS services: ${err?.message || err}`,
          ),
        );
    }
  }

  stop() {
    for (const { manager } of this.contexts.values()) manager.stop();
    if (this.switchNetwork) {
      try {
        this.switchNetwork.stop();
      } catch {}
    }
  }

  setDemand(count) {
    for (const { manager } of this.contexts.values()) manager.setDemand(count);
  }

  getAllStates() {
    return [...this.contexts.values()].map(({ manager }) => manager.getState());
  }

  getJobs(hostId = null) {
    if (hostId != null && hostId !== '') {
      return this.managerFor(hostId).getJobs();
    }
    return [...this.contexts.values()].flatMap(({ manager }) => manager.getJobs());
  }

  async pollAll(force = false) {
    await Promise.all(
      [...this.contexts.values()].map(({ manager }) => manager.poll(force).catch(() => {})),
    );
  }

  // Proksi default host agar pemanggil lama (single-host) tetap kompatibel.
  getState(hostId = null) {
    return this.managerFor(hostId).getState();
  }

  getMetrics(...args) {
    return this.managerFor(null).getMetrics(...args);
  }
}

export { DEFAULT_HOST };
