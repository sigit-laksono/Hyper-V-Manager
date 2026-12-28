import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  DHCP_LEASE_SECONDS_DEFAULT,
  DHCP_PREFIX_MAX,
  DHCP_PREFIX_MIN,
  DNS_MAX_UPSTREAMS,
} from './limits.js';
import {
  DhcpServer,
  isValidIpv4,
  networkAddress,
  normalizeMac,
  subnetsOverlap,
} from './dhcp.js';
import { DnsForwarder } from './dns.js';

const RESERVED_SWITCH_NAMES = Object.freeze(['default switch', 'wsl (hyper-v firewall)']);
const ADAPTER_CACHE_TTL_MS = 5000;
const NAT_RULE_NAME_RE = /^HVWM-[0-9a-f]{12}$/;

export function isReservedSwitch(name) {
  return RESERVED_SWITCH_NAMES.includes(String(name ?? '').trim().toLowerCase());
}

export function natRuleNameFor(switchName) {
  const hash = createHash('sha1')
    .update(String(switchName ?? '').trim().toLowerCase())
    .digest('hex')
    .slice(0, 12);
  return `HVWM-${hash}`;
}

export function isValidNatRuleName(value) {
  return NAT_RULE_NAME_RE.test(String(value ?? '').trim());
}

export function unsupportedNat(
  reason = 'Built-in NAT and DNS forwarder are only available on the local host.',
) {
  return {
    supported: false,
    enabled: false,
    running: false,
    status: 'unsupported',
    reason,
    error: null,
    ruleName: null,
    network: null,
    config: null,
    dnsForwarder: {
      enabled: false,
      running: false,
      listeningOn: null,
      upstreams: [],
      error: null,
    },
  };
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
    dnsCreateSocket,
    dnsForwarder = null,
    dnsOptions = {},
    getSystemServers,
    now,
    processId = process.pid,
  } = {}) {
    if (!filePath) throw new Error('SwitchNetworkService requires a file path.');
    this.filePath = filePath;
    this.localService = localService;
    this.logger = logger;
    this.processId = processId;
    this.data = { version: 2, switches: {}, leases: {} };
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
    this.dns =
      dnsForwarder ||
      new DnsForwarder({
        ...(dnsCreateSocket ? { createSocket: dnsCreateSocket } : {}),
        ...(typeof getSystemServers === 'function' ? { getSystemServers } : {}),
        ...(dnsOptions || {}),
        logger,
      });
  }

  load() {
    this.data = { version: 2, switches: {}, leases: {} };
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
          const natRaw =
            cfg?.nat && typeof cfg.nat === 'object' && !Array.isArray(cfg.nat) ? cfg.nat : {};
          let nat = { enabled: false, dnsForwarder: false, dnsUpstreams: [], ruleName: null };
          if (natRaw.enabled) {
            const upstreams = [];
            if (Array.isArray(natRaw.dnsUpstreams)) {
              for (const item of natRaw.dnsUpstreams) {
                const upstream = String(item ?? '');
                if (isValidIpv4(upstream) && upstream !== ipAddress && !upstreams.includes(upstream)) {
                  upstreams.push(upstream);
                }
              }
            }
            nat = {
              enabled: true,
              dnsForwarder: natRaw.dnsForwarder !== false,
              dnsUpstreams: upstreams.slice(0, DNS_MAX_UPSTREAMS),
              ruleName: isValidNatRuleName(natRaw.ruleName)
                ? String(natRaw.ruleName).trim()
                : natRuleNameFor(switchName),
            };
          }
          switches[switchName] = {
            switchName,
            ipAddress,
            prefixLength,
            nat,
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
      this.data = { version: 2, switches, leases };
    } catch (err) {
      this.logger?.error?.(
        `[dhcp] Failed to read ${this.filePath}: ${err?.message || err} (starting with an empty configuration).`,
      );
      this.data = { version: 2, switches: {}, leases: {} };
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
      if (cfg.dhcp?.enabled) {
        const leases = this.data.leases[cfg.switchName] || null;
        await this.dhcp.setPool({ ...cfg, ...cfg.dhcp }, { leases });
      }
      if (cfg.nat?.enabled && cfg.nat?.dnsForwarder) {
        await this.dns.setForwarder(cfg.switchName, {
          ipAddress: cfg.ipAddress,
          prefixLength: cfg.prefixLength,
          upstreams: cfg.nat.dnsUpstreams || [],
        });
      }
    }
    await this.dhcp.start();
    await this.dns.start();
    this.started = true;
  }

  stop() {
    this.dhcp.stop();
    this.dns.stop();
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
    const natInput =
      hostNetwork?.nat && typeof hostNetwork.nat === 'object' ? hostNetwork.nat : { enabled: false };
    let nat = { enabled: false, dnsForwarder: false, dnsUpstreams: [], ruleName: null };
    if (natInput.enabled) {
      const upstreams = [];
      if (Array.isArray(natInput.dnsUpstreams)) {
        for (const item of natInput.dnsUpstreams) {
          const upstream = String(item ?? '');
          if (
            isValidIpv4(upstream) &&
            upstream !== String(hostNetwork.ipAddress) &&
            !upstreams.includes(upstream)
          ) {
            upstreams.push(upstream);
          }
        }
      }
      const existingRule = existing?.nat?.ruleName;
      nat = {
        enabled: true,
        dnsForwarder: natInput.dnsForwarder !== false,
        dnsUpstreams: upstreams.slice(0, DNS_MAX_UPSTREAMS),
        ruleName: isValidNatRuleName(natInput.ruleName)
          ? String(natInput.ruleName).trim()
          : isValidNatRuleName(existingRule)
            ? existingRule
            : natRuleNameFor(name),
      };
    }
    const config = {
      switchName: name,
      ipAddress: String(hostNetwork.ipAddress),
      prefixLength: Number(hostNetwork.prefixLength),
      nat,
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
    if (config.dhcp.enabled && nat.enabled) {
      config.dhcp.gateway = config.ipAddress;
      if (nat.dnsForwarder) config.dhcp.dnsServers = [config.ipAddress];
      else config.dhcp.dnsServers = config.dhcp.dnsServers.filter((ip) => ip !== config.ipAddress);
    }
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
    if (nat.enabled && nat.dnsForwarder) {
      await this.dns.setForwarder(name, {
        ipAddress: config.ipAddress,
        prefixLength: config.prefixLength,
        upstreams: nat.dnsUpstreams,
      });
    } else {
      this.dns.removeForwarder(name);
    }
    if (existingKey && existingKey.toLowerCase() !== name.toLowerCase()) {
      this.dns.removeForwarder(existingKey);
      this.dhcp.removePool(existingKey);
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
    this.dns.renameForwarder(oldKey, nextName);
    this._invalidateAdapterCache();
    this.save();
  }

  removeSwitch(name) {
    const key = this._findKey(name);
    if (key) delete this.data.switches[key];
    delete this.data.leases[String(name ?? '')];
    if (key) delete this.data.leases[key];
    this.dhcp.removePool(name);
    this.dns.removeForwarder(name);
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

  checkNat(sw) {
    const name = String(sw?.name ?? '');
    const hostAdapter = sw?.hostAdapter || null;
    if (sw?.switchType !== 'Internal') {
      return {
        supported: false,
        reserved: false,
        reason: 'NAT and DNS forwarding are only available for Internal switches.',
      };
    }
    if (isReservedSwitch(name)) {
      return {
        supported: false,
        reserved: true,
        reason: `Switch '${name}' is managed by Windows and cannot be configured here.`,
      };
    }
    if (!hostAdapter) {
      return {
        supported: false,
        reserved: false,
        reason: `The host adapter for switch '${name}' was not found.`,
      };
    }
    return { supported: true, reserved: false, reason: null };
  }

  describeNat(sw, natRules = []) {
    const name = String(sw?.name ?? '');
    const check = this.checkNat(sw);
    const cfg = this.getConfig(name);
    const natCfg = cfg?.nat || null;
    const enabled = Boolean(natCfg?.enabled);
    const dnsExpected = Boolean(enabled && natCfg?.dnsForwarder);
    const dnsStatus = this.dns.getStatus(name);
    const base = {
      supported: check.supported,
      enabled,
      running: false,
      status: 'disabled',
      reason: check.reason || null,
      error: null,
      ruleName: enabled ? natCfg.ruleName : null,
      network: cfg ? `${networkAddress(cfg.ipAddress, cfg.prefixLength)}/${cfg.prefixLength}` : null,
      config: natCfg
        ? {
            enabled,
            dnsForwarder: Boolean(natCfg.dnsForwarder),
            dnsUpstreams: Array.isArray(natCfg.dnsUpstreams) ? [...natCfg.dnsUpstreams] : [],
          }
        : null,
      dnsForwarder: {
        enabled: dnsExpected,
        running: dnsExpected ? Boolean(dnsStatus.running) : false,
        listeningOn: dnsExpected ? dnsStatus.listeningOn : null,
        upstreams: dnsExpected ? [...dnsStatus.upstreams] : [],
        error: dnsExpected ? dnsStatus.error : null,
      },
    };
    if (!check.supported) return { ...base, status: 'unsupported' };
    if (!cfg) return { ...base, status: 'not-configured' };
    if (!enabled) return base;

    const list = Array.isArray(natRules) ? natRules : [];
    const expectedPrefix = base.network;
    const actual = list.find(
      (rule) => String(rule?.name ?? '').toLowerCase() === natCfg.ruleName.toLowerCase(),
    );
    if (!actual) {
      return {
        ...base,
        status: 'error',
        error: 'Host NAT rule is not active. Save the host network configuration again to recreate it.',
      };
    }
    if (!actual.active) {
      return {
        ...base,
        status: 'error',
        error: `Host NAT rule '${natCfg.ruleName}' is not active.`,
      };
    }
    if (String(actual.prefix ?? '').toLowerCase() !== String(expectedPrefix).toLowerCase()) {
      return {
        ...base,
        status: 'error',
        error: `Host NAT rule uses ${actual.prefix || 'an unknown prefix'}, expected ${expectedPrefix}.`,
      };
    }
    if (dnsExpected && !dnsStatus.running) {
      return {
        ...base,
        status: 'error',
        error: dnsStatus.error || 'The built-in DNS forwarder is not running.',
      };
    }
    return { ...base, running: true, status: 'running' };
  }

  describeSwitch(sw, natRules = []) {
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
      nat: this.describeNat(sw, natRules),
    };
  }

  async sync(switches, { natRules: _natRules = [] } = {}) {
    const list = Array.isArray(switches) ? switches : [];
    const byName = new Map(list.map((sw) => [String(sw?.name ?? '').toLowerCase(), sw]));
    for (const cfg of Object.values(this.data.switches)) {
      const key = cfg.switchName.toLowerCase();
      const sw = byName.get(key);
      if (!cfg.dhcp?.enabled) {
        this.dhcp.removePool(cfg.switchName);
        this._suspended.delete(key);
      } else {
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

      if (cfg.nat?.enabled && cfg.nat?.dnsForwarder) {
        const dnsReason =
          !sw
            ? 'Switch not found.'
            : sw.switchType !== 'Internal'
              ? 'Only Internal switches can be configured.'
              : isReservedSwitch(sw.name)
                ? `Switch '${sw.name}' is managed by Windows.`
                : !sw.hostAdapter
                  ? 'The host adapter for this switch was not found.'
                  : String(sw.hostAdapter.ipAddress || '') !== cfg.ipAddress ||
                      Number(sw.hostAdapter.prefixLength || 0) !== cfg.prefixLength
                    ? `The host adapter IP (${sw.hostAdapter.ipAddress || 'none'}/${sw.hostAdapter.prefixLength || 0}) does not match the NAT configuration.`
                    : null;
        if (dnsReason) {
          this.dns.removeForwarder(cfg.switchName);
        } else if (!this.dns.getStatus(cfg.switchName).enabled) {
          await this.dns.setForwarder(cfg.switchName, {
            ipAddress: cfg.ipAddress,
            prefixLength: cfg.prefixLength,
            upstreams: cfg.nat.dnsUpstreams || [],
          });
        }
      } else {
        this.dns.removeForwarder(cfg.switchName);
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
        nat: { enabled: false, dnsForwarder: true, dnsUpstreams: [] },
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
