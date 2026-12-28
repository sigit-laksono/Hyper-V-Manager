import dgram from 'node:dgram';
import dns from 'node:dns';
import { randomBytes } from 'node:crypto';
import { isInSubnet, isValidIpv4 } from './dhcp.js';

export const DNS_PORT = 53;
export const DNS_MAX_PACKET = 4096;
export const DNS_UPSTREAM_TIMEOUT_MS = 3000;
export const DNS_CLIENT_TIMEOUT_MS = 5000;
export const DNS_PENDING_MAX = 256;
export const DNS_FALLBACK_UPSTREAMS = Object.freeze(['1.1.1.1', '8.8.8.8']);

function buildServfail(query) {
  const questionCount = query.length >= 6 ? query.readUInt16BE(4) : 0;
  let offset = 12;
  for (let i = 0; i < questionCount; i++) {
    let guard = 0;
    while (offset < query.length && guard < 256) {
      const len = query[offset];
      if (len === 0) {
        offset += 1;
        break;
      }
      if ((len & 0xc0) === 0xc0) {
        offset += 2;
        break;
      }
      offset += len + 1;
      guard += 1;
    }
    if (offset + 4 > query.length) {
      offset = query.length;
      break;
    }
    offset += 4;
  }
  const end = Math.min(offset, query.length);
  const out = Buffer.alloc(Math.max(12, end));
  query.copy(out, 0, 0, Math.min(query.length, 12));
  out[2] = 0x80 | (query[2] & 0x79);
  out[3] = 0x80 | 0x02;
  out.writeUInt16BE(0, 6);
  out.writeUInt16BE(0, 8);
  out.writeUInt16BE(0, 10);
  if (end > 12) query.copy(out, 12, 12, end);
  return out;
}

export class DnsForwarder {
  constructor({
    createSocket = (options) => dgram.createSocket(options),
    logger = console,
    getSystemServers = () => dns.getServers(),
    fallbackUpstreams = DNS_FALLBACK_UPSTREAMS,
    maxPending = DNS_PENDING_MAX,
    upstreamTimeoutMs = DNS_UPSTREAM_TIMEOUT_MS,
    queryTimeoutMs = DNS_CLIENT_TIMEOUT_MS,
  } = {}) {
    this.createSocket = createSocket;
    this.logger = logger;
    this.getSystemServers = getSystemServers;
    this.fallbackUpstreams = Array.isArray(fallbackUpstreams)
      ? fallbackUpstreams.filter(isValidIpv4)
      : [...DNS_FALLBACK_UPSTREAMS];
    this.maxPending = maxPending;
    this.upstreamTimeoutMs = upstreamTimeoutMs;
    this.queryTimeoutMs = queryTimeoutMs;
    this.pools = new Map();
    this.started = false;
  }

  async setForwarder(switchName, { ipAddress, prefixLength, upstreams = [] } = {}) {
    const name = String(switchName ?? '').trim();
    if (!name) throw new Error('A DNS forwarder requires a switch name.');
    if (!isValidIpv4(String(ipAddress ?? ''))) {
      throw new Error('A DNS forwarder requires a valid IPv4 address.');
    }
    const key = name.toLowerCase();
    let pool = this.pools.get(key);
    const cleanUpstreams = (Array.isArray(upstreams) ? upstreams : []).filter(isValidIpv4);
    if (pool && pool.ipAddress !== ipAddress) {
      this._closePool(pool);
      pool = null;
    }
    if (!pool) {
      pool = {
        switchName: name,
        ipAddress: String(ipAddress),
        prefixLength: Number(prefixLength) || 24,
        upstreams: cleanUpstreams,
        listener: null,
        listenerReady: false,
        listenerPromise: null,
        upstreamSocket: null,
        upstreamReady: null,
        pending: new Map(),
        error: null,
      };
      this.pools.set(key, pool);
    } else {
      pool.switchName = name;
      pool.prefixLength = Number(prefixLength) || pool.prefixLength;
      pool.upstreams = cleanUpstreams;
    }
    if (this.started) await this._ensureListener(pool);
    return pool;
  }

  removeForwarder(switchName) {
    const key = String(switchName ?? '').trim().toLowerCase();
    const pool = this.pools.get(key);
    if (!pool) return;
    this._closePool(pool);
    this.pools.delete(key);
  }

  renameForwarder(oldName, newName) {
    const oldKey = String(oldName ?? '').trim().toLowerCase();
    const pool = this.pools.get(oldKey);
    if (!pool) return;
    const nextName = String(newName ?? '').trim();
    if (!nextName) return;
    this.pools.delete(oldKey);
    pool.switchName = nextName;
    this.pools.set(nextName.toLowerCase(), pool);
  }

  async start() {
    this.started = true;
    for (const pool of this.pools.values()) {
      await this._ensureListener(pool);
    }
  }

  stop() {
    this.started = false;
    for (const pool of this.pools.values()) this._closePool(pool);
  }

  getStatus(switchName) {
    const key = String(switchName ?? '').trim().toLowerCase();
    const pool = this.pools.get(key);
    if (!pool) {
      return {
        enabled: false,
        running: false,
        listeningOn: null,
        upstreams: [],
        error: null,
      };
    }
    return {
      enabled: true,
      running: Boolean(pool.listenerReady && !pool.error),
      listeningOn: pool.listenerReady ? pool.ipAddress : null,
      upstreams: this._resolveUpstreams(pool),
      error: pool.error,
    };
  }

  _resolveUpstreams(pool) {
    const ownIp = String(pool.ipAddress || '');
    const custom = (Array.isArray(pool.upstreams) ? pool.upstreams : []).filter(
      (ip) => isValidIpv4(ip) && ip !== ownIp,
    );
    if (custom.length > 0) return [...new Set(custom)];
    let system;
    try {
      system = (this.getSystemServers() || [])
        .map((item) => String(item ?? '').trim())
        .filter((ip) => isValidIpv4(ip) && ip !== ownIp);
    } catch {
      system = [];
    }
    const merged = [...new Set([...system, ...this.fallbackUpstreams])];
    return merged;
  }

  _ensureListener(pool) {
    if (pool.listener && pool.listenerReady) return Promise.resolve();
    if (pool.listenerPromise) return pool.listenerPromise;
    if (pool.listener && !pool.listenerReady) {
      try {
        pool.listener.close();
      } catch {}
      pool.listener = null;
    }
    pool.listenerPromise = new Promise((resolve) => {
      let socket;
      try {
        socket = this.createSocket({ type: 'udp4', reuseAddr: false });
      } catch (err) {
        pool.error = err?.message || String(err);
        pool.listenerPromise = null;
        resolve();
        return;
      }
      pool.listener = socket;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (pool.listener === socket || pool.listener === null) pool.listenerPromise = null;
        resolve();
      };
      socket.on('error', (err) => {
        if (pool.listener !== socket) {
          finish();
          return;
        }
        pool.error = err?.message || String(err);
        pool.listenerReady = false;
        pool.listener = null;
        this.logger?.error?.(
          `[dns] Socket error (${pool.ipAddress}:${DNS_PORT}): ${pool.error}`,
        );
        try {
          socket.close();
        } catch {}
        finish();
      });
      socket.on('message', (msg, rinfo) => {
        if (pool.listener !== socket) return;
        this._handleQuery(pool, msg, rinfo).catch((err) => {
          this.logger?.error?.(`[dns] Failed to forward query: ${err?.message || err}`);
        });
      });
      try {
        socket.bind({ address: pool.ipAddress, port: DNS_PORT, exclusive: false }, () => {
          if (pool.listener !== socket) {
            try {
              socket.close();
            } catch {}
            finish();
            return;
          }
          pool.listenerReady = true;
          pool.error = null;
          finish();
        });
      } catch (err) {
        pool.error = err?.message || String(err);
        pool.listener = null;
        this.logger?.error?.(
          `[dns] Failed to bind ${pool.ipAddress}:${DNS_PORT}: ${pool.error}`,
        );
        try {
          socket.close();
        } catch {}
        finish();
      }
    });
    return pool.listenerPromise;
  }

  _ensureUpstream(pool) {
    if (pool.upstreamSocket) return Promise.resolve(pool.upstreamSocket);
    if (pool.upstreamReady) return pool.upstreamReady;
    pool.upstreamReady = new Promise((resolve) => {
      let socket;
      try {
        socket = this.createSocket({ type: 'udp4' });
      } catch (err) {
        this.logger?.error?.(`[dns] Failed to create upstream socket: ${err?.message || err}`);
        pool.upstreamReady = null;
        resolve(null);
        return;
      }
      pool.upstreamSocket = socket;
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        pool.upstreamReady = null;
        resolve(value);
      };
      socket.on('error', (err) => {
        if (pool.upstreamSocket === socket) {
          pool.upstreamSocket = null;
        }
        this.logger?.error?.(`[dns] Upstream socket error: ${err?.message || err}`);
        finish(null);
      });
      socket.on('message', (msg, rinfo) => {
        this._handleUpstreamMessage(pool, msg, rinfo);
      });
      try {
        socket.bind({ address: '0.0.0.0', port: 0, exclusive: false }, () => {
          finish(socket);
        });
      } catch (err) {
        pool.upstreamSocket = null;
        this.logger?.error?.(`[dns] Failed to bind upstream socket: ${err?.message || err}`);
        try {
          socket.close();
        } catch {}
        finish(null);
      }
    });
    return pool.upstreamReady;
  }

  _closePool(pool) {
    for (const [id, entry] of pool.pending) {
      this._clearEntryTimers(entry);
      pool.pending.delete(id);
    }
    const listener = pool.listener;
    pool.listener = null;
    pool.listenerReady = false;
    pool.listenerPromise = null;
    if (listener) {
      try {
        listener.close();
      } catch {}
    }
    const upstream = pool.upstreamSocket;
    pool.upstreamSocket = null;
    pool.upstreamReady = null;
    if (upstream) {
      try {
        upstream.close();
      } catch {}
    }
  }

  _clearEntryTimers(entry) {
    for (const timer of entry.timers) clearTimeout(timer);
    entry.timers = [];
  }

  async _handleQuery(pool, raw, rinfo) {
    const msg = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    if (msg.length < 12 || msg.length > DNS_MAX_PACKET) return;
    if ((msg[2] & 0x80) !== 0) return; // QR=1 bukan query
    if (!rinfo || !isInSubnet(String(rinfo.address ?? ''), pool.ipAddress, pool.prefixLength)) {
      return;
    }
    if (pool.pending.size >= this.maxPending) return;

    const upstreams = this._resolveUpstreams(pool);
    if (upstreams.length === 0) return;

    let upstreamId = randomBytes(2).readUInt16BE(0);
    for (let attempt = 0; attempt < 10 && pool.pending.has(upstreamId); attempt++) {
      upstreamId = (upstreamId + 1) & 0xffff;
    }
    if (pool.pending.has(upstreamId)) return;

    const entry = {
      originalId: msg.readUInt16BE(0),
      originalQuery: Buffer.from(msg),
      clientAddress: String(rinfo.address),
      clientPort: Number(rinfo.port),
      upstreams,
      upstreamIndex: 0,
      timers: [],
      finished: false,
    };
    pool.pending.set(upstreamId, entry);

    const totalTimer = setTimeout(() => {
      this._failQuery(pool, upstreamId, entry);
    }, this.queryTimeoutMs);
    entry.timers.push(totalTimer);

    await this._sendUpstreamAttempt(pool, upstreamId, entry);
  }

  async _sendUpstreamAttempt(pool, upstreamId, entry) {
    if (entry.finished) return;
    if (entry.upstreamIndex >= entry.upstreams.length) {
      this._failQuery(pool, upstreamId, entry);
      return;
    }
    const socket = await this._ensureUpstream(pool);
    if (entry.finished) return;
    if (!socket) {
      this._failQuery(pool, upstreamId, entry);
      return;
    }
    const upstream = entry.upstreams[entry.upstreamIndex];
    const query = Buffer.from(entry.originalQuery);
    query.writeUInt16BE(upstreamId, 0);
    const attemptTimer = setTimeout(() => {
      if (entry.finished) return;
      entry.upstreamIndex += 1;
      this._sendUpstreamAttempt(pool, upstreamId, entry).catch(() => {});
    }, this.upstreamTimeoutMs);
    entry.timers.push(attemptTimer);
    try {
      socket.send(query, 0, query.length, DNS_PORT, upstream, (err) => {
        if (err && !entry.finished) {
          this.logger?.error?.(`[dns] Failed to send query to ${upstream}: ${err.message}`);
        }
      });
    } catch (err) {
      if (!entry.finished) {
        this.logger?.error?.(
          `[dns] Failed to send query to ${upstream}: ${err?.message || err}`,
        );
      }
    }
  }

  _handleUpstreamMessage(pool, raw, rinfo) {
    const msg = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    if (msg.length < 12) return;
    const upstreamId = msg.readUInt16BE(0);
    const entry = pool.pending.get(upstreamId);
    if (!entry || entry.finished) return;
    const from = String(rinfo?.address ?? '');
    if (from && !entry.upstreams.includes(from)) return;
    entry.finished = true;
    this._clearEntryTimers(entry);
    pool.pending.delete(upstreamId);
    const response = Buffer.from(msg);
    response.writeUInt16BE(entry.originalId, 0);
    const listener = pool.listener;
    if (!listener) return;
    try {
      listener.send(
        response,
        0,
        response.length,
        entry.clientPort,
        entry.clientAddress,
        (err) => {
          if (err) {
            this.logger?.error?.(`[dns] Failed to send reply: ${err.message}`);
          }
        },
      );
    } catch (err) {
      this.logger?.error?.(`[dns] Failed to send reply: ${err?.message || err}`);
    }
  }

  _failQuery(pool, upstreamId, entry) {
    if (entry.finished) return;
    entry.finished = true;
    this._clearEntryTimers(entry);
    pool.pending.delete(upstreamId);
    const listener = pool.listener;
    if (!listener) return;
    const servfail = buildServfail(entry.originalQuery);
    try {
      listener.send(
        servfail,
        0,
        servfail.length,
        entry.clientPort,
        entry.clientAddress,
        (err) => {
          if (err) {
            this.logger?.error?.(`[dns] Failed to send SERVFAIL: ${err.message}`);
          }
        },
      );
    } catch (err) {
      this.logger?.error?.(`[dns] Failed to send SERVFAIL: ${err?.message || err}`);
    }
  }
}
