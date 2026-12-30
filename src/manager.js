import { EventEmitter } from 'node:events';
import { VERSION } from './config.js';
import {
  createCloudInitConfig,
  deriveCloudInitHostname,
} from './cloud-init.js';
import {
  METRICS_INTERVAL_MS,
  MetricsStore,
  parseRangeParam,
} from './metrics.js';
import {
  ADAPTER_NAME_MAX_LENGTH,
  AUTOMATIC_START_ACTIONS,
  AUTOMATIC_STOP_ACTIONS,
  BOOT_DEVICES,
  BOOT_ORDER_MAX_ITEMS,
  CHECKPOINT_ID_MAX_LENGTH,
  CHECKPOINT_NAME_MAX_LENGTH,
  CHECKPOINT_TYPES,
  CPU_COUNT_MAX,
  CPU_COUNT_MIN,
  DHCP_DNS_MAX_SERVERS,
  DHCP_LEASE_SECONDS_DEFAULT,
  DHCP_LEASE_SECONDS_MAX,
  DHCP_LEASE_SECONDS_MIN,
  DHCP_POOL_MAX_ADDRESSES,
  DHCP_PREFIX_MAX,
  DHCP_PREFIX_MIN,
  DNS_MAX_UPSTREAMS,
  DISK_MAX_GB,
  DISK_MIN_GB,
  IMAGE_ID_MAX_LENGTH,
  ISO_PATH_MAX_LENGTH,
  MAX_NETWORK_ADAPTERS,
  MEMORY_MAX_MB,
  MEMORY_MIN_MB,
  NOTES_MAX_LENGTH,
  SECURE_BOOT_TEMPLATES,
  STORAGE_LABEL_MAX_LENGTH,
  STORAGE_PATH_MAX_LENGTH,
  STORAGE_ROOT_MAX_LENGTH,
  SWITCH_NAME_MAX_LENGTH,
  SWITCH_TYPES,
  VM_NAME_MAX_LENGTH,
} from './limits.js';
import {
  broadcastAddressInt,
  intToIpv4,
  ipv4ToInt,
  isInSubnet,
  isValidIpv4,
  networkAddressInt,
  subnetsOverlap,
} from './dhcp.js';
import {
  isReservedSwitch,
  natRuleNameFor,
  unsupportedDhcp,
  unsupportedNat,
} from './switch-network.js';

import {
  StorageLocationStore,
  pathKey,
  rootsOverlap,
  storageLocationPaths,
} from './storage-locations.js';

export const DEFAULT_STORAGE_LOCATION_ID = 'default';
const STORAGE_LOCATION_ID_MAX_LENGTH = 64;
const STORAGE_LABEL_RE = /^[A-Za-z0-9][A-Za-z0-9 _-]*$/;

export const ACTIONS = ['start', 'shutdown', 'turnoff', 'restart', 'reset', 'pause', 'resume', 'save'];
const MAX_JOBS = 50;
const CLONE_MODES = Object.freeze(['copy', 'linked']);

export const ACTION_LABELS = {
  start: 'Start',
  shutdown: 'Shutdown',
  turnoff: 'Turn Off',
  restart: 'Restart',
  reset: 'Reset',
  pause: 'Pause',
  resume: 'Resume',
  save: 'Save',
};

export const ALLOWED_STATES = {
  start: ['Off', 'Saved'],
  shutdown: ['Running'],
  turnoff: ['Running', 'Paused', 'Saved'],
  restart: ['Running'],
  reset: ['Running', 'Paused'],
  pause: ['Running'],
  resume: ['Paused'],
  save: ['Running', 'Paused'],
};

const ALL_VM_STATES = Object.freeze([
  'Off',
  'Stopped',
  'Running',
  'Paused',
  'PausedCritical',
  'Saved',
  'SavedCritical',
  'Starting',
  'Stopping',
  'Saving',
  'Pausing',
  'Resuming',
]);

export const CONFIG_FIELDS = Object.freeze([
  'cpuCount',
  'memoryMB',
  'dynamicMemory',
  'memoryMinMB',
  'memoryMaxMB',
  'notes',
  'automaticStartAction',
  'automaticStopAction',
  'automaticCheckpointsEnabled',
  'checkpointType',
  'adapterName',
  'switchName',
  'networkAdapters',
  'isoPath',
  'renameTo',
  'secureBoot',
  'secureBootTemplate',
  'bootOrder',
]);

export const ALLOWED_CONFIG_STATES = Object.freeze({
  cpuCount: ['Off'],
  memoryMB: ['Off'],
  dynamicMemory: ['Off'],
  memoryMinMB: ['Off'],
  memoryMaxMB: ['Off'],
  notes: [...ALL_VM_STATES],
  automaticStartAction: [...ALL_VM_STATES],
  automaticStopAction: [...ALL_VM_STATES],
  automaticCheckpointsEnabled: [...ALL_VM_STATES],
  checkpointType: [...ALL_VM_STATES],
  adapterName: [...ALL_VM_STATES],
  switchName: [...ALL_VM_STATES],
  networkAdapters: [...ALL_VM_STATES],
  isoPath: [...ALL_VM_STATES],
  renameTo: ['Off'],
  secureBoot: ['Off'],
  secureBootTemplate: ['Off'],
  bootOrder: ['Off'],
});

export const FIRMWARE_CONFIG_FIELDS = Object.freeze([
  'secureBoot',
  'secureBootTemplate',
  'bootOrder',
]);

export class UserError extends Error {
  constructor(message, status = 400, extra = {}) {
    super(message);
    this.name = 'UserError';
    this.status = status;
    Object.assign(this, extra);
  }
}

const PERMISSION_RE = /required permission|access is denied|akses ditolak|0x80070005|unauthorized operation|cannot find the file specified.*permission/i;

export function cleanError(err) {
  let msg = (err && err.message ? err.message : String(err ?? 'Unknown error.')).trim();
  msg = msg.replace(/\r?\n+/g, ' ').replace(/\s{2,}/g, ' ');
  const isPermission = err?.code === 'PERMISSION' || PERMISSION_RE.test(msg);
  if (isPermission && !msg.includes('Run the server as Administrator')) {
    msg += ' Run the server as Administrator (use start.ps1) to manage Hyper-V.';
  }
  if (!msg) msg = 'Unknown error.';
  return msg;
}

const CODE_HTTP_STATUS = Object.freeze({
  INVALID_INPUT: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PERMISSION: 403,
  TIMEOUT: 504,
  AGENT_TIMEOUT: 504,
  AGENT_BUSY: 503,
  AGENT_EXITED: 503,
  INTERNAL: 500,
});

export function httpStatusForError(err, fallback = 500) {
  if (err instanceof UserError && Number.isInteger(err.status)) return err.status;
  if (err?.code && Object.prototype.hasOwnProperty.call(CODE_HTTP_STATUS, err.code)) {
    return CODE_HTTP_STATUS[err.code];
  }
  if (Number.isInteger(err?.status)) return err.status;
  return fallback;
}

export function statusForError(err, fallback = 500) {
  return httpStatusForError(err, fallback);
}

function errorExtra(err) {
  const extra = {};
  if (err?.code) extra.code = err.code;
  if (err?.indeterminate) extra.indeterminate = true;
  return extra;
}

function indeterminateMessage(err, message) {
  if (!(err?.indeterminate || err?.code === 'INDETERMINATE')) return message;
  if (/verifikasi status|periksa status|check the VM state/i.test(message)) return message;
  return `${message} The outcome is unknown; check the VM state before trying again.`;
}

function toCloudInitUserError(err) {
  if (err instanceof UserError) return err;
  return new UserError(
    err?.message || 'Invalid cloud-init settings.',
    Number.isInteger(err?.status) ? err.status : 400,
    { code: err?.code || 'INVALID_INPUT' },
  );
}

function validateNetworkAdapters(value, { allowName = false } = {}) {
  if (!Array.isArray(value)) throw new UserError('Network adapters must be an array.', 400);
  if (value.length < 1 || value.length > MAX_NETWORK_ADAPTERS) {
    throw new UserError(
      `Network adapters must contain between 1 and ${MAX_NETWORK_ADAPTERS} items.`,
      400,
    );
  }
  const seenNames = new Set();
  return value.map((item, index) => {
    const label = `Network adapter ${index + 1}`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new UserError(`${label} must be an object.`, 400);
    }
    const allowedKeys = allowName ? ['name', 'switchName'] : ['switchName'];
    const unknown = Object.keys(item).filter(
      (key) => !allowedKeys.includes(key) && item[key] !== undefined,
    );
    if (unknown.length > 0) {
      throw new UserError(`${label} has unknown fields: ${unknown.join(', ')}.`, 400);
    }
    if (typeof item.switchName !== 'string') {
      throw new UserError(`${label} switchName must be text.`, 400);
    }
    const switchName = item.switchName.trim();
    if (switchName.length > SWITCH_NAME_MAX_LENGTH) {
      throw new UserError(`${label} switchName is too long.`, 400);
    }
    const out = { switchName };
    if (allowName && item.name !== undefined) {
      if (typeof item.name !== 'string') {
        throw new UserError(`${label} adapter name must be text.`, 400);
      }
      const name = item.name.trim();
      if (!name) throw new UserError(`${label} adapter name is required when name is set.`, 400);
      if (name.length > ADAPTER_NAME_MAX_LENGTH) {
        throw new UserError(
          `${label} adapter name must be at most ${ADAPTER_NAME_MAX_LENGTH} characters.`,
          400,
        );
      }
      const key = name.toLowerCase();
      if (seenNames.has(key)) {
        throw new UserError(`Network adapter name '${name}' is repeated.`, 400);
      }
      seenNames.add(key);
      return { name, switchName };
    }
    return out;
  });
}

export function validateCreateSpec(input) {
  if (!input || typeof input !== 'object') throw new UserError('Invalid VM data.', 400);
  const name = String(input.name ?? '').trim();
  if (!name) throw new UserError('VM name is required.', 400);
  if (name.length > VM_NAME_MAX_LENGTH) {
    throw new UserError(`VM name must be at most ${VM_NAME_MAX_LENGTH} characters.`, 400);
  }
  if (/[\\/:*?"<>|]/.test(name)) throw new UserError('VM name contains characters that aren\'t allowed (\\ / : * ? " < > |).', 400);
  if (/^\.+$/.test(name)) throw new UserError('VM name can\'t consist only of dots.', 400);

  const generation = Number(input.generation);
  if (generation !== 1 && generation !== 2) throw new UserError('VM generation must be 1 or 2.', 400);

  const cpuCount = Number(input.cpuCount);
  if (!Number.isInteger(cpuCount) || cpuCount < CPU_COUNT_MIN || cpuCount > CPU_COUNT_MAX) {
    throw new UserError(`Virtual CPU count must be a whole number between ${CPU_COUNT_MIN} and ${CPU_COUNT_MAX}.`, 400);
  }

  const memoryMB = Number(input.memoryMB);
  if (!Number.isFinite(memoryMB) || memoryMB < MEMORY_MIN_MB || memoryMB > MEMORY_MAX_MB) {
    throw new UserError(`Startup memory must be between ${MEMORY_MIN_MB} and ${MEMORY_MAX_MB} MB.`, 400);
  }
  if (!Number.isInteger(memoryMB)) throw new UserError('Startup memory must be a whole number (MB).', 400);

  const diskGB = Number(input.diskGB);
  if (!Number.isInteger(diskGB) || diskGB < DISK_MIN_GB || diskGB > DISK_MAX_GB) {
    throw new UserError(`Disk size must be a whole number between ${DISK_MIN_GB} and ${DISK_MAX_GB} GB.`, 400);
  }

  const dynamicMemory = optionalBooleanField(input, 'dynamicMemory', 'Dynamic memory', true);
  let memoryMinMB = memoryMB;
  let memoryMaxMB = memoryMB;
  if (dynamicMemory) {
    memoryMinMB = input.memoryMinMB === undefined ? memoryMB : Number(input.memoryMinMB);
    memoryMaxMB = input.memoryMaxMB === undefined ? memoryMB : Number(input.memoryMaxMB);
    if (!Number.isInteger(memoryMinMB) || !Number.isInteger(memoryMaxMB)) {
      throw new UserError('Minimum and maximum memory must be whole numbers (MB).', 400);
    }
    if (memoryMinMB < MEMORY_MIN_MB) throw new UserError(`Dynamic minimum memory must be at least ${MEMORY_MIN_MB} MB.`, 400);
    if (memoryMaxMB > MEMORY_MAX_MB) {
      throw new UserError(`Dynamic maximum memory must be at most ${MEMORY_MAX_MB} MB.`, 400);
    }
    if (memoryMaxMB < memoryMinMB) throw new UserError('Maximum memory must be greater than or equal to minimum memory.', 400);
    if (memoryMB < memoryMinMB || memoryMB > memoryMaxMB) {
      throw new UserError('Startup memory must be between minimum and maximum memory.', 400);
    }
  }

  const storagePath = String(input.storagePath ?? '').trim();
  if (storagePath.length > STORAGE_PATH_MAX_LENGTH) throw new UserError('Storage path is too long.', 400);
  const locationId = String(input.locationId ?? '').trim();
  if (locationId.length > STORAGE_LOCATION_ID_MAX_LENGTH || hasControlCharacter(locationId)) {
    throw new UserError('Storage location is not valid.', 400);
  }
  const imageId = String(input.imageId ?? '').trim();
  if (imageId.length > IMAGE_ID_MAX_LENGTH) {
    throw new UserError(`Image ID must be at most ${IMAGE_ID_MAX_LENGTH} characters.`, 400);
  }
  if (hasControlCharacter(imageId)) throw new UserError('Image ID contains characters that aren\'t allowed.', 400);

  let cloneMode = 'copy';
  if (input.cloneMode !== undefined && input.cloneMode !== null && input.cloneMode !== '') {
    if (typeof input.cloneMode !== 'string' || !CLONE_MODES.includes(input.cloneMode.trim())) {
      throw new UserError(`Deploy mode must be one of: ${CLONE_MODES.join(', ')}.`, 400);
    }
    cloneMode = input.cloneMode.trim();
  }
  if (cloneMode === 'linked') {
    if (!imageId) throw new UserError('Linked clone is only available when deploying from an image.', 400);
    if (input.acknowledgeLinkedRisk !== true) {
      throw new UserError(
        'Linked clone requires you to acknowledge that the VM depends on its image and stops working if the image is deleted, moved, or changed.',
        400,
      );
    }
  }

  let cloudInit;
  if (imageId) {
    if (input.cloudInit === undefined || input.cloudInit === null) {
      try {
        cloudInit = createCloudInitConfig(
          { hostname: deriveCloudInitHostname(name) },
          name,
          { requireAccess: false },
        );
      } catch (err) {
        throw toCloudInitUserError(err);
      }
    } else {
      try {
        cloudInit = createCloudInitConfig(input.cloudInit, name);
      } catch (err) {
        throw toCloudInitUserError(err);
      }
    }
  } else if (input.cloudInit !== undefined && input.cloudInit !== null) {
    throw new UserError('Cloud-init settings are only available when deploying from an image.', 400);
  }

  let networkAdapters;
  if (input.networkAdapters !== undefined) {
    if (input.switchName !== undefined && String(input.switchName ?? '').trim() !== '') {
      throw new UserError('Use either switchName or networkAdapters, not both.', 400);
    }
    networkAdapters = validateNetworkAdapters(input.networkAdapters);
  } else {
    const switchName = String(input.switchName ?? '').trim();
    if (switchName.length > SWITCH_NAME_MAX_LENGTH) throw new UserError('Switch name is too long.', 400);
    networkAdapters = [{ switchName }];
  }
  const switchName = networkAdapters[0].switchName;
  const isoPath = String(input.isoPath ?? '').trim();
  if (isoPath.length > ISO_PATH_MAX_LENGTH) throw new UserError('ISO path is too long.', 400);

  let secureBoot;
  let secureBootTemplate = '';
  const hasSecureBootInput = input.secureBoot !== undefined && input.secureBoot !== null;
  const hasSecureBootTemplateInput =
    input.secureBootTemplate !== undefined &&
    input.secureBootTemplate !== null &&
    String(input.secureBootTemplate).trim() !== '';
  if (generation === 1 && (hasSecureBootInput || hasSecureBootTemplateInput)) {
    throw new UserError('Secure Boot settings apply only to Generation 2 VMs.', 400);
  }
  if (generation === 2) {
    if (hasSecureBootInput) {
      if (typeof input.secureBoot !== 'boolean') {
        throw new UserError('Secure Boot must be a boolean.', 400);
      }
      secureBoot = input.secureBoot;
    }
    if (hasSecureBootTemplateInput) {
      const template = String(input.secureBootTemplate).trim();
      if (!SECURE_BOOT_TEMPLATES.includes(template)) {
        throw new UserError(
          `Secure Boot template must be one of: ${SECURE_BOOT_TEMPLATES.join(', ')}.`,
          400,
        );
      }
      secureBootTemplate = template;
    }
  }

  const spec = {
    name,
    generation,
    cpuCount,
    memoryMB,
    dynamicMemory,
    memoryMinMB,
    memoryMaxMB,
    diskGB,
    storagePath,
    switchName,
    networkAdapters,
    isoPath,
    startAfterCreate: optionalBooleanField(input, 'startAfterCreate', 'Start after creation'),
  };
  if (locationId && locationId !== DEFAULT_STORAGE_LOCATION_ID) spec.locationId = locationId;
  if (imageId) spec.imageId = imageId;
  if (imageId && cloneMode === 'linked') spec.cloneMode = cloneMode;
  if (cloudInit) spec.cloudInit = cloudInit;
  if (secureBoot !== undefined) spec.secureBoot = secureBoot;
  if (secureBootTemplate) spec.secureBootTemplate = secureBootTemplate;
  return spec;
}

export function validateStorageRootInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new UserError('Invalid storage settings.', 400);
  }
  if (typeof input.rootPath !== 'string') {
    throw new UserError('Storage root must be text.', 400);
  }
  const rootPath = input.rootPath.trim();
  if (!rootPath) throw new UserError('Storage root is required.', 400);
  if (rootPath.length > STORAGE_ROOT_MAX_LENGTH) {
    throw new UserError(
      `Storage root must be at most ${STORAGE_ROOT_MAX_LENGTH} characters.`,
      400,
    );
  }
  if (hasControlCharacter(rootPath)) {
    throw new UserError('Storage root contains characters that aren\'t allowed.', 400);
  }
  return rootPath;
}

export function validateStorageLocationInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new UserError('Invalid storage location.', 400);
  }
  if (typeof input.label !== 'string') throw new UserError('Location label must be text.', 400);
  const label = input.label.trim();
  if (!label) throw new UserError('Location label is required.', 400);
  if (label.length > STORAGE_LABEL_MAX_LENGTH) {
    throw new UserError(`Location label must be at most ${STORAGE_LABEL_MAX_LENGTH} characters.`, 400);
  }
  if (!STORAGE_LABEL_RE.test(label)) {
    throw new UserError(
      'Location label can only contain letters, digits, spaces, "-" and "_", and must start with a letter or digit.',
      400,
    );
  }
  if (label.toLowerCase() === DEFAULT_STORAGE_LOCATION_ID) {
    throw new UserError("'Default' is reserved for the host's default storage.", 400);
  }
  const rootPath = validateStorageRootInput({ rootPath: input.rootPath });
  return { label, rootPath };
}

function requireLocationId(value, label) {
  if (typeof value !== 'string') throw new UserError(`${label} is required.`, 400);
  const id = value.trim();
  if (!id) throw new UserError(`${label} is required.`, 400);
  if (id.length > STORAGE_LOCATION_ID_MAX_LENGTH || hasControlCharacter(id)) {
    throw new UserError(`${label} is not valid.`, 400);
  }
  return id;
}

export function validateImageReplicateInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new UserError('Invalid image copy request.', 400);
  }
  if (typeof input.imageId !== 'string' || !input.imageId.trim()) {
    throw new UserError('Image is required.', 400);
  }
  const imageId = input.imageId.trim();
  if (imageId.length > IMAGE_ID_MAX_LENGTH) {
    throw new UserError(`Image ID must be at most ${IMAGE_ID_MAX_LENGTH} characters.`, 400);
  }
  if (hasControlCharacter(imageId)) {
    throw new UserError("Image ID contains characters that aren't allowed.", 400);
  }
  const sourceLocationId = requireLocationId(input.sourceLocationId, 'Source location');
  const targetLocationId = requireLocationId(input.targetLocationId, 'Target location');
  if (sourceLocationId === targetLocationId) {
    throw new UserError('Source and target locations must be different.', 400);
  }
  return { imageId, sourceLocationId, targetLocationId };
}

function defaultLocationLabel(rootPath) {
  const drive = /^([A-Za-z]):/.exec(String(rootPath ?? '').trim());
  return drive ? `Default (${drive[1].toUpperCase()}:)` : 'Default';
}

function imageDisplayName(imageId) {
  const parts = String(imageId ?? '').split('/').filter(Boolean);
  const file = parts.pop() || '';
  const base = file.replace(/\.vhdx$/i, '');
  if (base.toLowerCase() === 'disk' && parts.length > 0) return parts[parts.length - 1];
  return base || String(imageId ?? '');
}

function hasControlCharacter(value) {
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) < 32) return true;
  }
  return false;
}

function requireBooleanField(value, label) {
  if (typeof value !== 'boolean') throw new UserError(`${label} must be a boolean.`, 400);
  return value;
}

function optionalBooleanField(input, key, label, fallback = false) {
  if (!Object.prototype.hasOwnProperty.call(input, key) || input[key] === undefined) return fallback;
  return requireBooleanField(input[key], label);
}

function requireStringField(value, label) {
  if (typeof value !== 'string') throw new UserError(`${label} must be text.`, 400);
  return value;
}

function requireIntegerInRange(value, min, max, label) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new UserError(`${label} must be a whole number between ${min} and ${max}.`, 400);
  }
  return value;
}

export function validateVmConfig(input, { generation = 2 } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new UserError('Invalid VM configuration data.', 400);
  }
  const keys = Object.keys(input).filter((key) => input[key] !== undefined);
  if (keys.length === 0) throw new UserError('No changes were requested.', 400);
  const unknown = keys.filter((key) => !CONFIG_FIELDS.includes(key));
  if (unknown.length > 0) {
    throw new UserError(`Unknown configuration field: ${unknown.join(', ')}.`, 400);
  }
  const firmwareKeys = keys.filter((key) => FIRMWARE_CONFIG_FIELDS.includes(key));
  if (firmwareKeys.length > 0 && Number(generation) !== 2) {
    throw new UserError('Firmware and boot settings apply only to Generation 2 VMs.', 400);
  }
  const has = (key) => Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined;
  const out = {};

  if (has('cpuCount')) {
    out.cpuCount = requireIntegerInRange(input.cpuCount, CPU_COUNT_MIN, CPU_COUNT_MAX, 'Virtual CPU count');
  }
  if (has('memoryMB')) {
    out.memoryMB = requireIntegerInRange(input.memoryMB, MEMORY_MIN_MB, MEMORY_MAX_MB, 'Startup memory');
  }
  if (has('dynamicMemory')) {
    out.dynamicMemory = requireBooleanField(input.dynamicMemory, 'Dynamic memory');
  }
  if (has('memoryMinMB')) {
    out.memoryMinMB = requireIntegerInRange(input.memoryMinMB, MEMORY_MIN_MB, MEMORY_MAX_MB, 'Minimum memory');
  }
  if (has('memoryMaxMB')) {
    out.memoryMaxMB = requireIntegerInRange(input.memoryMaxMB, MEMORY_MIN_MB, MEMORY_MAX_MB, 'Maximum memory');
  }
  const minMB = has('memoryMinMB') ? out.memoryMinMB : null;
  const maxMB = has('memoryMaxMB') ? out.memoryMaxMB : null;
  const startupMB = has('memoryMB') ? out.memoryMB : null;
  if (minMB != null && maxMB != null && maxMB < minMB) {
    throw new UserError('Maximum memory must be greater than or equal to minimum memory.', 400);
  }
  if (startupMB != null && minMB != null && startupMB < minMB) {
    throw new UserError('Startup memory must be greater than or equal to minimum memory.', 400);
  }
  if (startupMB != null && maxMB != null && startupMB > maxMB) {
    throw new UserError('Startup memory must be less than or equal to maximum memory.', 400);
  }
  if (has('notes')) {
    const notes = requireStringField(input.notes, 'Notes').trim();
    if (notes.length > NOTES_MAX_LENGTH) {
      throw new UserError(`Notes must be at most ${NOTES_MAX_LENGTH} characters.`, 400);
    }
    out.notes = notes;
  }
  if (has('automaticStartAction')) {
    const value = requireStringField(input.automaticStartAction, 'Automatic start action').trim();
    if (!AUTOMATIC_START_ACTIONS.includes(value)) {
      throw new UserError(`Automatic start action must be one of: ${AUTOMATIC_START_ACTIONS.join(', ')}.`, 400);
    }
    out.automaticStartAction = value;
  }
  if (has('automaticStopAction')) {
    const value = requireStringField(input.automaticStopAction, 'Automatic stop action').trim();
    if (!AUTOMATIC_STOP_ACTIONS.includes(value)) {
      throw new UserError(`Automatic stop action must be one of: ${AUTOMATIC_STOP_ACTIONS.join(', ')}.`, 400);
    }
    out.automaticStopAction = value;
  }
  if (has('automaticCheckpointsEnabled')) {
    out.automaticCheckpointsEnabled = requireBooleanField(
      input.automaticCheckpointsEnabled,
      'Automatic checkpoints',
    );
  }
  if (has('checkpointType')) {
    const value = requireStringField(input.checkpointType, 'Checkpoint type').trim();
    if (!CHECKPOINT_TYPES.includes(value)) {
      throw new UserError(`Checkpoint type must be one of: ${CHECKPOINT_TYPES.join(', ')}.`, 400);
    }
    out.checkpointType = value;
  }
  if (has('networkAdapters') && (has('adapterName') || has('switchName'))) {
    throw new UserError('networkAdapters cannot be combined with adapterName or switchName.', 400);
  }
  if (has('adapterName')) {
    const adapterName = requireStringField(input.adapterName, 'Adapter name').trim();
    if (adapterName.length > ADAPTER_NAME_MAX_LENGTH) {
      throw new UserError(`Adapter name must be at most ${ADAPTER_NAME_MAX_LENGTH} characters.`, 400);
    }
    out.adapterName = adapterName;
  }
  if (has('switchName')) {
    const switchName = requireStringField(input.switchName, 'Switch name').trim();
    if (switchName.length > SWITCH_NAME_MAX_LENGTH) {
      throw new UserError(`Switch name must be at most ${SWITCH_NAME_MAX_LENGTH} characters.`, 400);
    }
    out.switchName = switchName;
  }
  if (out.adapterName && !has('switchName')) {
    throw new UserError('switchName is required when adapterName is set.', 400);
  }
  if (has('networkAdapters')) {
    out.networkAdapters = validateNetworkAdapters(input.networkAdapters, { allowName: true });
  }
  if (has('isoPath')) {
    const isoPath = requireStringField(input.isoPath, 'ISO path').trim();
    if (isoPath.length > ISO_PATH_MAX_LENGTH) {
      throw new UserError(`ISO path must be at most ${ISO_PATH_MAX_LENGTH} characters.`, 400);
    }
    out.isoPath = isoPath;
  }
  if (has('renameTo')) {
    const renameTo = requireStringField(input.renameTo, 'New VM name').trim();
    if (!renameTo) throw new UserError('New VM name is required.', 400);
    if (renameTo.length > VM_NAME_MAX_LENGTH) {
      throw new UserError(`VM name must be at most ${VM_NAME_MAX_LENGTH} characters.`, 400);
    }
    if (/[\\/:*?"<>|]/.test(renameTo)) {
      throw new UserError('VM name contains characters that aren\'t allowed (\\ / : * ? " < > |).', 400);
    }
    if (/^\.+$/.test(renameTo)) throw new UserError('VM name can\'t consist only of dots.', 400);
    out.renameTo = renameTo;
  }
  if (has('secureBoot')) {
    out.secureBoot = requireBooleanField(input.secureBoot, 'Secure Boot');
  }
  if (has('secureBootTemplate')) {
    const template = requireStringField(input.secureBootTemplate, 'Secure Boot template').trim();
    if (!SECURE_BOOT_TEMPLATES.includes(template)) {
      throw new UserError(
        `Secure Boot template must be one of: ${SECURE_BOOT_TEMPLATES.join(', ')}.`,
        400,
      );
    }
    out.secureBootTemplate = template;
  }
  if (has('bootOrder')) {
    if (!Array.isArray(input.bootOrder)) {
      throw new UserError('Boot order must be an array of boot devices.', 400);
    }
    if (input.bootOrder.length < 1 || input.bootOrder.length > BOOT_ORDER_MAX_ITEMS) {
      throw new UserError(`Boot order must contain 1 to ${BOOT_ORDER_MAX_ITEMS} devices.`, 400);
    }
    const normalized = [];
    for (const item of input.bootOrder) {
      if (typeof item !== 'string' || !BOOT_DEVICES.includes(item)) {
        throw new UserError(`Boot device must be one of: ${BOOT_DEVICES.join(', ')}.`, 400);
      }
      if (normalized.includes(item)) {
        throw new UserError('Boot devices can\'t be repeated.', 400);
      }
      normalized.push(item);
    }
    out.bootOrder = normalized;
  }
  return out;
}

function requireSwitchName(value, label = 'Switch name') {
  const name = requireStringField(value, label).trim();
  if (!name) throw new UserError(`${label} is required.`, 400);
  if (name.length > SWITCH_NAME_MAX_LENGTH) {
    throw new UserError(`${label} must be at most ${SWITCH_NAME_MAX_LENGTH} characters.`, 400);
  }
  if (/[\\/:*?"<>|]/.test(name)) {
    throw new UserError(`${label} contains characters that aren't allowed (\\ / : * ? " < > |).`, 400);
  }
  if (/^\.+$/.test(name)) throw new UserError(`${label} can't consist only of dots.`, 400);
  if (/^\s|\s$/.test(name)) throw new UserError(`${label} can't start or end with a space.`, 400);
  return name;
}

function requireNonNegativeInt(value, label) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 64) {
    throw new UserError(`${label} is invalid.`, 400);
  }
  return value;
}

export function validateDiskResize(input) {
  const { controllerType, controllerNumber, controllerLocation } = validateDiskRef(input, 'Invalid disk resize data.');
  const sizeGB = requireIntegerInRange(input.sizeGB, DISK_MIN_GB, DISK_MAX_GB, 'Disk size');
  return { controllerType, controllerNumber, controllerLocation, sizeGB };
}

export function validateDiskRef(input, invalidMessage = 'Invalid disk data.') {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new UserError(invalidMessage, 400);
  }
  const controllerType = requireStringField(input.controllerType, 'Controller type').trim().toUpperCase();
  if (controllerType !== 'IDE' && controllerType !== 'SCSI') {
    throw new UserError('Disk controller type must be IDE or SCSI.', 400);
  }
  const controllerNumber = requireNonNegativeInt(input.controllerNumber, 'Controller number');
  const controllerLocation = requireNonNegativeInt(input.controllerLocation, 'Controller location');
  return { controllerType, controllerNumber, controllerLocation };
}

function normalizeIpField(value, label, { required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new UserError(`${label} is required.`, 400);
    return null;
  }
  if (typeof value !== 'string') throw new UserError(`${label} must be text.`, 400);
  const trimmed = value.trim();
  if (!trimmed) {
    if (required) throw new UserError(`${label} is required.`, 400);
    return null;
  }
  if (!isValidIpv4(trimmed)) {
    throw new UserError(`${label} must be a valid IPv4 address.`, 400);
  }
  return trimmed;
}

export function validateHostNetwork(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new UserError('Invalid host network data.', 400);
  }
  const keys = Object.keys(input).filter((key) => input[key] !== undefined);
  const allowed = ['ipAddress', 'prefixLength', 'dhcp', 'nat'];
  const unknown = keys.filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    throw new UserError(`Unknown host network field: ${unknown.join(', ')}.`, 400);
  }
  const ipAddress = normalizeIpField(input.ipAddress, 'Host IP address', { required: true });
  const prefixLength = Number(input.prefixLength);
  if (
    !Number.isInteger(prefixLength) ||
    prefixLength < DHCP_PREFIX_MIN ||
    prefixLength > DHCP_PREFIX_MAX
  ) {
    throw new UserError(
      `Prefix length must be a whole number between ${DHCP_PREFIX_MIN} and ${DHCP_PREFIX_MAX}.`,
      400,
    );
  }
  const ipInt = ipv4ToInt(ipAddress);
  const networkInt = networkAddressInt(ipInt, prefixLength);
  const broadcastInt = broadcastAddressInt(ipInt, prefixLength);
  if (ipInt === networkInt) {
    throw new UserError(
      `${ipAddress} is the network address for /${prefixLength}; choose a host address.`,
      400,
    );
  }
  if (ipInt === broadcastInt) {
    throw new UserError(
      `${ipAddress} is the broadcast address for /${prefixLength}; choose a host address.`,
      400,
    );
  }

  let dhcp = { enabled: false };
  if (input.dhcp !== undefined) {
    const raw = input.dhcp;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new UserError('DHCP configuration must be an object.', 400);
    }
    const dhcpKeys = Object.keys(raw).filter((key) => raw[key] !== undefined);
    const allowedDhcp = [
      'enabled',
      'rangeStart',
      'rangeEnd',
      'gateway',
      'dnsServers',
      'leaseSeconds',
    ];
    const unknownDhcp = dhcpKeys.filter((key) => !allowedDhcp.includes(key));
    if (unknownDhcp.length > 0) {
      throw new UserError(`Unknown DHCP configuration field: ${unknownDhcp.join(', ')}.`, 400);
    }
    if (raw.enabled === undefined) {
      throw new UserError('DHCP enabled flag is required.', 400);
    }
    const enabled = requireBooleanField(raw.enabled, 'DHCP enabled');
    if (!enabled) {
      dhcp = { enabled: false };
    } else {
      const rangeStart = normalizeIpField(raw.rangeStart, 'DHCP range start', { required: true });
      const rangeEnd = normalizeIpField(raw.rangeEnd, 'DHCP range end', { required: true });
      if (
        !isInSubnet(rangeStart, ipAddress, prefixLength) ||
        !isInSubnet(rangeEnd, ipAddress, prefixLength)
      ) {
        throw new UserError(
          'DHCP range must be in the same subnet as the host IP address.',
          400,
        );
      }
      if (
        ipv4ToInt(rangeStart) === networkInt ||
        ipv4ToInt(rangeEnd) === networkInt ||
        ipv4ToInt(rangeStart) === broadcastInt ||
        ipv4ToInt(rangeEnd) === broadcastInt
      ) {
        throw new UserError('DHCP range must use usable host addresses.', 400);
      }
      const startInt = ipv4ToInt(rangeStart);
      const endInt = ipv4ToInt(rangeEnd);
      if (startInt > endInt) {
        throw new UserError(
          'DHCP range start must be less than or equal to the range end.',
          400,
        );
      }
      if (startInt <= ipInt && ipInt <= endInt) {
        throw new UserError('DHCP range must not include the host IP address.', 400);
      }
      const count = endInt - startInt + 1;
      if (count > DHCP_POOL_MAX_ADDRESSES) {
        throw new UserError(
          `DHCP range must contain at most ${DHCP_POOL_MAX_ADDRESSES} addresses.`,
          400,
        );
      }
      const gateway = normalizeIpField(raw.gateway, 'Gateway');
      if (gateway) {
        if (!isInSubnet(gateway, ipAddress, prefixLength)) {
          throw new UserError(
            'Gateway must be in the same subnet as the host IP address.',
            400,
          );
        }
        const gatewayInt = ipv4ToInt(gateway);
        if (gatewayInt === networkInt || gatewayInt === broadcastInt) {
          throw new UserError('Gateway must be a usable host address.', 400);
        }
        if (gatewayInt !== ipInt && gatewayInt >= startInt && gatewayInt <= endInt) {
          throw new UserError('Gateway must not be inside the DHCP range.', 400);
        }
      }
      const dnsServers = [];
      if (raw.dnsServers !== undefined) {
        if (!Array.isArray(raw.dnsServers)) {
          throw new UserError('DNS servers must be an array.', 400);
        }
        if (raw.dnsServers.length > DHCP_DNS_MAX_SERVERS) {
          throw new UserError(
            `At most ${DHCP_DNS_MAX_SERVERS} DNS servers can be set.`,
            400,
          );
        }
        for (const item of raw.dnsServers) {
          const dns = normalizeIpField(item, 'DNS server', { required: true });
          if (!dnsServers.includes(dns)) dnsServers.push(dns);
        }
      }
      let leaseSeconds = DHCP_LEASE_SECONDS_DEFAULT;
      if (raw.leaseSeconds !== undefined) {
        const lease = Number(raw.leaseSeconds);
        if (
          !Number.isInteger(lease) ||
          lease < DHCP_LEASE_SECONDS_MIN ||
          lease > DHCP_LEASE_SECONDS_MAX
        ) {
          throw new UserError(
            `Lease time must be a whole number between ${DHCP_LEASE_SECONDS_MIN} and ${DHCP_LEASE_SECONDS_MAX} seconds.`,
            400,
          );
        }
        leaseSeconds = lease;
      }
      dhcp = {
        enabled: true,
        rangeStart,
        rangeEnd,
        gateway: gateway || null,
        dnsServers,
        leaseSeconds,
      };
    }
  }

  let nat = { enabled: false, dnsForwarder: false, dnsUpstreams: [] };
  if (input.nat !== undefined) {
    const raw = input.nat;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new UserError('NAT configuration must be an object.', 400);
    }
    const natKeys = Object.keys(raw).filter((key) => raw[key] !== undefined);
    const allowedNat = ['enabled', 'dnsForwarder', 'dnsUpstreams'];
    const unknownNat = natKeys.filter((key) => !allowedNat.includes(key));
    if (unknownNat.length > 0) {
      throw new UserError(`Unknown NAT configuration field: ${unknownNat.join(', ')}.`, 400);
    }
    if (raw.enabled === undefined) {
      throw new UserError('NAT enabled flag is required.', 400);
    }
    const enabled = requireBooleanField(raw.enabled, 'NAT enabled');
    if (!enabled) {
      if (raw.dnsForwarder !== undefined && requireBooleanField(raw.dnsForwarder, 'DNS forwarder')) {
        throw new UserError('DNS forwarder requires NAT to be enabled.', 400);
      }
      if (raw.dnsUpstreams !== undefined && !Array.isArray(raw.dnsUpstreams)) {
        throw new UserError('DNS upstream servers must be an array.', 400);
      }
      if (Array.isArray(raw.dnsUpstreams) && raw.dnsUpstreams.length > 0) {
        throw new UserError('DNS upstream servers require NAT to be enabled.', 400);
      }
      nat = { enabled: false, dnsForwarder: false, dnsUpstreams: [] };
    } else {
      let dnsForwarder = true;
      if (raw.dnsForwarder !== undefined) {
        dnsForwarder = requireBooleanField(raw.dnsForwarder, 'DNS forwarder');
      }
      const dnsUpstreams = [];
      if (raw.dnsUpstreams !== undefined) {
        if (!Array.isArray(raw.dnsUpstreams)) {
          throw new UserError('DNS upstream servers must be an array.', 400);
        }
        if (raw.dnsUpstreams.length > DNS_MAX_UPSTREAMS) {
          throw new UserError(
            `At most ${DNS_MAX_UPSTREAMS} DNS upstream servers can be set.`,
            400,
          );
        }
        for (const item of raw.dnsUpstreams) {
          const upstream = normalizeIpField(item, 'DNS upstream server', { required: true });
          if (upstream === ipAddress) {
            throw new UserError(
              'DNS upstream server must not be the switch host IP address.',
              400,
            );
          }
          if (!dnsUpstreams.includes(upstream)) dnsUpstreams.push(upstream);
        }
      }
      nat = { enabled: true, dnsForwarder, dnsUpstreams };
    }
  }

  if (nat.enabled && dhcp.enabled) {
    dhcp.gateway = ipAddress;
    if (nat.dnsForwarder) {
      dhcp.dnsServers = [ipAddress];
    } else if (dhcp.dnsServers.includes(ipAddress)) {
      throw new UserError(
        'DNS servers for VMs must not be the switch host IP address when the DNS forwarder is disabled.',
        400,
      );
    }
  }

  return { ipAddress, prefixLength, dhcp, nat };
}

export function validateSwitchSpec(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new UserError('Invalid virtual switch data.', 400);
  }
  const name = requireSwitchName(input.name);
  const switchType = requireStringField(input.switchType, 'Switch type').trim();
  if (!SWITCH_TYPES.includes(switchType)) {
    throw new UserError(`Switch type must be one of: ${SWITCH_TYPES.join(', ')}.`, 400);
  }
  let hostNetwork;
  if (input.hostNetwork !== undefined && input.hostNetwork !== null) {
    if (switchType !== 'Internal') {
      throw new UserError(
        'Host network configuration is only available for Internal switches.',
        400,
      );
    }
    hostNetwork = validateHostNetwork(input.hostNetwork);
  }
  const netAdapterName = requireStringField(input.netAdapterName ?? '', 'Network adapter name').trim();
  if (netAdapterName.length > SWITCH_NAME_MAX_LENGTH) {
    throw new UserError(`Network adapter name must be at most ${SWITCH_NAME_MAX_LENGTH} characters.`, 400);
  }
  let allowManagementOS;
  if (input.allowManagementOS !== undefined && input.allowManagementOS !== null) {
    allowManagementOS = requireBooleanField(input.allowManagementOS, 'AllowManagementOS');
  }
  const notes = requireStringField(input.notes ?? '', 'Notes').trim();
  if (notes.length > NOTES_MAX_LENGTH) {
    throw new UserError(`Switch notes must be at most ${NOTES_MAX_LENGTH} characters.`, 400);
  }
  if (switchType === 'External' && !netAdapterName) {
    throw new UserError('An External switch needs the name of a physical network adapter on the host.', 400);
  }
  if (switchType !== 'External' && netAdapterName) {
    throw new UserError('A network adapter is used only by External switches.', 400);
  }
  const spec = { name, switchType };
  if (switchType === 'External') {
    spec.netAdapterName = netAdapterName;
    if (allowManagementOS !== undefined) spec.allowManagementOS = allowManagementOS;
  }
  if (hostNetwork) spec.hostNetwork = hostNetwork;
  if (notes) spec.notes = notes;
  return spec;
}

export function validateSwitchPatch(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new UserError('Invalid switch configuration data.', 400);
  }
  const keys = Object.keys(input).filter((key) => input[key] !== undefined);
  if (keys.length === 0) throw new UserError('No changes were requested.', 400);
  const allowed = ['renameTo', 'allowManagementOS', 'netAdapterName', 'notes'];
  const unknown = keys.filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    throw new UserError(`Unknown switch configuration field: ${unknown.join(', ')}.`, 400);
  }
  const out = {};
  if (input.renameTo !== undefined) out.renameTo = requireSwitchName(input.renameTo, 'New switch name');
  if (input.allowManagementOS !== undefined) {
    out.allowManagementOS = requireBooleanField(input.allowManagementOS, 'AllowManagementOS');
  }
  if (input.netAdapterName !== undefined) {
    const adapter = requireStringField(input.netAdapterName, 'Network adapter name').trim();
    if (!adapter) throw new UserError('Network adapter name is required.', 400);
    if (adapter.length > SWITCH_NAME_MAX_LENGTH) {
      throw new UserError(`Network adapter name must be at most ${SWITCH_NAME_MAX_LENGTH} characters.`, 400);
    }
    out.netAdapterName = adapter;
  }
  if (input.notes !== undefined) {
    const notes = requireStringField(input.notes, 'Notes').trim();
    if (notes.length > NOTES_MAX_LENGTH) {
      throw new UserError(`Switch notes must be at most ${NOTES_MAX_LENGTH} characters.`, 400);
    }
    out.notes = notes;
  }
  return out;
}

export function summarizeConfigChanges(patch) {
  const parts = [];
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'notes') parts.push('notes=changed');
    else if (key === 'renameTo') parts.push(`name=${value}`);
    else if (key === 'isoPath') parts.push(value ? `isoPath=${value}` : 'isoPath=ejected');
    else if (key === 'networkAdapters') {
      const summary = value
        .map((item) => `${item.name || 'new'}:${item.switchName || 'none'}`)
        .join(',');
      parts.push(`adapters=${summary}`);
    } else if (Array.isArray(value)) parts.push(`${key}=${value.join(',')}`);
    else parts.push(`${key}=${value}`);
  }
  return parts.join('; ').slice(0, 500);
}

export class Manager extends EventEmitter {
  constructor({
    service,
    audit,
    config,
    metrics = null,
    hostId = null,
    switchNetwork = null,
    storageLocations = null,
  }) {
    super();
    this.storageLocations = storageLocations || new StorageLocationStore();
    this.replicateTargets = new Set();
    this.service = service;
    this.audit = audit;
    this.config = config;
    this.hostId = hostId || null;
    this.switchNetwork = switchNetwork || null;
    this.lastSwitches = [];
    this.metrics = metrics || new MetricsStore({ intervalMs: config?.metricsIntervalMs ?? METRICS_INTERVAL_MS });
    this.host = null;
    this.vms = [];
    this.lastUpdatedAt = null;
    this.agentOk = false;
    this.agentError = null;
    this.locks = new Map();
    this.switchBusy = false;
    this.storageBusy = false;
    this.pendingNames = new Set();
    this.jobs = new Map();
    this.jobSeq = 0;
    this.lastFingerprint = '';
    this.pollTimer = null;
    this.pollPromise = null;
    this.demand = 0;
    this.stopped = false;
  }

  start() {
    this.stopped = false;
    const shouldPoll = this.demand > 0 && !this.pollTimer;
    this._syncPollTimer(shouldPoll);
  }

  setDemand(count) {
    const next = Number.isFinite(Number(count)) ? Math.max(0, Math.floor(Number(count))) : 0;
    const prev = this.demand;
    this.demand = next;
    if (this.stopped) return;
    this._syncPollTimer(prev <= 0 && next > 0);
  }

  _syncPollTimer(triggerImmediate = false) {
    if (this.stopped || this.demand <= 0) {
      if (this.pollTimer) clearInterval(this.pollTimer);
      this.pollTimer = null;
      return;
    }
    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => {
        this.poll().catch(() => {});
      }, this.config.pollIntervalMs);
      if (typeof this.pollTimer.unref === 'function') this.pollTimer.unref();
    }
    if (triggerImmediate) this.poll().catch(() => {});
  }

  stop() {
    this.stopped = true;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    if (this.service && typeof this.service.dispose === 'function') this.service.dispose();
  }

  getState() {
    return {
      hostId: this.hostId,
      host: this.host,
      vms: this.vms,
      locks: Object.fromEntries(this.locks.entries()),
      updatedAt: this.lastUpdatedAt,
      agentOk: this.agentOk,
      agentError: this.agentError,
      version: VERSION,
    };
  }

  _fingerprint(state) {
    return JSON.stringify([state.host, state.vms, state.locks, state.agentOk, state.agentError]);
  }

  _broadcastState(force = false) {
    const state = this.getState();
    const fp = this._fingerprint(state);
    if (!force && fp === this.lastFingerprint) return;
    this.lastFingerprint = fp;
    this.emit('state', state);
  }

  poll(force = false) {
    if (this.stopped) return Promise.resolve();
    if (this.pollPromise) return this.pollPromise;
    const p = (async () => {
      try {
        const data = await this.service.snapshot();
        this.host = data.host;
        this.vms = data.vms;
        this.agentOk = true;
        this.agentError = null;
        this.lastUpdatedAt = new Date().toISOString();
        // Sampel hanya dicatat dari snapshot yang sukses dan sudah ter-throttle
        // oleh MetricsStore, jadi poll 3 dtk tidak membanjiri ring buffer.
        this.metrics.record(this.host, this.vms);
      } catch (err) {
        this.agentOk = false;
        this.agentError = cleanError(err);
        this.lastUpdatedAt = new Date().toISOString();
      }
      this._broadcastState(force);
    })();
    this.pollPromise = p;
    p.then(
      () => {
        if (this.pollPromise === p) this.pollPromise = null;
      },
      () => {
        if (this.pollPromise === p) this.pollPromise = null;
      },
    );
    return p;
  }

  getMetrics(rangeParam, { vmName = null, now = Date.now() } = {}) {
    const parsed = parseRangeParam(rangeParam, { maxMs: this.metrics.maxRangeMs });
    if (!parsed.ok) {
      const err = new UserError(parsed.reason, 400, { code: 'INVALID_INPUT' });
      throw err;
    }
    if (vmName != null) {
      const name = this._findVm(vmName).name;
      return { vmName: name, ...this.metrics.queryVm(name, parsed.ms, now) };
    }
    return this.metrics.queryHost(parsed.ms, now);
  }

  async refresh() {
    while (this.pollPromise) {
      try {
        await this.pollPromise;
      } catch {}
    }
    return this.poll(true);
  }

  _findVm(vmName) {
    const key = String(vmName ?? '').toLowerCase();
    const vm = this.vms.find((v) => v.name.toLowerCase() === key);
    if (!vm) throw new UserError(`VM '${vmName}' not found.`, 404);
    return vm;
  }

  _lockKey(vmName) {
    const key = String(vmName).toLowerCase();
    return this.hostId ? `${this.hostId}:${key}` : key;
  }

  _acquireLock(vmName, action, actionLabel, user) {
    const key = this._lockKey(vmName);
    const existing = this.locks.get(key);
    if (existing) {
      throw new UserError(
        `Another operation is running on VM '${vmName}': ${existing.actionLabel} by ${existing.username}.`,
        409,
        { lock: existing },
      );
    }
    const lock = {
      vmName,
      action,
      actionLabel,
      username: user.username,
      role: user.role,
      startedAt: new Date().toISOString(),
    };
    this.locks.set(key, lock);
    this._broadcastState(true);
    return lock;
  }

  _releaseLock(vmName) {
    const key = this._lockKey(vmName);
    if (this.locks.delete(key)) this._broadcastState(true);
  }

  async _executeLocked({ vmName, lockAction, lockLabel, user, ip, auditAction, auditDetail = null, run }) {
    const vm = this._findVm(vmName);
    const canonical = vm.name;
    this._acquireLock(canonical, lockAction, lockLabel, user);
    let result = null;
    let failure = null;
    try {
      result = await run(canonical);
    } catch (err) {
      failure = err;
    }

    let failureMessage = null;
    if (failure) {
      failureMessage = indeterminateMessage(failure, cleanError(failure));
      this.audit.add({
        user: user.username,
        role: user.role,
        host: this.hostId || null,
        action: auditAction,
        target: canonical,
        detail: auditDetail,
        result: 'error',
        message: failureMessage,
        ip,
      });
    } else {
      this.audit.add({
        user: user.username,
        role: user.role,
        host: this.hostId || null,
        action: auditAction,
        target: canonical,
        detail: auditDetail || result?.checkpointName || null,
        result: 'ok',
        message: result?.message || 'Done.',
        ip,
      });
    }

    try {
      await this.refresh();
    } catch {}
    this._releaseLock(canonical);
    this.emit('vmChanged', canonical);

    if (failure) {
      throw new UserError(
        failureMessage || cleanError(failure),
        httpStatusForError(failure, 500),
        errorExtra(failure),
      );
    }
    const response = { ok: true, message: result?.message || 'Done.' };
    if (result?.vmName) response.vmName = result.vmName;
    return response;
  }

  async performAction(vmName, action, user, ip) {
    if (!ACTIONS.includes(action)) throw new UserError(`Unknown action '${action}'.`, 400);
    const vm = this._findVm(vmName);
    const allowed = ALLOWED_STATES[action] || [];
    if (!allowed.includes(vm.state)) {
      throw new UserError(
        `Can't run ${ACTION_LABELS[action] || action} while VM '${vm.name}' is ${vm.state}.`,
        409,
      );
    }
    return this._executeLocked({
      vmName,
      lockAction: action,
      lockLabel: ACTION_LABELS[action] || action,
      user,
      ip,
      auditAction: `vm.${action}`,
      run: (canonical) =>
        action === 'restart'
          ? this.service.gracefulRestart(canonical)
          : this.service.action(canonical, action),
    });
  }

  async createCheckpoint(vmName, name, user, ip) {
    const vm = this._findVm(vmName);
    const cpName = typeof name === 'string' ? name.trim() : '';
    if (cpName.length > CHECKPOINT_NAME_MAX_LENGTH) {
      throw new UserError(`Checkpoint name must be at most ${CHECKPOINT_NAME_MAX_LENGTH} characters.`, 400);
    }
    return this._executeLocked({
      vmName: vm.name,
      lockAction: 'checkpoint-create',
      lockLabel: 'Create Checkpoint',
      user,
      ip,
      auditAction: 'checkpoint.create',
      auditDetail: cpName || null,
      run: (canonical) => this.service.checkpoint('create', { vmName: canonical, name: cpName || undefined }),
    });
  }

  async applyCheckpoint(vmName, checkpointId, user, ip) {
    const vm = this._findVm(vmName);
    const id = String(checkpointId || '').trim();
    if (!id || id.length > CHECKPOINT_ID_MAX_LENGTH) throw new UserError('Invalid checkpoint ID.', 400);
    return this._executeLocked({
      vmName: vm.name,
      lockAction: 'checkpoint-apply',
      lockLabel: 'Apply Checkpoint',
      user,
      ip,
      auditAction: 'checkpoint.apply',
      run: (canonical) => this.service.checkpoint('apply', { vmName: canonical, id }),
    });
  }

  async deleteCheckpoint(vmName, checkpointId, user, ip) {
    const vm = this._findVm(vmName);
    const id = String(checkpointId || '').trim();
    if (!id || id.length > CHECKPOINT_ID_MAX_LENGTH) throw new UserError('Invalid checkpoint ID.', 400);
    return this._executeLocked({
      vmName: vm.name,
      lockAction: 'checkpoint-delete',
      lockLabel: 'Delete Checkpoint',
      user,
      ip,
      auditAction: 'checkpoint.delete',
      run: (canonical) => this.service.checkpoint('delete', { vmName: canonical, id }),
    });
  }

  async updateVmConfig(vmName, input, user, ip) {
    const vm = this._findVm(vmName);
    const patch = validateVmConfig(input, { generation: vm.generation });
    if (patch.renameTo && patch.renameTo.toLowerCase() === vm.name.toLowerCase()) {
      throw new UserError('New VM name must be different from the current name.', 400);
    }
    const hostLp = Number(this.host?.logicalProcessors) || 0;
    if (patch.cpuCount && hostLp > 0 && patch.cpuCount > hostLp) {
      throw new UserError(
        `Virtual CPU count (${patch.cpuCount}) exceeds the host's logical processors (${hostLp}).`,
        400,
      );
    }
    for (const field of Object.keys(patch)) {
      const allowed = ALLOWED_CONFIG_STATES[field] || [];
      if (!allowed.includes(vm.state)) {
        throw new UserError(
          `Turn off VM '${vm.name}' to change '${field}' (state: ${vm.state}).`,
          409,
        );
      }
    }
    if (patch.networkAdapters) {
      const currentNames = new Set(
        (Array.isArray(vm.adapters) ? vm.adapters : [])
          .map((adapter) => String(adapter?.name ?? '').trim().toLowerCase())
          .filter(Boolean),
      );
      const desiredNames = new Set(
        patch.networkAdapters
          .filter((adapter) => adapter.name)
          .map((adapter) => adapter.name.toLowerCase()),
      );
      const addsAdapter = patch.networkAdapters.some((adapter) => !adapter.name);
      const removesAdapter = [...currentNames].some((name) => !desiredNames.has(name));
      if ((addsAdapter || removesAdapter) && vm.state !== 'Off') {
        throw new UserError(
          `Turn off VM '${vm.name}' to add or remove network adapters (state: ${vm.state}).`,
          409,
        );
      }
    }
    return this._executeLocked({
      vmName,
      lockAction: 'config',
      lockLabel: 'Edit Settings',
      user,
      ip,
      auditAction: 'vm.config',
      auditDetail: summarizeConfigChanges(patch),
      run: (canonical) => this.service.updateVmConfig(canonical, patch),
    });
  }

  _prepareCreateVm(input) {
    const spec = validateCreateSpec(input);
    const key = spec.name.toLowerCase();
    if (this.pendingNames.has(key)) {
      throw new UserError(`VM '${spec.name}' is already being created.`, 409);
    }
    if (spec.locationId && !this.storageLocations.find(this._locationKey(), spec.locationId)) {
      throw new UserError('Storage location not found. Reload the page and pick a location again.', 400, {
        code: 'INVALID_INPUT',
      });
    }
    const hostLp = Number(this.host?.logicalProcessors) || 0;
    if (hostLp > 0 && spec.cpuCount > hostLp) {
      throw new UserError(`Virtual CPU count (${spec.cpuCount}) exceeds the host's logical processors (${hostLp}).`, 400);
    }
    return spec;
  }

  async _executeCreateVm(spec, user, ip) {
    const key = spec.name.toLowerCase();
    this.pendingNames.add(key);
    try {
      let result;
      let serviceSpec = spec;
      if (spec.locationId) {
        const location = await this._resolveLocation(spec.locationId);
        const { locationId: _locationId, ...rest } = spec;
        serviceSpec = {
          ...rest,
          storagePath: location.virtualHardDiskPath,
          locationRoot: location.rootPath,
        };
      }
      try {
        result = await this.service.createVm(serviceSpec);
      } catch (err) {
        const message = indeterminateMessage(err, cleanError(err));
        this.audit.add({
          user: user.username,
          role: user.role,
          host: this.hostId || null,
          action: 'vm.create',
          target: spec.name,
          result: 'error',
          message,
          ip,
        });
        await this.refresh().catch(() => {});
        throw new UserError(message, httpStatusForError(err, 500), errorExtra(err));
      }
      this.audit.add({
        user: user.username,
        role: user.role,
        host: this.hostId || null,
        action: 'vm.create',
        target: spec.name,
        result: 'ok',
        message: result?.message || `VM '${spec.name}' was created.`,
        ip,
      });
      await this.refresh().catch(() => {});
      this.emit('vmChanged', spec.name);
      return { ok: true, message: result?.message || `VM '${spec.name}' was created.`, vmName: spec.name };
    } finally {
      this.pendingNames.delete(key);
    }
  }

  async createVm(input, user, ip) {
    const spec = this._prepareCreateVm(input);
    return this._executeCreateVm(spec, user, ip);
  }

  _storeJob(job) {
    this.jobs.set(job.id, job);
    for (const [id, entry] of this.jobs) {
      if (this.jobs.size <= MAX_JOBS) break;
      if (entry.status === 'running') continue;
      this.jobs.delete(id);
    }
  }

  getJobs() {
    return [...this.jobs.values()].map((job) => ({ ...job }));
  }

  startCreateVm(input, user, ip) {
    const spec = this._prepareCreateVm(input);
    const job = {
      id: `job-${++this.jobSeq}`,
      kind: 'vm-create',
      hostId: this.hostId || null,
      vmName: spec.name,
      status: 'running',
      user: user.username,
      role: user.role,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      message: spec.imageId
        ? (spec.cloneMode === 'linked'
          ? `Creating linked disk and VM '${spec.name}'…`
          : `Copying image disk and creating VM '${spec.name}'…`)
        : `Creating VM '${spec.name}'…`,
      error: null,
      code: null,
      indeterminate: false,
    };
    this._storeJob(job);
    const snapshot = () => ({ ...job });
    this.emit('job', snapshot());
    this._executeCreateVm(spec, user, ip).then(
      (result) => {
        job.status = 'done';
        job.message = result?.message || `VM '${spec.name}' was created.`;
        job.error = null;
        job.finishedAt = new Date().toISOString();
        this.emit('job', snapshot());
      },
      (err) => {
        job.status = 'error';
        job.message = err?.message || `Couldn't create VM '${spec.name}'.`;
        job.error = job.message;
        job.code = err?.code || null;
        job.indeterminate = Boolean(err?.indeterminate);
        job.finishedAt = new Date().toISOString();
        this.emit('job', snapshot());
      },
    );
    return snapshot();
  }

  async deleteVm(vmName, deleteVhds, user, ip) {
    const deleteVhdsFlag = deleteVhds === undefined ? false : requireBooleanField(deleteVhds, 'Delete disk files');
    const vm = this._findVm(vmName);
    if (vm.state !== 'Off') {
      throw new UserError(`Turn off VM '${vm.name}' before deleting it (state: ${vm.state}).`, 409);
    }
    return this._executeLocked({
      vmName: vm.name,
      lockAction: 'delete',
      lockLabel: 'Delete VM',
      user,
      ip,
      auditAction: 'vm.delete',
      run: (canonical) => this.service.deleteVm(canonical, deleteVhdsFlag),
    });
  }

  async resizeDisk(vmName, input, user, ip) {
    const vm = this._findVm(vmName);
    const disk = validateDiskResize(input);
    if (vm.state !== 'Off') {
      throw new UserError(
        `Turn off VM '${vm.name}' to resize its disk (state: ${vm.state}).`,
        409,
      );
    }
    return this._executeLocked({
      vmName: vm.name,
      lockAction: 'resize-disk',
      lockLabel: 'Resize Disk',
      user,
      ip,
      auditAction: 'vm.resize-disk',
      auditDetail: `disk=${disk.controllerType}:${disk.controllerNumber}:${disk.controllerLocation}; sizeGB=${disk.sizeGB}`,
      run: (canonical) => this.service.resizeDisk(canonical, disk),
    });
  }

  async makeDiskStandalone(vmName, input, user, ip) {
    const vm = this._findVm(vmName);
    const disk = validateDiskRef(input, 'Invalid disk data.');
    if (vm.state !== 'Off') {
      throw new UserError(
        `Turn off VM '${vm.name}' to make its disk standalone (state: ${vm.state}).`,
        409,
      );
    }
    return this._executeLocked({
      vmName: vm.name,
      lockAction: 'make-standalone',
      lockLabel: 'Make Disk Standalone',
      user,
      ip,
      auditAction: 'vm.make-standalone',
      auditDetail: `disk=${disk.controllerType}:${disk.controllerNumber}:${disk.controllerLocation}`,
      run: (canonical) => this.service.makeDiskStandalone(canonical, disk),
    });
  }

  async _executeSwitchOp({ action, target, detail = null, user, ip, run }) {
    if (this.switchBusy) {
      throw new UserError('Another virtual switch operation is running. Wait for it to finish.', 409);
    }
    this.switchBusy = true;
    let result = null;
    let failure = null;
    try {
      result = await run();
    } catch (err) {
      failure = err;
    }
    let failureMessage = null;
    if (failure) {
      failureMessage = indeterminateMessage(failure, cleanError(failure));
      this.audit.add({
        user: user.username,
        role: user.role,
        host: this.hostId || null,
        action,
        target,
        detail,
        result: 'error',
        message: failureMessage,
        ip,
      });
    } else {
      this.audit.add({
        user: user.username,
        role: user.role,
        host: this.hostId || null,
        action,
        target,
        detail,
        result: 'ok',
        message: result?.message || 'Done.',
        ip,
      });
    }
    try {
      await this.refresh();
    } catch {}
    this.switchBusy = false;
    this.emit('switchesChanged');
    if (failure) {
      throw new UserError(
        failureMessage || cleanError(failure),
        httpStatusForError(failure, 500),
        errorExtra(failure),
      );
    }
    return { ok: true, message: result?.message || 'Done.', switchName: result?.switchName };
  }

  setSwitchNetwork(service) {
    this.switchNetwork = service || null;
  }

  _validateHostNetworkAgainstSwitches(switches, targetName, hostNetwork) {
    const targetKey = targetName ? String(targetName).trim().toLowerCase() : null;
    const wantedNet = `${intToIpv4(
      networkAddressInt(ipv4ToInt(hostNetwork.ipAddress), hostNetwork.prefixLength),
    )}/${hostNetwork.prefixLength}`;
    for (const sw of Array.isArray(switches) ? switches : []) {
      if (targetKey && String(sw?.name ?? '').toLowerCase() === targetKey) continue;
      const ha = sw?.hostAdapter;
      if (!ha) continue;
      const addresses =
        Array.isArray(ha.addresses) && ha.addresses.length > 0
          ? ha.addresses
          : ha.ipAddress
            ? [{ address: ha.ipAddress, prefixLength: ha.prefixLength }]
            : [];
      for (const item of addresses) {
        const address = String(item?.address ?? '');
        const prefix = Number(item?.prefixLength);
        if (!isValidIpv4(address) || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
          continue;
        }
        if (subnetsOverlap(hostNetwork.ipAddress, hostNetwork.prefixLength, address, prefix)) {
          throw new UserError(
            `Subnet ${wantedNet} overlaps with the host adapter of switch '${sw.name}' (${address}/${prefix}).`,
            400,
          );
        }
      }
    }
    if (this.switchNetwork) {
      for (const cfg of this.switchNetwork.listConfigs()) {
        if (targetKey && String(cfg.switchName).toLowerCase() === targetKey) continue;
        if (subnetsOverlap(hostNetwork.ipAddress, hostNetwork.prefixLength, cfg.ipAddress, cfg.prefixLength)) {
          throw new UserError(
            `Subnet ${wantedNet} overlaps with the DHCP configuration of switch '${cfg.switchName}'.`,
            400,
          );
        }
      }
    }
  }

  _externalDhcpListeners(sw) {
    if (this.switchNetwork) return this.switchNetwork.checkSwitch(sw).externalListeners;
    const hostAdapter = sw?.hostAdapter;
    if (!hostAdapter) return [];
    const targetIp = String(hostAdapter.ipAddress || '');
    return (Array.isArray(hostAdapter.udp67Listeners) ? hostAdapter.udp67Listeners : []).filter(
      (item) => {
        const address = String(item?.address || '');
        return address === '0.0.0.0' || address === targetIp;
      },
    );
  }

  getHostNetworkSuggestion() {
    if (!this.switchNetwork) return null;
    return this.switchNetwork.getSuggestion(this.lastSwitches);
  }

  async createSwitch(input, user, ip) {
    const spec = validateSwitchSpec(input);
    const natRuleName =
      spec.hostNetwork && spec.hostNetwork.nat.enabled ? natRuleNameFor(spec.name) : '';
    if (spec.hostNetwork) {
      if (isReservedSwitch(spec.name)) {
        throw new UserError(
          `Switch '${spec.name}' is managed by Windows and cannot be configured here.`,
          409,
        );
      }
      if (spec.hostNetwork.dhcp.enabled && !this.switchNetwork) {
        throw new UserError('Built-in DHCP is only available on the local host.', 400);
      }
      if (spec.hostNetwork.nat.enabled && !this.switchNetwork) {
        throw new UserError('Built-in NAT and DNS forwarder are only available on the local host.', 400);
      }
      let switches = [];
      try {
        switches = await this.service.switches();
      } catch {}
      this._validateHostNetworkAgainstSwitches(switches, null, spec.hostNetwork);
      if (spec.hostNetwork.nat.enabled) {
        spec.hostNetwork.nat.ruleName = natRuleName;
      }
    }

    const opsSpec = { ...spec };
    if (spec.hostNetwork) {
      opsSpec.hostNetwork = {
        ipAddress: spec.hostNetwork.ipAddress,
        prefixLength: spec.hostNetwork.prefixLength,
        dhcpEnabled: Boolean(spec.hostNetwork.dhcp.enabled),
        natEnabled: Boolean(spec.hostNetwork.nat.enabled),
        natRuleName,
        dnsForwarderEnabled: Boolean(
          spec.hostNetwork.nat.enabled && spec.hostNetwork.nat.dnsForwarder,
        ),
      };
    }
    const natDetail = spec.hostNetwork?.nat?.enabled
      ? `; nat=on; dnsForwarder=${spec.hostNetwork.nat.dnsForwarder ? 'on' : 'off'}; natRule=${
          natRuleName
        }`
      : '';
    const hostDetail = spec.hostNetwork
      ? `; hostIp=${spec.hostNetwork.ipAddress}/${spec.hostNetwork.prefixLength}; dhcp=${spec.hostNetwork.dhcp.enabled ? 'on' : 'off'}${natDetail}`
      : '';
    return this._executeSwitchOp({
      action: 'switch.create',
      target: spec.name,
      detail: `${spec.switchType}${spec.netAdapterName ? `; adapter=${spec.netAdapterName}` : ''}${hostDetail}`,
      user,
      ip,
      run: async () => {
        const result = await this.service.createSwitch(opsSpec);
        if (spec.hostNetwork && this.switchNetwork) {
          try {
            await this.switchNetwork.applyPool(spec.name, spec.hostNetwork);
          } catch (err) {
            try {
              await this.service.deleteSwitch(spec.name);
            } catch {}
            if (natRuleName && typeof this.service.removeHostNat === 'function') {
              try {
                await this.service.removeHostNat(natRuleName);
              } catch {}
            }
            throw err;
          }
        }
        return result;
      },
    });
  }

  async updateSwitch(name, input, user, ip) {
    const currentName = requireSwitchName(name);
    const patch = validateSwitchPatch(input);
    if (patch.renameTo && patch.renameTo.toLowerCase() === currentName.toLowerCase()) {
      throw new UserError('New switch name must be different from the current name.', 400);
    }
    return this._executeSwitchOp({
      action: 'switch.update',
      target: currentName,
      detail: summarizeConfigChanges(patch),
      user,
      ip,
      run: async () => {
        const result = await this.service.updateSwitch(currentName, patch);
        if (patch.renameTo && this.switchNetwork) {
          this.switchNetwork.renameSwitch(currentName, result?.switchName || patch.renameTo);
        }
        return result;
      },
    });
  }

  async updateSwitchHostNetwork(name, input, user, ip) {
    const requestedName = requireSwitchName(name);
    const hostNetwork = validateHostNetwork(input);
    if (hostNetwork.dhcp.enabled && !this.switchNetwork) {
      throw new UserError('Built-in DHCP is only available on the local host.', 400);
    }
    if (hostNetwork.nat.enabled && !this.switchNetwork) {
      throw new UserError('Built-in NAT and DNS forwarder are only available on the local host.', 400);
    }

    let switches;
    try {
      switches = await this.service.switches();
    } catch (err) {
      throw new UserError(cleanError(err), httpStatusForError(err, 500), errorExtra(err));
    }
    const target = switches.find(
      (sw) => String(sw?.name ?? '').toLowerCase() === requestedName.toLowerCase(),
    );
    if (!target) throw new UserError(`Switch '${requestedName}' not found.`, 404);
    const switchName = String(target.name);
    if (target.switchType !== 'Internal') {
      throw new UserError('Host network configuration is only available for Internal switches.', 400);
    }
    if (isReservedSwitch(switchName)) {
      throw new UserError(
        `Switch '${switchName}' is managed by Windows and cannot be configured here.`,
        409,
      );
    }
    if (!target.hostAdapter) {
      throw new UserError(`The host adapter for switch '${switchName}' was not found.`, 409);
    }
    if (this._externalDhcpListeners(target).length > 0) {
      throw new UserError(
        'Another DHCP server is already running on this host. Stop it before configuring the host adapter.',
        409,
      );
    }
    this._validateHostNetworkAgainstSwitches(switches, switchName, hostNetwork);

    const existingConfig = this.switchNetwork?.getConfig(switchName) || null;
    const existingRuleName =
      existingConfig?.nat?.ruleName && /^HVWM-[0-9a-f]{12}$/i.test(existingConfig.nat.ruleName)
        ? existingConfig.nat.ruleName
        : '';
    const natRuleName = hostNetwork.nat.enabled
      ? existingRuleName || natRuleNameFor(switchName)
      : existingRuleName;
    if (hostNetwork.nat.enabled) {
      hostNetwork.nat.ruleName = natRuleName;
    }

    const natDetail = hostNetwork.nat.enabled
      ? `; nat=on; dnsForwarder=${hostNetwork.nat.dnsForwarder ? 'on' : 'off'}; natRule=${natRuleName}`
      : existingRuleName
        ? '; nat=off'
        : '';
    const detail = `hostIp=${hostNetwork.ipAddress}/${hostNetwork.prefixLength}; dhcp=${
      hostNetwork.dhcp.enabled ? 'on' : 'off'
    }${
      hostNetwork.dhcp.enabled
        ? `; range=${hostNetwork.dhcp.rangeStart}-${hostNetwork.dhcp.rangeEnd}`
        : ''
    }${natDetail}`;
    return this._executeSwitchOp({
      action: 'switch.host-network',
      target: switchName,
      detail,
      user,
      ip,
      run: async () => {
        const result = await this.service.configureHostNetwork(switchName, {
          ipAddress: hostNetwork.ipAddress,
          prefixLength: hostNetwork.prefixLength,
          dhcpEnabled: hostNetwork.dhcp.enabled,
          natEnabled: hostNetwork.nat.enabled,
          natRuleName,
          dnsForwarderEnabled: Boolean(hostNetwork.nat.enabled && hostNetwork.nat.dnsForwarder),
        });
        if (this.switchNetwork) {
          await this.switchNetwork.applyPool(switchName, hostNetwork);
        }
        return result;
      },
    });
  }

  async deleteSwitch(name, user, ip) {
    const switchName = requireSwitchName(name);
    return this._executeSwitchOp({
      action: 'switch.delete',
      target: switchName,
      user,
      ip,
      run: async () => {
        const cfg = this.switchNetwork?.getConfig(switchName) || null;
        if (cfg?.nat?.enabled && cfg.nat.ruleName) {
          if (typeof this.service.removeHostNat !== 'function') {
            throw new UserError('Built-in NAT cleanup is not available on this host.', 400);
          }
          await this.service.removeHostNat(cfg.nat.ruleName);
        }
        const result = await this.service.deleteSwitch(switchName);
        if (this.switchNetwork) this.switchNetwork.removeSwitch(switchName);
        return result;
      },
    });
  }

  async getNetAdapters() {
    try {
      return await this.service.netAdapters();
    } catch (err) {
      throw new UserError(cleanError(err), httpStatusForError(err, 500), errorExtra(err));
    }
  }

  async getDetails(vmName) {
    try {
      return await this.service.details(vmName);
    } catch (err) {
      throw new UserError(cleanError(err), httpStatusForError(err, 500), errorExtra(err));
    }
  }

  async getSwitches() {
    try {
      const switches = await this.service.switches();
      this.lastSwitches = switches;
      if (!this.switchNetwork) {
        return switches.map((sw) => ({
          ...sw,
          dhcp: unsupportedDhcp(),
          nat: unsupportedNat(),
        }));
      }
      let natRules = [];
      if (typeof this.service.natRules === 'function') {
        try {
          natRules = await this.service.natRules();
        } catch {
          natRules = [];
        }
      }
      await this.switchNetwork.sync(switches, { natRules });
      return switches.map((sw) => ({
        ...sw,
        dhcp: this.switchNetwork.describeSwitch(sw, natRules),
        nat: this.switchNetwork.describeNat(sw, natRules),
      }));
    } catch (err) {
      throw new UserError(cleanError(err), httpStatusForError(err, 500), errorExtra(err));
    }
  }

  async getStorageSettings() {
    try {
      return await this.service.getStorageSettings();
    } catch (err) {
      throw new UserError(cleanError(err), httpStatusForError(err, 500), errorExtra(err));
    }
  }

  async getImages(locationId = '') {
    const id = String(locationId ?? '').trim();
    const entry = id && id !== DEFAULT_STORAGE_LOCATION_ID ? this._customLocation(id) : null;
    try {
      if (!entry) {
        const catalog = await this.service.getImages();
        return { ...catalog, locationId: DEFAULT_STORAGE_LOCATION_ID };
      }
      const catalog = await this.service.getImages(storageLocationPaths(entry.rootPath).rootPath);
      return { ...catalog, locationId: entry.id };
    } catch (err) {
      throw new UserError(cleanError(err), httpStatusForError(err, 500), errorExtra(err));
    }
  }

  _locationKey() {
    return this.hostId || 'local';
  }

  _customLocation(id) {
    const entry = this.storageLocations.find(this._locationKey(), id);
    if (!entry) throw new UserError('Storage location not found.', 404, { code: 'NOT_FOUND' });
    return entry;
  }

  async _resolveLocation(id) {
    const key = String(id ?? '').trim();
    if (!key || key === DEFAULT_STORAGE_LOCATION_ID) {
      const settings = await this.getStorageSettings();
      if (!settings.isManagedRoot || !settings.rootPath) {
        throw new UserError('Set a storage root in Settings before using the default location.', 409, {
          code: 'CONFLICT',
        });
      }
      return {
        id: DEFAULT_STORAGE_LOCATION_ID,
        label: defaultLocationLabel(settings.rootPath),
        isDefault: true,
        ...storageLocationPaths(settings.rootPath),
      };
    }
    const entry = this._customLocation(key);
    return { id: entry.id, label: entry.label, isDefault: false, ...storageLocationPaths(entry.rootPath) };
  }

  async listStorageLocations() {
    const settings = await this.getStorageSettings();
    const custom = this.storageLocations.list(this._locationKey());
    let facts = [];
    if (custom.length > 0) {
      try {
        facts = await this.service.getStorageLocationFacts(custom.map((item) => item.rootPath));
      } catch {
        facts = [];
      }
    }
    const factFor = (rootPath) => facts.find((fact) => pathKey(fact.rootPath) === pathKey(rootPath)) || null;
    const managed = Boolean(settings.isManagedRoot && settings.rootPath);
    const locations = [
      {
        id: DEFAULT_STORAGE_LOCATION_ID,
        label: managed ? defaultLocationLabel(settings.rootPath) : 'Default',
        isDefault: true,
        isAvailable: managed,
        ...storageLocationPaths(managed ? settings.rootPath : ''),
        volume: managed ? settings.volume : null,
      },
      ...custom.map((item) => {
        const fact = factFor(item.rootPath);
        return {
          id: item.id,
          label: item.label,
          isDefault: false,
          isAvailable: Boolean(fact?.exists),
          ...storageLocationPaths(item.rootPath),
          volume: fact?.volume || null,
        };
      }),
    ];
    return { locations };
  }

  _auditStorage(user, ip, { action, target, result = 'ok', message, detail = null }) {
    this.audit.add({
      user: user.username,
      role: user.role,
      host: this.hostId || null,
      action,
      target,
      ...(detail ? { detail } : {}),
      result,
      message,
      ip,
    });
  }

  _assertLocationFree({ label, rootPath, defaultRoot }) {
    const list = this.storageLocations.list(this._locationKey());
    if (list.some((item) => item.label.toLowerCase() === label.toLowerCase())) {
      throw new UserError(`A location labeled '${label}' already exists.`, 409, { code: 'CONFLICT' });
    }
    if (defaultRoot && rootsOverlap(rootPath, defaultRoot)) {
      throw new UserError(
        `'${rootPath}' overlaps the default storage root '${defaultRoot}'.`,
        409,
        { code: 'CONFLICT' },
      );
    }
    const clash = list.find((item) => rootsOverlap(rootPath, item.rootPath));
    if (clash) {
      throw new UserError(
        `'${rootPath}' overlaps the location '${clash.label}' (${clash.rootPath}).`,
        409,
        { code: 'CONFLICT' },
      );
    }
  }

  async addStorageLocation(input, user, ip) {
    const { label, rootPath } = validateStorageLocationInput(input);
    if (this.storageBusy) {
      throw new UserError('Another storage settings update is running. Wait for it to finish.', 409);
    }
    this.storageBusy = true;
    try {
      const settings = await this.getStorageSettings();
      const defaultRoot = settings.isManagedRoot ? settings.rootPath : '';
      this._assertLocationFree({ label, rootPath, defaultRoot });
      let prepared;
      try {
        prepared = await this.service.prepareStorageLocation(rootPath);
      } catch (err) {
        const message = cleanError(err);
        this._auditStorage(user, ip, {
          action: 'settings.storage-location.add',
          target: rootPath,
          result: 'error',
          message,
        });
        throw new UserError(message, httpStatusForError(err, 500), errorExtra(err));
      }
      this._assertLocationFree({ label, rootPath: prepared.rootPath, defaultRoot });
      const entry = this.storageLocations.add(this._locationKey(), { label, rootPath: prepared.rootPath });
      const message = `Storage location '${label}' was added (${entry.rootPath}).`;
      this._auditStorage(user, ip, {
        action: 'settings.storage-location.add',
        target: entry.rootPath,
        detail: `label=${label}`,
        message,
      });
      return {
        ok: true,
        message,
        location: {
          id: entry.id,
          label: entry.label,
          isDefault: false,
          isAvailable: true,
          ...storageLocationPaths(entry.rootPath),
          volume: prepared.volume,
        },
      };
    } finally {
      this.storageBusy = false;
    }
  }

  async removeStorageLocation(id, user, ip) {
    const entry = this._customLocation(String(id ?? '').trim());
    if (this.replicateTargets.has(pathKey(entry.rootPath))) {
      throw new UserError(
        `An image is being copied to '${entry.label}'. Wait for it to finish before removing the location.`,
        409,
        { code: 'CONFLICT' },
      );
    }
    let usage;
    try {
      usage = await this.service.getStorageLocationUsage(entry.rootPath);
    } catch (err) {
      throw new UserError(cleanError(err), httpStatusForError(err, 500), errorExtra(err));
    }
    const names = Array.isArray(usage?.vmNames) ? usage.vmNames : [];
    if (names.length > 0) {
      const shown = names.slice(0, 5).join(', ');
      const more = names.length > 5 ? ` and ${names.length - 5} more` : '';
      const message = `Location '${entry.label}' is still used by ${shown}${more}. Delete those VMs first.`;
      this._auditStorage(user, ip, {
        action: 'settings.storage-location.remove',
        target: entry.rootPath,
        result: 'error',
        message,
      });
      throw new UserError(message, 409, { code: 'CONFLICT' });
    }
    this.storageLocations.remove(this._locationKey(), entry.id);
    const message = `Storage location '${entry.label}' was removed from the list. Files on disk were left untouched.`;
    this._auditStorage(user, ip, {
      action: 'settings.storage-location.remove',
      target: entry.rootPath,
      detail: `label=${entry.label}`,
      message,
    });
    return { ok: true, message };
  }

  async startReplicateImage(input, user, ip) {
    const request = validateImageReplicateInput(input);
    const source = await this._resolveLocation(request.sourceLocationId);
    const target = await this._resolveLocation(request.targetLocationId);
    const targetKey = pathKey(target.rootPath);
    if (this.replicateTargets.has(targetKey)) {
      throw new UserError(
        `An image is already being copied to '${target.label}'. Wait for it to finish.`,
        409,
        { code: 'CONFLICT' },
      );
    }
    this.replicateTargets.add(targetKey);
    const imageName = imageDisplayName(request.imageId);
    const job = {
      id: `job-${++this.jobSeq}`,
      kind: 'image-replicate',
      hostId: this.hostId || null,
      vmName: '',
      imageName,
      sourceLabel: source.label,
      targetLabel: target.label,
      status: 'running',
      user: user.username,
      role: user.role,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      message: `Copying image '${imageName}' from ${source.label} to ${target.label}.`,
      error: null,
      code: null,
      indeterminate: false,
    };
    this._storeJob(job);
    const snapshot = () => ({ ...job });
    this.emit('job', snapshot());
    const auditTarget = `${request.imageId} -> ${target.rootPath}`;
    this.service
      .replicateImage({
        imageId: request.imageId,
        sourceRoot: source.rootPath,
        targetRoot: target.rootPath,
      })
      .then(
        (result) => {
          job.status = 'done';
          job.message = result?.message || `Image '${imageName}' was copied to ${target.label}.`;
          job.finishedAt = new Date().toISOString();
          this._auditStorage(user, ip, {
            action: 'image.replicate',
            target: auditTarget,
            detail: `from=${source.label}; to=${target.label}`,
            message: job.message,
          });
        },
        (err) => {
          job.status = 'error';
          job.message = cleanError(err) || `Couldn't copy image '${imageName}'.`;
          job.error = job.message;
          job.code = err?.code || null;
          job.indeterminate = Boolean(err?.indeterminate);
          job.finishedAt = new Date().toISOString();
          this._auditStorage(user, ip, {
            action: 'image.replicate',
            target: auditTarget,
            detail: `from=${source.label}; to=${target.label}`,
            result: 'error',
            message: job.message,
          });
        },
      )
      .finally(() => {
        this.replicateTargets.delete(targetKey);
        this.emit('job', snapshot());
      });
    return snapshot();
  }

  async updateStorageSettings(input, user, ip) {
    const rootPath = validateStorageRootInput(input);
    if (this.storageBusy) {
      throw new UserError('Another storage settings update is running. Wait for it to finish.', 409);
    }
    this.storageBusy = true;
    let result;
    try {
      result = await this.service.setStorageSettings(rootPath);
    } catch (err) {
      const message = indeterminateMessage(err, cleanError(err));
      this.audit.add({
        user: user.username,
        role: user.role,
        host: this.hostId || null,
        action: 'settings.storage',
        target: rootPath,
        result: 'error',
        message,
        ip,
      });
      throw new UserError(message, httpStatusForError(err, 500), errorExtra(err));
    } finally {
      this.storageBusy = false;
    }

    const settings = result?.settings;
    const message = result?.message || 'Default storage locations were updated.';
    this.audit.add({
      user: user.username,
      role: user.role,
      host: this.hostId || null,
      action: 'settings.storage',
      target: settings?.rootPath || rootPath,
      detail: settings
        ? `vm=${settings.virtualMachinePath}; vhd=${settings.virtualHardDiskPath}`
        : null,
      result: 'ok',
      message,
      ip,
    });
    return { ok: true, message, settings };
  }
}
