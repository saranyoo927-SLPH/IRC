import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
const { ctx: G } = loadGas();

// ScriptApp stub recording newTrigger(handler).timeBased().everyDays(1).atHour(h).create().
export function makeScriptAppStub() {
  const triggers = [];
  return {
    triggers,
    ScriptApp: {
      getProjectTriggers: () => triggers.map((t) => ({ getHandlerFunction: () => t.handler, _t: t })),
      deleteTrigger: (tr) => { const i = triggers.indexOf(tr._t); if (i !== -1) triggers.splice(i, 1); },
      newTrigger: (handler) => {
        const t = { handler, kind: null, days: null, hour: null };
        const b = {
          timeBased: () => { t.kind = 'time'; return b; },
          everyDays: (n) => { t.days = n; return b; },
          atHour: (h) => { t.hour = h; return b; },
          create: () => { triggers.push(t); return t; },
        };
        return b;
      },
    },
  };
}

// LockService stub: one script lock; state.held says whether it is taken now.
export function makeLockStub() {
  const state = { held: false, acquires: 0 };
  return {
    state,
    LockService: {
      getScriptLock: () => ({
        tryLock: () => { if (state.held) return false; state.held = true; state.acquires++; return true; },
        releaseLock: () => { state.held = false; },
      }),
    },
  };
}

test('ensureAdmin_ creates an ADMIN once, then reports exists', () => {
  const { svc } = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  assert.equal(G.ensureAdmin_(svc, 'admin', '123456'), 'created');
  const users = svc.store('core').read('USERS');
  assert.equal(users.length, 1); assert.equal(users[0].role, 'ADMIN');
  assert.equal(G.authLogin_({ username: 'admin', pin: '123456' }, G.publicCtx_(), svc).ok !== false, true);
  assert.equal(G.ensureAdmin_(svc, 'admin2', '654321'), 'exists');
  assert.equal(svc.store('core').read('USERS').length, 1);
});
test('ensureAdmin_ rejects a short PIN', () => {
  const { svc } = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  assert.throws(() => G.ensureAdmin_(svc, 'admin', '12345'), (e) => e.apiCode === 'INVALID_INPUT');
  assert.equal(svc.store('core').read('USERS').length, 0);
});

test('dmisSeedRows_', () => {
  const { ev } = loadGas();
  const s = JSON.parse(JSON.stringify(G.dmisSeedRows_()));
  assert.deepEqual(s.FUNDS.map(f => f.code), ['DCKD', 'DDSA', 'DTTM', 'DMOR', 'DMTB', 'DTDT', 'DKTP', 'DNAP']);
  assert.equal(s.FUNDS.find(f => f.code === 'DMTB').deadline_days, '360');
  assert.equal(s.FUNDS.find(f => f.code === 'DKTP').deadline_days, '');
  assert.deepEqual(s.FUNDS[0], { code: 'DCKD', name_th: 'ไตวายเรื้อรัง', description: 'บริการผู้ป่วยไตวายเรื้อรัง', icon: 'droplet', deadline_days: '', assignee: '', sort: '10', active: 'Y' });
  const unfix = JSON.parse(JSON.stringify(ev('DMIS_UNFIXABLE_DEFAULT')));
  assert.deepEqual(s.DENY_CODES.map(c => [c.code, c.fixable]), unfix.map(c => [c, 'N']));
  const schema = JSON.parse(JSON.stringify(ev('SCHEMA.dmis')));
  assert.deepEqual(Object.keys(schema), ['REPS', 'CASES', 'CASE_LOG', 'DENY_CODES', 'FUNDS', 'AGG', 'IMPORTS']);
  s.FUNDS.forEach(f => assert.deepEqual(Object.keys(f), schema.FUNDS));
  s.DENY_CODES.forEach(c => assert.deepEqual(Object.keys(c), schema.DENY_CODES));
});

test('setup() provisions all six AR registers with 9 sheets each, seeds once, and is idempotent', async () => {
  const { makeSheetsStub } = await import('../helpers/sheets-stub.js');
  const stub = makeSheetsStub();
  const store = { ADMIN_USERNAME: 'admin', PIN_PEPPER: 'pep' };
  const sa = makeScriptAppStub();
  const { ctx: GG, ev } = loadGas({
    SpreadsheetApp: stub.SpreadsheetApp,
    ScriptApp: sa.ScriptApp,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in store ? store[k] : null),
      setProperty: (k, v) => { store[k] = String(v); },
      deleteProperty: (k) => { delete store[k]; },
    }) },
    Logger: { log: () => {} },
    Utilities: { getUuid: () => 'u' },
    LockService: makeLockStub().LockService,
  });
  store.ADMIN_PIN = '123456';
  GG.makeServices_ = () => makeFakeSvc({ props: { PIN_PEPPER: 'pep' } }).svc;
  GG.setup();
  const arId = store.AR_IPD_SPREADSHEET_ID;
  assert.ok(arId);
  const book = stub.books.get(arId);
  assert.equal(book.title, 'IRC-AR-IPD');
  const schema = JSON.parse(JSON.stringify(ev('SCHEMA.ar')));
  assert.deepEqual(book.api.getSheets().map((s) => s.getName()), Object.keys(schema));
  assert.equal(book.api.getSheets().length, 9);
  const st = GG.makeSheetStore_(arId);
  assert.equal(st.read('SETTINGS').length, 2);
  assert.equal(st.read('TEMPLATES').length, 4);
  const opdId = store.AR_OPD_UC_SPREADSHEET_ID;
  assert.ok(opdId && opdId !== arId);
  const opd = stub.books.get(opdId);
  assert.equal(opd.title, 'IRC-AR-OPD-UC');
  assert.equal(opd.api.getSheets().length, 9);
  const ost = GG.makeSheetStore_(opdId);
  assert.deepEqual([...ost.read('SETTINGS').map((s) => s.key)], ['cr_right']);
  assert.equal(ost.read('TEMPLATES').length, 0);
  const firstIds = {};
  for (const [prop, title] of [['AR_OPD_OFC_SPREADSHEET_ID', 'IRC-AR-OPD-OFC'], ['AR_OPD_LGO_SPREADSHEET_ID', 'IRC-AR-OPD-LGO'],
    ['AR_OPD_SSS_SPREADSHEET_ID', 'IRC-AR-OPD-SSS'], ['AR_OPD_OTH_SPREADSHEET_ID', 'IRC-AR-OPD-OTH']]) {
    const id = store[prop];
    assert.ok(id, prop);
    firstIds[prop] = id;
    assert.equal(stub.books.get(id).title, title);
    assert.equal(stub.books.get(id).api.getSheets().length, 9);
    const s = GG.makeSheetStore_(id);
    assert.deepEqual([...s.read('SETTINGS').map((x) => x.key)], ['cr_right']);
    assert.equal(s.read('TEMPLATES').length, 0);
  }
  const books = stub.books.size;
  GG.setup();
  assert.equal(stub.books.size, books);
  assert.equal(store.AR_IPD_SPREADSHEET_ID, arId);
  assert.equal(store.AR_OPD_UC_SPREADSHEET_ID, opdId);
  for (const p of ['AR_OPD_OFC_SPREADSHEET_ID', 'AR_OPD_LGO_SPREADSHEET_ID', 'AR_OPD_SSS_SPREADSHEET_ID', 'AR_OPD_OTH_SPREADSHEET_ID']) assert.equal(store[p], firstIds[p], p);
  assert.equal(ost.read('SETTINGS').length, 1);
  assert.equal(st.read('SETTINGS').length, 2);
  assert.equal(st.read('TEMPLATES').length, 4);
});

test('setup: IRC-PP provisioned, 30 prices for 2569, nightly triggers at 2 and 3 installed once across two runs', async () => {
  const { makeSheetsStub } = await import('../helpers/sheets-stub.js');
  const stub = makeSheetsStub();
  const sa = makeScriptAppStub();
  const store = { ADMIN_USERNAME: 'admin', PIN_PEPPER: 'pep', ADMIN_PIN: '123456' };
  const { ctx: GG, ev } = loadGas({
    SpreadsheetApp: stub.SpreadsheetApp,
    ScriptApp: sa.ScriptApp,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in store ? store[k] : null),
      setProperty: (k, v) => { store[k] = String(v); },
      deleteProperty: (k) => { delete store[k]; },
    }) },
    Logger: { log: () => {} },
    Utilities: { getUuid: () => 'u' },
    LockService: makeLockStub().LockService,
  });
  GG.makeServices_ = () => makeFakeSvc({ props: { PIN_PEPPER: 'pep' } }).svc;
  GG.setup();
  const id = store.PP_SPREADSHEET_ID;
  assert.ok(id);
  const book = stub.books.get(id);
  assert.equal(book.title, 'IRC-PP');
  const schema = JSON.parse(JSON.stringify(ev('SCHEMA.pp')));
  assert.deepEqual(book.api.getSheets().map((s) => s.getName()), Object.keys(schema));
  const st = GG.makeSheetStore_(id);
  const prices = st.read('PRICES');
  assert.equal(prices.length, 30);
  assert.ok(prices.every((p) => p.fy === '2569' && p.updated_by === 'setup'));
  assert.equal(st.read('SETTINGS').length, 0);
  const dataId = store.PP_DATA_SPREADSHEET_ID;
  assert.ok(dataId && dataId !== id);
  assert.equal(stub.books.get(dataId).title, 'IRC-PP-DATA');
  assert.deepEqual(stub.books.get(dataId).api.getSheets().map((s) => s.getName()), ['STAGE']);
  const mine = () => sa.triggers.filter((t) => t.handler === 'ppNightlySync');
  assert.deepEqual(mine().map((t) => [t.kind, t.days, t.hour]), [['time', 1, 2], ['time', 1, 3]]);
  GG.setup();
  assert.equal(store.PP_SPREADSHEET_ID, id);
  assert.equal(store.PP_DATA_SPREADSHEET_ID, dataId);
  assert.equal(st.read('PRICES').length, 30);
  assert.deepEqual(mine().map((t) => t.hour), [2, 3]);
  // a trigger deleted by hand is restored without duplicating the other
  sa.triggers.splice(sa.triggers.findIndex((t) => t.hour === 3), 1);
  GG.setup();
  assert.deepEqual(mine().map((t) => t.hour).sort(), [2, 3]);
  // other projects' triggers are left alone
  sa.triggers.push({ handler: 'other', hour: 5 });
  GG.setup();
  assert.equal(sa.triggers.length, 4); // ppNightlySync x2, ctNightlySync, other
});

test('setup: IRC-CT provisioned with SCHEMA.ct sheets, empty RIGHTS/COSTS, one ctNightlySync trigger at 4, idempotent', async () => {
  const { makeSheetsStub } = await import('../helpers/sheets-stub.js');
  const stub = makeSheetsStub();
  const sa = makeScriptAppStub();
  const store = { ADMIN_USERNAME: 'admin', PIN_PEPPER: 'pep', ADMIN_PIN: '123456' };
  const { ctx: GG, ev } = loadGas({
    SpreadsheetApp: stub.SpreadsheetApp,
    ScriptApp: sa.ScriptApp,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in store ? store[k] : null),
      setProperty: (k, v) => { store[k] = String(v); },
      deleteProperty: (k) => { delete store[k]; },
    }) },
    Logger: { log: () => {} },
    Utilities: { getUuid: () => 'u' },
    LockService: makeLockStub().LockService,
  });
  GG.makeServices_ = () => makeFakeSvc({ props: { PIN_PEPPER: 'pep' } }).svc;
  GG.setup();
  const id = store.CT_SPREADSHEET_ID;
  assert.ok(id);
  const book = stub.books.get(id);
  assert.equal(book.title, 'IRC-CT');
  const schema = JSON.parse(JSON.stringify(ev('SCHEMA.ct')));
  assert.deepEqual(book.api.getSheets().map((s) => s.getName()), Object.keys(schema));
  const st = GG.makeSheetStore_(id);
  assert.equal(st.read('RIGHTS').length, 0);
  assert.equal(st.read('COSTS').length, 0);
  const mine = () => sa.triggers.filter((t) => t.handler === 'ctNightlySync');
  assert.deepEqual(mine().map((t) => [t.kind, t.days, t.hour]), [['time', 1, 4]]);
  GG.setup();
  assert.equal(store.CT_SPREADSHEET_ID, id);
  assert.deepEqual(mine().map((t) => [t.kind, t.days, t.hour]), [['time', 1, 4]]);
  assert.deepEqual(sa.triggers.filter((t) => t.handler === 'ppNightlySync').map((t) => t.hour), [2, 3]);
});

test('setup migrates PRICES of every FY once and logs counts; later runs change nothing and keep an official row re-added since', async () => {
  const { makeSheetsStub } = await import('../helpers/sheets-stub.js');
  const stub = makeSheetsStub();
  const logs = [];
  const sa = makeScriptAppStub();
  const store = { ADMIN_USERNAME: 'admin', PIN_PEPPER: 'pep', ADMIN_PIN: '123456' };
  const { ctx: GG, ev } = loadGas({
    SpreadsheetApp: stub.SpreadsheetApp,
    ScriptApp: sa.ScriptApp,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in store ? store[k] : null),
      setProperty: (k, v) => { store[k] = String(v); },
      deleteProperty: (k) => { delete store[k]; },
    }) },
    Logger: { log: (m) => logs.push(String(m)) },
    Utilities: { getUuid: () => 'u' },
    LockService: makeLockStub().LockService,
  });
  GG.makeServices_ = () => makeFakeSvc({ props: { PIN_PEPPER: 'pep' } }).svc;
  GG.setup();
  const st = GG.makeSheetStore_(store.PP_SPREADSHEET_ID);
  const oldText = JSON.parse(JSON.stringify(ev('PP_PPFS_2569_OLD_TEXT_')));
  const oldRows = (fy) => JSON.parse(JSON.stringify(ev('PP_PPFS_2569_'))).map((r) => ({
    code: r.code, category: r.category, name: r.name, rate: String(r.rate), unit: r.unit, source: r.source, evidence: r.evidence,
    fy, updated_by: 'setup', ...(oldText[r.code] || {}),
  }));
  // An installation set up before this version: the old seed rows, and no record that the removal ran.
  st.writeAll('PRICES', [...oldRows(2569), ...oldRows(2570)]);
  delete store.PP_PRICES_MIGRATED_2569;
  logs.length = 0;
  GG.setup();
  const rows = st.read('PRICES');
  assert.equal(rows.length, 60);
  assert.deepEqual([...new Set(rows.map((r) => r.fy))].sort(), ['2569', '2570']);
  assert.equal(rows.filter((r) => r.code === 'PPFS-027').every((r) => r.unit === 'ไม่เกิน 3 ครั้งต่อการคลอด'), true);
  assert.equal(rows.some((r) => r.code === 'PPFS-069'), false);
  const before = JSON.stringify(rows);
  assert.ok(logs.some((l) => l.includes('PP PRICES: removed 102, fixed 14')), logs.join('|'));
  logs.length = 0;
  GG.setup();
  assert.equal(JSON.stringify(st.read('PRICES')), before);
  assert.ok(!logs.some((l) => l.includes('PP PRICES')));

  // An admin switches BRCA back on through pp.prices.addOfficial (spec 8.3/10); the next setup() keeps the row.
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  const coreStore = f.svc.store;
  f.svc.store = (db) => (db === 'pp' ? st : coreStore.call(f.svc, db));
  const added = call(f, GG, loginAs(f, GG, 'ADMIN'), 'pp.prices.addOfficial', { fy: 2569, codes: ['PPFS-064'] });
  assert.equal(added.ok, true, JSON.stringify(added.error));
  const brca = () => st.read('PRICES').filter((r) => r.code === 'PPFS-064').map((r) => [r.fy, r.updated_by]);
  assert.deepEqual(plain(brca()), [['2569', 'admin1']]);
  logs.length = 0;
  GG.setup();
  assert.deepEqual(plain(brca()), [['2569', 'admin1']]);
  assert.ok(!logs.some((l) => l.includes('PP PRICES')), logs.join('|'));
});

test('setup seeds KTB_MAP only when it makes the sheet: a map the admin emptied stays empty', async () => {
  const { makeSheetsStub } = await import('../helpers/sheets-stub.js');
  const stub = makeSheetsStub();
  const store = { ADMIN_USERNAME: 'admin', PIN_PEPPER: 'pep', ADMIN_PIN: '123456' };
  const { ctx: GG, ev } = loadGas({
    SpreadsheetApp: stub.SpreadsheetApp,
    ScriptApp: makeScriptAppStub().ScriptApp,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in store ? store[k] : null),
      setProperty: (k, v) => { store[k] = String(v); },
      deleteProperty: (k) => { delete store[k]; },
    }) },
    Logger: { log: () => {} },
    Utilities: { getUuid: () => 'u' },
    LockService: makeLockStub().LockService,
  });
  GG.makeServices_ = () => makeFakeSvc({ props: { PIN_PEPPER: 'pep' } }).svc;
  GG.setup();
  const st = GG.makeSheetStore_(store.PP_SPREADSHEET_ID);
  const seed = plain(ev('PP_KTB_MAP_SEED_')).map((r) => r.ppfs_code);
  assert.deepEqual(plain(st.read('KTB_MAP')).map((r) => [r.ppfs_code, r.active, r.updated_by]), seed.map((c) => [c, 'Y', 'setup']));
  // The admin saves an empty map on the settings page.
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  const coreStore = f.svc.store;
  f.svc.store = (db) => (db === 'pp' ? st : coreStore.call(f.svc, db));
  assert.equal(call(f, GG, loginAs(f, GG, 'ADMIN'), 'pp.ktbMap.save', { rows: [] }).ok, true);
  assert.deepEqual(plain(st.read('KTB_MAP')), []);
  GG.setup();
  assert.deepEqual(plain(st.read('KTB_MAP')), []);
});

// A setup() world with its own lock stub: { GG, ev, store, lock }.
async function ppSetupWorld() {
  const { makeSheetsStub } = await import('../helpers/sheets-stub.js');
  const stub = makeSheetsStub();
  const lock = makeLockStub();
  const store = { ADMIN_USERNAME: 'admin', PIN_PEPPER: 'pep', ADMIN_PIN: '123456' };
  const { ctx: GG, ev } = loadGas({
    SpreadsheetApp: stub.SpreadsheetApp,
    ScriptApp: makeScriptAppStub().ScriptApp,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in store ? store[k] : null),
      setProperty: (k, v) => { store[k] = String(v); },
      deleteProperty: (k) => { delete store[k]; },
    }) },
    Logger: { log: () => {} },
    Utilities: { getUuid: () => 'u' },
    LockService: lock.LockService,
  });
  GG.makeServices_ = () => makeFakeSvc({ props: { PIN_PEPPER: 'pep' } }).svc;
  return { GG, ev, store, lock };
}

test('setup seeds KTB_MAP on the rerun after a run that made the sheet and stopped before the seed', async () => {
  const { GG, ev, store } = await ppSetupWorld();
  const real = GG.ppKtbSeedRows_;
  GG.ppKtbSeedRows_ = () => { throw new Error('quota'); };
  assert.throws(() => GG.setup(), /quota/);
  GG.ppKtbSeedRows_ = real;
  const st = GG.makeSheetStore_(store.PP_SPREADSHEET_ID);
  assert.deepEqual(plain(st.read('KTB_MAP')), []);
  assert.equal(store.PP_KTB_MAP_SEED_PENDING, '1');
  GG.setup();
  const seed = plain(ev('PP_KTB_MAP_SEED_')).map((r) => r.ppfs_code);
  assert.deepEqual(plain(st.read('KTB_MAP')).map((r) => r.ppfs_code), seed);
  assert.equal('PP_KTB_MAP_SEED_PENDING' in store, false);
});

test('setup writes PRICES and KTB_MAP under the script lock and releases it', async () => {
  const { GG, store, lock } = await ppSetupWorld();
  const seen = [];
  const realSeed = GG.seedIfEmpty_;
  GG.seedIfEmpty_ = (ss, name, rows, log, schema) => { if (name === 'PRICES' || name === 'KTB_MAP') seen.push([name, lock.state.held]); return realSeed(ss, name, rows, log, schema); };
  const realMigrate = GG.ppMigratePrices_;
  GG.ppMigratePrices_ = (props, id, log) => { seen.push(['migrate', lock.state.held]); return realMigrate(props, id, log); };
  GG.setup();
  assert.deepEqual(seen, [['KTB_MAP', true], ['PRICES', true], ['migrate', true]]);
  assert.equal(lock.state.held, false);
  assert.ok(store.PP_SPREADSHEET_ID);
});

test('setup: IRC-BILL provisioned with SCHEMA.bill sheets, all empty, once', async () => {
  const { makeSheetsStub } = await import('../helpers/sheets-stub.js');
  const stub = makeSheetsStub();
  const store = { ADMIN_USERNAME: 'admin', PIN_PEPPER: 'pep', ADMIN_PIN: '123456' };
  const { ctx: GG, ev } = loadGas({
    SpreadsheetApp: stub.SpreadsheetApp,
    ScriptApp: makeScriptAppStub().ScriptApp,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in store ? store[k] : null),
      setProperty: (k, v) => { store[k] = String(v); },
      deleteProperty: (k) => { delete store[k]; },
    }) },
    Logger: { log: () => {} },
    Utilities: { getUuid: () => 'u' },
    LockService: makeLockStub().LockService,
  });
  GG.makeServices_ = () => makeFakeSvc({ props: { PIN_PEPPER: 'pep' } }).svc;
  GG.setup();
  const id = store.BILL_SPREADSHEET_ID;
  const book = stub.books.get(id);
  assert.equal(book.title, 'IRC-BILL');
  const names = Object.keys(JSON.parse(JSON.stringify(ev('SCHEMA.bill'))));
  assert.deepEqual(book.api.getSheets().map((s) => s.getName()), names);
  const st = GG.makeSheetStore_(id);
  names.forEach((n) => assert.equal(st.read(n).length, 0, n));
  // text goes in and comes out as typed: a 25691230 date, a leading 0 and a code that looks like a formula
  st.append('SMT', [{ import_id: 'a', fy: 2570, code: 'OP', postingDate: '25691230', batchNo: '00123', refDocNo: '=1+1', total: 1234.56 }]);
  const row = st.read('SMT')[0];
  assert.deepEqual([row.postingDate, row.batchNo, row.refDocNo, row.total], ['25691230', '00123', '=1+1', '1234.56']);
  GG.setup();
  assert.equal(store.BILL_SPREADSHEET_ID, id);
});
