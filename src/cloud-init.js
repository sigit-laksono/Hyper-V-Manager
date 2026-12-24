import {
  CLOUD_INIT_HOSTNAME_MAX_LENGTH,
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
} = {}) {
  const host = normalizeCloudInitHostname(hostname);
  const keys = normalizeSshAuthorizedKeys(sshAuthorizedKeys);
  const user = username ? normalizeCloudInitUsername(username) : '';
  if (user && keys.length === 0) {
    throw invalid('At least one SSH public key is required when creating a Linux user.');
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
      '    lock_passwd: true',
      '    ssh_authorized_keys:',
    );
    for (const key of keys) userDataLines.push(`      - ${yamlString(key)}`);
    userDataLines.push(
      'ssh_pwauth: false',
      'runcmd:',
      '  - [ systemctl, enable, --now, ssh ]',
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
  const sshAuthorizedKeys = normalizeSshAuthorizedKeys(
    input.sshAuthorizedKeys ?? input.sshPublicKey ?? '',
  );
  if (sshAuthorizedKeys.length === 0) {
    throw invalid('At least one SSH public key is required for image deployment.');
  }
  const seed = renderCloudInitSeed({ hostname, username, sshAuthorizedKeys });
  return { hostname, username, sshAuthorizedKeys, seed };
}