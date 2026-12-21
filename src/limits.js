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
export const SWITCH_NAME_MAX_LENGTH = 100;
export const ISO_PATH_MAX_LENGTH = 500;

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
  SWITCH_NAME_MAX_LENGTH,
  ISO_PATH_MAX_LENGTH,
});
