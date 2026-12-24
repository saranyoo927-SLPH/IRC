import nodeCrypto from 'node:crypto';
import { loadGas } from './gas.js';

// The fake store and lock go through the real gas lockedStore_ / makeReentrantLock_ pair, so appends run under the lock.
const { ctx: GAS, ev: gasEv } = loadGas();
const SCHEMA = JSON.parse(JSON.stringify(gasEv('SCHEMA')));
const ITEM_COLUMNS = JSON.parse(JSON.stringify(gasEv('DMIS_ITEM_COLUMNS')));

function toIso(ms) {
  return new Date(ms + 7 * 3600000).toISOString().slice(0, 19) + '+07:00';
}

// In-memory svc matching the contract in the plan header.
export function makeFakeSvc({ now = '2026-12-15T10:00:00+07:00', props = {}, fetch, ai, cellCountOverride, sources = {}, gas } = {}) {
  const real = now === 'real';
  let fakeMs = real ? 0 : Date.parse(now);
  const nowMs = () => (real ? Date.now() : fakeMs);
  const sheets = {
    core: { USERS: [], AUDIT: [], SETTINGS: [] },
    pp: Object.fromEntries(Object.keys(SCHEMA.pp).map((n) => [n, []])),
    ct: Object.fromEntries(Object.keys(SCHEMA.ct).map((n) => [n, []])),
    dmis: { REPS: [], CASES: [], CASE_LOG: [], DENY_CODES: [], FUNDS: [], AGG: [], IMPORTS: [] },
    ...Object.fromEntries(Object.keys(gasEv('AR_REGISTERS')).map((reg) => ['ar:' + reg, Object.fromEntries(Object.keys(SCHEMA.ar).map((n) => [n, []]))])),
  };
  const sheetColumns = (db0, sheet) => { const db = db0 === 'pp:raw' ? 'pp' : db0; return sheetColumnsOf(db, sheet); };
  const sheetColumnsOf = (db, sheet) => (db === 'dmis' && sheet.startsWith('ITEMS_') ? ITEM_COLUMNS : ((db.startsWith('ar:') ? SCHEMA.ar : SCHEMA[db]) && (db.startsWith('ar:') ? SCHEMA.ar : SCHEMA[db])[sheet]) || extraColumns[db + '.' + sheet] || []);
  const extraColumns = {};
  const cacheMap = new Map(); // key -> { value, exp }
  const propsMap = new Map(Object.entries(props));
  const fetchCalls = [];
  const aiCalls = []; // { url, body, headerNames } — header values are never stored
  const aiHeaderValues = []; // headers object per ai call, kept apart from aiCalls so key strings never land in aiCalls dumps
  const postCalls = []; // { url, body } with the PIN replaced by '***'
  const failAppend = new Set();
  const sourceCalls = []; // { kind, id } per svc.source read
  const failSource = new Set(); // source file ids that cannot be opened
  const failUpdate = new Set(); // sheets whose update reports "no row matched" (returns false)
  const appendLog = []; // { sheet, depth, held } per append, writeAll and ensureSheet
  let lockCalls = 0; // direct svc.lock.withLock calls made by gas code
  let lockHeld = false;
  let lockAcquires = 0; // raw acquisitions (nested calls do not acquire again)
  const rawLock = {
    tryLock: () => { if (lockHeld) return false; lockHeld = true; lockAcquires++; return true; },
    releaseLock: () => { if (!lockHeld) throw new Error('releaseLock without a held lock'); lockHeld = false; },
  };
  const lock = GAS.makeReentrantLock_(rawLock, 10000);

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
      const raw = db === 'pp:raw';
      const db_ = sheets[raw ? 'pp' : db];
      if (!db_) throw new Error('unknown db: ' + db);
      const wrap = (inner) => (raw ? inner : GAS.lockedStore_(inner, lock));
      return wrap({
        read: (sheet) => db_[sheet].map((r) => ({ ...r })),
        append: (sheet, rows) => {
          appendLog.push({ sheet, depth: lock.depth(), held: lockHeld });
          if (failAppend.has(sheet)) throw new Error('append failed: ' + sheet);
          rows.forEach((r) => db_[sheet].push(str(r)));
        },
        writeAll: (sheet, rows) => {
          appendLog.push({ sheet, depth: lock.depth(), held: lockHeld });
          if (failAppend.has(sheet)) throw new Error('writeAll failed: ' + sheet);
          db_[sheet].splice(0, db_[sheet].length, ...rows.map((r) => {
            const cols = sheetColumns(db, sheet);
            return cols.length ? str(Object.fromEntries(cols.map((c) => [c, r[c]]))) : str(r);
          }));
        },
        ensureSheet: (sheet, columns) => {
          appendLog.push({ sheet, depth: lock.depth(), held: lockHeld });
          if (db_[sheet]) return false;
          db_[sheet] = [];
          // 'pp' and 'pp:raw' are one spreadsheet: record the header where sheetColumns looks for both.
          extraColumns[(raw ? 'pp' : db) + '.' + sheet] = columns.slice();
          return true;
        },
        cellCount: () => {
          if (cellCountOverride !== undefined) return cellCountOverride;
          return Object.keys(db_).reduce((sum, sheet) => sum + (db_[sheet].length + 1) * sheetColumns(db, sheet).length, 0);
        },
        patchMany: (sheet, keyCol, patches) => {
          appendLog.push({ sheet, depth: lock.depth(), held: lockHeld });
          const cols = sheetColumns(db, sheet);
          let found = 0;
          Object.keys(patches).forEach((key) => {
            const row = db_[sheet].find((r) => r[keyCol] === String(key));
            if (!row) return;
            found++;
            const p = Object.fromEntries(Object.entries(patches[key]).filter(([c]) => cols.includes(c)));
            Object.assign(row, str(p));
          });
          return found;
        },
        update: (sheet, keyCol, key, patch) => {
          if (failUpdate.has(sheet)) return false;
          const row = db_[sheet].find((r) => r[keyCol] === String(key));
          if (!row) return false;
          Object.assign(row, str(patch));
          return true;
        },
      });
    },
    // `gas` is the test's own GAS realm: an error built by another realm fails handle_'s instanceof Error and turns INTERNAL.
    source: {
      tabs: (id, endCol) => {
        sourceCalls.push({ kind: 'tabs', id });
        if (failSource.has(id) || !sources[id]) throw (gas || GAS).apiError_('UPSTREAM_FAILED', 'เปิดไฟล์ต้นทางไม่ได้ ตรวจ ID และสิทธิ์การอ่าน');
        const width = endCol === 'AP' ? 42 : 52;
        const f = sources[id];
        return { title: f.title, tabs: f.tabs.map((t) => ({ title: t.title, values: t.values.map((r) => r.slice(0, width)), rowCount: t.rowCount, colCount: t.colCount })) };
      },
      meta: (id) => {
        sourceCalls.push({ kind: 'meta', id });
        if (failSource.has(id) || !sources[id]) throw (gas || GAS).apiError_('UPSTREAM_FAILED', 'เปิดไฟล์ต้นทางไม่ได้ ตรวจ ID และสิทธิ์การอ่าน');
        const f = sources[id];
        return { title: f.title, tabs: f.tabs.map((t) => ({ title: t.title, rowCount: t.rowCount, colCount: t.colCount })) };
      },
    },
    cache: {
      get: cget,
      put: cput,
      remove: (k) => { cacheMap.delete(k); },
      getAll: (keys) => { const o = {}; keys.forEach((k) => { const v = cget(k); if (v !== null) o[k] = v; }); return o; },
      putAll: (map, ttl) => { Object.entries(map).forEach(([k, v]) => cput(k, v, ttl)); },
      removeAll: (keys) => { keys.forEach((k) => cacheMap.delete(k)); },
    },
    lock: { withLock: (fn) => { lockCalls++; return lock.withLock(fn); }, depth: () => lock.depth() },
    props: {
      get: (k) => (propsMap.has(k) ? propsMap.get(k) : null),
      set: (k, v) => { propsMap.set(k, String(v)); },
      remove: (k) => { propsMap.delete(k); },
    },
    http: {
      fetchText: (url) => { fetchCalls.push(url); return fetch(url); },
      postText: (url, bodyObj) => {
        const body = JSON.parse(JSON.stringify(bodyObj));
        const logged = { ...body };
        if ('pin' in logged) logged.pin = '***';
        postCalls.push({ url, body: logged });
        return fetch(url, { method: 'POST', body });
      },
      postJson: (url, bodyObj, headers) => {
        aiHeaderValues.push({ ...(headers || {}) });
        aiCalls.push({ url, body: JSON.parse(JSON.stringify(bodyObj)), headerNames: Object.keys(headers || {}) });
        return ai ? ai(url, bodyObj) : { status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ข้อความทดสอบ AI' }] } }] }) };
      },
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

  return {
    svc, sheets, cacheMap, propsMap, fetchCalls, postCalls, aiCalls, aiHeaderValues, failAppend, failUpdate, failSource, sourceCalls, appendLog,
    get lockCalls() { return lockCalls; },
    get lockAcquires() { return lockAcquires; },
    get lockHeld() { return lockHeld; },
    setNow: (iso) => { fakeMs = Date.parse(iso); },
  };
}
