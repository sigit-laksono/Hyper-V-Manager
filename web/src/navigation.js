export const PAGES = Object.freeze(['dashboard', 'vms', 'network', 'images', 'users', 'settings']);
export const DEFAULT_PAGE = 'dashboard';

const PAGE_SET = new Set(PAGES);

export function pageHash(page) {
  const safe = PAGE_SET.has(page) ? page : DEFAULT_PAGE;
  return `#${safe}`;
}

export function readPageFromHash(hash = typeof window !== 'undefined' ? window.location.hash : '') {
  const raw = String(hash || '')
    .replace(/^#\/?/, '')
    .trim()
    .toLowerCase();
  return PAGE_SET.has(raw) ? raw : DEFAULT_PAGE;
}

export function canAccessPage(page, role) {
  if (!PAGE_SET.has(page)) return false;
  if (page === 'users' || page === 'settings' || page === 'images') return role === 'admin';
  return true;
}

export function normalizePage(page, role) {
  const safe = PAGE_SET.has(page) ? page : DEFAULT_PAGE;
  return canAccessPage(safe, role) ? safe : DEFAULT_PAGE;
}
