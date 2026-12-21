import { useRef, useSyncExternalStore } from 'react';
import { store } from '../store.js';

export function shallowEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const aKeys = Object.keys(a);
  if (aKeys.length !== Object.keys(b).length) return false;
  for (const key of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || !Object.is(a[key], b[key])) return false;
  }
  return true;
}

export function useStoreSelector(selector, isEqual = Object.is) {
  const cache = useRef(null);
  const selectorRef = useRef(selector);
  const isEqualRef = useRef(isEqual);
  selectorRef.current = selector;
  isEqualRef.current = isEqual;

  const getSnapshot = () => {
    const version = store.getVersion();
    const currentSelector = selectorRef.current;
    const equals = isEqualRef.current || Object.is;
    const cached = cache.current;
    if (cached && cached.version === version && cached.selector === currentSelector) {
      return cached.value;
    }

    const nextValue = currentSelector(store.getState());
    const value = cached && cached.has && equals(cached.value, nextValue) ? cached.value : nextValue;
    cache.current = { version, selector: currentSelector, value, has: true };
    return value;
  };

  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

export function useStoreState() {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
