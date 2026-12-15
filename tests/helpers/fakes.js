import nodeCrypto from 'node:crypto';

function toIso(ms) {
  return new Date(ms + 7 * 3600000).toISOString().slice(0, 19) + '+07:00';
}

// In-memory svc matching the contract in the plan header.
export function makeFakeSvc({ now = '2026-12-15T10:00:00+07:00', props = {}, fetch } = {}) {
  const real = now === 'real';
  let fakeMs = real ? 0 : Date.parse(now);
  const nowMs = () => (real ? Date.now() : fakeMs);
  const sheets = { core: { USERS: [], AUDIT: [], SETTINGS: [] } };
  const cacheMap = new Map(); // key -> { value, exp }
  const propsMap = new Map(Object.entries(props));
  const fetchCalls = [];
  const failAppend = new Set();
  let lockCalls = 0;

  const cget = (k) => {
    const e = cacheMap.get(k);
    if (!e) return null;
    if (e.exp <= nowMs()) { cacheMap.delete(k); return null; }
    return e.value;
  };
  const cput = (k, v, ttl) => {
    const val = String(v);
    if (String(k).length > 250) throw new Error('cache key exceeds 250 characters');
    if (Buffer.byteLength(val, 'utf8') > 102400) throw new Error('cache value exceeds 100 KB');
    if (Buffer.from(val, 'utf8').toString('utf8') !== val) throw new Error('cache value has a lone surrogate');
    if (ttl > 21600) throw new Error('cache ttl exceeds 21600 seconds');
    cacheMap.set(k, { value: val, exp: nowMs() + ttl * 1000 });
  };
  const str = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === null || v === undefined ? '' : String(v)]));

  const svc = {
    store(db) {
      const db_ = sheets[db];
      return {
        read: (sheet) => db_[sheet].map((r) => ({ ...r })),
        append: (sheet, rows) => { if (failAppend.has(sheet)) throw new Error('append failed: ' + sheet); rows.forEach((r) => db_[sheet].push(str(r))); },
        update: (sheet, keyCol, key, patch) => {
          const row = db_[sheet].find((r) => r[keyCol] === String(key));
          if (!row) return false;
          Object.assign(row, str(patch));
          return true;
        },
      };
    },
    cache: {
      get: cget,
      put: cput,
      remove: (k) => { cacheMap.delete(k); },
      getAll: (keys) => { const o = {}; keys.forEach((k) => { const v = cget(k); if (v !== null) o[k] = v; }); return o; },
      putAll: (map, ttl) => { Object.entries(map).forEach(([k, v]) => cput(k, v, ttl)); },
      removeAll: (keys) => { keys.forEach((k) => cacheMap.delete(k)); },
    },
    lock: { withLock: (fn) => { lockCalls++; return fn(); } },
    props: {
      get: (k) => (propsMap.has(k) ? propsMap.get(k) : null),
      set: (k, v) => { propsMap.set(k, String(v)); },
      remove: (k) => { propsMap.delete(k); },
    },
    http: {
      fetchText: (url) => { fetchCalls.push(url); return fetch(url); },
    },
    clock: {
      nowIso: () => toIso(nowMs()),
      nowMs,
      today: () => toIso(nowMs()).slice(0, 10),
    },
    crypto: {
      sha256Hex: (s) => nodeCrypto.createHash('sha256').update(s).digest('hex'),
      uuid: () => nodeCrypto.randomUUID(),
    },
  };

  return { svc, sheets, cacheMap, propsMap, fetchCalls, failAppend, get lockCalls() { return lockCalls; }, setNow: (iso) => { fakeMs = Date.parse(iso); } };
}
