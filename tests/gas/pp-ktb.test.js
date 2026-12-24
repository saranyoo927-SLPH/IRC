import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { assertNoPpPii } from '../helpers/pp.js';
import { cid13, ktbRow, dmisRep, ktbItemText } from '../helpers/pp-data.js';

const { ctx: G, ev } = loadGas();
const FPG = ktbItemText('PPFS-062');
const TCHDL = ktbItemText('PPFS-063');
const DAY = 86400000;
const at = (iso) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

function setup({ installed = true, reps = [dmisRep()], items = [ktbRow()], map = true, deny = [] } = {}) {
  const f = makeFakeSvc({ props: installed ? { DMIS_SPREADSHEET_ID: 'dmis-id', PIN_PEPPER: 'pep' } : { PIN_PEPPER: 'pep' }, gas: G });
  f.sheets.dmis.REPS.push(...reps);
  if (items) f.sheets.dmis.ITEMS_DKTP = items;
  f.sheets.dmis.DENY_CODES.push(...deny);
  if (map) f.sheets.pp.KTB_MAP.push(...plain(G.ppKtbSeedRows_()));
  return f;
}
const read = (f, nowMs = at('2026-12-15')) => plain(G.ppKtbRead_(f.svc, nowMs));

test('seed has the two exact REP texts → PPFS-062 / PPFS-063', () => {
  const rows = plain(G.ppKtbSeedRows_());
  assert.equal(rows.length, 2);
  assert.equal(rows[0].item, 'ค่าบริการเจาะเลือดจากหลอดเลือดดำ ภายหลังอดอาหาร 8 ชั่วโมง ส่งตรวจวัดระดับน้ำตาล (FPG)');
  assert.equal(rows[0].ppfs_code, 'PPFS-062');
  assert.equal(rows[1].item, 'ค่าบริการเจาะเลือดจากหลอดเลือดดำ ภายหลังอดอาหาร 8 ชั่วโมง ส่งตรวจ Total Cholesterol และ HDL ความดันโลหิตสูง ปัจจัยเสี่ยงต่อการเกิดโรคโรคหัวใจและหลอดเลือด ความเครียดและซึมเศร้า ความเสี่ยงต่อการใช้บุหรี่ แอลกอฮอล์และสารเสพติด และการให้คำปรึกษาแนะนำ');
  assert.equal(rows[1].ppfs_code, 'PPFS-063');
  rows.forEach((r) => { assert.equal(r.active, 'Y'); assert.equal(r.updated_by, 'setup'); });
  const m = G.ppKtbMapOf_(rows);
  assert.equal(m.get(rows[0].item), 'PPFS-062');
});

test('group result: paid in a later REP after a denial → paid with that REP amount; latest KT099 → sso; other code → denied', () => {
  const dates = { R1: '2026-11-01', R2: '2026-12-01' };
  const denied1 = ktbRow({ rep_no: 'R1', status: 'ไม่ชดเชย', pay: '0', deny_code: 'KT001' });
  const paid2a = ktbRow({ rep_no: 'R2', pay: '30', add: '5' });
  const paid2b = ktbRow({ rep_no: 'R2', pay: '10', add: '0' });
  assert.deepEqual(plain(G.ppKtbGroupResult_([paid2a, denied1, paid2b], dates)), { result: 'paid', amount: 45, rep: 'R2', denyCode: '' });
  const sso = ktbRow({ rep_no: 'R2', status: 'ไม่ชดเชย', pay: '0', deny_code: 'KT099' });
  assert.deepEqual(plain(G.ppKtbGroupResult_([denied1, sso], dates)), { result: 'sso', amount: 0, rep: 'R2', denyCode: 'KT099' });
  const other = ktbRow({ rep_no: 'R2', status: 'ไม่ชดเชย', pay: '0', deny_code: 'KT005' });
  assert.deepEqual(plain(G.ppKtbGroupResult_([denied1, other], dates)), { result: 'denied', amount: 0, rep: 'R2', denyCode: 'KT005' });
  // an add above zero is a payment even when the status says not compensated
  const addOnly = ktbRow({ rep_no: 'R1', status: 'ไม่ชดเชย', pay: '0', add: '12', deny_code: 'KT001' });
  assert.deepEqual(plain(G.ppKtbGroupResult_([addOnly], dates)), { result: 'paid', amount: 12, rep: 'R1', denyCode: '' });
});

test('item text with doubled spaces matches the map', () => {
  const f = setup({ items: [ktbRow({ item: '  ' + FPG.replace(' ภายหลัง', '   ภายหลัง') + ' ' })] });
  const r = read(f);
  assert.equal(r.groups.length, 1);
  assert.equal(r.groups[0].code, 'PPFS-062');
  assert.deepEqual(r.unmapped, []);
});

test('only active DKTP REPs count; importing REP is ignored', () => {
  const f = setup({
    reps: [dmisRep(), dmisRep({ rep_no: 'DKTP2', state: 'importing', rep_date: '2026-12-10' }), dmisRep({ rep_no: 'OTHER1', fund: 'UCS', rep_date: '2026-12-12' })],
    items: [ktbRow(), ktbRow({ rep_no: 'DKTP2', pid: cid13('1', 990302) }), ktbRow({ rep_no: 'OTHER1', pid: cid13('1', 990303) })]
  });
  const r = read(f);
  assert.equal(r.groups.length, 1);
  assert.equal(r.latestRepDate, '2026-11-20');
});

test('DMIS not installed → skipped not-installed, no groups', () => {
  const f = setup({ installed: false });
  const r = read(f);
  assert.equal(r.skipped, 'not-installed');
  assert.deepEqual(r.groups, []);
});

test('DMIS installed but no DKTP REP and no ITEMS_DKTP sheet → no throw, skipped no-rep, warning "ยังไม่มี REP DKTP ใน Seamless For DMIS"', () => {
  const f = setup({ reps: [], items: null });
  delete f.sheets.dmis.ITEMS_DKTP;
  const r = read(f);
  assert.equal(r.skipped, 'no-rep');
  assert.deepEqual(r.groups, []);
  assert.equal(r.stale, true);
  assert.equal(r.warning, 'ยังไม่มี REP DKTP ใน Seamless For DMIS');
});

test('an unreadable DMIS read → skipped unreadable with its warning', () => {
  const f = setup();
  delete f.sheets.dmis.ITEMS_DKTP;
  const r = read(f);
  assert.equal(r.skipped, 'unreadable');
  assert.equal(r.warning, 'อ่านข้อมูล KTB จาก Seamless For DMIS ไม่ได้ รอบนี้จึงไม่สร้างงาน ยังไม่พบใน KTB');
  assert.deepEqual(r.groups, []);
});

test('latest REP 32 days old → stale warning; 31 days → not stale', () => {
  const f = setup({ reps: [dmisRep({ rep_date: '2026-11-13' })] });
  const old = read(f, at('2026-12-15')); // 32 days
  assert.equal(old.stale, true);
  assert.equal(old.warning, 'REP DKTP ล่าสุดใน Seamless For DMIS เก่ากว่า 1 เดือน ควรนำเข้า REP ใหม่ก่อนเชื่อผล ยังไม่พบใน KTB');
  const fresh = read(f, at('2026-12-14')); // 31 days
  assert.equal(fresh.stale, false);
  assert.equal(fresh.warning, '');
});

test('groups: one per cid|date|code, name and right from the KTB row, denyText from DENY_CODES, short pid left out', () => {
  const f = setup({
    deny: [{ code: 'KT001', fund: 'DKTP', description: 'ไม่พบสิทธิ', fixable: 'Y', first_seen_rep: '', updated_by: '' }],
    items: [
      ktbRow({ status: 'ไม่ชดเชย', pay: '0', deny_code: 'KT001', name: 'ผู้ป่วย ก' }),
      ktbRow({ item: FPG + '  ', status: 'ไม่ชดเชย', pay: '0', deny_code: 'KT001' }), // same key via the doubled-space spelling
      ktbRow({ item: TCHDL }),
      ktbRow({ pid: '99003011' })
    ]
  });
  const r = read(f);
  assert.equal(r.groups.length, 2);
  const g = r.groups.find((x) => x.code === 'PPFS-062');
  assert.deepEqual(g, { cid: cid13('1', 990301), date: '2026-10-05', code: 'PPFS-062', result: 'denied', amount: 0, rep: 'DKTP690000000001', denyCode: 'KT001', denyText: 'ไม่พบสิทธิ', name: 'ผู้ป่วย ก', right: 'KTB' });
});

test('unmapped items reported with rows and amount, no PID or name', () => {
  const f = setup({
    items: [ktbRow(), ktbRow({ item: 'ตรวจสุขภาพประกันสังคม', pay: '100', add: '20' }), ktbRow({ item: 'ตรวจสุขภาพประกันสังคม', pay: '50', pid: cid13('1', 990302) })]
  });
  const r = read(f);
  assert.deepEqual(r.unmapped, [{ item: 'ตรวจสุขภาพประกันสังคม', rows: 2, amount: 170 }]);
  assertNoPpPii(r.unmapped);
  assertNoPpPii(r.warning);
  assert.equal(JSON.stringify([r.unmapped, r.warning]).includes('dmis-id'), false);
});

test('an inactive pair is not read', () => {
  const f = setup();
  f.sheets.pp.KTB_MAP[0].active = 'N';
  const r = read(f);
  assert.equal(r.groups.length, 0);
  assert.equal(r.unmapped.length, 1);
});

test('codes for: active pairs that exist in the price table', () => {
  const rows = plain(G.ppKtbSeedRows_());
  rows[1].active = 'N';
  assert.deepEqual([...G.ppKtbCodesFor_(rows, [{ code: 'PPFS-062' }, { code: 'PPFS-063' }, { code: 'PPFS-001' }])], ['PPFS-062']);
  assert.equal(G.ppKtbCodesFor_(rows, [{ code: 'PPFS-001' }]).size, 0);
});

const NOW = at('2026-12-15');
const item = (o) => ({ date: '2026-10-05', code: 'PPFS-062', cid: cid13('1', 990301), qty: 1, rate: 40, status: 'counted', reason: '', src: 'BH', ktb: null, ...o });
const grp = (o) => ({ cid: cid13('1', 990301), date: '2026-10-05', code: 'PPFS-062', result: 'paid', amount: 40, rep: 'R1', denyCode: '', denyText: '', name: '', right: '', ...o });
const resolve = (items, o = {}) => plain(G.ppKtbResolve_(items, { nowMs: NOW, skipped: '', ...o }));

test('status text constants', () => {
  assert.deepEqual(plain(ev('PP_KTB_STATUS_TEXT_')), { 'ktb-paid': 'จ่ายแล้วทาง KTB', 'ktb-denied': 'KTB ไม่ชดเชย · ติดตามที่ DMIS', 'ktb-sso': 'ประกันสังคมจ่าย (KT099)', 'ktb-waiting': 'รอผล KTB', 'ktb-missing': 'ยังไม่พบใน KTB' });
});

test('resolve: paid / denied with DENY_CODES text / sso / waiting at 180 days / missing at 181 days with risk = rate × qty', () => {
  const r = resolve([
    item({ ktb: grp() }),
    item({ ktb: grp({ result: 'denied', amount: 0, denyCode: 'KT001', denyText: 'ไม่พบสิทธิ' }) }),
    item({ ktb: grp({ result: 'sso', amount: 0, denyCode: 'KT099' }) }),
    item({ date: '2026-06-18' }), // 180 days before 2026-12-15
    item({ date: '2026-06-17', rate: 40, qty: 2 }) // 181 days
  ]);
  assert.deepEqual(r.rows.map((x) => [x.status, x.reason, x.paid]), [
    ['ktb-paid', '', 40], ['ktb-denied', 'KTB ไม่ชดเชย · KT001 ไม่พบสิทธิ', 0], ['ktb-sso', '', 0], ['ktb-waiting', '', 0], ['ktb-missing', '', 0]
  ]);
  assert.deepEqual(r.jobs.length, 1);
  assert.equal(r.jobs[0].risk, 80);
  assert.equal(r.jobs[0].anchorDate, '2026-12-14');
  assert.equal(r.jobs[0].item.date, '2026-06-17');
});

test('resolve: ineligible without group stays ineligible; ineligible but paid → ktb-paid with the criteria reason; no 13-digit CID → reason', () => {
  const inel = { status: 'ineligible', reason: 'อายุไม่อยู่ในเกณฑ์ (35–59 ปี)' };
  const r = resolve([
    item({ ...inel, date: '2026-01-01' }),
    item({ ...inel, ktb: grp() }),
    item({ cid: '' , date: '2026-01-01' }),
    item({ cid: '12345', date: '2026-10-01' })
  ]);
  assert.deepEqual(r.rows.map((x) => [x.status, x.reason, x.paid]), [
    ['ineligible', 'อายุไม่อยู่ในเกณฑ์ (35–59 ปี)', 0],
    ['ktb-paid', 'อายุไม่อยู่ในเกณฑ์ (35–59 ปี)', 40],
    ['ineligible', 'ไม่มีเลขบัตร จับคู่ KTB ไม่ได้', 0],
    ['ineligible', 'ไม่มีเลขบัตร จับคู่ KTB ไม่ได้', 0]
  ]);
  assert.deepEqual(r.jobs, []);
});

test('resolve: skipped DMIS → waiting with reason, no jobs', () => {
  const r = resolve([item({ date: '2025-10-01' })], { skipped: 'unreadable' });
  assert.deepEqual(r.rows.map((x) => [x.status, x.reason]), [['ktb-waiting', 'ยังอ่านข้อมูล KTB จาก DMIS ไม่ได้']]);
  assert.deepEqual(r.jobs, []);
  // a group found still wins over the skip flag
  assert.equal(resolve([item({ ktb: grp() })], { skipped: 'unreadable' }).rows[0].status, 'ktb-paid');
  // no DKTP REP at all: the same, with the read's own words
  const none = resolve([item({ date: '2025-10-01' })], { skipped: 'no-rep' });
  assert.deepEqual([none.rows.map((x) => [x.status, x.reason]), none.jobs], [[['ktb-waiting', 'ยังไม่มี REP DKTP ใน Seamless For DMIS']], []]);
});

test('agg counts the FY only and splits KTB-only items by registry months', () => {
  const rd = { latestRepDate: '2026-11-20', stale: false, skipped: '', warning: '', unmapped: [{ item: 'x', rows: 1, amount: 2 }] };
  const items = [
    item({ date: '2025-10-05', ktb: grp({ date: '2025-10-05' }), src: 'BH' }), // FY 2569 paid 40
    item({ date: '2025-10-20', src: 'KTB', ktb: grp({ date: '2025-10-20', amount: 60 }) }), // KTB-only in a registry month
    item({ date: '2025-11-02', src: 'KTB', ktb: grp({ date: '2025-11-02', amount: 25 }) }), // KTB-only, no registry
    item({ ktb: grp({ result: 'denied', amount: 0 }), date: '2025-10-07' }),
    item({ ktb: grp({ result: 'sso', amount: 0 }), date: '2025-10-08' }),
    item({ date: '2026-09-01', rate: 40, qty: 1 }), // waiting
    item({ date: '2026-03-01', rate: 40, qty: 2 }), // missing (FY 2569)
    item({ date: '2025-09-30', ktb: grp({ date: '2025-09-30' }) }), // FY 2568, ignored
    item({ date: '2025-10-09', status: 'ineligible', reason: 'x' })
  ];
  const resolved = G.ppKtbResolve_(items, { nowMs: NOW, skipped: '' });
  const a = plain(G.ppKtbAgg_(resolved.rows, 2569, new Set(['2025-10']), rd));
  assert.deepEqual(a, {
    paid: { count: 3, amount: 125 }, denied: { count: 1 }, sso: { count: 1 }, waiting: { count: 1, amount: 40 }, missing: { count: 1, amount: 80 },
    hosxpMissed: 1, noRegistryMonth: 1, latestRepDate: '2026-11-20', stale: false, skipped: '', warning: '', unmapped: [{ item: 'x', rows: 1, amount: 2 }]
  });
});

const ADMIN_ROWS = (extra) => [{ item: FPG, code: 'PPFS-062', active: 'Y' }, ...(extra || [])];

test('pp.ktbMap.save validates, dedupes after whitespace collapse, admin only, no PII', () => {
  const f = setup({ map: false });
  const admin = loginAs(f, G, 'ADMIN');
  const staff = loginAs(f, G, 'CLAIM_STAFF');
  assert.equal(call(f, G, staff, 'pp.ktbMap.save', { rows: ADMIN_ROWS() }).error.code, 'FORBIDDEN');
  const bad = (rows) => call(f, G, admin, 'pp.ktbMap.save', { rows }).error;
  assert.equal(bad('x').code, 'INVALID_INPUT');
  assert.equal(bad([{ item: '', code: 'PPFS-062', active: 'Y' }]).code, 'INVALID_INPUT');
  assert.equal(bad([{ item: '   ', code: 'PPFS-062', active: 'Y' }]).code, 'INVALID_INPUT');
  assert.equal(bad([{ item: 'ก'.repeat(501), code: 'PPFS-062', active: 'Y' }]).code, 'INVALID_INPUT');
  assert.equal(bad([{ item: 'a', code: 'PPFS-62', active: 'Y' }]).code, 'INVALID_INPUT');
  assert.equal(bad([{ item: 'a', code: 'ppfs-062', active: 'Y' }]).code, 'INVALID_INPUT');
  assert.equal(bad([{ item: 'a  b', code: 'PPFS-062', active: 'Y' }, { item: ' a b ', code: 'PPFS-063', active: 'Y' }]).code, 'INVALID_INPUT');
  assert.equal(f.sheets.pp.KTB_MAP.length, 0);
  const ok = call(f, G, admin, 'pp.ktbMap.save', { rows: [{ item: ' a   b ', code: 'PPFS-062', active: 'N' }, { item: 'c', code: 'PPFS-063' }] });
  assert.equal(ok.ok, true, JSON.stringify(ok.error));
  assert.deepEqual(ok.data.rows.map((r) => [r.item, r.ppfs_code, r.active]), [['a b', 'PPFS-062', 'N'], ['c', 'PPFS-063', 'Y']]);
  assert.equal(f.sheets.pp.KTB_MAP.length, 2);
  assert.equal(f.sheets.pp.KTB_MAP[0].updated_by, 'admin1');
  const audit = f.sheets.core.AUDIT.filter((r) => r.action === 'pp.ktbMap');
  assert.equal(audit.length, 1);
  assert.deepEqual(JSON.parse(audit[0].detail), { rows: 2 });
  assertNoPpPii(ok.data);
  assertNoPpPii(f.sheets.core.AUDIT);
  // a whole-sheet write: saving an empty list clears the map
  assert.equal(call(f, G, admin, 'pp.ktbMap.save', { rows: [] }).ok, true);
  assert.equal(f.sheets.pp.KTB_MAP.length, 0);
});

test('days count in Bangkok dates: at 00:00 Bangkok time the new day has begun', () => {
  const bkkMidnight = Date.UTC(2026, 11, 14, 17); // 15 Dec 2026 00:00 in Bangkok
  // 181 days after 17 Jun: missing at the 02:00 nightly run of that day, not one run later
  const r = resolve([item({ date: '2026-06-17' }), item({ date: '2026-06-18' })], { nowMs: bkkMidnight });
  assert.deepEqual(r.rows.map((x) => x.status), ['ktb-missing', 'ktb-waiting']);
  assert.deepEqual(resolve([item({ date: '2026-06-17' })], { nowMs: bkkMidnight - 60000 }).rows.map((x) => x.status), ['ktb-waiting']);
  // the stale REP check counts the same days
  const f = setup({ reps: [dmisRep({ rep_date: '2026-11-13' })] });
  assert.equal(read(f, bkkMidnight).stale, true);
  assert.equal(read(f, bkkMidnight - 60000).stale, false);
  assert.equal(G.ppKtbDaysSince_('2026-12-15', bkkMidnight), 0);
  assert.equal(G.ppKtbDaysSince_('bad', bkkMidnight), null);
});

test('pp.ktbMap.save: item names like object members (constructor, toString, __proto__) are ordinary names', () => {
  const f = setup({ map: false });
  const admin = loginAs(f, G, 'ADMIN');
  const rows = ['constructor', 'toString', '__proto__'].map((item) => ({ item, code: 'PPFS-062', active: 'Y' }));
  const ok = call(f, G, admin, 'pp.ktbMap.save', { rows });
  assert.equal(ok.ok, true, JSON.stringify(ok.error));
  assert.deepEqual(ok.data.rows.map((r) => r.item), ['constructor', 'toString', '__proto__']);
  assert.equal(call(f, G, admin, 'pp.ktbMap.save', { rows: [rows[0], rows[0]] }).error.message, 'ชื่อรายการ KTB ซ้ำ');
});
