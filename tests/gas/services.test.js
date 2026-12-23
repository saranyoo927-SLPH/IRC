import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import fx from '../fixtures/tlm-upstream.js';
const { ctx: G } = loadGas();

const CONFLICT_MSG = 'ระบบกำลังทำงานอื่นอยู่ กรุณาลองใหม่อีกครั้ง';

// Strict raw lock, like LockService seen from another execution: tryLock fails while held or while busy.
function fakeRawLock({ busy = false } = {}) {
  const s = { busy, held: false, acquires: 0, releases: 0, timeouts: [] };
  s.tryLock = (ms) => {
    s.timeouts.push(ms);
    if (s.busy || s.held) return false;
    s.held = true; s.acquires++;
    return true;
  };
  s.releaseLock = () => {
    if (!s.held) throw new Error('releaseLock without a held lock');
    s.held = false; s.releases++;
  };
  return s;
}

test('C1 nested withLock acquires once and releases once', () => {
  const raw = fakeRawLock();
  const lock = G.makeReentrantLock_(raw, 10000);
  const out = lock.withLock(() => {
    assert.equal(lock.depth(), 1);
    return lock.withLock(() => {
      assert.equal(lock.depth(), 2);
      assert.equal(raw.releases, 0);
      return 'v';
    });
  });
  assert.equal(out, 'v');
  assert.equal(raw.acquires, 1); assert.equal(raw.releases, 1);
  assert.equal(raw.held, false); assert.equal(lock.depth(), 0);
  assert.deepEqual(raw.timeouts, [10000]);
});

test('C1 a throw inside a nested call releases exactly once, at the outer exit', () => {
  const raw = fakeRawLock();
  const lock = G.makeReentrantLock_(raw, 10000);
  lock.withLock(() => {
    assert.throws(() => lock.withLock(() => { throw new Error('boom'); }), /boom/);
    assert.equal(raw.releases, 0); assert.equal(raw.held, true); assert.equal(lock.depth(), 1);
  });
  assert.equal(raw.releases, 1); assert.equal(lock.depth(), 0);
  assert.throws(() => lock.withLock(() => lock.withLock(() => { throw new Error('deep'); })), /deep/);
  assert.equal(raw.acquires, 2); assert.equal(raw.releases, 2);
  assert.equal(raw.held, false); assert.equal(lock.depth(), 0);
});

test('C1 tryLock failure gives CONFLICT and leaves depth 0', () => {
  const raw = fakeRawLock({ busy: true });
  const lock = G.makeReentrantLock_(raw, 10000);
  let ran = false;
  assert.throws(() => lock.withLock(() => { ran = true; }), (e) => e.apiCode === 'CONFLICT' && e.apiMessage === CONFLICT_MSG);
  assert.equal(ran, false); assert.equal(lock.depth(), 0); assert.equal(raw.releases, 0);
  raw.busy = false;
  assert.equal(lock.withLock(() => lock.depth()), 1);
  assert.equal(raw.acquires, 1); assert.equal(raw.releases, 1); assert.equal(lock.depth(), 0);
});

test('C1 lockedStore_ runs append inside the lock; read and update pass through', () => {
  const raw = fakeRawLock();
  const lock = G.makeReentrantLock_(raw, 10000);
  const seen = [];
  const inner = {
    read: (n) => { seen.push(['read', n, lock.depth()]); return ['r']; },
    append: (n, rows) => { seen.push(['append', n, lock.depth(), raw.held, rows.length]); },
    update: (n, k, v, p) => { seen.push(['update', n, k, v, Object.keys(p).length, lock.depth()]); return false; },
  };
  const s = G.lockedStore_(inner, lock);
  assert.deepEqual(plain(s.read('USERS')), ['r']);
  s.append('AUDIT', [{ a: 1 }]);
  assert.equal(s.update('USERS', 'username', 'x', { a: '1' }), false);
  assert.deepEqual(seen, [['read', 'USERS', 0], ['append', 'AUDIT', 1, true, 1], ['update', 'USERS', 'username', 'x', 1, 0]]);
  assert.equal(raw.acquires, 1); assert.equal(raw.releases, 1);
  const failing = G.lockedStore_({ append: () => { throw new Error('sheet down'); } }, lock);
  assert.throws(() => failing.append('AUDIT', [{}]), /sheet down/);
  assert.equal(raw.releases, 2); assert.equal(raw.held, false); assert.equal(lock.depth(), 0);
});

test('C1 login: audit_ re-enters the outer lock without deadlock or early release', () => {
  const fake = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  G.createUser_(fake.svc, { username: 'claim1', displayName: 'Claim One', role: 'CLAIM_STAFF', pin: '123456' });
  const from = fake.appendLog.length;
  const acquires = fake.lockAcquires;
  const r = G.authLogin_({ username: 'claim1', pin: '123456' }, G.publicCtx_(), fake.svc);
  assert.ok(r.token);
  assert.deepEqual(fake.appendLog.slice(from), [{ sheet: 'AUDIT', depth: 2, held: true }]);
  assert.equal(fake.lockAcquires, acquires + 1);
  assert.equal(fake.lockHeld, false);
  // A failing login appends inside the lock too, and still releases it.
  assert.throws(() => G.authLogin_({ username: 'claim1', pin: '000000' }, G.publicCtx_(), fake.svc));
  assert.ok(fake.appendLog.slice(from + 1).every((a) => a.depth === 2 && a.held));
  assert.equal(fake.lockAcquires, acquires + 2);
  assert.equal(fake.lockHeld, false);
});

test('C1 tlm.rows: the view.individual audit row is appended inside the lock', () => {
  const fake = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, fetch: () => ({ status: 200, text: JSON.stringify(fx) }) });
  G.createUser_(fake.svc, { username: 'exec1', displayName: 'Exec One', role: 'EXECUTIVE', pin: '123456' });
  const token = G.authLogin_({ username: 'exec1', pin: '123456' }, G.publicCtx_(), fake.svc).token;
  const from = fake.appendLog.length;
  const r = G.handle_({ action: 'tlm.rows', token, fy: 2570 }, fake.svc);
  assert.equal(r.ok, true);
  assert.deepEqual(fake.appendLog.slice(from), [{ sheet: 'AUDIT', depth: 1, held: true }]);
  assert.equal(fake.sheets.core.AUDIT.at(-1).action, 'view.individual');
  assert.equal(fake.lockHeld, false);
});

test('lockedStore_ runs writeAll and ensureSheet inside the lock; cellCount passes through', () => {
  const raw = fakeRawLock();
  const lock = G.makeReentrantLock_(raw, 10000);
  const seen = [];
  const inner = {
    writeAll: (n, rows) => { seen.push(['writeAll', n, lock.depth(), rows.length]); },
    ensureSheet: (n, cols) => { seen.push(['ensureSheet', n, lock.depth(), cols.length]); return true; },
    cellCount: () => { seen.push(['cellCount', lock.depth()]); return 7; },
  };
  const s = G.lockedStore_(inner, lock);
  s.writeAll('AGG', [{}]);
  assert.equal(s.ensureSheet('ITEMS_X', ['a']), true);
  assert.equal(s.cellCount(), 7);
  assert.deepEqual(seen, [['writeAll', 'AGG', 1, 1], ['ensureSheet', 'ITEMS_X', 1, 1], ['cellCount', 0]]);
  assert.equal(raw.held, false);
});

test('makeServices_ store(ar:IPD) reads AR_IPD_SPREADSHEET_ID; unknown register or missing property throws', () => {
  const opened = [];
  const propsObj = { CORE_SPREADSHEET_ID: 'core1', AR_IPD_SPREADSHEET_ID: 'ar1' };
  const { ctx: GG } = loadGas({
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => propsObj[k] || null }) },
    CacheService: { getScriptCache: () => ({}) },
    LockService: { getScriptLock: () => ({}) },
    SpreadsheetApp: { openById: (id) => { opened.push(id); return {}; } },
  });
  const svc = GG.makeServices_();
  const a = svc.store('ar:IPD');
  assert.equal(typeof a.patchMany, 'function');
  assert.equal(svc.store('ar:IPD'), a);
  assert.deepEqual(opened, ['ar1']);
  assert.throws(() => svc.store('ar:XXX'), /unknown/);
  delete propsObj.AR_IPD_SPREADSHEET_ID;
  const svc2 = GG.makeServices_();
  assert.throws(() => svc2.store('ar:IPD'), /setup/);
  assert.throws(() => svc2.store('ar:OPD_UC'), (e) => e.apiCode === 'INTERNAL' && /ผู้ป่วยนอก UC/.test(e.apiMessage));
});

test('services: store pp without PP_SPREADSHEET_ID says to run setup; pp is locked, pp:raw is not', () => {
  const opened = [];
  const propsObj = { CORE_SPREADSHEET_ID: 'core1' };
  const { ctx: GG } = loadGas({
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => propsObj[k] || null }) },
    CacheService: { getScriptCache: () => ({}) },
    LockService: { getScriptLock: () => ({}) },
    SpreadsheetApp: { openById: (id) => { opened.push(id); return {}; } },
  });
  for (const db of ['pp', 'pp:raw']) {
    assert.throws(() => GG.makeServices_().store(db), (e) => e.apiCode === 'INTERNAL' && e.apiMessage === 'ยังไม่ได้ติดตั้งส่วน PP Claim กรุณารัน setup อีกครั้ง');
  }
  propsObj.PP_SPREADSHEET_ID = 'pp1';
  const svc = GG.makeServices_();
  const locked = svc.store('pp');
  const raw = svc.store('pp:raw');
  assert.equal(svc.store('pp'), locked);
  assert.equal(typeof locked.patchMany, 'function');
  assert.equal(typeof raw.patchMany, 'function');
  assert.notEqual(locked, raw);
  assert.deepEqual(opened, ['pp1', 'pp1']);
});

test('services: store pp:data needs PP_DATA_SPREADSHEET_ID, is not locked, and sizes its sheets to the schema', async () => {
  const { makeSheetsStub } = await import('../helpers/sheets-stub.js');
  const stub = makeSheetsStub();
  const book = stub.SpreadsheetApp.create('IRC-PP-DATA');
  const propsObj = { CORE_SPREADSHEET_ID: 'core1' };
  const { ctx: GG } = loadGas({
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => propsObj[k] || null }) },
    CacheService: { getScriptCache: () => ({}) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    SpreadsheetApp: stub.SpreadsheetApp,
  });
  assert.throws(() => GG.makeServices_().store('pp:data'), (e) => e.apiCode === 'INTERNAL' && e.apiMessage === 'ยังไม่ได้ติดตั้งส่วนข้อมูล PP กรุณารัน setup อีกครั้ง');
  propsObj.PP_DATA_SPREADSHEET_ID = book.getId();
  const svc = GG.makeServices_();
  const st = svc.store('pp:data');
  assert.equal(svc.store('pp:data'), st);
  st.ensureSheet('VISITS_2570_A', ['visit_key', 'fy']);
  const sh = book.getSheetByName('VISITS_2570_A');
  assert.deepEqual([sh.getMaxRows(), sh.getMaxColumns()], [2, 2]);
});

test('services: only the pp:raw store sizes its sheets to the schema', async () => {
  const { makeSheetsStub } = await import('../helpers/sheets-stub.js');
  const stub = makeSheetsStub();
  const book = stub.SpreadsheetApp.create('IRC-PP');
  const propsObj = { CORE_SPREADSHEET_ID: 'core1', PP_SPREADSHEET_ID: book.getId() };
  const { ctx: GG } = loadGas({
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => propsObj[k] || null }) },
    CacheService: { getScriptCache: () => ({}) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    SpreadsheetApp: stub.SpreadsheetApp,
  });
  const svc = GG.makeServices_();
  svc.store('pp:raw').ensureSheet('AGG_2569_A', ['run_id', 'kind', 'key', 'value_json']);
  svc.store('pp').ensureSheet('OTHER', ['run_id', 'kind', 'key', 'value_json']);
  const size = (n) => [book.getSheetByName(n).getMaxRows(), book.getSheetByName(n).getMaxColumns()];
  assert.deepEqual(size('AGG_2569_A'), [2, 4]);
  assert.deepEqual(size('OTHER'), [1000, 26]);
});

test('services: source.tabs reads display values A1:endCol with grid sizes; unreadable file gives a generic error', () => {
  const calls = [];
  const sheet = {
    getName: () => 'T1', getLastRow: () => 3, getMaxRows: () => 1000, getMaxColumns: () => 40,
    getRange: (r, c, nr, nc) => { calls.push([r, c, nr, nc]); return { getDisplayValues: () => [['a', 'b'], ['c', 'd'], ['e', 'f']] }; },
  };
  const { ctx: GG } = loadGas({
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k === 'CORE_SPREADSHEET_ID' ? 'core1' : null) }) },
    CacheService: { getScriptCache: () => ({}) },
    LockService: { getScriptLock: () => ({}) },
    SpreadsheetApp: { openById: (id) => { if (id === 'bad') throw new Error('No access to ' + id); return { getName: () => 'F', getSheets: () => [sheet] }; } },
  });
  const svc = GG.makeServices_();
  assert.deepEqual(plain(svc.source.tabs('ok', 'AZ')), { title: 'F', tabs: [{ title: 'T1', values: [['a', 'b'], ['c', 'd'], ['e', 'f']], rowCount: 1000, colCount: 40 }] });
  assert.deepEqual(calls[0], [1, 1, 3, 40]); // AZ = 52 columns, clamped to the 40 the sheet has
  svc.source.tabs('ok', 'AP');
  assert.deepEqual(calls[1], [1, 1, 3, 40]);
  assert.deepEqual(plain(svc.source.meta('ok')), { title: 'F', tabs: [{ title: 'T1', rowCount: 1000, colCount: 40 }] });
  for (const f of [() => svc.source.tabs('bad', 'AZ'), () => svc.source.meta('bad')]) {
    assert.throws(f, (e) => e.apiCode === 'UPSTREAM_FAILED' && e.apiMessage === 'เปิดไฟล์ต้นทางไม่ได้ ตรวจ ID และสิทธิ์การอ่าน' && !/bad/.test(e.apiMessage));
  }
});
