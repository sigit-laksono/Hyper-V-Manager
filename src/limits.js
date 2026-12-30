// Batas validasi pembuatan VM. PowerShell (scripts/ops.ps1) memakai angka yang sama.

export const VM_NAME_MAX_LENGTH = 100;
export const CHECKPOINT_NAME_MAX_LENGTH = 100;
export const CHECKPOINT_ID_MAX_LENGTH = 80;
export const CPU_COUNT_MIN = 1;
export const CPU_COUNT_MAX = 240;
export const MEMORY_MIN_MB = 32;
export const MEMORY_MAX_MB = 4194304;
export const DISK_MIN_GB = 1;
export const DISK_MAX_GB = 65536;
export const STORAGE_PATH_MAX_LENGTH = 500;
// Root storage dibatasi lebih pendek karena subfolder ditambahkan di belakangnya.
export const STORAGE_ROOT_MAX_LENGTH = 400;
export const IMAGE_ID_MAX_LENGTH = 160;
export const STORAGE_LABEL_MAX_LENGTH = 32;
export const CLOUD_INIT_HOSTNAME_MAX_LENGTH = 63;
export const CLOUD_INIT_USERNAME_MAX_LENGTH = 32;
export const CLOUD_INIT_PASSWORD_MIN_LENGTH = 8;
export const CLOUD_INIT_PASSWORD_MAX_LENGTH = 200;
export const CLOUD_INIT_SSH_KEY_MAX_LENGTH = 2000;
export const CLOUD_INIT_SSH_KEY_MAX_COUNT = 10;
export const CLOUD_INIT_USER_DATA_MAX_LENGTH = 65536;
export const SWITCH_NAME_MAX_LENGTH = 100;
export const ADAPTER_NAME_MAX_LENGTH = 100;
export const MAX_NETWORK_ADAPTERS = 8;
export const DHCP_PREFIX_MIN = 8;
export const DHCP_PREFIX_MAX = 30;
export const DHCP_POOL_MAX_ADDRESSES = 1024;
export const DHCP_LEASE_SECONDS_MIN = 300;
export const DHCP_LEASE_SECONDS_MAX = 2592000;
export const DHCP_LEASE_SECONDS_DEFAULT = 86400;
export const DHCP_DNS_MAX_SERVERS = 3;
export const DNS_MAX_UPSTREAMS = 3;
export const ISO_PATH_MAX_LENGTH = 500;
export const NOTES_MAX_LENGTH = 1000;
export const BOOT_ORDER_MAX_ITEMS = 4;

export const SECURE_BOOT_TEMPLATES = Object.freeze([
  'MicrosoftWindows',
  'MicrosoftUEFICertificateAuthority',
  'OpenSourceShieldedVM',
]);
export const BOOT_DEVICES = Object.freeze(['HardDrive', 'DvdDrive', 'Network']);
export const AUTOMATIC_START_ACTIONS = Object.freeze(['None', 'StartIfRunning', 'Start']);
export const AUTOMATIC_STOP_ACTIONS = Object.freeze(['TurnOff', 'Save', 'ShutDown']);
export const CHECKPOINT_TYPES = Object.freeze(['Disabled', 'Production', 'ProductionOnly', 'Standard']);
export const SWITCH_TYPES = Object.freeze(['External', 'Internal', 'Private']);

export const LIMITS = Object.freeze({
  VM_NAME_MAX_LENGTH,
  CHECKPOINT_NAME_MAX_LENGTH,
  CHECKPOINT_ID_MAX_LENGTH,
  CPU_COUNT_MIN,
  CPU_COUNT_MAX,
  MEMORY_MIN_MB,
  MEMORY_MAX_MB,
  DISK_MIN_GB,
  DISK_MAX_GB,
  STORAGE_PATH_MAX_LENGTH,
  STORAGE_ROOT_MAX_LENGTH,
  IMAGE_ID_MAX_LENGTH,
  STORAGE_LABEL_MAX_LENGTH,
  CLOUD_INIT_HOSTNAME_MAX_LENGTH,
  CLOUD_INIT_USERNAME_MAX_LENGTH,
  CLOUD_INIT_PASSWORD_MIN_LENGTH,
  CLOUD_INIT_PASSWORD_MAX_LENGTH,
  CLOUD_INIT_SSH_KEY_MAX_LENGTH,
  CLOUD_INIT_SSH_KEY_MAX_COUNT,
  CLOUD_INIT_USER_DATA_MAX_LENGTH,
  SWITCH_NAME_MAX_LENGTH,
  ADAPTER_NAME_MAX_LENGTH,
  MAX_NETWORK_ADAPTERS,
  DHCP_PREFIX_MIN,
  DHCP_PREFIX_MAX,
  DHCP_POOL_MAX_ADDRESSES,
  DHCP_LEASE_SECONDS_MIN,
  DHCP_LEASE_SECONDS_MAX,
  DHCP_LEASE_SECONDS_DEFAULT,
  DHCP_DNS_MAX_SERVERS,
  DNS_MAX_UPSTREAMS,
  ISO_PATH_MAX_LENGTH,
  NOTES_MAX_LENGTH,
  BOOT_ORDER_MAX_ITEMS,
  SECURE_BOOT_TEMPLATES,
  BOOT_DEVICES,
  AUTOMATIC_START_ACTIONS,
  AUTOMATIC_STOP_ACTIONS,
  CHECKPOINT_TYPES,
  SWITCH_TYPES,
});
