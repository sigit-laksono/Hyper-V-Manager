import { randomBytes } from 'node:crypto';
import { sha512 } from 'sha512-crypt-ts';
import {
  CLOUD_INIT_HOSTNAME_MAX_LENGTH,
  CLOUD_INIT_PASSWORD_MAX_LENGTH,
  CLOUD_INIT_PASSWORD_MIN_LENGTH,
  CLOUD_INIT_SSH_KEY_MAX_COUNT,
  CLOUD_INIT_SSH_KEY_MAX_LENGTH,
  CLOUD_INIT_USERNAME_MAX_LENGTH,
  CLOUD_INIT_USER_DATA_MAX_LENGTH,
} from './limits.js';

const SSH_KEY_TYPES = new Set([
  'ssh-ed25519',
  'ssh-rsa',
  'ecdsa-sha2-nistp256',
  'ecdsa-sha2-nistp384',
  'ecdsa-sha2-nistp521',
  'sk-ssh-ed25519@openssh.com',
  'sk-ecdsa-sha2-nistp256@openssh.com',
]);
const CRYPT_SALT_ALPHABET = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const CRYPT_SALT_LENGTH = 16;
const SHA512_CRYPT_RE = /^\$6\$[./0-9A-Za-z]{1,16}\$[./0-9A-Za-z]+$/;

function invalid(message) {
  const err = new Error(message);
  err.code = 'INVALID_INPUT';
  err.status = 400;
  return err;
}

function yamlString(value) {
  return JSON.stringify(String(value));
}

export function deriveCloudInitHostname(vmName) {
  const value = String(vmName ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, CLOUD_INIT_HOSTNAME_MAX_LENGTH)
    .replace(/-+$/g, '');
  return value || 'ubuntu';
}

export function normalizeCloudInitHostname(value, fallback = '') {
  let hostname = String(value ?? '').trim().toLowerCase();
  if (!hostname && fallback) hostname = deriveCloudInitHostname(fallback);
  if (!hostname) throw invalid('Hostname is required for cloud-init.');
  if (hostname.length > CLOUD_INIT_HOSTNAME_MAX_LENGTH) {
    throw invalid(`Hostname must be at most ${CLOUD_INIT_HOSTNAME_MAX_LENGTH} characters.`);
  }
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(hostname)) {
    throw invalid(
      'Hostname may contain lowercase letters, digits, and hyphens, and cannot start or end with a hyphen.',
    );
  }
  return hostname;
}

export function normalizeCloudInitUsername(value) {
  const username = String(value ?? '').trim().toLowerCase();
  if (!username) throw invalid('Linux username is required for cloud-init.');
  if (username.length > CLOUD_INIT_USERNAME_MAX_LENGTH) {
    throw invalid(`Linux username must be at most ${CLOUD_INIT_USERNAME_MAX_LENGTH} characters.`);
  }
  if (!/^[a-z_][a-z0-9_-]*$/.test(username)) {
    throw invalid(
      'Linux username must start with a lowercase letter or underscore and contain only lowercase letters, digits, underscores, and hyphens.',
    );
  }
  return username;
}

export function validateCloudInitPassword(value, username = '') {
  if (typeof value !== 'string') throw invalid('Password must be text.');
  const password = value;
  if (password.length < CLOUD_INIT_PASSWORD_MIN_LENGTH) {
    throw invalid(`Password must be at least ${CLOUD_INIT_PASSWORD_MIN_LENGTH} characters.`);
  }
  if (password.length > CLOUD_INIT_PASSWORD_MAX_LENGTH) {
    throw invalid(`Password must be at most ${CLOUD_INIT_PASSWORD_MAX_LENGTH} characters.`);
  }
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(password)) {
    throw invalid('Password contains control characters.');
  }
  if (username && password.toLowerCase() === String(username).toLowerCase()) {
    throw invalid("Password can't be the same as the username.");
  }
  return password;
}

export function hashCloudInitPassword(password) {
  const value = validateCloudInitPassword(password);
  const bytes = randomBytes(CRYPT_SALT_LENGTH);
  let salt = '';
  for (const byte of bytes) salt += CRYPT_SALT_ALPHABET[byte % CRYPT_SALT_ALPHABET.length];
  return sha512.crypt(value, salt);
}

function parseSshPublicKey(line) {
  if (line.length > CLOUD_INIT_SSH_KEY_MAX_LENGTH) {
    throw invalid(`SSH public key must be at most ${CLOUD_INIT_SSH_KEY_MAX_LENGTH} characters.`);
  }
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(line)) {
    throw invalid('SSH public key contains control characters.');
  }
  const match = line.match(/^(\S+)\s+(\S+)(?:\s+([\s\S]*))?$/);
  if (!match || !SSH_KEY_TYPES.has(match[1])) {
    throw invalid('SSH public key must use a supported OpenSSH key type.');
  }
  const type = match[1];
  const blob = match[2];
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(blob)) {
    throw invalid('SSH public key contains invalid base64 data.');
  }
  let decoded;
  try {
    decoded = Buffer.from(blob, 'base64');
  } catch {
    throw invalid('SSH public key contains invalid base64 data.');
  }
  if (decoded.length < 16) throw invalid('SSH public key is too short to be valid.');
  const comment = String(match[3] ?? '').trim();
  return `${type} ${blob}${comment ? ` ${comment}` : ''}`;
}

export function normalizeSshAuthorizedKeys(value) {
  const rawLines = Array.isArray(value) ? value : [value];
  const lines = [];
  for (const entry of rawLines) {
    for (const line of String(entry ?? '').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) lines.push(trimmed);
    }
  }
  if (lines.length > CLOUD_INIT_SSH_KEY_MAX_COUNT) {
    throw invalid(`At most ${CLOUD_INIT_SSH_KEY_MAX_COUNT} SSH public keys are allowed.`);
  }
  const keys = [];
  const seen = new Set();
  for (const line of lines) {
    const key = parseSshPublicKey(line);
    if (seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

export function renderCloudInitSeed({
  hostname,
  username = '',
  sshAuthorizedKeys = [],
  passwordHash = '',
} = {}) {
  const host = normalizeCloudInitHostname(hostname);
  const keys = normalizeSshAuthorizedKeys(sshAuthorizedKeys);
  const user = username ? normalizeCloudInitUsername(username) : '';
  const hash = String(passwordHash ?? '');
  if (!user && hash) throw invalid('A Linux username is required when setting a password.');
  if (user && keys.length === 0 && !hash) {
    throw invalid('Choose a password or at least one SSH public key for the Linux user.');
  }
  if (keys.length > 0 && hash) {
    throw invalid('Use either a password or an SSH public key, not both.');
  }
  if (hash && !SHA512_CRYPT_RE.test(hash)) {
    throw invalid('Password hash must use SHA-512 crypt format.');
  }

  const userDataLines = [
    '#cloud-config',
    `hostname: ${yamlString(host)}`,
    `fqdn: ${yamlString(host)}`,
    'manage_etc_hosts: true',
    'package_update: false',
    'package_upgrade: false',
  ];
  if (user) {
    userDataLines.push(
      'users:',
      `  - name: ${yamlString(user)}`,
      '    gecos: "Cloud User"',
      '    groups: [adm, sudo]',
      '    shell: /bin/bash',
      `    sudo: ${yamlString('ALL=(ALL) NOPASSWD:ALL')}`,
      `    lock_passwd: ${hash ? 'false' : 'true'}`,
    );
    if (keys.length > 0) {
      userDataLines.push('    ssh_authorized_keys:');
      for (const key of keys) userDataLines.push(`      - ${yamlString(key)}`);
    }
    if (hash) {
      userDataLines.push(
        'chpasswd:',
        '  expire: false',
        '  users:',
        `    - name: ${yamlString(user)}`,
        `      password: ${yamlString(hash)}`,
        '      type: hash',
        'ssh_pwauth: true',
      );
    } else {
      userDataLines.push('ssh_pwauth: false');
    }
    // Ubuntu 22.10+ listens through ssh.socket; enabling ssh.service directly can
    // leave socket activation stopped. Prefer ssh.socket when it exists.
    userDataLines.push(
      'runcmd:',
      '  - |',
      '    if systemctl cat ssh.socket >/dev/null 2>&1; then',
      '      systemctl disable ssh.service >/dev/null 2>&1 || true',
      '      systemctl enable --now ssh.socket',
      '    else',
      '      systemctl enable --now ssh',
      '    fi',
    );
  }
  userDataLines.push('');

  const userData = userDataLines.join('\n');
  if (userData.length > CLOUD_INIT_USER_DATA_MAX_LENGTH) {
    throw invalid('Cloud-init user-data is too large.');
  }

  return {
    metaData: `instance-id: iid-${host}-hyperv\nlocal-hostname: ${yamlString(host)}\n`,
    userData,
    networkConfig: [
      'version: 2',
      'ethernets:',
      '  primary:',
      '    match:',
      '      name: "e*"',
      '    dhcp4: true',
      '    dhcp6: false',
      '',
    ].join('\n'),
  };
}

function normalizeAuthMethod(value, input) {
  if (value !== undefined && value !== null && String(value).trim() !== '') {
    const method = String(value).trim().toLowerCase();
    if (method === 'password') return 'password';
    if (method === 'ssh' || method === 'sshkey' || method === 'ssh-key') return 'ssh';
    throw invalid('Authentication method must be password or SSH public key.');
  }
  if (input.password !== undefined && input.password !== null && String(input.password) !== '') {
    return 'password';
  }
  const keys = input.sshAuthorizedKeys ?? input.sshPublicKey;
  if (Array.isArray(keys) ? keys.length > 0 : String(keys ?? '').trim() !== '') return 'ssh';
  return 'password';
}

export function createCloudInitConfig(input, vmName, { requireAccess = true } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw invalid('Cloud-init settings must be an object.');
  }
  const hostname = normalizeCloudInitHostname(input.hostname, vmName);
  if (!requireAccess) {
    const seed = renderCloudInitSeed({
      hostname,
      username: '',
      sshAuthorizedKeys: [],
    });
    return { hostname, username: '', sshAuthorizedKeys: [], seed };
  }

  const username = normalizeCloudInitUsername(input.username);
  const authMethod = normalizeAuthMethod(
    input.authMethod ?? input.authMode,
    input,
  );

  if (authMethod === 'password') {
    const password = validateCloudInitPassword(input.password, username);
    const passwordHash = hashCloudInitPassword(password);
    const seed = renderCloudInitSeed({ hostname, username, passwordHash });
    return {
      hostname,
      username,
      authMethod,
      sshAuthorizedKeys: [],
      seed,
    };
  }

  const sshAuthorizedKeys = normalizeSshAuthorizedKeys(
    input.sshAuthorizedKeys ?? input.sshPublicKey ?? '',
  );
  if (sshAuthorizedKeys.length === 0) {
    throw invalid('At least one SSH public key is required for SSH key authentication.');
  }
  const seed = renderCloudInitSeed({ hostname, username, sshAuthorizedKeys });
  return { hostname, username, authMethod: 'ssh', sshAuthorizedKeys, seed };
}