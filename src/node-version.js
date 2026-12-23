export const NODE_ENGINE_RANGE = '^20.19.0 || >=22.12.0';

export function parseNodeVersion(version) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(String(version || '').trim());
  if (!match) return null;
  return {
    major: Number.parseInt(match[1], 10),
    minor: Number.parseInt(match[2], 10),
    patch: Number.parseInt(match[3], 10),
  };
}

// Mengikuti engines/Vite 8: 20.19.0+ pada jalur 20, atau 22.12.0+.
// Node 21 dan 22.0-22.11 tidak termasuk rentang yang didukung.
export function isSupportedNodeVersion(version) {
  const parsed = parseNodeVersion(version);
  if (!parsed) return false;
  const { major, minor } = parsed;
  if (major === 20) return minor >= 19;
  if (major === 22) return minor >= 12;
  return major > 22;
}