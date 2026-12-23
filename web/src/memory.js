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
