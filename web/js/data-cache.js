// Last answers of the dashboard reads, so a page opened before shows at once and is checked against the hub behind it.
//
// Pages opt in by calling cachedApi instead of api; reports, person lists and forms keep calling api. A stored answer is
// always checked: 'data-state' on the bus tells the app what to say or do about it (app.js):
//   { status: 'checking', at }  stored figures are on the page, the hub has been asked
//   { status: 'same' }          the hub gave the same figures
//   { status: 'changed' }       the hub gave other figures; mounting the page again shows them
//   { status: 'failed', at }    the hub did not answer; the page still shows the stored figures
// Answers are kept per user and rights, in this tab only, and dropped at logout and after any action that changes data.
import { api } from './api.js';
import { bus } from './bus.js';
import { getSession } from './session.js';

const PREFIX = 'irc.data.';
const MAX_AGE_MS = 8 * 3600 * 1000;
const PERSIST_MAX_CHARS = 200000;
// One line per receivable case (no person data): kept in memory only, never written to the browser's storage.
const MEMORY_ONLY = new Set(['ar.data']);
const WRITE_RE = /\.(save\w*|\w*[cC]ommit|adjust|receive|unreceive|void|sync|run|update\w*|bulkUpdate|delete\w*|copyFrom|addOfficial|revoke|promote|setActive|activate|source)$/;

export const isWriteAction = (action) => WRITE_RE.test(String(action));

let enabled = false;
let generation = 0; // goes up when the store is dropped: an answer asked for before that is not kept
const memory = new Map(); // key -> { text, meta, at }
const flights = new Map(); // key -> promise of an entry
const newView = (accept = null) => ({ accept, checked: new Set(), pending: 0, changed: false, failed: false, at: null });
let view = newView();

const storage = () => { try { return globalThis.sessionStorage ?? null; } catch { return null; } };
const emit = (detail) => bus.dispatchEvent(new CustomEvent('data-state', { detail }));

function keyOf(action, params) {
  const s = getSession();
  const who = s?.user ? [s.user.username, s.user.role, ...(s.caps || [])].join(',') : '';
  return JSON.stringify([who, action, Object.entries(params).sort(([a], [b]) => (a < b ? -1 : 1))]);
}

function readEntry(key) {
  let e = memory.get(key);
  if (!e) {
    try { e = JSON.parse(storage()?.getItem(PREFIX + key) ?? 'null'); } catch { e = null; }
    if (!e || typeof e.text !== 'string') return null;
    memory.set(key, e);
  }
  const age = Date.now() - e.at;
  return age >= 0 && age <= MAX_AGE_MS ? e : null;
}

function writeEntry(key, action, entry) {
  memory.set(key, entry);
  if (MEMORY_ONLY.has(action)) return;
  try {
    storage()?.removeItem(PREFIX + key); // an older answer must not outlive one that does not fit
    if (entry.text.length <= PERSIST_MAX_CHARS) storage()?.setItem(PREFIX + key, JSON.stringify(entry));
  } catch { /* storage full or blocked: memory still has it */ }
}

export function clearDataCache() {
  generation += 1;
  memory.clear();
  flights.clear();
  try {
    const s = storage();
    const keys = [];
    for (let i = 0; i < (s?.length ?? 0); i++) keys.push(s.key(i));
    keys.filter((k) => k?.startsWith(PREFIX)).forEach((k) => s.removeItem(k));
  } catch { /* nothing stored */ }
}

// One request per key at a time: leaving a slow page and coming back joins the request already under way.
function ask(key, action, params) {
  const running = flights.get(key);
  if (running) return running;
  const gen = generation;
  const p = (async () => {
    try {
      const { data, meta } = await api(action, params, { withMeta: true });
      const entry = { text: JSON.stringify(data ?? null), meta: { cachedAt: meta?.cachedAt ?? null }, at: Date.now() };
      if (gen === generation) writeEntry(key, action, entry);
      return entry;
    } finally { if (flights.get(key) === p) flights.delete(key); }
  })();
  flights.set(key, p);
  return p;
}

// Parsed anew for every caller, so a page that changes its data never changes the stored answer.
const answer = (e, opts) => (opts.withMeta ? { data: JSON.parse(e.text), meta: { ...e.meta } } : JSON.parse(e.text));
const timeOf = (e) => e.meta?.cachedAt || new Date(e.at).toISOString();

function check(v, key, action, params, shown) {
  v.pending += 1;
  if (!v.at || Date.parse(timeOf(shown)) < Date.parse(v.at)) v.at = timeOf(shown);
  if (v === view) emit({ status: 'checking', at: v.at });
  ask(key, action, params).then(
    (got) => { v.checked.add(key); if (got.text !== shown.text) v.changed = true; },
    () => { v.failed = true; },
  ).then(() => {
    v.pending -= 1;
    if (v !== view || v.pending > 0) return; // the user has left the page, or another of its reads is still out
    emit(v.changed ? { status: 'changed' } : v.failed ? { status: 'failed', at: v.at } : { status: 'same' });
  });
}

// Same arguments and result as api().
export async function cachedApi(action, params = {}, opts = {}) {
  if (!enabled) return api(action, params, opts);
  const v = view;
  const key = keyOf(action, params);
  const hit = readEntry(key);
  if (hit) {
    if (!v.accept?.has(key)) check(v, key, action, params, hit);
    return answer(hit, opts);
  }
  const got = await ask(key, action, params);
  v.checked.add(key);
  return answer(got, opts);
}

// Called before every page mount. afterCheck: the page is mounted again for figures that just arrived, so the answers
// checked by the mount before it are shown without asking the hub once more.
export function beginView({ afterCheck = false } = {}) {
  view = newView(afterCheck ? view.checked : null);
}

// Turned on by the app at start; without it (page tests) cachedApi is api.
export function enableDataCache() {
  if (enabled) return;
  enabled = true;
  bus.addEventListener('session-cleared', clearDataCache);
  bus.addEventListener('api-done', (e) => { if (isWriteAction(e.detail?.action)) clearDataCache(); });
}
