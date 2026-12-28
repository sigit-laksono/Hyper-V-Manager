import test from 'node:test';
import assert from 'node:assert/strict';
import { DnsForwarder } from '../src/dns.js';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class FakeSocket {
  constructor(options = {}) {
    this.options = options;
    this.handlers = new Map();
    this.bound = null;
    this.sent = [];
    this.closed = false;
  }
  on(event, handler) {
    this.handlers.set(event, handler);
    return this;
  }
  bind(options, callback) {
    this.bound = options;
    setImmediate(() => callback?.());
  }
  send(buf, offset, length, port, address, callback) {
    this.sent.push({
      buf: Buffer.from(buf.subarray(offset, offset + length)),
      port,
      address,
    });
    setImmediate(() => callback?.(null));
  }
  close() {
    this.closed = true;
  }
  emitMessage(buf, rinfo) {
    this.handlers.get('message')?.(buf, rinfo);
  }
  emitError(err) {
    this.handlers.get('error')?.(err);
  }
}

function createFactory({ failBindAddresses = [] } = {}) {
  const sockets = [];
  const createSocket = (options) => {
    const socket = new FakeSocket(options);
    const originalBind = socket.bind.bind(socket);
    socket.bind = (bindOptions, callback) => {
      if (bindOptions?.address && failBindAddresses.includes(bindOptions.address)) {
        const err = new Error(`bind EADDRINUSE ${bindOptions.address}:${bindOptions.port}`);
        err.code = 'EADDRINUSE';
        setImmediate(() => socket.handlers.get('error')?.(err));
        return;
      }
      originalBind(bindOptions, callback);
    };
    sockets.push(socket);
    return socket;
  };
  return { sockets, createSocket };
}

function buildQuery(id = 0x1234, hostname = 'example.com') {
  const labels = hostname.split('.').map((label) => Buffer.from(label, 'ascii'));
  const question = Buffer.concat([
    ...labels.flatMap((label) => [Buffer.from([label.length]), label]),
    Buffer.from([0, 0, 1, 0, 1]),
  ]);
  const buf = Buffer.alloc(12 + question.length);
  buf.writeUInt16BE(id, 0);
  buf.writeUInt16BE(0x0100, 2);
  buf.writeUInt16BE(1, 4);
  question.copy(buf, 12);
  return buf;
}

function buildResponse(queryId, answerIp = '93.184.216.34') {
  const question = buildQuery(queryId).subarray(12);
  const answer = Buffer.alloc(16);
  answer.writeUInt16BE(0xc00c, 0);
  answer.writeUInt16BE(1, 2);
  answer.writeUInt16BE(1, 4);
  answer.writeUInt32BE(60, 6);
  answer.writeUInt16BE(4, 10);
  Buffer.from(
    String(answerIp)
      .split('.')
      .map((part) => Number(part) & 0xff),
  ).copy(answer, 12);
  const buf = Buffer.alloc(12 + question.length + answer.length);
  buf.writeUInt16BE(queryId, 0);
  buf.writeUInt16BE(0x8180, 2);
  buf.writeUInt16BE(1, 4);
  buf.writeUInt16BE(1, 6);
  question.copy(buf, 12);
  answer.copy(buf, 12 + question.length);
  return buf;
}

function makeForwarder(overrides = {}) {
  const factory = createFactory(overrides.factoryOptions || {});
  const errors = [];
  const forwarder = new DnsForwarder({
    createSocket: factory.createSocket,
    logger: { error: (msg) => errors.push(String(msg)) },
    getSystemServers: () => ['8.8.8.8'],
    queryTimeoutMs: 1000,
    upstreamTimeoutMs: 500,
    ...overrides.options,
  });
  return { forwarder, sockets: factory.sockets, errors };
}

test('DnsForwarder: meneruskan query ke upstream, memulihkan ID, dan mengirim balasan dari port 53', async () => {
  const { forwarder, sockets } = makeForwarder();
  await forwarder.setForwarder('Lab-Net', {
    ipAddress: '192.168.50.254',
    prefixLength: 24,
  });
  await forwarder.start();
  const listener = sockets.find((s) => s.bound?.port === 53);
  assert.ok(listener);
  assert.equal(listener.bound.address, '192.168.50.254');
  assert.equal(listener.options.reuseAddr, false);

  const status = forwarder.getStatus('Lab-Net');
  assert.equal(status.running, true);
  assert.equal(status.listeningOn, '192.168.50.254');
  assert.deepEqual(status.upstreams, ['8.8.8.8', '1.1.1.1']);

  const query = buildQuery(0x4321, 'example.com');
  listener.emitMessage(query, { address: '192.168.50.100', port: 5555 });
  await delay(20);
  const upstreamSocket = sockets.find((s) => s !== listener);
  assert.ok(upstreamSocket);
  assert.equal(upstreamSocket.sent.length, 1);
  assert.equal(upstreamSocket.sent[0].address, '8.8.8.8');
  assert.equal(upstreamSocket.sent[0].port, 53);
  const forwardedId = upstreamSocket.sent[0].buf.readUInt16BE(0);

  const response = buildResponse(forwardedId);
  upstreamSocket.emitMessage(response, { address: '8.8.8.8', port: 53 });
  await delay(20);
  assert.equal(listener.sent.length, 1);
  assert.equal(listener.sent[0].address, '192.168.50.100');
  assert.equal(listener.sent[0].port, 5555);
  assert.equal(listener.sent[0].buf.readUInt16BE(0), 0x4321);
  assert.equal(listener.sent[0].buf.length, response.length);

  forwarder.stop();
  assert.equal(listener.closed, true);
  assert.equal(upstreamSocket.closed, true);
});

test('DnsForwarder: custom upstream dipakai, IP host sendiri difilter, paket invalid dan klien luar subnet diabaikan', async () => {
  const { forwarder, sockets } = makeForwarder();
  await forwarder.setForwarder('Lab-Net', {
    ipAddress: '192.168.50.254',
    prefixLength: 24,
    upstreams: ['9.9.9.9', '192.168.50.254', '9.9.9.9'],
  });
  await forwarder.start();
  const listener = sockets[0];
  assert.deepEqual(forwarder.getStatus('Lab-Net').upstreams, ['9.9.9.9']);

  listener.emitMessage(Buffer.from([1, 2, 3]), { address: '192.168.50.100', port: 5555 });
  const response = buildQuery(0x1111, 'example.com');
  response[2] = 0x81; // QR=1
  listener.emitMessage(response, { address: '192.168.50.100', port: 5555 });
  listener.emitMessage(buildQuery(0x2222), { address: '192.168.51.10', port: 5555 });
  await delay(20);
  assert.equal(sockets.length, 1, 'tidak ada upstream socket bila semua query diabaikan');

  listener.emitMessage(buildQuery(0x3333), { address: '192.168.50.100', port: 5555 });
  await delay(20);
  const upstream = sockets.find((s) => s !== listener);
  assert.ok(upstream);
  assert.equal(upstream.sent.length, 1);
  assert.equal(upstream.sent[0].address, '9.9.9.9');
  forwarder.stop();
});

test('DnsForwarder: fallback ke upstream berikutnya saat timeout dan SERVFAIL setelah total timeout', async () => {
  const { forwarder, sockets } = makeForwarder({
    options: { upstreamTimeoutMs: 20, queryTimeoutMs: 200 },
  });
  await forwarder.setForwarder('Lab-Net', {
    ipAddress: '192.168.50.254',
    prefixLength: 24,
    upstreams: ['9.9.9.9', '1.1.1.1'],
  });
  await forwarder.start();
  const listener = sockets[0];

  listener.emitMessage(buildQuery(0x4444), { address: '192.168.50.100', port: 5555 });
  await delay(60);
  const upstream = sockets.find((s) => s !== listener);
  assert.equal(upstream.sent.length, 2);
  assert.equal(upstream.sent[0].address, '9.9.9.9');
  assert.equal(upstream.sent[1].address, '1.1.1.1');
  const upstreamId = upstream.sent[1].buf.readUInt16BE(0);
  upstream.emitMessage(buildResponse(upstreamId), { address: '1.1.1.1', port: 53 });
  await delay(20);
  assert.equal(listener.sent.length, 1);
  assert.equal(listener.sent[0].buf.readUInt16BE(0), 0x4444);

  // Tidak ada upstream yang menjawab -> SERVFAIL
  listener.emitMessage(buildQuery(0x5555), { address: '192.168.50.100', port: 5555 });
  await delay(260);
  assert.equal(listener.sent.length, 2);
  const servfail = listener.sent[1].buf;
  assert.equal(servfail.readUInt16BE(0), 0x5555);
  assert.equal((servfail[2] & 0x80) !== 0, true);
  assert.equal(servfail[3] & 0x0f, 2);
  forwarder.stop();
});

test('DnsForwarder: error bind dilaporkan di status tanpa melempar, rename/remove pool menutup socket yang benar', async () => {
  const { forwarder, sockets, errors } = makeForwarder({
    factoryOptions: { failBindAddresses: ['192.168.50.254'] },
  });
  await forwarder.setForwarder('Lab-Net', {
    ipAddress: '192.168.50.254',
    prefixLength: 24,
  });
  await forwarder.start();
  const status = forwarder.getStatus('Lab-Net');
  assert.equal(status.running, false);
  assert.match(status.error, /EADDRINUSE/);
  assert.equal(errors.length, 1);

  await forwarder.setForwarder('Second-Net', {
    ipAddress: '192.168.51.254',
    prefixLength: 24,
  });
  const secondListener = sockets.find((s) => s.bound?.address === '192.168.51.254');
  assert.ok(secondListener);
  forwarder.renameForwarder('Second-Net', 'Renamed-Net');
  assert.equal(forwarder.getStatus('Second-Net').running, false);
  assert.equal(forwarder.getStatus('Renamed-Net').running, true);
  forwarder.removeForwarder('Renamed-Net');
  assert.equal(secondListener.closed, true);
  assert.equal(forwarder.getStatus('Renamed-Net').running, false);
  forwarder.stop();
});

test('DnsForwarder: batas pending query menahan query berlebih', async () => {
  const { forwarder, sockets } = makeForwarder({
    options: { maxPending: 1, upstreamTimeoutMs: 500, queryTimeoutMs: 1000 },
  });
  await forwarder.setForwarder('Lab-Net', {
    ipAddress: '192.168.50.254',
    prefixLength: 24,
    upstreams: ['9.9.9.9'],
  });
  await forwarder.start();
  const listener = sockets[0];
  listener.emitMessage(buildQuery(0x6666), { address: '192.168.50.100', port: 5555 });
  listener.emitMessage(buildQuery(0x7777), { address: '192.168.50.100', port: 5555 });
  await delay(20);
  const upstream = sockets.find((s) => s !== listener);
  assert.equal(upstream.sent.length, 1);
  forwarder.stop();
});
