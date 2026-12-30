import { DYNAMIC_MEMORY_MIN_MB, MEMORY_MAX_MB, MEMORY_MIN_MB } from './constants.js';

/**
 * Nilai memori VM langsung dari properti Hyper-V, tanpa hitungan turunan.
 * - startup  : memoryStartup (konfigurasi alokasi)
 * - assigned : memoryAssigned (RAM yang sedang dipegang VM / Assigned Memory)
 * - minimum / maximum : batas Dynamic Memory
 */
export function vmMemoryInfo(vm) {
  return {
    startup: Math.max(0, Number(vm?.memoryStartup) || 0),
    assigned: Math.max(0, Number(vm?.memoryAssigned) || 0),
    minimum: Math.max(0, Number(vm?.memoryMinimum) || 0),
    maximum: Math.max(0, Number(vm?.memoryMaximum) || 0),
    dynamic: Boolean(vm?.dynamicMemoryEnabled),
  };
}

/**
 * Batas Dynamic Memory di form Create VM: Minimum terkunci di 1024 MB dan
 * Maximum selalu mencerminkan Memory (MB), minimal 1024 MB.
 */
export function dynamicMemoryLimits(memoryMB) {
  const mem = Number(memoryMB);
  const max = Number.isFinite(mem) ? Math.max(DYNAMIC_MEMORY_MIN_MB, Math.floor(mem)) : DYNAMIC_MEMORY_MIN_MB;
  return { min: DYNAMIC_MEMORY_MIN_MB, max };
}

export function validateDynamicMemoryEn(memoryMB, memoryMinMB, memoryMaxMB) {
  const mem = Number(memoryMB);
  const min = Number(memoryMinMB);
  const max = Number(memoryMaxMB);
  if (!Number.isInteger(min) || !Number.isInteger(max)) {
    return 'Minimum and maximum memory must be whole numbers (MB).';
  }
  if (min < MEMORY_MIN_MB) return `Minimum memory must be at least ${MEMORY_MIN_MB} MB.`;
  if (max > MEMORY_MAX_MB) return `Maximum memory can't exceed ${MEMORY_MAX_MB} MB.`;
  if (max < min) return 'Maximum memory must be greater than or equal to minimum memory.';
  if (!Number.isInteger(mem) || mem < min || mem > max) {
    return 'Startup memory must be between minimum and maximum memory.';
  }
  return '';
}
