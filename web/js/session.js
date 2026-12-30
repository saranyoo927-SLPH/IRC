import { bus } from './bus.js';

const K_SESSION = 'irc.session';
const K_FY = 'irc.fy';
const K_UNMASK = 'irc.unmask';
const PUBLIC_CAPS = ['view.summary'];

const ss = () => globalThis.sessionStorage;

export function getSession() {
  try {
    const raw = ss()?.getItem(K_SESSION);
    if (!raw) return null;
    const s = JSON.parse(raw);
    return s && typeof s === 'object' ? s : null;
  } catch { return null; }
}

export function setSession(s) { ss()?.setItem(K_SESSION, JSON.stringify(s)); }

export function clearSession() {
  ss()?.removeItem(K_SESSION);
  ss()?.removeItem(K_UNMASK);
  bus.dispatchEvent(new CustomEvent('session-cleared'));
}

export function hasCap(cap) {
  const s = getSession();
  const caps = s && Array.isArray(s.caps) ? s.caps : PUBLIC_CAPS;
  return caps.includes(cap);
}

export function getFy() {
  const v = ss()?.getItem(K_FY);
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function setFy(fy) { ss()?.setItem(K_FY, String(fy)); }

export function getUnmaskUntil() { return ss()?.getItem(K_UNMASK) ?? null; }

export function setUnmaskUntil(iso) {
  if (iso === null || iso === undefined) ss()?.removeItem(K_UNMASK);
  else ss()?.setItem(K_UNMASK, String(iso));
}

export function unmaskRemainingSec(nowMs = Date.now()) {
  const until = Date.parse(getUnmaskUntil() ?? '');
  if (!Number.isFinite(until)) return 0;
  return Math.max(0, Math.ceil((until - nowMs) / 1000));
}
