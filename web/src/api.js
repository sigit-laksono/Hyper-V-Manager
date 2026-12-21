export const DEFAULT_TIMEOUT_MS = 15000;
export const VM_ACTION_TIMEOUT_MS = 150000;
export const VM_LONG_OPERATION_TIMEOUT_MS = 320000;

export class ApiError extends Error {
  constructor(message, status = 0, lock = null, code = null, indeterminate = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.lock = lock;
    this.code = code;
    this.indeterminate = indeterminate;
  }
}

let hooks = { onUnauthorized: null, hasSession: null };

export function configureApi(next) {
  hooks = { ...hooks, ...next };
}

export async function api(method, url, body, { timeoutMs = DEFAULT_TIMEOUT_MS, signal } = {}) {
  const opts = {
    method,
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'hyperv-web' },
  };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  opts.signal = controller.signal;

  let res;
  let text;
  try {
    res = await fetch(url, opts);
    text = await res.text();
  } catch {
    if (timedOut) {
      throw new ApiError(
        'Waktu permintaan habis. Server tidak merespons dalam batas waktu.',
        0,
        null,
        'TIMEOUT',
      );
    }
    if (signal?.aborted) {
      throw new ApiError('Permintaan dibatalkan.', 0, null, 'ABORTED');
    }
    throw new ApiError('Tidak dapat terhubung ke server. Periksa koneksi jaringan Anda.', 0);
  } finally {
    if (timer) clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }

  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    if (res.status === 401 && url !== '/api/login' && hooks.hasSession?.()) {
      hooks.onUnauthorized?.();
    }
    throw new ApiError(
      data?.error || `Permintaan gagal (HTTP ${res.status}).`,
      res.status,
      data?.lock || null,
      data?.code || null,
      Boolean(data?.indeterminate),
    );
  }
  return data;
}
