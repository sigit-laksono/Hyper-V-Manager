import { DYNAMIC_MEMORY_MIN_MB } from './constants.js';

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
 * Batas Dynamic Memory di dialog Create VM: Minimum terkunci di 1024 MB dan
 * Maximum selalu mencerminkan Memory (MB), minimal 1024 MB.
 */
export function dynamicMemoryLimits(memoryMB) {
  const mem = Number(memoryMB);
  const max = Number.isFinite(mem) ? Math.max(DYNAMIC_MEMORY_MIN_MB, Math.floor(mem)) : DYNAMIC_MEMORY_MIN_MB;
  return { min: DYNAMIC_MEMORY_MIN_MB, max };
}
