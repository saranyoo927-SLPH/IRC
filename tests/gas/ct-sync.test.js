import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { ctFake, seedCt, ctOrder } from '../helpers/ct.js';
import { seedAr } from '../helpers/ar.js';
import { loginAs, call } from '../helpers/dmis.js';
const { ctx: G, ev } = loadGas();

const PROPS = { AR_IPD_SPREADSHEET_ID: 'i', AR_OPD_UC_SPREADSHEET_ID: 'u', AR_OPD_OFC_SPREADSHEET_ID: 'o' };
const setup = (props = PROPS, role = 'CLAIM_STAFF') => {
  const f = ctFake({ props });
  return { f, token: loginAs(f, G, role) };
};
const eps = (f) => Object.fromEntries(f.sheets.ct.EPISODES.map((r) => [r.ep_key, r]));
const sync = (f, token) => call(f, G, token, 'ct.sync', {});
const ipCase = (an, kind, o = {}) => ({ case_key: kind === 'MAIN' ? an : an + ':' + kind, an, hn: '99001', kind, ...o });
const opCase = (key, o = {}) => ({ case_key: key, an: '', hn: '0099001', admit_date: '2026-01-05', kind: 'MAIN', ...o });

test('VN decodes to the visit base with HN leading zeros stripped; impossible dates -> null', () => {
  assert.equal(G.ctVnVisitBase_('0099001', '690105103000'), '99001|2026-01-05|1030');
  assert.equal(G.ctVnVisitBase_('99001', '691305103000'), null);
  assert.equal(G.ctVnVisitBase_('99001', '690105253000'), null);
  assert.equal(G.ctVnVisitBase_('99001', '6901051030'), null);
});

test('IP: comp sums MAIN + AN:CR + AN:PRB; has_rep from MAIN only; total follows ArReport', () => {
  const { f, token } = setup();
  seedCt(f, { orders: ['990000001', '990000002', '990000003', '990000004', '990000009'].map((ep) => ctOrder({ ep_key: ep })) });
  seedAr(f, {
    cases: [
      ipCase('990000001', 'MAIN', { gross_amount: '20000', refs: 'R1', comp: '7000', setup_amount: '5000' }),
      ipCase('990000001', 'CR', { comp: '2000', setup_amount: '3000' }),
      ipCase('990000001', 'PRB', { comp: '500', setup_amount: '1000' }),
      ipCase('990000002', 'MAIN', { refs: '', setup_amount: '8000' }),
      ipCase('990000002', 'CR', { refs: 'R2', comp: '2000', setup_amount: '3000' }),
      ipCase('990000003', 'MAIN', { gross_amount: '', setup_amount: '15000' }),
      ipCase('990000003', 'CR', { setup_amount: '3000' }),
      ipCase('990000003', 'PRB', { setup_amount: '1000' }),
      ipCase('990000004', 'CR', { setup_amount: '3000' }),
      ipCase('990000004', 'PRB', { setup_amount: '1000' }),
    ],
  }, 'IPD');
  const r = sync(f, token);
  assert.equal(r.ok, true);
  assert.equal(r.data.episodes, 5);
  assert.deepEqual(r.data.match, { an: 4, vn: 0, hn_date: 0, ambiguous: 0, none: 1 });
  const e = eps(f);
  assert.deepEqual([e['990000001'].comp, e['990000001'].total, e['990000001'].has_rep, e['990000001'].match, e['990000001'].ar_found, e['990000001'].ar_reg], ['9500', '20000', 'Y', 'an', 'Y', 'IPD']);
  assert.equal(e['990000002'].has_rep, '');
  assert.equal(e['990000002'].comp, '2000');
  assert.equal(e['990000003'].total, '19000');
  assert.equal(e['990000004'].total, '4000');
  assert.equal(e['990000004'].has_rep, '');
  assert.deepEqual([e['990000009'].match, e['990000009'].ar_found, e['990000009'].comp, e['990000009'].total], ['none', '', '', '']);
});

test('OP: visit key first, then an = VN, then hn + date; two visits on that date -> ambiguous', () => {
  const { f, token } = setup();
  seedCt(f, {
    orders: [
      ctOrder({ type: 'OP', ep_key: '690105103000', hn: '99001', ct_date: '2026-01-05' }),
      ctOrder({ type: 'OP', ep_key: '690106090000', hn: '99002', ct_date: '2026-01-06' }),
      ctOrder({ type: 'OP', ep_key: '690107090000', hn: '99003', ct_date: '2026-01-07' }),
      ctOrder({ type: 'OP', ep_key: '690108120000', hn: '99004', ct_date: '2026-01-08' }),
    ],
  });
  seedAr(f, {
    cases: [
      opCase('0099001|2026-01-05|1030', { setup_amount: '3000', comp: '2500', refs: 'R1' }),
      opCase('99002|2026-01-06|0800', { an: '690106090000', hn: '99002', admit_date: '2026-01-06', setup_amount: '3100' }),
      opCase('99003|2026-01-07|1500', { hn: '99003', admit_date: '2026-01-07', setup_amount: '3200' }),
      opCase('99004|2026-01-08|0900', { hn: '99004', admit_date: '2026-01-08' }),
      opCase('99004|2026-01-08|1400', { hn: '99004', admit_date: '2026-01-08' }),
    ],
  }, 'OPD_UC');
  const r = sync(f, token);
  assert.deepEqual(r.data.match, { an: 1, vn: 1, hn_date: 1, ambiguous: 1, none: 0 });
  const e = eps(f);
  assert.deepEqual([e['690105103000'].match, e['690105103000'].ar_reg, e['690105103000'].comp, e['690105103000'].total, e['690105103000'].has_rep], ['vn', 'OPD_UC', '2500', '3000', 'Y']);
  assert.deepEqual([e['690106090000'].match, e['690106090000'].total], ['an', '3100']);
  assert.deepEqual([e['690107090000'].match, e['690107090000'].total], ['hn_date', '3200']);
  assert.deepEqual([e['690108120000'].match, e['690108120000'].ar_found, e['690108120000'].comp, e['690108120000'].total, e['690108120000'].ar_reg], ['ambiguous', '', '', '', '']);
});

test('OP register choice: a right owned in MAPPING searches only that register; an unmapped right searches every installed one', () => {
  const { f, token } = setup();
  seedCt(f, {
    orders: [
      ctOrder({ type: 'OP', ep_key: '690105103000', hn: '99001', ct_date: '2026-01-05', right_name: 'สิทธิ  ข ' }),
      ctOrder({ type: 'OP', ep_key: '690106090000', hn: '99002', ct_date: '2026-01-06', right_name: 'สิทธิ ไม่มีใน mapping' }),
    ],
  });
  seedAr(f, { mapping: [{ right_name: 'สิทธิ ข', group: 'G', ar_account: 'A' }] }, 'OPD_OFC');
  // the same visit exists in both registers; the owner decides
  seedAr(f, { cases: [opCase('99001|2026-01-05|1030', { setup_amount: '1' })] }, 'OPD_UC');
  seedAr(f, { cases: [opCase('99001|2026-01-05|1030', { setup_amount: '2' })] }, 'OPD_OFC');
  // the unmapped right: found in OPD_UC only
  seedAr(f, { cases: [opCase('99002|2026-01-06|0800', { hn: '99002', admit_date: '2026-01-06', setup_amount: '7' })] }, 'OPD_UC');
  sync(f, token);
  const e = eps(f);
  assert.deepEqual([e['690105103000'].ar_reg, e['690105103000'].total, e['690105103000'].match], ['OPD_OFC', '2', 'vn']);
  assert.deepEqual([e['690106090000'].ar_reg, e['690106090000'].total], ['OPD_UC', '7']);
});

test('the same visit in two searched registers -> ambiguous', () => {
  const { f, token } = setup();
  seedCt(f, { orders: [ctOrder({ type: 'OP', ep_key: '690105103000', hn: '99001', ct_date: '2026-01-05', right_name: 'ไม่รู้จัก' })] });
  seedAr(f, { cases: [opCase('99001|2026-01-05|1030')] }, 'OPD_UC');
  seedAr(f, { cases: [opCase('99001|2026-01-05|1030')] }, 'OPD_OFC');
  sync(f, token);
  assert.equal(eps(f)['690105103000'].match, 'ambiguous');
});

test('IPD not installed and no OPD registers -> sync completes, every episode match none', () => {
  const { f, token } = setup({});
  seedCt(f, { orders: [ctOrder({ ep_key: '990000001' }), ctOrder({ type: 'OP', ep_key: '690105103000' })] });
  const r = sync(f, token);
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.match, { an: 0, vn: 0, hn_date: 0, ambiguous: 0, none: 2 });
  assert.deepEqual(f.sheets.ct.EPISODES.map((x) => x.match), ['none', 'none']);
  assert.deepEqual(f.sheets.ct.SYNC.map((x) => x.key), ['last_sync_at']);
});

test('writes EPISODES whole, SYNC last_sync_at + AR_<REG>_VER of registers read, bumps CT_VER', () => {
  const { f, token } = setup({ ...PROPS, AR_IPD_VER: '4', AR_OPD_UC_VER: '9' });
  seedCt(f, {
    orders: [ctOrder({ ep_key: '990000001' }), ctOrder({ type: 'OP', ep_key: '690105103000', right_name: 'ไม่รู้จัก' })],
    episodes: [{ ep_key: 'old', type: 'IP', match: 'an' }],
  });
  seedAr(f, { cases: [ipCase('990000001', 'MAIN', { setup_amount: '100' })] }, 'IPD');
  sync(f, token);
  assert.deepEqual(f.sheets.ct.EPISODES.map((x) => x.ep_key), ['990000001', '690105103000']);
  assert.ok(f.sheets.ct.EPISODES.every((x) => x.synced_at));
  const s = Object.fromEntries(f.sheets.ct.SYNC.map((x) => [x.key, x.value]));
  assert.ok(s.last_sync_at);
  assert.equal(s.AR_IPD_VER, '4');
  assert.equal(s.AR_OPD_UC_VER, '9');
  assert.equal(s.AR_OPD_OFC_VER, '0');
  assert.equal(ev('ctVersion_')(f.svc), '1');
  // a second run rewrites, never appends
  sync(f, token);
  assert.equal(f.sheets.ct.EPISODES.length, 2);
  assert.equal(f.sheets.ct.SYNC.filter((x) => x.key === 'last_sync_at').length, 1);
});

test('AUDIT only for the button, with counts only', () => {
  const { f, token } = setup();
  seedCt(f, { orders: [ctOrder({ ep_key: '990000001' })] });
  const before = f.sheets.core.AUDIT.length;
  sync(f, token);
  const a = f.sheets.core.AUDIT.slice(before).filter((x) => x.action === 'ct.sync');
  assert.equal(a.length, 1);
  const d = JSON.parse(a[0].detail);
  assert.equal(d.episodes, 1);
  assert.ok(!a[0].detail.includes('990000001'));
  const n = f.sheets.core.AUDIT.length;
  ev('ctSync_')(f.svc, { username: 'system', role: 'ADMIN' }, 'nightly');
  assert.equal(f.sheets.core.AUDIT.length, n);
});

test('never holds the script lock while reading AR registers', () => {
  const { f, token } = setup();
  seedCt(f, { orders: [ctOrder({ ep_key: '990000001' }), ctOrder({ type: 'OP', ep_key: '690105103000' })] });
  const seen = [];
  const orig = f.svc.store;
  f.svc.store = (db) => {
    const s = orig(db);
    if (!String(db).startsWith('ar:')) return s;
    return { ...s, read: (name) => { seen.push(f.lockHeld); return s.read(name); } };
  };
  const r = sync(f, token);
  assert.equal(r.ok, true);
  assert.ok(seen.length >= 3, 'AR reads were recorded: ' + seen.length);
  assert.ok(seen.every((v) => v === false));
});

test('EPISODES + SYNC writes and the CT_VER bump happen under the script lock', () => {
  const { f, token } = setup();
  seedCt(f, { orders: [ctOrder({ ep_key: '990000001' })] });
  const seen = [];
  const orig = f.svc.store;
  f.svc.store = (db) => {
    const s = orig(db);
    if (db !== 'ct') return s;
    return { ...s, writeAll: (name, rows) => { seen.push(['write ' + name, f.lockHeld]); return s.writeAll(name, rows); } };
  };
  const props = f.svc.props, origSet = props.set;
  props.set = (k, v) => { if (k === 'CT_VER') seen.push(['bump', f.lockHeld]); return origSet.call(props, k, v); };
  assert.equal(sync(f, token).ok, true);
  assert.deepEqual(seen.map((x) => x[0]), ['write EPISODES', 'write SYNC', 'bump']);
  assert.ok(seen.every((x) => x[1] === true), JSON.stringify(seen));
});

test('a second sync while one runs -> CONFLICT; the busy flag is cleared after a failing sync', () => {
  const { f, token } = setup();
  seedCt(f, { orders: [ctOrder({ ep_key: '990000001' })] });
  f.svc.cache.put('ct:sync:busy', '1', 360);
  const r = sync(f, token);
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'CONFLICT');
  f.svc.cache.remove('ct:sync:busy');
  const orig = f.svc.store;
  let boom = true;
  f.svc.store = (db) => {
    const s = orig(db);
    if (db !== 'ar:IPD' || !boom) return s;
    return { ...s, read: () => { boom = false; throw new Error('read failed'); } };
  };
  const bad = sync(f, token);
  assert.equal(bad.ok, false);
  assert.equal(f.svc.cache.get('ct:sync:busy'), null);
  assert.equal(sync(f, token).ok, true);
});

test('VIEWER is FORBIDDEN', () => {
  const { f, token } = setup(PROPS, 'VIEWER');
  assert.equal(sync(f, token).error.code, 'FORBIDDEN');
});

test('ctNightlySync is a global function', () => { assert.equal(typeof G.ctNightlySync, 'function'); });
