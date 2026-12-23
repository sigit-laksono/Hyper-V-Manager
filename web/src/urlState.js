import { FILTERS } from './constants.js';

export const SORT_KEYS = ['name', 'state', 'cpu', 'memory', 'uptime'];

const SORT_KEY_SET = new Set(SORT_KEYS);
const FILTER_KEY_SET = new Set(FILTERS.map((f) => f.key));

export function defaultSortDir(sort) {
  return sort === 'name' || sort === 'state' ? 'asc' : 'desc';
}

export function readUrlState(search = typeof window !== 'undefined' ? window.location.search : '') {
  const params = new URLSearchParams(search || '');

  const q = params.get('q') || '';

  const statusRaw = params.get('status');
  const status = FILTER_KEY_SET.has(statusRaw) ? statusRaw : 'all';

  const sortRaw = params.get('sort');
  const sort = SORT_KEY_SET.has(sortRaw) ? sortRaw : 'name';

  const dirRaw = params.get('dir');
  const dir = dirRaw === 'asc' || dirRaw === 'desc' ? dirRaw : defaultSortDir(sort);

  const vmRaw = params.get('vm');
  const vm = vmRaw && vmRaw.trim() ? vmRaw : null;

  const hostRaw = params.get('host');
  const host = hostRaw && hostRaw.trim() ? hostRaw.trim() : null;

  return host ? { q, status, sort, dir, vm, host } : { q, status, sort, dir, vm };
}

export function buildSearch({ q = '', status = 'all', sort = 'name', dir, vm = null, host = null } = {}) {
  const params = new URLSearchParams();

  const query = typeof q === 'string' ? q : '';
  if (query) params.set('q', query);

  const safeStatus = FILTER_KEY_SET.has(status) ? status : 'all';
  if (safeStatus !== 'all') params.set('status', safeStatus);

  const safeSort = SORT_KEY_SET.has(sort) ? sort : 'name';
  if (safeSort !== 'name') params.set('sort', safeSort);

  const safeDir = dir === 'asc' || dir === 'desc' ? dir : defaultSortDir(safeSort);
  if (safeDir !== defaultSortDir(safeSort)) params.set('dir', safeDir);

  if (vm) params.set('vm', vm);
  const safeHost = typeof host === 'string' ? host.trim() : '';
  if (safeHost) params.set('host', safeHost);

  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}
