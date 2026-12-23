export const VM_CONFIGURATION_FOLDER = 'VMs';
export const VIRTUAL_HARD_DISK_FOLDER = 'Virtual Hard Disks';
export const IMAGE_LIBRARY_FOLDER = 'Images';

function normalizeRootForPreview(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return '';
  if (/^[A-Za-z]:[\\/]*$/.test(trimmed)) return `${trimmed[0].toUpperCase()}:\\`;
  return trimmed.replace(/[\\/]+$/, '');
}

export function storagePathsForRoot(value) {
  const rootPath = normalizeRootForPreview(value);
  if (!rootPath) {
    return {
      rootPath: '',
      virtualMachinePath: '',
      virtualHardDiskPath: '',
      imagePath: '',
    };
  }
  const parent = rootPath.replace(/[\\/]+$/, '');
  return {
    rootPath,
    virtualMachinePath: `${parent}\\${VM_CONFIGURATION_FOLDER}`,
    virtualHardDiskPath: `${parent}\\${VIRTUAL_HARD_DISK_FOLDER}`,
    imagePath: `${parent}\\${IMAGE_LIBRARY_FOLDER}`,
  };
}