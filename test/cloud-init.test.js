import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveCloudInitHostname,
  hashCloudInitPassword,
  normalizeCloudInitHostname,
  normalizeCloudInitUsername,
  normalizeSshAuthorizedKeys,
  renderCloudInitSeed,
} from '../src/cloud-init.js';
import { validateCreateSpec } from '../src/manager.js';
import { HyperVService } from '../src/hyperv.js';
import {
  deriveCloudInitHostname as deriveWebHostname,
  validateCloudInitForm,
} from '../web/src/cloudInit.js';

const validSpec = () => ({
  name: 'Web-Server-02',
  generation: 2,
  cpuCount: 2,
  memoryMB: 4096,
  diskGB: 60,
  switchName: '',
  startAfterCreate: true,
});

const key = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIB9vX7R3Vn+JvXv7pN0N1M2L3K4J5H6G7F8E9D0C1B2A3 user@example.com';

test('cloud-init menurunkan hostname dari nama VM', () => {
  assert.equal(deriveCloudInitHostname('Web Server 02'), 'web-server-02');
  assert.equal(deriveCloudInitHostname('---'), 'ubuntu');
  assert.equal(deriveWebHostname('Web Server 02'), 'web-server-02');
});

test('cloud-init membentuk seed NoCloud dengan hostname, user, dan SSH key', () => {
  const seed = renderCloudInitSeed({
    hostname: 'web-server-02',
    username: 'ubuntu',
    sshAuthorizedKeys: [key],
  });
  assert.match(seed.metaData, /local-hostname: "web-server-02"/);
  assert.match(seed.userData, /^#cloud-config\n/);
  assert.match(seed.userData, /hostname: "web-server-02"/);
  assert.match(seed.userData, /name: "ubuntu"/);
  assert.match(seed.userData, /ssh_authorized_keys:/);
  assert.match(seed.userData, /ssh_pwauth: false/);
  assert.match(seed.userData, /systemctl cat ssh\.socket/);
  assert.match(seed.userData, /systemctl enable --now ssh\.socket/);
  assert.match(seed.userData, /^\s+systemctl enable --now ssh$/m);
  assert.doesNotMatch(seed.userData, /systemctl, enable, --now, ssh/);
  assert.match(seed.networkConfig, /dhcp4: true/);
});

test('cloud-init membuat hash SHA-512 crypt untuk password tanpa menyimpan teks aslinya', () => {
  const password = 'S3cure-Password!';
  const passwordHash = hashCloudInitPassword(password);
  assert.match(passwordHash, /^\$6\$[./0-9A-Za-z]{16}\$[./0-9A-Za-z]+$/);
  assert.equal(passwordHash.includes(password), false);

  const seed = renderCloudInitSeed({
    hostname: 'web-server-02',
    username: 'ubuntu',
    passwordHash,
  });
  assert.match(seed.userData, /lock_passwd: false/);
  assert.match(seed.userData, /chpasswd:/);
  assert.match(seed.userData, /type: hash/);
  assert.match(seed.userData, /ssh_pwauth: true/);
  assert.equal(seed.userData.includes(password), false);
});

test('cloud-init menolak hostname, username, dan SSH key yang tidak valid', () => {
  assert.throws(() => normalizeCloudInitHostname('-bad'), /Hostname/);
  assert.throws(() => normalizeCloudInitUsername('1root'), /username/i);
  assert.throws(() => normalizeSshAuthorizedKeys('ssh-ed25519 not-base64 !!!'), /base64|OpenSSH/);
  assert.deepEqual(normalizeSshAuthorizedKeys(''), []);
});

test('validateCreateSpec melampirkan seed cloud-init untuk image', () => {
  const spec = validateCreateSpec({
    ...validSpec(),
    imageId: 'ubuntu-server-24.04-lts/disk.vhdx',
    cloudInit: {
      hostname: 'Web-Server-02',
      username: 'ubuntu',
      sshAuthorizedKeys: [key],
    },
  });
  assert.equal(spec.cloudInit.hostname, 'web-server-02');
  assert.equal(spec.cloudInit.username, 'ubuntu');
  assert.deepEqual(spec.cloudInit.sshAuthorizedKeys, [key]);
  assert.match(spec.cloudInit.seed.userData, /ssh-ed25519/);
});

test('validateCreateSpec memakai password secara default dan tidak menyimpannya di spec', () => {
  const password = 'S3cure-Password!';
  const spec = validateCreateSpec({
    ...validSpec(),
    imageId: 'ubuntu-server-24.04-lts/disk.vhdx',
    cloudInit: {
      authMethod: 'password',
      hostname: 'Web-Server-02',
      username: 'ubuntu',
      password,
    },
  });
  assert.equal(spec.cloudInit.authMethod, 'password');
  assert.deepEqual(spec.cloudInit.sshAuthorizedKeys, []);
  assert.match(spec.cloudInit.seed.userData, /chpasswd:/);
  assert.match(spec.cloudInit.seed.userData, /type: hash/);
  assert.equal(JSON.stringify(spec).includes(password), false);
});

test('validateCreateSpec menolak password lemah', () => {
  assert.throws(
    () => validateCreateSpec({
      ...validSpec(),
      imageId: 'ubuntu-server-24.04-lts/disk.vhdx',
      cloudInit: {
        authMethod: 'password',
        hostname: 'web-02',
        username: 'ubuntu',
        password: 'short',
      },
    }),
    (err) => err.status === 400 && /at least 8/.test(err.message),
  );
});

test('validateCreateSpec tetap mendukung image lama tanpa akses cloud-init', () => {
  const spec = validateCreateSpec({
    ...validSpec(),
    imageId: 'ubuntu-server-24.04-lts/disk.vhdx',
  });
  assert.equal(spec.cloudInit.hostname, 'web-server-02');
  assert.equal(spec.cloudInit.username, '');
  assert.deepEqual(spec.cloudInit.sshAuthorizedKeys, []);
  assert.doesNotMatch(spec.cloudInit.seed.userData, /ssh_pwauth/);
});

test('validateCreateSpec menolak cloud-init pada disk kosong', () => {
  assert.throws(
    () => validateCreateSpec({
      ...validSpec(),
      cloudInit: { hostname: 'web-02', username: 'ubuntu', sshAuthorizedKeys: [key] },
    }),
    (err) => err.status === 400 && /only available/.test(err.message),
  );
});

test('form Create VM memvalidasi hostname, username, dan SSH key', () => {
  const result = validateCloudInitForm({
    vmName: 'Web-Server-02',
    hostname: 'web-server-02',
    username: 'ubuntu',
    authMethod: 'ssh',
    sshKeyText: key,
  });
  assert.equal(result.error, '');
  assert.deepEqual(result.values, {
    hostname: 'web-server-02',
    username: 'ubuntu',
    authMethod: 'ssh',
    sshAuthorizedKeys: [key],
  });

  const missingKey = validateCloudInitForm({
    vmName: 'Web-Server-02',
    hostname: 'web-server-02',
    username: 'ubuntu',
    authMethod: 'ssh',
    sshKeyText: '',
  });
  assert.match(missingKey.error, /SSH public key/);

  const badHost = validateCloudInitForm({
    vmName: 'Web-Server-02',
    hostname: '-bad',
    username: 'ubuntu',
    authMethod: 'ssh',
    sshKeyText: key,
  });
  assert.match(badHost.error, /Hostname/);
});

test('form Create VM memvalidasi password dan confirmation', () => {
  const password = 'S3cure-Password!';
  const result = validateCloudInitForm({
    vmName: 'Web-Server-02',
    hostname: 'web-server-02',
    username: 'ubuntu',
    password,
    passwordConfirm: password,
  });
  assert.equal(result.error, '');
  assert.deepEqual(result.values, {
    hostname: 'web-server-02',
    username: 'ubuntu',
    authMethod: 'password',
    password,
  });

  const mismatch = validateCloudInitForm({
    vmName: 'Web-Server-02',
    hostname: 'web-server-02',
    username: 'ubuntu',
    password,
    passwordConfirm: 'different',
  });
  assert.match(mismatch.error, /does not match/);

  const weak = validateCloudInitForm({
    vmName: 'Web-Server-02',
    hostname: 'web-server-02',
    username: 'ubuntu',
    password: 'short',
    passwordConfirm: 'short',
  });
  assert.match(weak.error, /at least 8/);
});

test('HyperVService meneruskan seed cloud-init ke operasi create-vm', async () => {
  const calls = [];
  const service = new HyperVService('scripts', {
    agent: { request() {}, dispose() {} },
    runOps: async (payload, timeoutMs, options) => {
      calls.push({ payload, timeoutMs, options });
      return { vmName: 'Web-Server-02', message: 'created' };
    },
  });
  const spec = validateCreateSpec({
    ...validSpec(),
    imageId: 'ubuntu-server-24.04-lts/disk.vhdx',
    cloudInit: {
      hostname: 'Web-Server-02',
      username: 'ubuntu',
      sshAuthorizedKeys: [key],
    },
  });
  await service.createVm(spec);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].payload.op, 'create-vm');
  assert.equal(calls[0].payload.spec.cloudInit.seed, spec.cloudInit.seed);
  assert.equal(calls[0].timeoutMs, 1800000);
  assert.deepEqual(calls[0].options, { write: true });
});