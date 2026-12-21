// Perbandingan dalam untuk data polos dari JSON (snapshot VM, lock) agar
// referensi yang tidak berubah bisa dipertahankan antar-event SSE.
export function deepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (!deepEqual(a[key], b[key])) return false;
  }
  return true;
}

export function reconcileVmList(prev, next) {
  const list = Array.isArray(next) ? next : [];
  if (!Array.isArray(prev)) return list;

  const prevByName = new Map();
  for (const vm of prev) prevByName.set(String(vm?.name ?? '').toLowerCase(), vm);

  let changed = prev.length !== list.length;
  const result = list.map((vm, index) => {
    const old = prevByName.get(String(vm?.name ?? '').toLowerCase());
    const kept = old && deepEqual(old, vm) ? old : vm;
    if (kept !== prev[index]) changed = true;
    return kept;
  });

  return changed ? result : prev;
}

export function reconcileLocks(prev, next) {
  const incoming = next && typeof next === 'object' && !Array.isArray(next) ? next : {};
  if (!prev || typeof prev !== 'object' || Array.isArray(prev)) return incoming;

  const prevKeys = Object.keys(prev);
  const nextKeys = Object.keys(incoming);
  let changed = prevKeys.length !== nextKeys.length;
  const result = {};
  for (const key of nextKeys) {
    const old = prev[key];
    const kept = Object.prototype.hasOwnProperty.call(prev, key) && deepEqual(old, incoming[key])
      ? old
      : incoming[key];
    result[key] = kept;
    if (!Object.prototype.hasOwnProperty.call(prev, key) || kept !== old) changed = true;
  }

  return changed ? result : prev;
}
