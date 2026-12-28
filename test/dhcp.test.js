import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DHCP_MESSAGE,
  DhcpServer,
  buildDhcpReply,
  broadcastAddress,
  intToIpv4,
  ipv4ToInt,
  isInSubnet,
  isValidIpv4,
  networkAddress,
  normalizeMac,
  parseDhcpPacket,
  prefixToMask,
  prefixToMaskInt,
  subnetsOverlap,
} from '../src/dhcp.js';

const MAC_A = '00:15:5d:aa:bb:01';
const MAC_B = '00:15:5d:aa:bb:02';
const MAC_UNKNOWN = '00:15:5d:aa:bb:99';

function writeIp(buf, offset, ip) {
  const parts = ip.split('.').map(Number);
  buf[offset] = parts[0];
  buf[offset + 1] = parts[1];
  buf[offset + 2] = parts[2];
  buf[offset + 3] = parts[3];
}

function buildClientPacket({
  messageType = DHCP_MESSAGE.DISCOVER,
  xid = 0x12345678,
  mac = MAC_A,
  flags = 0x8000,
  ciaddr = '0.0.0.0',
  giaddr = '0.0.0.0',
  requestedIp = '',
  serverId = '',
  hostname = '',
} = {}) {
  const buf = Buffer.alloc(300);
  buf[0] = 1;
  buf[1] = 1;
  buf[2] = 6;
  buf.writeUInt32BE(xid >>> 0, 4);
  buf.writeUInt16BE(flags & 0xffff, 10);
  writeIp(buf, 12, ciaddr);
  writeIp(buf, 24, giaddr);
  const macBytes = normalizeMac(mac).match(/../g).map((hex) => parseInt(hex, 16));
  macBytes.forEach((value, index) => {
    buf[28 + index] = value;
  });
  buf.writeUInt32BE(0x63825363, 236);
  let offset = 240;
  const option = (code, data) => {
    buf[offset++] = code;
    buf[offset++] = data.length;
    data.copy(buf, offset);
    offset += data.length;
  };
  option(53, Buffer.from([messageType]));
  if (requestedIp) {
    const ip = Buffer.alloc(4);
    writeIp(ip, 0, requestedIp);
    option(50, ip);
  }
  if (serverId) {
    const ip = Buffer.alloc(4);
    writeIp(ip, 0, serverId);
    option(54, ip);
  }
  if (hostname) option(12, Buffer.from(hostname, 'utf8'));
  buf[offset++] = 255;
  return buf;
}

function parseReplyOptions(buf) {
  const options = new Map();
  let i = 240;
  while (i < buf.length) {
    const code = buf[i++];
    if (code === 0) continue;
    if (code === 255) break;
    const len = buf[i++];
    options.set(code, buf.subarray(i, i + len));
    i += len;
  }
  return options;
}

class FakeSocket {
  constructor(options = {}) {
    this.options = options;
    this.handlers = new Map();
    this.bound = null;
    this.broadcast = false;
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
  setBroadcast(value) {
    if (!this.bound) {
      const err = new Error('setBroadcast EBADF');
      err.code = 'EBADF';
      throw err;
    }
    this.broadcast = Boolean(value);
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
  emitMessage(buf) {
    this.handlers.get('message')?.(buf);
  }
}

function makeServer({ switchForMac = null } = {}) {
  const sockets = [];
  const createSocket = (options) => {
    const socket = new FakeSocket(options);
    sockets.push(socket);
    return socket;
  };
  const server = new DhcpServer({
    createSocket,
    logger: { error() {} },
    resolveSwitchForMac: async (mac) =>
      switchForMac ? switchForMac(mac) : 'Lab-Net',
  });
  return { server, sockets };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 15));

test('helper IPv4: validasi, subnet, dan overlap', () => {
  assert.equal(isValidIpv4('192.168.50.1'), true);
  assert.equal(isValidIpv4('192.168.50.256'), false);
  assert.equal(isValidIpv4('192.168.050.1'), false);
  assert.equal(isValidIpv4('abc'), false);
  assert.equal(isValidIpv4(1234), false);

  assert.equal(intToIpv4(ipv4ToInt('192.168.50.123')), '192.168.50.123');
  assert.equal(prefixToMask(24), '255.255.255.0');
  assert.equal(prefixToMaskInt(0), 0);
  assert.equal(prefixToMask(30), '255.255.255.252');
  assert.equal(networkAddress('192.168.50.77', 24), '192.168.50.0');
  assert.equal(broadcastAddress('192.168.50.77', 24), '192.168.50.255');
  assert.equal(isInSubnet('192.168.50.100', '192.168.50.1', 24), true);
  assert.equal(isInSubnet('192.168.51.100', '192.168.50.1', 24), false);

  assert.equal(subnetsOverlap('192.168.50.1', 24, '192.168.50.200', 24), true);
  assert.equal(subnetsOverlap('192.168.50.1', 24, '192.168.51.1', 24), false);
  assert.equal(subnetsOverlap('192.168.0.1', 16, '192.168.50.1', 24), true);
  assert.equal(subnetsOverlap('10.0.0.1', 8, '192.168.50.1', 24), false);
  assert.equal(subnetsOverlap('invalid', 24, '192.168.50.1', 24), false);
});

test('parseDhcpPacket membaca paket DISCOVER/REQUEST dan menolak paket tidak valid', () => {
  const discover = parseDhcpPacket(
    buildClientPacket({ messageType: DHCP_MESSAGE.DISCOVER, hostname: 'vm-web' }),
  );
  assert.equal(discover.messageType, DHCP_MESSAGE.DISCOVER);
  assert.equal(discover.mac, '00155DAABB01');
  assert.equal(discover.hostname, 'vm-web');
  assert.equal(discover.giaddr, '0.0.0.0');

  const request = parseDhcpPacket(
    buildClientPacket({
      messageType: DHCP_MESSAGE.REQUEST,
      requestedIp: '192.168.50.100',
      serverId: '192.168.50.1',
    }),
  );
  assert.equal(request.messageType, DHCP_MESSAGE.REQUEST);
  assert.equal(request.requestedIp, '192.168.50.100');
  assert.equal(request.serverId, '192.168.50.1');

  assert.equal(parseDhcpPacket(Buffer.alloc(10)), null);
  assert.equal(parseDhcpPacket('not a buffer'), null);
  const badCookie = buildClientPacket();
  badCookie.writeUInt32BE(0, 236);
  assert.equal(parseDhcpPacket(badCookie), null);
  const zeroMac = Buffer.alloc(300);
  zeroMac[0] = 1;
  zeroMac[1] = 1;
  zeroMac[2] = 6;
  zeroMac.writeUInt32BE(0x63825363, 236);
  zeroMac[240] = 53;
  zeroMac[241] = 1;
  zeroMac[242] = 1;
  assert.equal(parseDhcpPacket(zeroMac), null);
});

test('buildDhcpReply menyusun OFFER/ACK dengan opsi jaringan dan NAK tanpa lease', () => {
  const request = parseDhcpPacket(buildClientPacket());
  const offer = parseDhcpReply(
    buildDhcpReply(request, {
      messageType: DHCP_MESSAGE.OFFER,
      yiaddr: '192.168.50.100',
      serverIp: '192.168.50.1',
      subnetMask: '255.255.255.0',
      gateway: '192.168.50.1',
      dnsServers: ['1.1.1.1', '8.8.8.8'],
      leaseSeconds: 3600,
    }),
  );
  assert.equal(offer.yiaddr, '192.168.50.100');
  assert.equal(offer.options.get(53)[0], DHCP_MESSAGE.OFFER);
  assert.equal(offer.options.get(51).readUInt32BE(0), 3600);
  assert.equal(offer.options.get(58).readUInt32BE(0), 1800);
  assert.equal(offer.options.get(59).readUInt32BE(0), 3150);
  assert.equal(offer.options.get(6).length, 8);
  assert.equal(offer.mac, '00155DAABB01');

  const nak = parseDhcpReply(
    buildDhcpReply(request, {
      messageType: DHCP_MESSAGE.NAK,
      serverIp: '192.168.50.1',
    }),
  );
  assert.equal(nak.options.get(53)[0], DHCP_MESSAGE.NAK);
  assert.equal(nak.options.has(51), false);

  assert.throws(
    () => buildDhcpReply(request, { messageType: DHCP_MESSAGE.OFFER, serverIp: 'invalid' }),
    /valid DHCP server address/i,
  );
});

function parseDhcpReply(buf) {
  return {
    yiaddr: [buf[16], buf[17], buf[18], buf[19]].join('.'),
    ciaddr: [buf[12], buf[13], buf[14], buf[15]].join('.'),
    mac: buf.subarray(28, 34).toString('hex').toUpperCase(),
    options: parseReplyOptions(buf),
  };
}

test('DhcpServer: sender socket mengaktifkan broadcast setelah bind tanpa error', async () => {
  const errors = [];
  const sockets = [];
  const server = new DhcpServer({
    createSocket: (options) => {
      const socket = new FakeSocket(options);
      sockets.push(socket);
      return socket;
    },
    logger: { error: (message) => errors.push(String(message)) },
    resolveSwitchForMac: async () => 'Lab-Net',
  });
  await server.setPool({
    switchName: 'Lab-Net',
    ipAddress: '192.168.50.254',
    prefixLength: 24,
    rangeStart: '192.168.50.100',
    rangeEnd: '192.168.50.110',
    gateway: null,
    dnsServers: [],
    leaseSeconds: 3600,
  });
  await server.start();
  const receiver = sockets[0];
  receiver.emitMessage(buildClientPacket({ messageType: DHCP_MESSAGE.DISCOVER }));
  await flush();
  const sender = sockets.find((s) => s !== receiver);
  assert.ok(sender);
  assert.equal(sender.broadcast, true);
  assert.equal(sender.sent.length, 1);
  assert.deepEqual(errors, []);
  server.stop();
});

test('DhcpServer: DISCOVER -> OFFER -> REQUEST -> ACK, lease tersimpan dan RELEASE menghapus', async () => {
  const { server, sockets } = makeServer();
  await server.setPool({
    switchName: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    rangeStart: '192.168.50.100',
    rangeEnd: '192.168.50.102',
    gateway: null,
    dnsServers: [],
    leaseSeconds: 3600,
  });
  await server.start();
  assert.equal(server.isRunning(), true);

  const receiver = sockets.find((s) => s.bound?.address === '0.0.0.0');
  assert.ok(receiver, 'receiver harus bind ke 0.0.0.0');
  assert.equal(receiver.bound.port, 67);
  assert.equal(receiver.options.reuseAddr, true);

  receiver.emitMessage(buildClientPacket({ messageType: DHCP_MESSAGE.DISCOVER, hostname: 'vm-a' }));
  await flush();
  const sender = sockets.find((s) => s !== receiver);
  assert.ok(sender, 'sender socket harus dibuat untuk IP pool');
  assert.equal(sender.bound.address, '192.168.50.1');
  assert.equal(sender.bound.port, 67);
  assert.equal(sender.broadcast, true);
  assert.equal(sender.sent.length, 1);
  const offer = parseDhcpReply(sender.sent[0].buf);
  assert.equal(offer.options.get(53)[0], DHCP_MESSAGE.OFFER);
  assert.equal(offer.yiaddr, '192.168.50.100');
  assert.equal(sender.sent[0].address, '255.255.255.255');
  assert.equal(sender.sent[0].port, 68);

  receiver.emitMessage(
    buildClientPacket({
      messageType: DHCP_MESSAGE.REQUEST,
      requestedIp: '192.168.50.100',
      serverId: '192.168.50.1',
      hostname: 'vm-a',
    }),
  );
  await flush();
  assert.equal(sender.sent.length, 2);
  const ack = parseDhcpReply(sender.sent[1].buf);
  assert.equal(ack.options.get(53)[0], DHCP_MESSAGE.ACK);
  assert.equal(ack.yiaddr, '192.168.50.100');

  const leases = server.listLeases('Lab-Net');
  assert.equal(leases.length, 1);
  assert.equal(leases[0].macAddress, '00155DAABB01');
  assert.equal(leases[0].ipAddress, '192.168.50.100');
  assert.equal(leases[0].hostname, 'vm-a');

  // Klien lain mendapat alamat berikutnya.
  receiver.emitMessage(buildClientPacket({ messageType: DHCP_MESSAGE.DISCOVER, mac: MAC_B }));
  await flush();
  assert.equal(parseDhcpReply(sender.sent[2].buf).yiaddr, '192.168.50.101');

  // RELEASE menghapus lease milik klien tersebut.
  receiver.emitMessage(buildClientPacket({ messageType: DHCP_MESSAGE.RELEASE, mac: MAC_A }));
  await flush();
  assert.equal(server.listLeases('Lab-Net').length, 0);

  server.stop();
  assert.equal(receiver.closed, true);
  assert.equal(server.isRunning(), false);
});

test('DhcpServer: REQUEST di luar range atau milik klien lain mendapat NAK', async () => {
  const { server, sockets } = makeServer();
  await server.setPool({
    switchName: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    rangeStart: '192.168.50.100',
    rangeEnd: '192.168.50.100',
    gateway: null,
    dnsServers: [],
    leaseSeconds: 3600,
  });
  await server.start();
  const receiver = sockets[0];

  receiver.emitMessage(buildClientPacket({ messageType: DHCP_MESSAGE.DISCOVER, mac: MAC_A }));
  await flush();
  receiver.emitMessage(
    buildClientPacket({
      messageType: DHCP_MESSAGE.REQUEST,
      mac: MAC_A,
      requestedIp: '192.168.50.100',
      serverId: '192.168.50.1',
    }),
  );
  await flush();
  const sender = sockets.find((s) => s !== receiver);
  // Klien lain meminta alamat yang sudah dipakai.
  receiver.emitMessage(
    buildClientPacket({
      messageType: DHCP_MESSAGE.REQUEST,
      mac: MAC_B,
      requestedIp: '192.168.50.100',
      serverId: '192.168.50.1',
    }),
  );
  await flush();
  assert.equal(parseDhcpReply(sender.sent.at(-1).buf).options.get(53)[0], DHCP_MESSAGE.NAK);
  // Alamat di luar range.
  receiver.emitMessage(
    buildClientPacket({
      messageType: DHCP_MESSAGE.REQUEST,
      mac: MAC_B,
      requestedIp: '192.168.50.250',
      serverId: '192.168.50.1',
    }),
  );
  await flush();
  assert.equal(parseDhcpReply(sender.sent.at(-1).buf).options.get(53)[0], DHCP_MESSAGE.NAK);
  // Server ID lain diabaikan.
  const sentBefore = sender.sent.length;
  receiver.emitMessage(
    buildClientPacket({
      messageType: DHCP_MESSAGE.REQUEST,
      mac: MAC_B,
      requestedIp: '192.168.50.100',
      serverId: '192.168.50.254',
    }),
  );
  await flush();
  assert.equal(sender.sent.length, sentBefore);
  server.stop();
});

test('DhcpServer: DECLINE memblokir alamat sementara, pool suspend dan MAC tak dikenal diabaikan', async () => {
  let now = 1_000_000;
  const sockets = [];
  const server = new DhcpServer({
    createSocket: (options) => {
      const socket = new FakeSocket(options);
      sockets.push(socket);
      return socket;
    },
    logger: { error() {} },
    now: () => now,
    resolveSwitchForMac: async () => 'Lab-Net',
  });
  await server.setPool({
    switchName: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    rangeStart: '192.168.50.100',
    rangeEnd: '192.168.50.101',
    gateway: null,
    dnsServers: [],
    leaseSeconds: 600,
  });
  await server.start();
  const receiver = sockets[0];

  // DECLINE alamat .100 setelah OFFER.
  receiver.emitMessage(buildClientPacket({ messageType: DHCP_MESSAGE.DISCOVER, mac: MAC_A }));
  await flush();
  const sender = sockets.find((s) => s !== receiver);
  assert.equal(parseDhcpReply(sender.sent[0].buf).yiaddr, '192.168.50.100');
  receiver.emitMessage(
    buildClientPacket({
      messageType: DHCP_MESSAGE.DECLINE,
      mac: MAC_A,
      requestedIp: '192.168.50.100',
      serverId: '192.168.50.1',
    }),
  );
  await flush();
  receiver.emitMessage(buildClientPacket({ messageType: DHCP_MESSAGE.DISCOVER, mac: MAC_B }));
  await flush();
  assert.equal(parseDhcpReply(sender.sent[1].buf).yiaddr, '192.168.50.101');

  // Setelah blokir berakhir, .100 bisa dipakai lagi.
  now += 61 * 60 * 1000;
  receiver.emitMessage(buildClientPacket({ messageType: DHCP_MESSAGE.DISCOVER, mac: MAC_B }));
  await flush();
  assert.equal(parseDhcpReply(sender.sent.at(-1).buf).yiaddr, '192.168.50.100');

  // Pool disuspend: paket diabaikan.
  server.setPoolSuspended('Lab-Net', true, 'Switch not found.');
  assert.equal(server.isPoolSuspended('lab-net'), true);
  const sentBefore = sender.sent.length;
  receiver.emitMessage(buildClientPacket({ messageType: DHCP_MESSAGE.DISCOVER, mac: MAC_A }));
  await flush();
  assert.equal(sender.sent.length, sentBefore);
  server.setPoolSuspended('Lab-Net', false);

  server.stop();
});

test('DhcpServer: MAC tidak dikenal dan giaddr tidak nol tidak dijawab', async () => {
  const { server, sockets } = makeServer({
    switchForMac: (mac) => (mac === '00155DAABB99' ? null : 'Lab-Net'),
  });
  await server.setPool({
    switchName: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    rangeStart: '192.168.50.100',
    rangeEnd: '192.168.50.105',
    gateway: null,
    dnsServers: [],
    leaseSeconds: 600,
  });
  await server.start();
  const receiver = sockets[0];
  receiver.emitMessage(buildClientPacket({ messageType: DHCP_MESSAGE.DISCOVER, mac: MAC_UNKNOWN }));
  await flush();
  assert.equal(receiver.sent.length, 0);

  receiver.emitMessage(
    buildClientPacket({
      messageType: DHCP_MESSAGE.DISCOVER,
      mac: MAC_A,
      giaddr: '10.0.0.1',
    }),
  );
  await flush();
  assert.equal(receiver.sent.length, 0);

  // Paket rusak tidak membuat server error.
  receiver.emitMessage(Buffer.from([1, 2, 3]));
  await flush();
  assert.equal(server.getError(), null);
  assert.equal(receiver.sent.length, 0);
  server.stop();
});

test('DhcpServer: renew unicast lewat sender socket diproses dan broadcast ganda tidak diduplikasi', async () => {
  const { server, sockets } = makeServer();
  await server.setPool({
    switchName: 'Lab-Net',
    ipAddress: '192.168.50.254',
    prefixLength: 24,
    rangeStart: '192.168.50.100',
    rangeEnd: '192.168.50.110',
    gateway: null,
    dnsServers: [],
    leaseSeconds: 600,
  });
  await server.start();
  const receiver = sockets[0];
  const discover = buildClientPacket({ messageType: DHCP_MESSAGE.DISCOVER });
  receiver.emitMessage(discover);
  await flush();
  const sender = sockets.find((s) => s !== receiver);
  assert.ok(sender);
  assert.equal(sender.sent.length, 1);

  // Paket broadcast yang sama tiba di kedua socket: hanya diproses sekali.
  const secondDiscover = buildClientPacket({
    messageType: DHCP_MESSAGE.DISCOVER,
    xid: 0x22222222,
  });
  receiver.emitMessage(secondDiscover);
  sender.emitMessage(secondDiscover);
  await flush();
  assert.equal(sender.sent.length, 2, 'broadcast ganda harus diabaikan');

  // Renew dikirim unicast ke IP host sehingga hanya tiba di sender socket.
  sender.emitMessage(
    buildClientPacket({
      messageType: DHCP_MESSAGE.REQUEST,
      mac: MAC_A,
      ciaddr: '192.168.50.100',
      serverId: '192.168.50.254',
      flags: 0,
    }),
  );
  await flush();
  assert.equal(sender.sent.length, 3);
  const ack = parseDhcpReply(sender.sent[2].buf);
  assert.equal(ack.options.get(53)[0], DHCP_MESSAGE.ACK);
  assert.equal(sender.sent[2].address, '192.168.50.100');
  server.stop();
});

test('DhcpServer: beberapa pool dipilih berdasarkan MAC klien dan renew unicast ke ciaddr', async () => {
  const switchesByMac = { '00155DAABB01': 'Lab-Net', '00155DAABB02': 'Second-Net' };
  const { server, sockets } = makeServer({
    switchForMac: (mac) => switchesByMac[mac] || null,
  });
  await server.setPool({
    switchName: 'Lab-Net',
    ipAddress: '192.168.50.1',
    prefixLength: 24,
    rangeStart: '192.168.50.100',
    rangeEnd: '192.168.50.110',
    gateway: null,
    dnsServers: [],
    leaseSeconds: 600,
  });
  await server.setPool({
    switchName: 'Second-Net',
    ipAddress: '192.168.60.1',
    prefixLength: 24,
    rangeStart: '192.168.60.100',
    rangeEnd: '192.168.60.110',
    gateway: null,
    dnsServers: [],
    leaseSeconds: 600,
  });
  await server.start();
  const receiver = sockets[0];
  const allSends = () => sockets.filter((s) => s !== receiver).flatMap((s) => s.sent);

  receiver.emitMessage(buildClientPacket({ messageType: DHCP_MESSAGE.DISCOVER, mac: MAC_A }));
  receiver.emitMessage(buildClientPacket({ messageType: DHCP_MESSAGE.DISCOVER, mac: MAC_B }));
  await flush();
  const offers = allSends().map((item) => parseDhcpReply(item.buf).yiaddr);
  assert.deepEqual(offers.sort(), ['192.168.50.100', '192.168.60.100']);

  receiver.emitMessage(
    buildClientPacket({
      messageType: DHCP_MESSAGE.REQUEST,
      mac: MAC_A,
      ciaddr: '192.168.50.100',
      serverId: '192.168.50.1',
      flags: 0,
    }),
  );
  await flush();
  const ack = allSends()
    .map((item) => ({ item, reply: parseDhcpReply(item.buf) }))
    .find((entry) => entry.reply.options.get(53)[0] === DHCP_MESSAGE.ACK);
  assert.ok(ack, 'ACK harus terkirim');
  assert.equal(ack.item.address, '192.168.50.100');
  assert.equal(ack.reply.yiaddr, '192.168.50.100');

  const senderIps = sockets
    .slice(1)
    .map((socket) => socket.bound?.address)
    .filter(Boolean);
  assert.ok(senderIps.includes('192.168.50.1'));
  server.stop();
});
