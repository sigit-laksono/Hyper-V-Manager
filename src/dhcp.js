import dgram from 'node:dgram';

export const DHCP_MESSAGE = Object.freeze({
  DISCOVER: 1,
  OFFER: 2,
  REQUEST: 3,
  DECLINE: 4,
  ACK: 5,
  NAK: 6,
  RELEASE: 7,
  INFORM: 8,
});

const DHCP_MAGIC_COOKIE = 0x63825363;
const DHCP_HEADER_LENGTH = 240;
const DHCP_MIN_REPLY_LENGTH = 300;
const DHCP_SERVER_PORT = 67;
const DHCP_CLIENT_PORT = 68;
const BROADCAST_FLAG = 0x8000;
const DECLINE_BLOCK_MS = 60 * 60 * 1000;

export function isValidIpv4(value) {
  if (typeof value !== 'string') return false;
  const parts = value.trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    if (part.length > 1 && part.startsWith('0')) return false;
    return Number(part) <= 255;
  });
}

export function ipv4ToInt(value) {
  const parts = String(value).trim().split('.').map(Number);
  return (
    (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0)
  );
}

export function intToIpv4(value) {
  const n = value >>> 0;
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

export function prefixToMaskInt(prefix) {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return 0;
  if (prefix === 0) return 0;
  return (0xffffffff << (32 - prefix)) >>> 0;
}

export function prefixToMask(prefix) {
  return intToIpv4(prefixToMaskInt(prefix));
}

export function networkAddressInt(ipInt, prefix) {
  return (ipInt & prefixToMaskInt(prefix)) >>> 0;
}

export function broadcastAddressInt(ipInt, prefix) {
  return (ipInt | (~prefixToMaskInt(prefix) >>> 0)) >>> 0;
}

export function networkAddress(ip, prefix) {
  return intToIpv4(networkAddressInt(ipv4ToInt(ip), prefix));
}

export function broadcastAddress(ip, prefix) {
  return intToIpv4(broadcastAddressInt(ipv4ToInt(ip), prefix));
}

export function isInSubnet(ip, baseIp, prefix) {
  if (!isValidIpv4(ip) || !isValidIpv4(baseIp)) return false;
  return networkAddressInt(ipv4ToInt(ip), prefix) === networkAddressInt(ipv4ToInt(baseIp), prefix);
}

export function subnetsOverlap(aIp, aPrefix, bIp, bPrefix) {
  if (!isValidIpv4(aIp) || !isValidIpv4(bIp)) return false;
  const aNet = networkAddressInt(ipv4ToInt(aIp), aPrefix);
  const bNet = networkAddressInt(ipv4ToInt(bIp), bPrefix);
  const minMask = prefixToMaskInt(Math.min(aPrefix, bPrefix));
  return ((aNet & minMask) >>> 0) === ((bNet & minMask) >>> 0);
}

export function normalizeMac(value) {
  const hex = String(value ?? '')
    .toUpperCase()
    .replace(/[^0-9A-F]/g, '');
  return hex.length === 12 ? hex : '';
}

function writeIpv4(buf, offset, ip) {
  const n = ipv4ToInt(ip);
  buf[offset] = (n >>> 24) & 255;
  buf[offset + 1] = (n >>> 16) & 255;
  buf[offset + 2] = (n >>> 8) & 255;
  buf[offset + 3] = n & 255;
}

function ipv4Buffer(ip) {
  const buf = Buffer.alloc(4);
  writeIpv4(buf, 0, ip);
  return buf;
}

function readIpv4(buf, offset) {
  return [buf[offset], buf[offset + 1], buf[offset + 2], buf[offset + 3]].join('.');
}

function parseOptions(buf) {
  const options = new Map();
  let i = 0;
  while (i < buf.length) {
    const code = buf[i++];
    if (code === 0) continue;
    if (code === 255) break;
    if (i >= buf.length) break;
    const len = buf[i++];
    if (i + len > buf.length) break;
    if (!options.has(code)) options.set(code, buf.subarray(i, i + len));
    i += len;
  }
  return options;
}

/**
 * Parse paket BOOTP/DHCP dari client. Mengembalikan null untuk paket yang
 * tidak valid atau bukan DHCPREQUEST-family.
 */
export function parseDhcpPacket(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < DHCP_HEADER_LENGTH) return null;
  const op = buf[0];
  const htype = buf[1];
  const hlen = buf[2];
  if (op !== 1 || htype !== 1 || hlen < 1 || hlen > 16) return null;
  if (buf.readUInt32BE(236) !== DHCP_MAGIC_COOKIE) return null;

  const chaddr = Buffer.from(buf.subarray(28, 44));
  const mac = normalizeMac(chaddr.subarray(0, hlen).toString('hex'));
  if (mac.length !== 12 || mac === '000000000000') return null;

  const options = parseOptions(buf.subarray(240));
  const typeBuf = options.get(53);
  if (!typeBuf || typeBuf.length < 1) return null;

  const ipOption = (code) => {
    const raw = options.get(code);
    if (!raw || raw.length < 4) return '';
    const ip = readIpv4(raw, 0);
    return isValidIpv4(ip) ? ip : '';
  };

  const hostnameRaw = options.get(12);
  const hostname = hostnameRaw
    ? hostnameRaw
        .toString('utf8')
        .replace(/\0+$/, '')
        .replace(/[^\x20-\x7e]/g, '')
        .trim()
        .slice(0, 63)
    : '';

  return {
    xid: buf.readUInt32BE(4),
    flags: buf.readUInt16BE(10),
    ciaddr: readIpv4(buf, 12),
    yiaddr: readIpv4(buf, 16),
    giaddr: readIpv4(buf, 24),
    mac,
    chaddr,
    hostname,
    messageType: typeBuf[0],
    requestedIp: ipOption(50),
    serverId: ipOption(54),
    clientId: options.get(61) ? Buffer.from(options.get(61)) : null,
    parameterRequestList: options.get(55) ? Array.from(options.get(55)) : [],
  };
}

export function buildDhcpReply(request, options = {}) {
  const {
    messageType,
    yiaddr = '0.0.0.0',
    serverIp,
    subnetMask = '',
    gateway = '',
    dnsServers = [],
    leaseSeconds = 0,
  } = options;
  if (!request || !isValidIpv4(serverIp)) {
    throw new Error('A valid DHCP server address is required.');
  }

  const buf = Buffer.alloc(DHCP_MIN_REPLY_LENGTH);
  buf[0] = 2; // BOOTREPLY
  buf[1] = 1;
  buf[2] = 6;
  buf[3] = 0;
  buf.writeUInt32BE(request.xid >>> 0, 4);
  buf.writeUInt16BE(0, 8);
  buf.writeUInt16BE(request.flags & 0xffff, 10);
  writeIpv4(buf, 12, request.ciaddr && isValidIpv4(request.ciaddr) ? request.ciaddr : '0.0.0.0');
  writeIpv4(buf, 16, yiaddr);
  writeIpv4(buf, 20, '0.0.0.0');
  writeIpv4(buf, 24, '0.0.0.0');
  if (request.chaddr) request.chaddr.copy(buf, 28, 0, Math.min(16, request.chaddr.length));
  buf.writeUInt32BE(DHCP_MAGIC_COOKIE, 236);

  let offset = DHCP_HEADER_LENGTH;
  const writeOption = (code, data) => {
    if (offset + 2 + data.length > buf.length) return;
    buf[offset++] = code;
    buf[offset++] = data.length;
    data.copy(buf, offset);
    offset += data.length;
  };

  writeOption(53, Buffer.from([messageType]));
  writeOption(54, ipv4Buffer(serverIp));

  if (messageType === DHCP_MESSAGE.OFFER || messageType === DHCP_MESSAGE.ACK) {
    if (leaseSeconds > 0) {
      const lease = Buffer.alloc(4);
      lease.writeUInt32BE(leaseSeconds >>> 0, 0);
      writeOption(51, lease);
      const t1 = Buffer.alloc(4);
      t1.writeUInt32BE(Math.floor(leaseSeconds / 2) >>> 0, 0);
      writeOption(58, t1);
      const t2 = Buffer.alloc(4);
      t2.writeUInt32BE(Math.floor((leaseSeconds * 7) / 8) >>> 0, 0);
      writeOption(59, t2);
    }
    if (isValidIpv4(subnetMask)) writeOption(1, ipv4Buffer(subnetMask));
    if (isValidIpv4(gateway)) writeOption(3, ipv4Buffer(gateway));
    const dns = (Array.isArray(dnsServers) ? dnsServers : []).filter(isValidIpv4);
    if (dns.length > 0) {
      writeOption(6, Buffer.concat(dns.map(ipv4Buffer)));
    }
  }

  buf[offset++] = 255;
  return buf;
}

export class DhcpServer {
  constructor({
    createSocket = (options) => dgram.createSocket(options),
    logger = console,
    now = () => Date.now(),
    onLeaseChange = null,
    resolveSwitchForMac = async () => null,
  } = {}) {
    this.createSocket = createSocket;
    this.logger = logger;
    this.now = now;
    this.onLeaseChange = onLeaseChange;
    this.resolveSwitchForMac = resolveSwitchForMac;
    this.pools = new Map();
    this.senders = new Map();
    this._receiverSeen = new Map();
    this._senderSeen = new Map();
    this.receiver = null;
    this.receiverReady = false;
    this.receiverPromise = null;
    this.error = null;
    this.started = false;
  }

  async setPool(config, { keepLeases = false, leases = null } = {}) {
    const switchName = String(config?.switchName ?? '').trim();
    if (!switchName) throw new Error('A DHCP pool requires a switch name.');
    const key = switchName.toLowerCase();
    const existing = this.pools.get(key);
    const pool = {
      switchName,
      ipAddress: String(config.ipAddress),
      prefixLength: Number(config.prefixLength),
      rangeStart: String(config.rangeStart),
      rangeEnd: String(config.rangeEnd),
      gateway: config.gateway || null,
      dnsServers: Array.isArray(config.dnsServers) ? [...config.dnsServers] : [],
      leaseSeconds: Number(config.leaseSeconds),
      leases: new Map(),
      declined: new Map(),
      suspended: false,
      suspendReason: null,
    };

    if (
      existing &&
      keepLeases &&
      existing.ipAddress === pool.ipAddress &&
      existing.prefixLength === pool.prefixLength
    ) {
      for (const [mac, lease] of existing.leases) {
        if (this._inRange(pool, lease.ipAddress)) pool.leases.set(mac, { ...lease });
      }
    } else if (leases && typeof leases === 'object') {
      for (const [rawMac, lease] of Object.entries(leases)) {
        const mac = normalizeMac(rawMac);
        const ipAddress = String(lease?.ipAddress ?? '');
        if (!mac || !isValidIpv4(ipAddress)) continue;
        pool.leases.set(mac, {
          ipAddress,
          macAddress: mac,
          hostname: String(lease?.hostname ?? ''),
          expiresAt: Number(lease?.expiresAt) || 0,
        });
      }
    }

    this.pools.set(key, pool);
    if (existing && existing.ipAddress !== pool.ipAddress) {
      const stillUsed = [...this.pools.values()].some((item) => item.ipAddress === existing.ipAddress);
      if (!stillUsed) this._closeSender(existing.ipAddress);
    }
    if (this.started) await this._ensureReceiver();
    return pool;
  }

  removePool(switchName) {
    const key = String(switchName ?? '').trim().toLowerCase();
    const pool = this.pools.get(key);
    if (!pool) return;
    this.pools.delete(key);
    const stillUsed = [...this.pools.values()].some((item) => item.ipAddress === pool.ipAddress);
    if (!stillUsed) this._closeSender(pool.ipAddress);
    if (this.pools.size === 0) this._closeReceiver();
  }

  renamePool(oldName, newName) {
    const oldKey = String(oldName ?? '').trim().toLowerCase();
    const pool = this.pools.get(oldKey);
    if (!pool) return;
    const nextName = String(newName ?? '').trim();
    if (!nextName) return;
    this.pools.delete(oldKey);
    pool.switchName = nextName;
    this.pools.set(nextName.toLowerCase(), pool);
  }

  setPoolSuspended(switchName, suspended, reason = null) {
    const pool = this.pools.get(String(switchName ?? '').trim().toLowerCase());
    if (!pool) return;
    pool.suspended = Boolean(suspended);
    pool.suspendReason = suspended ? reason || 'Suspended.' : null;
  }

  hasPool(switchName) {
    return this.pools.has(String(switchName ?? '').trim().toLowerCase());
  }

  isPoolSuspended(switchName) {
    return Boolean(this.pools.get(String(switchName ?? '').trim().toLowerCase())?.suspended);
  }

  getPoolSuspendReason(switchName) {
    return this.pools.get(String(switchName ?? '').trim().toLowerCase())?.suspendReason || null;
  }

  getError() {
    return this.error;
  }

  isRunning() {
    return Boolean(this.receiverReady && this.pools.size > 0 && !this.error);
  }

  listLeases(switchName) {
    const pool = this.pools.get(String(switchName ?? '').trim().toLowerCase());
    if (!pool) return [];
    const now = this.now();
    return [...pool.leases.values()]
      .filter((lease) => lease.expiresAt > now && this._inRange(pool, lease.ipAddress))
      .sort((a, b) => ipv4ToInt(a.ipAddress) - ipv4ToInt(b.ipAddress))
      .map((lease) => ({
        macAddress: lease.macAddress,
        ipAddress: lease.ipAddress,
        hostname: lease.hostname || '',
        expiresAt: new Date(lease.expiresAt).toISOString(),
      }));
  }

  exportLeases() {
    const out = {};
    for (const pool of this.pools.values()) {
      const leases = {};
      for (const [mac, lease] of pool.leases) {
        leases[mac] = {
          ipAddress: lease.ipAddress,
          hostname: lease.hostname || '',
          expiresAt: lease.expiresAt,
        };
      }
      out[pool.switchName] = leases;
    }
    return out;
  }

  async start() {
    this.started = true;
    if (this.pools.size > 0) await this._ensureReceiver();
  }

  stop() {
    this.started = false;
    this._closeReceiver();
    for (const ip of [...this.senders.keys()]) this._closeSender(ip);
  }

  _closeReceiver() {
    const socket = this.receiver;
    this.receiver = null;
    this.receiverReady = false;
    this.receiverPromise = null;
    if (socket) {
      try {
        socket.close();
      } catch {}
    }
  }

  _closeSender(ip) {
    const entry = this.senders.get(ip);
    if (!entry) return;
    this.senders.delete(ip);
    try {
      entry.socket?.close();
    } catch {}
  }

  _ensureReceiver() {
    if (this.receiver && this.receiverReady) return Promise.resolve();
    if (this.receiverPromise) return this.receiverPromise;
    this.receiverPromise = new Promise((resolve) => {
      let socket;
      try {
        socket = this.createSocket({ type: 'udp4', reuseAddr: true });
      } catch (err) {
        this.error = err?.message || String(err);
        this.receiverPromise = null;
        resolve();
        return;
      }
      this.receiver = socket;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (this.receiver === socket) this.receiverPromise = null;
        resolve();
      };
      socket.on('error', (err) => {
        if (this.receiver !== socket) {
          finish();
          return;
        }
        this.error = err?.message || String(err);
        this.receiverReady = false;
        this.logger?.error?.(`[dhcp] Socket error: ${this.error}`);
        finish();
      });
      socket.on('message', (msg) => {
        this._handleSocketPacket(msg, 'receiver');
      });
      try {
        socket.bind({ address: '0.0.0.0', port: DHCP_SERVER_PORT, exclusive: false }, () => {
          if (this.receiver !== socket) {
            try {
              socket.close();
            } catch {}
            finish();
            return;
          }
          try {
            socket.setBroadcast(true);
          } catch {}
          this.receiverReady = true;
          this.error = null;
          finish();
        });
      } catch (err) {
        this.error = err?.message || String(err);
        finish();
      }
    });
    return this.receiverPromise;
  }

  async _ensureSender(ip) {
    const existing = this.senders.get(ip);
    if (existing) {
      await existing.ready;
      return existing.socket || this.receiver;
    }
    const entry = { socket: null, ready: null };
    this.senders.set(ip, entry);
    entry.ready = new Promise((resolve) => {
      let socket;
      try {
        socket = this.createSocket({ type: 'udp4', reuseAddr: true });
      } catch (err) {
        this.logger?.error?.(`[dhcp] Failed to create sender socket: ${err?.message || err}`);
        resolve();
        return;
      }
      entry.socket = socket;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      socket.on('error', (err) => {
        entry.socket = null;
        this.logger?.error?.(`[dhcp] Sender socket error (${ip}): ${err?.message || err}`);
        finish();
      });
      socket.on('message', (msg) => {
        this._handleSocketPacket(msg, 'sender');
      });
      try {
        socket.bind({ address: ip, port: DHCP_SERVER_PORT, exclusive: false }, () => {
          try {
            socket.setBroadcast(true);
          } catch (err) {
            this.logger?.error?.(
              `[dhcp] Failed to enable broadcast on sender socket (${ip}): ${err?.message || err}`,
            );
          }
          finish();
        });
      } catch (err) {
        entry.socket = null;
        this.logger?.error?.(`[dhcp] Failed to bind sender socket (${ip}): ${err?.message || err}`);
        finish();
      }
    });
    await entry.ready;
    return entry.socket || this.receiver;
  }

  _handleSocketPacket(raw, source) {
    const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    const key = buf.toString('base64');
    const now = Date.now();
    const own = source === 'sender' ? this._senderSeen : this._receiverSeen;
    const other = source === 'sender' ? this._receiverSeen : this._senderSeen;
    for (const map of [own, other]) {
      for (const [seenKey, seenAt] of map) {
        if (now - seenAt > 1000) map.delete(seenKey);
      }
    }
    // Broadcast DHCP packets arrive on both the 0.0.0.0 receiver and the
    // per-address sender sockets on Windows; process each packet once.
    if (other.has(key)) {
      other.delete(key);
      return;
    }
    own.set(key, now);
    this._handleMessage(buf).catch((err) => {
      this.logger?.error?.(`[dhcp] Failed to handle packet: ${err?.message || err}`);
    });
  }

  async _handleMessage(raw) {
    try {
      const request = parseDhcpPacket(raw);
      if (!request) return;
      if (request.giaddr !== '0.0.0.0') return;

      let switchName = null;
      try {
        switchName = await this.resolveSwitchForMac(request.mac);
      } catch {
        switchName = null;
      }
      let pool = switchName
        ? this.pools.get(String(switchName).trim().toLowerCase())
        : null;
      if (
        !pool &&
        (request.messageType === DHCP_MESSAGE.RELEASE ||
          request.messageType === DHCP_MESSAGE.DECLINE)
      ) {
        pool = this._findPoolByMac(request.mac);
      }
      if (!pool || pool.suspended) return;

      switch (request.messageType) {
        case DHCP_MESSAGE.DISCOVER:
          await this._handleDiscover(pool, request);
          break;
        case DHCP_MESSAGE.REQUEST:
          await this._handleRequest(pool, request);
          break;
        case DHCP_MESSAGE.DECLINE:
          this._handleDecline(pool, request);
          break;
        case DHCP_MESSAGE.RELEASE:
          this._handleRelease(pool, request);
          break;
        case DHCP_MESSAGE.INFORM:
          await this._sendReply(pool, request, DHCP_MESSAGE.ACK, '0.0.0.0');
          break;
        default:
          break;
      }
    } catch (err) {
      this.logger?.error?.(`[dhcp] Failed to handle packet: ${err?.message || err}`);
    }
  }

  _findPoolByMac(mac) {
    for (const pool of this.pools.values()) {
      if (pool.leases.has(mac)) return pool;
    }
    return null;
  }

  async _handleDiscover(pool, request) {
    const now = this.now();
    const ip = this._allocate(pool, request.mac, now);
    if (!ip) return;
    await this._sendReply(pool, request, DHCP_MESSAGE.OFFER, ip);
  }

  async _handleRequest(pool, request) {
    if (request.serverId && request.serverId !== pool.ipAddress) return;
    const now = this.now();
    const existing = pool.leases.get(request.mac);
    let requested = '';
    if (request.requestedIp) requested = request.requestedIp;
    else if (request.ciaddr && request.ciaddr !== '0.0.0.0') requested = request.ciaddr;
    else if (existing) requested = existing.ipAddress;
    if (!requested) requested = this._allocate(pool, request.mac, now);
    if (!requested) return;

    const inPool = this._inRange(pool, requested);
    const heldByOther = [...pool.leases.values()].some(
      (lease) =>
        lease.ipAddress === requested &&
        lease.macAddress !== request.mac &&
        lease.expiresAt > now,
    );
    if (!inPool || heldByOther) {
      await this._sendReply(pool, request, DHCP_MESSAGE.NAK, '0.0.0.0');
      return;
    }

    this._setLease(pool, request.mac, requested, request.hostname, now);
    await this._sendReply(pool, request, DHCP_MESSAGE.ACK, requested);
  }

  _handleDecline(pool, request) {
    const ip = request.requestedIp || pool.leases.get(request.mac)?.ipAddress || '';
    const now = this.now();
    if (isValidIpv4(ip)) pool.declined.set(ip, now + DECLINE_BLOCK_MS);
    if (pool.leases.delete(request.mac)) this._notifyLeaseChange(pool.switchName);
  }

  _handleRelease(pool, request) {
    if (pool.leases.delete(request.mac)) this._notifyLeaseChange(pool.switchName);
  }

  _notifyLeaseChange(switchName) {
    try {
      const result = this.onLeaseChange?.(switchName);
      if (result && typeof result.catch === 'function') {
        result.catch((err) => {
          this.logger?.error?.(`[dhcp] Failed to save leases: ${err?.message || err}`);
        });
      }
    } catch (err) {
      this.logger?.error?.(`[dhcp] Failed to save leases: ${err?.message || err}`);
    }
  }

  _setLease(pool, mac, ipAddress, hostname, now) {
    for (const [otherMac, lease] of pool.leases) {
      if (otherMac !== mac && lease.ipAddress === ipAddress) pool.leases.delete(otherMac);
    }
    const existing = pool.leases.get(mac);
    pool.leases.set(mac, {
      ipAddress,
      macAddress: mac,
      hostname: String(hostname || existing?.hostname || '').slice(0, 63),
      expiresAt: now + pool.leaseSeconds * 1000,
    });
    this._notifyLeaseChange(pool.switchName);
  }

  _allocate(pool, mac, now) {
    const existing = pool.leases.get(mac);
    if (existing && this._inRange(pool, existing.ipAddress)) return existing.ipAddress;
    const start = ipv4ToInt(pool.rangeStart);
    const end = ipv4ToInt(pool.rangeEnd);
    for (let value = start; value <= end; value++) {
      const candidate = intToIpv4(value);
      if (this._isTaken(pool, candidate, mac, now)) continue;
      return candidate;
    }
    return '';
  }

  _isTaken(pool, ip, mac, now) {
    const declinedUntil = pool.declined.get(ip);
    if (declinedUntil && declinedUntil > now) return true;
    for (const lease of pool.leases.values()) {
      if (lease.ipAddress === ip && lease.macAddress !== mac && lease.expiresAt > now) {
        return true;
      }
    }
    return false;
  }

  _inRange(pool, ip) {
    if (!isValidIpv4(ip)) return false;
    const value = ipv4ToInt(ip);
    return value >= ipv4ToInt(pool.rangeStart) && value <= ipv4ToInt(pool.rangeEnd);
  }

  async _sendReply(pool, request, messageType, yiaddr) {
    const isNak = messageType === DHCP_MESSAGE.NAK;
    const buffer = buildDhcpReply(request, {
      messageType,
      yiaddr,
      serverIp: pool.ipAddress,
      subnetMask: prefixToMask(pool.prefixLength),
      gateway: pool.gateway || '',
      dnsServers: pool.dnsServers,
      leaseSeconds: isNak ? 0 : pool.leaseSeconds,
    });
    const broadcast =
      isNak ||
      messageType === DHCP_MESSAGE.OFFER ||
      request.ciaddr === '0.0.0.0' ||
      (request.flags & BROADCAST_FLAG) !== 0;
    const address = broadcast ? '255.255.255.255' : request.ciaddr;
    const socket = await this._ensureSender(pool.ipAddress);
    if (!socket) return;
    await new Promise((resolve) => {
      try {
        socket.send(buffer, 0, buffer.length, DHCP_CLIENT_PORT, address, (err) => {
          if (err) this.logger?.error?.(`[dhcp] Failed to send reply: ${err.message}`);
          resolve();
        });
      } catch (err) {
        this.logger?.error?.(`[dhcp] Failed to send reply: ${err?.message || err}`);
        resolve();
      }
    });
  }
}
