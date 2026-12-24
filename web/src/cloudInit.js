export const CLOUD_INIT_HOSTNAME_MAX_LENGTH = 63;
export const CLOUD_INIT_USERNAME_MAX_LENGTH = 32;
export const CLOUD_INIT_PASSWORD_MIN_LENGTH = 8;
export const CLOUD_INIT_PASSWORD_MAX_LENGTH = 200;
export const CLOUD_INIT_SSH_KEY_MAX_LENGTH = 2000;
export const CLOUD_INIT_SSH_KEY_MAX_COUNT = 10;

const SSH_KEY_TYPES = new Set([
  'ssh-ed25519',
  'ssh-rsa',
  'ecdsa-sha2-nistp256',
  'ecdsa-sha2-nistp384',
  'ecdsa-sha2-nistp521',
  'sk-ssh-ed25519@openssh.com',
  'sk-ecdsa-sha2-nistp256@openssh.com',
]);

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

export function normalizeCloudInitHostname(value) {
  return String(value ?? '').trim().toLowerCase();
}

export function isValidCloudInitHostname(value) {
  const hostname = normalizeCloudInitHostname(value);
  return (
    hostname.length > 0 &&
    hostname.length <= CLOUD_INIT_HOSTNAME_MAX_LENGTH &&
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(hostname)
  );
}

export function normalizeCloudInitUsername(value) {
  return String(value ?? '').trim().toLowerCase();
}

export function isValidCloudInitUsername(value) {
  const username = normalizeCloudInitUsername(value);
  return (
    username.length > 0 &&
    username.length <= CLOUD_INIT_USERNAME_MAX_LENGTH &&
    /^[a-z_][a-z0-9_-]*$/.test(username)
  );
}

export function generateCloudInitPassword(length = 16) {
  const size = Math.max(CLOUD_INIT_PASSWORD_MIN_LENGTH, Math.floor(Number(length) || 16));
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const all = `${lower}${upper}${digits}`;
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error('Secure password generation is not available in this browser.');
  }
  const bytes = new Uint8Array(size * 3);
  globalThis.crypto.getRandomValues(bytes);
  const chars = [
    lower[bytes[0] % lower.length],
    upper[bytes[1] % upper.length],
    digits[bytes[2] % digits.length],
  ];
  for (let i = chars.length; i < size; i += 1) chars.push(all[bytes[i] % all.length]);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = bytes[size + i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function parseSshAuthorizedKeys(value) {
  const rawLines = Array.isArray(value) ? value : [value];
  const lines = [];
  for (const entry of rawLines) {
    for (const line of String(entry ?? '').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) lines.push(trimmed);
    }
  }
  if (lines.length > CLOUD_INIT_SSH_KEY_MAX_COUNT) {
    throw new Error(`At most ${CLOUD_INIT_SSH_KEY_MAX_COUNT} SSH public keys are allowed.`);
  }
  const keys = [];
  const seen = new Set();
  for (const line of lines) {
    if (line.length > CLOUD_INIT_SSH_KEY_MAX_LENGTH) {
      throw new Error(`SSH public key must be at most ${CLOUD_INIT_SSH_KEY_MAX_LENGTH} characters.`);
    }
    // eslint-disable-next-line no-control-regex
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(line)) {
      throw new Error('SSH public key contains control characters.');
    }
    const match = line.match(/^(\S+)\s+(\S+)(?:\s+([\s\S]*))?$/);
    if (!match || !SSH_KEY_TYPES.has(match[1])) {
      throw new Error('SSH public key must use a supported OpenSSH key type.');
    }
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(match[2])) {
      throw new Error('SSH public key contains invalid base64 data.');
    }
    const key = `${match[1]} ${match[2]}${match[3] ? ` ${match[3].trim()}` : ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

export function validateCloudInitForm({
  vmName,
  hostname,
  username,
  authMethod = 'password',
  password = '',
  passwordConfirm,
  sshKeyText = '',
}) {
  const host = normalizeCloudInitHostname(hostname) || deriveCloudInitHostname(vmName);
  if (!isValidCloudInitHostname(host)) {
    return {
      error: 'Hostname may contain lowercase letters, digits, and hyphens, and cannot start or end with a hyphen.',
      values: null,
    };
  }
  const user = normalizeCloudInitUsername(username);
  if (!isValidCloudInitUsername(user)) {
    return {
      error: 'Enter a valid Linux username for the new VM.',
      values: null,
    };
  }

  const method = String(authMethod || 'password').toLowerCase();
  if (method === 'ssh') {
    let sshAuthorizedKeys;
    try {
      sshAuthorizedKeys = parseSshAuthorizedKeys(sshKeyText);
    } catch (err) {
      return { error: err.message, values: null };
    }
    if (sshAuthorizedKeys.length === 0) {
      return {
        error: 'Paste at least one SSH public key so you can sign in to the VM.',
        values: null,
      };
    }
    return {
      error: '',
      values: { hostname: host, username: user, authMethod: 'ssh', sshAuthorizedKeys },
    };
  }
  if (method !== 'password') {
    return { error: 'Choose password or SSH public key authentication.', values: null };
  }

  if (typeof password !== 'string' || password.length < CLOUD_INIT_PASSWORD_MIN_LENGTH) {
    return {
      error: `Password must be at least ${CLOUD_INIT_PASSWORD_MIN_LENGTH} characters.`,
      values: null,
    };
  }
  if (password.length > CLOUD_INIT_PASSWORD_MAX_LENGTH) {
    return {
      error: `Password must be at most ${CLOUD_INIT_PASSWORD_MAX_LENGTH} characters.`,
      values: null,
    };
  }
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(password)) {
    return { error: 'Password contains control characters.', values: null };
  }
  if (password.toLowerCase() === user.toLowerCase()) {
    return { error: "Password can't be the same as the username.", values: null };
  }
  if (passwordConfirm !== undefined && password !== passwordConfirm) {
    return { error: 'Password confirmation does not match.', values: null };
  }
  return {
    error: '',
    values: { hostname: host, username: user, authMethod: 'password', password },
  };
}