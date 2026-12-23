// Preferensi mode terang/gelap disimpan lokal di browser; mengikuti sistem bila belum dipilih.
const STORAGE_KEY = 'hv-theme-mode';
const THEME_COLORS = { light: '#f5f7fa', dark: '#0b0d14' };
const listeners = new Set();

function readStored() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

function systemMode() {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function initialMode() {
  const stored = readStored();
  if (stored) return stored;
  if (typeof document !== 'undefined') {
    const preset = document.documentElement.getAttribute('data-theme');
    if (preset === 'light' || preset === 'dark') return preset;
  }
  return systemMode();
}

let currentMode = initialMode();

function applyThemeColor(mode) {
  if (typeof document === 'undefined') return;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLORS[mode]);
}

applyThemeColor(currentMode);

export function getThemeMode() {
  return currentMode;
}

export function subscribeThemeMode(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setThemeMode(mode, { persist = true } = {}) {
  if (mode !== 'light' && mode !== 'dark') return;
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // Penyimpanan lokal bisa tidak tersedia (mode privat); mode tetap berlaku untuk sesi ini.
    }
  }
  if (mode === currentMode) return;
  currentMode = mode;
  applyThemeColor(mode);
  listeners.forEach((listener) => listener());
}

export function toggleThemeMode() {
  setThemeMode(currentMode === 'dark' ? 'light' : 'dark');
}

if (typeof window !== 'undefined' && window.matchMedia) {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener?.('change', () => {
    if (!readStored()) setThemeMode(media.matches ? 'dark' : 'light', { persist: false });
  });
}
