// Visual mapping for VM card illustrations (see components/VmVisual.jsx).
const TONE_BY_STATE = {
  Running: 'running',
  Starting: 'running',
  Resuming: 'running',
  Paused: 'paused',
  PausedCritical: 'paused',
  Pausing: 'paused',
  Saved: 'saved',
  SavedCritical: 'saved',
  Saving: 'saved',
  Off: 'off',
  Stopped: 'off',
  Stopping: 'off',
};

export function vmVisualTone(state) {
  return TONE_BY_STATE[state] || 'off';
}

export function guestOsKind(guestOsType) {
  const type = String(guestOsType || '').toLowerCase();
  if (type === 'windows' || type === 'linux') return type;
  return '';
}
