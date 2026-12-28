import fs from 'node:fs';
import path from 'node:path';
import {
  DHCP_LEASE_SECONDS_DEFAULT,
  DHCP_PREFIX_MAX,
  DHCP_PREFIX_MIN,
} from './limits.js';
import {
  DhcpServer,
  isValidIpv4,
  normalizeMac,
  subnetsOverlap,
} from './dhcp.js';

const RESERVED_SWITCH_NAMES = Object.freeze(['default switch', 'wsl (hyper-v firewall)']);
const ADAPTER_CACHE_TTL_MS = 5000;

export function isReservedSwitch(name) {
  return RESERVED_SWITCH_NAMES.includes(String(name ?? '').trim().toLowerCase());
}

export function unsupportedDhcp(reason = 'Built-in DHCP is only available on the local host.') {
  return {
    supported: false,
    dhcpAvailable: false,
    reserved: false,
    running: false,
    status: 'unsupported',
    reason,
    error: null,
    config: null,
    leases: [],
  };
}

/**
 * Menyimpan konfigurasi IP host + DHCP per switch dan menjalankan DHCPv4
 * bawaan untuk host lokal. File JSON ditulis atomik agar aman saat restart.
 */
export class SwitchNetworkService {
  constructor({
    filePath,
    localService = null,
    logger = console,
    createSocket,
    now,
    processId = process.pid,
  } = {}) {
    if (!filePath) throw new Error('SwitchNetworkService requires a file path.');
    this.filePath = filePath;
    this.localService = localService;
    this.logger = logger;
    this.processId = processId;
    this.data = { version: 1, switches: {}, leases: {} };
    this.started = false;
    this._adapterMap = null;
    this._adapterMapAt = 0;
    this._suspended = new Map();
    this.dhcp = new DhcpServer({
      createSocket,
      logger,
      now,
      onLeaseChange: () => this._persistLeases(),
      resolveSwitchForMac: (mac) => this.resolveSwitchForMac(mac),
    });
  }

  load() {
    this.data = { version: 1, switches: {}, leases: {} };
    if (!this.filePath || !fs.existsSync(this.filePath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('File content must be a JSON object.');
      }
      const switches = {};
      if (raw.switches && typeof raw.switches === 'object' && !Array.isArray(raw.switches)) {
        for (const [key, cfg] of Object.entries(raw.switches)) {
          const switchName = String(cfg?.switchName ?? key ?? '').trim();
          if (!switchName) continue;
          const ipAddress = String(cfg?.ipAddress ?? '');
          const prefixLength = Number(cfg?.prefixLength);
          if (!isValidIpv4(ipAddress)) continue;
          if (
            !Number.isInteger(prefixLength) ||
            prefixLength < DHCP_PREFIX_MIN ||
            prefixLength > DHCP_PREFIX_MAX
          ) {
            continue;
          }
          const dhcpRaw = cfg?.dhcp && typeof cfg.dhcp === 'object' ? cfg.dhcp : {};
          const rangeStart = String(dhcpRaw.rangeStart ?? '');
          const rangeEnd = String(dhcpRaw.rangeEnd ?? '');
          const enabled =
            Boolean(dhcpRaw.enabled) && isValidIpv4(rangeStart) && isValidIpv4(rangeEnd);
          const leaseSeconds = Number(dhcpRaw.leaseSeconds);
          switches[switchName] = {
            switchName,
            ipAddress,
            prefixLength,
            dhcp: enabled
              ? {
                  enabled: true,
                  rangeStart,
                  rangeEnd,
                  gateway: isValidIpv4(String(dhcpRaw.gateway ?? ''))
                    ? String(dhcpRaw.gateway)
                    : null,
                  dnsServers: Array.isArray(dhcpRaw.dnsServers)
                    ? dhcpRaw.dnsServers.filter(isValidIpv4).slice(0, 3)
                    : [],
                  leaseSeconds:
                    Number.isFinite(leaseSeconds) && leaseSeconds > 0
                      ? leaseSeconds
                      : DHCP_LEASE_SECONDS_DEFAULT,
                }
              : { enabled: false },
          };
        }
      }
      const leases = {};
      if (raw.leases && typeof raw.leases === 'object' && !Array.isArray(raw.leases)) {
        for (const [switchName, entries] of Object.entries(raw.leases)) {
          if (!entries || typeof entries !== 'object' || Array.isArray(entries)) continue;
          const clean = {};
          for (const [mac, lease] of Object.entries(entries)) {
            const ipAddress = String(lease?.ipAddress ?? '');
            const normalized = normalizeMac(mac);
            if (!normalized || !isValidIpv4(ipAddress)) continue;
            clean[normalized] = {
              ipAddress,
              hostname: String(lease?.hostname ?? ''),
              expiresAt: Number(lease?.expiresAt) || 0,
            };
          }
          leases[switchName] = clean;
        }
      }
      this.data = { version: 1, switches, leases };
    } catch (err) {
      this.logger?.error?.(
        `[dhcp] Failed to read ${this.filePath}: ${err?.message || err} (starting with an empty configuration).`,
      );
      this.data = { version: 1, switches: {}, leases: {} };
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  async start() {
    if (this.started) return;
    this.load();
    for (const cfg of Object.values(this.data.switches)) {
      if (!cfg.dhcp?.enabled) continue;
      const leases = this.data.leases[cfg.switchName] || null;
      await this.dhcp.setPool({ ...cfg, ...cfg.dhcp }, { leases });
    }
    await this.dhcp.start();
    this.started = true;
  }

  stop() {
    this.dhcp.stop();
    this.started = false;
  }

  getConfig(name) {
    const key = this._findKey(name);
    return key ? this.data.switches[key] : null;
  }

  listConfigs() {
    return Object.values(this.data.switches).map((cfg) => JSON.parse(JSON.stringify(cfg)));
  }

  async applyPool(switchName, hostNetwork) {
    const name = String(switchName ?? '').trim();
    if (!name) throw new Error('Switch name is required.');
    const existingKey = this._findKey(name);
    const existing = existingKey ? this.data.switches[existingKey] : null;
    if (existingKey && existingKey !== name) delete this.data.switches[existingKey];

    const dhcpInput = hostNetwork?.dhcp || { enabled: false };
    const config = {
      switchName: name,
      ipAddress: String(hostNetwork.ipAddress),
      prefixLength: Number(hostNetwork.prefixLength),
      dhcp: dhcpInput.enabled
        ? {
            enabled: true,
            rangeStart: String(dhcpInput.rangeStart),
            rangeEnd: String(dhcpInput.rangeEnd),
            gateway: dhcpInput.gateway || null,
            dnsServers: Array.isArray(dhcpInput.dnsServers) ? [...dhcpInput.dnsServers] : [],
            leaseSeconds: Number(dhcpInput.leaseSeconds) || DHCP_LEASE_SECONDS_DEFAULT,
          }
        : { enabled: false },
    };
    this.data.switches[name] = config;

    if (config.dhcp.enabled) {
      const sameSubnet = Boolean(
        existing &&
          existing.ipAddress === config.ipAddress &&
          existing.prefixLength === config.prefixLength,
      );
      const leases = sameSubnet
        ? this.data.leases[name] || (existingKey ? this.data.leases[existingKey] : null)
        : null;
      await this.dhcp.setPool({ ...config, ...config.dhcp }, { keepLeases: sameSubnet, leases });
      this.dhcp.setPoolSuspended(name, false, null);
    } else {
      this.dhcp.removePool(name);
    }
    this._suspended.delete(name.toLowerCase());
    this.data.leases = this.dhcp.exportLeases();
    this._invalidateAdapterCache();
    this.save();
  }

  renameSwitch(oldName, newName) {
    const nextName = String(newName ?? '').trim();
    if (!nextName) return;
    const oldKey = this._findKey(oldName);
    if (!oldKey) {
      this.dhcp.renamePool(oldName, nextName);
      return;
    }
    if (oldKey === nextName) return;
    const cfg = this.data.switches[oldKey];
    delete this.data.switches[oldKey];
    cfg.switchName = nextName;
    this.data.switches[nextName] = cfg;
    if (this.data.leases[oldKey]) {
      this.data.leases[nextName] = this.data.leases[oldKey];
      delete this.data.leases[oldKey];
    }
    this.dhcp.renamePool(oldKey, nextName);
    this._invalidateAdapterCache();
    this.save();
  }

  removeSwitch(name) {
    const key = this._findKey(name);
    if (key) delete this.data.switches[key];
    delete this.data.leases[String(name ?? '')];
    if (key) delete this.data.leases[key];
    this.dhcp.removePool(name);
    this._suspended.delete(String(name ?? '').trim().toLowerCase());
    this._invalidateAdapterCache();
    this.save();
  }

  _findKey(name) {
    const key = String(name ?? '').trim().toLowerCase();
    if (!key) return null;
    for (const existing of Object.keys(this.data.switches)) {
      if (existing.toLowerCase() === key) return existing;
    }
    return null;
  }

  _persistLeases() {
    try {
      this.data.leases = this.dhcp.exportLeases();
      this.save();
    } catch (err) {
      this.logger?.error?.(`[dhcp] Failed to save leases: ${err?.message || err}`);
    }
  }

  _invalidateAdapterCache() {
    this._adapterMap = null;
    this._adapterMapAt = 0;
  }

  checkSwitch(sw) {
    const name = String(sw?.name ?? '');
    const hostAdapter = sw?.hostAdapter || null;
    if (sw?.switchType !== 'Internal') {
      return {
        supported: false,
        dhcpAvailable: false,
        reserved: false,
        reason: 'Host network configuration is only available for Internal switches.',
        externalListeners: [],
      };
    }
    if (isReservedSwitch(name)) {
      return {
        supported: false,
        dhcpAvailable: false,
        reserved: true,
        reason: `Switch '${name}' is managed by Windows and cannot be configured here.`,
        externalListeners: [],
      };
    }
    if (!hostAdapter) {
      return {
        supported: false,
        dhcpAvailable: false,
        reserved: false,
        reason: `The host adapter for switch '${name}' was not found.`,
        externalListeners: [],
      };
    }
    const externalListeners = this._externalListeners(hostAdapter);
    return {
      supported: true,
      dhcpAvailable: externalListeners.length === 0,
      reserved: false,
      reason:
        externalListeners.length > 0
          ? 'Another DHCP server is already using this host address.'
          : null,
      externalListeners,
    };
  }

  _externalListeners(hostAdapter) {
    const listeners = Array.isArray(hostAdapter?.udp67Listeners) ? hostAdapter.udp67Listeners : [];
    const targetIp = String(hostAdapter?.ipAddress || '');
    return listeners.filter((item) => {
      const address = String(item?.address || '');
      const pid = Number(item?.pid || 0);
      if (address !== '0.0.0.0' && address !== targetIp) return false;
      if (pid > 0 && pid === this.processId) return false;
      return true;
    });
  }

  describeSwitch(sw) {
    const name = String(sw?.name ?? '');
    const check = this.checkSwitch(sw);
    const cfg = this.getConfig(name);
    const key = name.toLowerCase();
    const poolExists = this.dhcp.hasPool(name);
    const suspendedReason =
      this._suspended.get(key) ||
      (poolExists ? this.dhcp.getPoolSuspendReason(name) : null);
    let status;
    let error = null;
    let running = false;

    if (!check.supported) status = check.reserved ? 'reserved' : 'unsupported';
    else if (!check.dhcpAvailable) status = 'external';
    else if (!cfg) status = 'not-configured';
    else if (!cfg.dhcp?.enabled) status = 'disabled';
    else if (suspendedReason) {
      status = 'error';
      error = suspendedReason;
    } else if (this.dhcp.getError()) {
      status = 'error';
      error = this.dhcp.getError();
    } else if (poolExists && this.dhcp.isRunning()) {
      status = 'running';
      running = true;
    } else status = 'stopped';

    const config = cfg
      ? {
          ipAddress: cfg.ipAddress,
          prefixLength: cfg.prefixLength,
          enabled: Boolean(cfg.dhcp?.enabled),
          rangeStart: cfg.dhcp?.rangeStart || '',
          rangeEnd: cfg.dhcp?.rangeEnd || '',
          gateway: cfg.dhcp?.gateway || null,
          dnsServers: Array.isArray(cfg.dhcp?.dnsServers) ? [...cfg.dhcp.dnsServers] : [],
          leaseSeconds: cfg.dhcp?.leaseSeconds || 0,
        }
      : null;

    return {
      supported: check.supported,
      dhcpAvailable: check.dhcpAvailable,
      reserved: check.reserved,
      running,
      status,
      reason: check.reason || error || null,
      error,
      config,
      leases: this._attachVmNames(this.dhcp.listLeases(name)),
    };
  }

  async sync(switches) {
    const list = Array.isArray(switches) ? switches : [];
    const byName = new Map(list.map((sw) => [String(sw?.name ?? '').toLowerCase(), sw]));
    for (const cfg of Object.values(this.data.switches)) {
      const key = cfg.switchName.toLowerCase();
      if (!cfg.dhcp?.enabled) {
        this.dhcp.removePool(cfg.switchName);
        this._suspended.delete(key);
        continue;
      }
      const sw = byName.get(key);
      let reason = null;
      if (!sw) reason = 'Switch not found.';
      else if (sw.switchType !== 'Internal') reason = 'Only Internal switches can be configured.';
      else if (isReservedSwitch(sw.name)) reason = `Switch '${sw.name}' is managed by Windows.`;
      else if (!sw.hostAdapter) reason = 'The host adapter for this switch was not found.';
      else if (
        String(sw.hostAdapter.ipAddress || '') !== cfg.ipAddress ||
        Number(sw.hostAdapter.prefixLength || 0) !== cfg.prefixLength
      ) {
        reason = `The host adapter IP (${sw.hostAdapter.ipAddress || 'none'}/${sw.hostAdapter.prefixLength || 0}) does not match the DHCP configuration.`;
      } else if (this._externalListeners(sw.hostAdapter).length > 0) {
        reason = 'Another DHCP server is already using this host address.';
      }

      if (reason) {
        this._suspended.set(key, reason);
        this.dhcp.setPoolSuspended(cfg.switchName, true, reason);
      } else {
        this._suspended.delete(key);
        this.dhcp.setPoolSuspended(cfg.switchName, false, null);
      }
    }
  }

  getSuggestion(switches) {
    const existing = [];
    for (const sw of Array.isArray(switches) ? switches : []) {
      const ha = sw?.hostAdapter;
      if (!ha) continue;
      const addresses =
        Array.isArray(ha.addresses) && ha.addresses.length > 0
          ? ha.addresses
          : ha.ipAddress
            ? [{ address: ha.ipAddress, prefixLength: ha.prefixLength }]
            : [];
      for (const item of addresses) {
        const prefix = Number(item?.prefixLength);
        if (isValidIpv4(String(item?.address ?? '')) && Number.isInteger(prefix) && prefix >= 0 && prefix <= 32) {
          existing.push({ ip: String(item.address), prefix });
        }
      }
    }
    for (const cfg of Object.values(this.data.switches)) {
      existing.push({ ip: cfg.ipAddress, prefix: cfg.prefixLength });
    }
    const candidates = [];
    for (let third = 50; third <= 250; third++) candidates.push(`192.168.${third}.1`);
    for (let third = 10; third <= 49; third++) candidates.push(`192.168.${third}.1`);
    for (const ip of candidates) {
      if (existing.some((item) => subnetsOverlap(ip, 24, item.ip, item.prefix))) continue;
      const parts = ip.split('.');
      return {
        ipAddress: ip,
        prefixLength: 24,
        rangeStart: `${parts[0]}.${parts[1]}.${parts[2]}.100`,
        rangeEnd: `${parts[0]}.${parts[1]}.${parts[2]}.200`,
        gateway: null,
        dnsServers: [],
        leaseSeconds: DHCP_LEASE_SECONDS_DEFAULT,
      };
    }
    return null;
  }

  async resolveSwitchForMac(mac) {
    const normalized = normalizeMac(mac);
    if (!normalized) return null;
    let map = await this._getAdapterMap(false);
    let entry = map.get(normalized);
    if (!entry) {
      map = await this._getAdapterMap(true);
      entry = map.get(normalized);
    }
    return entry?.switchName || null;
  }

  async _getAdapterMap(force) {
    const now = Date.now();
    if (!force && this._adapterMap && now - this._adapterMapAt < ADAPTER_CACHE_TTL_MS) {
      return this._adapterMap;
    }
    if (!this.localService || typeof this.localService.adapterMap !== 'function') {
      return new Map();
    }
    const list = await this.localService.adapterMap();
    const map = new Map();
    for (const item of Array.isArray(list) ? list : []) {
      const mac = normalizeMac(item?.macAddress);
      const switchName = String(item?.switchName ?? '').trim();
      if (!mac || mac === '000000000000' || !switchName) continue;
      map.set(mac, { switchName, vmName: String(item?.vmName ?? '') });
    }
    this._adapterMap = map;
    this._adapterMapAt = Date.now();
    return map;
  }

  _attachVmNames(leases) {
    if (!this._adapterMap) return leases;
    return leases.map((lease) => ({
      ...lease,
      vmName: this._adapterMap.get(normalizeMac(lease.macAddress))?.vmName || '',
    }));
  }
}
