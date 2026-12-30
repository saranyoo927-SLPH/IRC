// The session check behind the first page (app.js): the page opens on the stored session, the hub confirms it.
import { api } from './api.js';
import { bus } from './bus.js';
import { getSession, setSession, clearSession } from './session.js';

const rights = (s) => JSON.stringify([s?.user ?? null, s?.caps ?? null]);

// Resolves to true when the session on screen was wrong (ended, or its user or rights changed).
export async function confirmSession() {
  const before = getSession();
  if (!before) return false;
  let me;
  try { me = await api('auth.me'); } catch { return false; } // keep the session; the next call will surface real problems
  const now = getSession();
  if (!now || now.token !== before.token) return false; // logged out or in again meanwhile: this answer is about the old one
  if (!me || !me.user) {
    clearSession();
    bus.dispatchEvent(new CustomEvent('unmask-changed', { detail: { unmaskUntil: null } }));
    return true;
  }
  const next = { ...now, user: me.user, caps: me.caps };
  setSession(next);
  return rights(next) !== rights(now);
}
