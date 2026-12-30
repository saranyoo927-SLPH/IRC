import { HUB_URL } from './config.js';
import { bus } from './bus.js';
import { getSession, clearSession, getUnmaskUntil, setUnmaskUntil } from './session.js';

const NETWORK_MESSAGE = 'ติดต่อเซิร์ฟเวอร์ไม่ได้';

export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));

function networkError() {
  emit('online', { online: false });
  return new ApiError('NETWORK', NETWORK_MESSAGE);
}

// NOTE: never log params, request bodies or tokens here (PINs and unmask reasons travel in them).
export async function api(action, params = {}, opts = {}) {
  try {
    return await send(action, params, opts);
  } finally {
    emit('api-done', { action }); // also after a failure: a write may have landed before its answer was lost
  }
}

async function send(action, params, opts) {
  const body = JSON.stringify({ action, token: getSession()?.token ?? null, ...params });

  let env;
  try {
    const res = await fetch(HUB_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body,
    });
    env = JSON.parse(await res.text());
  } catch {
    throw networkError();
  }
  if (!env || typeof env !== 'object' || typeof env.ok !== 'boolean') throw networkError();

  emit('online', { online: true });

  if (!env.ok) {
    const err = env.error || {};
    const code = typeof err.code === 'string' ? err.code : 'INTERNAL';
    if (code === 'AUTH_REQUIRED') {
      clearSession();
      emit('auth-required', { returnTo: globalThis.location?.hash || '#/' });
    }
    throw new ApiError(code, typeof err.message === 'string' ? err.message : '');
  }

  const before = getUnmaskUntil();
  const next = env.meta?.unmaskUntil ?? null;
  setUnmaskUntil(next);
  if ((before ?? null) !== next) emit('unmask-changed', { unmaskUntil: next });
  return opts.withMeta ? { data: env.data, meta: env.meta ?? {} } : env.data;
}
