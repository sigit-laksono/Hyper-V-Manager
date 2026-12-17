export class ApiError extends Error {
  constructor(message, status = 0, lock = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.lock = lock;
  }
}

let hooks = { onUnauthorized: null, hasSession: null };

export function configureApi(next) {
  hooks = { ...hooks, ...next };
}

export async function api(method, url, body) {
  const opts = {
    method,
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'hyperv-web' },
  };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    throw new ApiError('Tidak dapat terhubung ke server. Periksa koneksi jaringan Anda.', 0);
  }
  let data = null;
  const text = await res.text();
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
    throw new ApiError(data?.error || `Permintaan gagal (HTTP ${res.status}).`, res.status, data?.lock || null);
  }
  return data;
}
