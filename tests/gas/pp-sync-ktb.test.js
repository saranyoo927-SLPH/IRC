// PP sync with Krungthai (KTB / DMIS DKTP) payment evidence (KTB doc 5, PP doc 9.1). Every person is synthetic:
// HNs 99…, 13-digit ID numbers built at run time by cid13(), names from PP_PII.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { PP_PII, assertNoPpPii } from '../helpers/pp.js';
import { BH, cid13, visit, seedPpData, ktbRow, dmisRep, ktbItemText } from '../helpers/pp-data.js';
import { stmOf } from '../fixtures/pp/visits.js';

const { ctx: G, ev } = loadGas();
const WARN_NONE = 'ยังไม่มี REP DKTP ใน Seamless For DMIS';
const WARN_STALE = 'REP DKTP ล่าสุดใน Seamless For DMIS เก่ากว่า 1 เดือน ควรนำเข้า REP ใหม่ก่อนเชื่อผล ยังไม่พบใน KTB';
const WARN_UNREADABLE = 'อ่านข้อมูล KTB จาก Seamless For DMIS ไม่ได้ รอบนี้จึงไม่สร้างงาน ยังไม่พบใน KTB';
const AGE_OUT = 'อายุไม่อยู่ในเกณฑ์ (35–59 ปี)';

// Person n: HN 9904000nn, a 13-digit Thai ID number, a PP_PII name.
const P = (n) => ({ hn: String(990400000 + n), cid: cid13('1', 990400 + n), name: PP_PII[5 + (n % 3)] });
const fpgVisit = (p, date, o = {}) => visit({ ...p, date, time: '0900', bh: [BH.fpg], age: '40-00-00', ...o });
const tcVisit = (p, date, o = {}) => visit({ ...p, date, time: '0900', bh: [BH.tchdl], age: '50-00-00', ...o });
const ancVisit = (p, date, o = {}) => visit({ ...p, date, time: '1000', bh: [BH.anc], ...o });
// One ITEMS_DKTP row of person p: by default an FPG paid 40 baht in REP DKTP690000000001.
const ktb = (p, date, o = {}) => ktbRow({ pid: p.cid, name: p.name, service_date: date, ...o });
const priceOf = (code, fy = 2569) => plain(G.ppSeedPriceRows_(fy)).find((r) => r.code === code);
const keyOf = (v, code) => [v.hn, v.date, v.time, v.vn, code].join('|');
// The registry key of a KTB-only item (a Krungthai group with no visit item).
const ktbKey = (p, date, code) => ['C' + p.cid, date, '', 'KTB', code].join('|');

// Stored visits/Statement rows, the seed prices of `fys`, the seed KTB_MAP, DMIS (installed by default) with one
// active DKTP REP dated 2026-11-20 and `items` as ITEMS_DKTP. The clock is 2026-12-15 10:00 (+07:00) unless `now`.
function setup({ visits, stm = [], items = [], reps = [dmisRep()], deny = [], map = true, installed = true, now, fys = [2569] } = {}) {
  const props = installed ? { PIN_PEPPER: 'pep', DMIS_SPREADSHEET_ID: 'dmis-id' } : { PIN_PEPPER: 'pep' };
  const f = makeFakeSvc({ props, ...(now ? { now } : {}) });
  fys.forEach((fy) => f.svc.store('pp').append('PRICES', G.ppSeedPriceRows_(fy)));
  if (map) f.sheets.pp.KTB_MAP.push(...plain(G.ppKtbSeedRows_()));
  f.sheets.dmis.REPS.push(...reps);
  f.sheets.dmis.DENY_CODES.push(...deny);
  f.sheets.dmis.ITEMS_DKTP = items.slice();
  seedPpData(f, G, { visits, stm });
  return f;
}
const sync = (f, fy = 2569) => plain(G.ppSync_(f.svc, fy, { trigger: 'manual', username: 'admin1' }));
const live = (f, kind, fy = 2569) => f.sheets.pp[kind + '_' + fy + '_' + G.ppActiveSlot_(f.svc, fy).slot];
const agg = (f, kind, fy = 2569) => JSON.parse(live(f, 'AGG', fy).find((x) => x.kind === kind).value_json);
const svcRow = (f, key, fy = 2569) => live(f, 'SVC', fy).find((x) => x.svc_key === key);
const lastLog = (f) => f.sheets.pp.SYNC_LOG[f.sheets.pp.SYNC_LOG.length - 1];
const warningsOf = (f) => JSON.parse(lastLog(f).warnings);
const ZERO_KTB = { paid: { count: 0, amount: 0 }, denied: { count: 0 }, sso: { count: 0 }, waiting: { count: 0, amount: 0 }, missing: { count: 0, amount: 0 }, hosxpMissed: 0, noRegistryMonth: 0 };
const counts = (k) => ({ paid: k.paid, denied: k.denied, sso: k.sso, waiting: k.waiting, missing: k.missing, hosxpMissed: k.hosxpMissed, noRegistryMonth: k.noRegistryMonth });

// Runs fn with ppRunEngine_ wrapped, so a test sees the services and nowMs the engine got.
function engineInput(fn) {
  let input = null;
  const run = G.ppRunEngine_;
  G.ppRunEngine_ = (x) => { input = plain(x); return run(x); };
  try { fn(); } finally { G.ppRunEngine_ = run; }
  return input;
}

test('BH FPG paid by KTB: SVC status ktb-paid, not in cards.expected, matchRate or cards.paid; AGG ktb.paid counts it', () => {
  const p1 = P(1), p2 = P(2);
  const fpg = fpgVisit(p1, '2026-03-10');
  const anc = ancVisit(p2, '2026-03-12', { rep: '690000501', seq: '5501' });
  const f = setup({ visits: [fpg, anc], stm: [stmOf(p2, '2026-03-12', '690000501', '710501', 360, { seq: '5501' })], items: [ktb(p1, '2026-03-10')] });
  const input = engineInput(() => assert.equal(sync(f).status, 'ok'));
  assert.ok(!input.services.some((s) => s._key === keyOf(fpg, 'PPFS-062')), 'a KTB-code item never reaches the Statement matcher');

  const row = svcRow(f, keyOf(fpg, 'PPFS-062'));
  assert.deepEqual([row.status, row.route, row.paid, row.expected, row.rep, row.reason, row.stm_ids, row.case_id],
    ['ktb-paid', 'ktb', '40', '40', 'DKTP690000000001', '', '', '']);
  assert.equal(svcRow(f, keyOf(anc, 'PPFS-001')).status, 'paid');
  const cards = agg(f, 'cards');
  assert.deepEqual([cards.expected, cards.paid, cards.matchRate, cards.atRisk], [360, 360, 100, 0]);
  const k = agg(f, 'ktb');
  assert.deepEqual(counts(k), { ...ZERO_KTB, paid: { count: 1, amount: 40 } });
  assert.deepEqual([k.latestRepDate, k.stale, k.skipped, k.warning, k.unmapped], ['2026-11-20', false, '', '', []]);
  assert.equal(live(f, 'EXC').length, 0);
});

test('eligible FPG with no KTB group: day 180 → ktb-waiting, no job, no risk; day 181 → ktb-missing job, risk 40, in atRisk and the home card', () => {
  const fpg = fpgVisit(P(3), '2026-06-18');
  const key = keyOf(fpg, 'PPFS-062');
  const f = setup({ visits: [fpg] });
  sync(f);
  assert.deepEqual([svcRow(f, key).status, svcRow(f, key).reason, svcRow(f, key).expected], ['ktb-waiting', '', '40']);
  assert.deepEqual([live(f, 'EXC').length, agg(f, 'cards').atRisk, f.sheets.pp.CASES.length], [0, 0, 0]);
  assert.deepEqual(counts(agg(f, 'ktb')), { ...ZERO_KTB, waiting: { count: 1, amount: 40 } });

  f.setNow('2026-12-16T10:00:00+07:00');
  sync(f);
  const row = svcRow(f, key);
  assert.equal(row.status, 'ktb-missing');
  const exc = live(f, 'EXC');
  assert.equal(exc.length, 1);
  assert.deepEqual([exc[0].type, exc[0].risk, exc[0].reason, exc[0].month, exc[0].svc_ids, exc[0].stm_ids, exc[0].case_id],
    ['ktb-missing', '40', 'ยังไม่พบใน KTB เกิน 180 วัน', '2026-06', row.svc_id, '', row.case_id]);
  assert.equal(exc[0].recommendation, plain(G.ppEngineBuild_({ fy: 2569, nowMs: 0, prices: [] }).EXCEPTION_META['ktb-missing']).action);
  const c = f.sheets.pp.CASES[0];
  assert.deepEqual([c.exc_type, c.anchor_kind, c.case_key, c.open], ['ktb-missing', 'SVC', G.ppSyncCaseKey_(f.svc, { kind: 'SVC', key }), 'TRUE']);
  assert.equal(agg(f, 'cards').atRisk, 40);
  assert.deepEqual(counts(agg(f, 'ktb')), { ...ZERO_KTB, missing: { count: 1, amount: 40 } });
  const home = plain(G.ppHomeCard_(f.svc, 2569));
  assert.deepEqual(home.metrics[1], { label: 'Revenue at Risk', value: 40, unit: 'บาท' });
});

test('ktb-missing days open start on day 181, not on the service date', () => {
  const fpg = fpgVisit(P(4), '2026-01-10');
  const f = setup({ visits: [fpg] });
  sync(f);
  const exc = live(f, 'EXC')[0];
  const E = G.ppEngineBuild_({ fy: 2569, nowMs: f.svc.clock.nowMs(), prices: [] });
  // 2026-01-10 + 180 days = 2026-07-09, 159 days before 2026-12-15.
  assert.equal(Number(exc.days), 159);
  assert.equal(Number(exc.days), E.exceptionDaysOpen('2026-07-09'));
  assert.notEqual(Number(exc.days), E.exceptionDaysOpen('2026-01-10'));
  const p = plain(E.exceptionPriority('ktb-missing', 40, 0, '2026-07-09'));
  assert.deepEqual([Number(exc.score), exc.level], [p.score, p.level]);
  // The case still belongs to the month of the service.
  assert.deepEqual([exc.month, f.sheets.pp.CASES[0].month], ['2026-01', '2026-01']);
});

test('age-out FPG with no group: ineligible, no ktb-missing; age-out FPG paid by KTB: ktb-paid with "อายุไม่อยู่ในเกณฑ์ (35–59 ปี)"', () => {
  const a = fpgVisit(P(5), '2026-01-05', { age: '70-00-00' });
  const b = fpgVisit(P(6), '2026-01-06', { age: '70-00-00' });
  const f = setup({ visits: [a, b], items: [ktb(P(6), '2026-01-06')] });
  sync(f);
  const ra = svcRow(f, keyOf(a, 'PPFS-062')), rb = svcRow(f, keyOf(b, 'PPFS-062'));
  assert.deepEqual([ra.status, ra.route, ra.reason, ra.expected, ra.paid], ['ineligible', 'ktb', AGE_OUT, '0', '0']);
  assert.deepEqual([rb.status, rb.route, rb.reason, rb.expected, rb.paid, rb.rep], ['ktb-paid', 'ktb', AGE_OUT, '0', '40', 'DKTP690000000001']);
  assert.deepEqual([live(f, 'EXC').length, agg(f, 'cards').atRisk], [0, 0]);
  assert.deepEqual(counts(agg(f, 'ktb')), { ...ZERO_KTB, paid: { count: 1, amount: 40 } });
  assert.deepEqual(agg(f, 'criteria').byReason, [{ reason: AGE_OUT, count: 2 }]);
  // The age-out item without a group is not counted on its service; the paid one counts as through KTB.
  const s = agg(f, 'services').find((x) => x.service === priceOf('PPFS-062').name);
  assert.deepEqual([s.count, s.ktb, s.ineligible, s.topStatus], [1, 1, 1, 'ktb-paid']);
});

test('KTB-route FPG with no 13-digit ID: ineligible with expected 0 (it cannot be claimed), not counted as KTB money', () => {
  const p = { ...P(30), cid: '' };
  const v = fpgVisit(p, '2026-01-05');
  const f = setup({ visits: [v] });
  sync(f);
  const row = svcRow(f, keyOf(v, 'PPFS-062'));
  assert.deepEqual([row.status, row.route, row.reason, row.expected, row.paid], ['ineligible', 'ktb', 'ไม่มีเลขบัตร จับคู่ KTB ไม่ได้', '0', '0']);
  assert.deepEqual([live(f, 'EXC').length, agg(f, 'cards').atRisk], [0, 0]);
  assert.deepEqual(counts(agg(f, 'ktb')), ZERO_KTB);
});

test('KTB-only group in the FY becomes an SVC row; a group outside the FY is not added; hosxpMissed vs noRegistryMonth', () => {
  const [p7, p8, p9, p10, p11] = [P(7), P(8), P(9), P(10), P(11)];
  const anc = ancVisit(p7, '2026-03-12');
  const f = setup({
    visits: [anc], fys: [2568, 2569, 2570],
    items: [ktb(p8, '2026-03-20'), ktb(p9, '2026-05-20'), ktb(p10, '2026-10-20'), ktb(p11, '2025-08-01')],
  });
  const input = engineInput(() => sync(f));
  assert.deepEqual(input.services.map((s) => s._key), [keyOf(anc, 'PPFS-001')]);

  const fpg = priceOf('PPFS-062');
  const r8 = svcRow(f, ktbKey(p8, '2026-03-20', 'PPFS-062'));
  assert.deepEqual([r8.status, r8.route, r8.rep, r8.paid, r8.expected, r8.hn, r8.cid, r8.name, r8.service, r8.month],
    ['ktb-paid', 'ktb', 'DKTP690000000001', '40', '40', '', p8.cid, p8.name, fpg.name, '2026-03']);
  assert.equal(r8.fund, fpg.category.trim().replace(/\s+/g, ' '));
  assert.equal(svcRow(f, ktbKey(p9, '2026-05-20', 'PPFS-062')).status, 'ktb-paid');
  // FY 2570 and FY 2568 groups are inside the 120-day window the sync reads, outside FY 2569.
  assert.equal(svcRow(f, ktbKey(p10, '2026-10-20', 'PPFS-062')), undefined);
  assert.equal(svcRow(f, ktbKey(p11, '2025-08-01', 'PPFS-062')), undefined);
  assert.equal(live(f, 'SVC').length, 3);
  // March holds a registry service, May does not.
  const k = agg(f, 'ktb');
  assert.deepEqual(counts(k), { ...ZERO_KTB, paid: { count: 2, amount: 80 }, hosxpMissed: 1, noRegistryMonth: 1 });
  const may = agg(f, 'months').find((m) => m.month === '2026-05');
  assert.deepEqual(may, { month: '2026-05', expected: 0, paid: 0, count: 0, matched: 0, paidIneligible: 0, ktb: 1 });
  assert.deepEqual(agg(f, 'months').map((m) => m.month), ['2026-03', '2026-05']);
});

test('a paid KTB FPG earlier in the FY makes the later BH FPG "นับไปแล้วเมื่อ …", not ktb-missing', () => {
  const p = P(12);
  const fpg = fpgVisit(p, '2026-02-01');
  const f = setup({ visits: [fpg], items: [ktb(p, '2025-12-01')] });
  sync(f);
  const row = svcRow(f, keyOf(fpg, 'PPFS-062'));
  assert.deepEqual([row.status, row.route, row.reason], ['ineligible', 'ktb', 'นับไปแล้วเมื่อ ' + G.ppThaiDate_('2025-12-01') + ' (1 ครั้งต่อปีงบ)']);
  assert.equal(svcRow(f, ktbKey(p, '2025-12-01', 'PPFS-062')).status, 'ktb-paid');
  assert.deepEqual([live(f, 'EXC').length, agg(f, 'ktb').missing.count], [0, 0]);
});

test('FPG switched off: its KTB groups are not added and FPG is not a KTB item', () => {
  const fpg = fpgVisit(P(13), '2026-02-01');
  const f = setup({ visits: [fpg], items: [ktb(P(14), '2026-03-01'), ktb(P(13), '2026-02-01')] });
  G.ppSetSettings_(f.svc, { 'fy.2569.counted': JSON.stringify({ fpg: false }) }, 'admin1');
  const input = engineInput(() => sync(f));
  assert.deepEqual(input.services, []);
  const row = svcRow(f, keyOf(fpg, 'PPFS-062'));
  assert.deepEqual([row.status, row.route, row.reason, row.paid, row.rep], ['ineligible', 'none', 'ชนิดนี้ตั้งค่าไม่นับ', '0', '']);
  assert.equal(live(f, 'SVC').length, 1);
  assert.deepEqual([live(f, 'EXC').length, counts(agg(f, 'ktb'))], [0, ZERO_KTB]);
});

test('a map pair to a code missing from the FY prices has no effect', () => {
  const tc = tcVisit(P(15), '2026-02-01');
  const fpg = fpgVisit(P(18), '2026-01-10');
  const items = [ktb(P(16), '2026-02-02', { item: ktbItemText('PPFS-063'), pay: '160', claim: '160' }), ktb(P(17), '2026-02-03', { item: 'รายการทดลองที่ไม่มีราคา' })];
  const run = (map) => {
    const f = setup({ visits: [tc, fpg], items, map: false });
    f.sheets.pp.PRICES.splice(0, f.sheets.pp.PRICES.length, ...f.sheets.pp.PRICES.filter((r) => r.code !== 'PPFS-063'));
    f.sheets.pp.KTB_MAP.push(...map);
    sync(f);
    return f;
  };
  const seed = plain(G.ppKtbSeedRows_());
  const fpgOnly = run(seed.filter((r) => r.ppfs_code === 'PPFS-062'));
  const withPairs = run([...seed, { item: 'รายการทดลองที่ไม่มีราคา', ppfs_code: 'PPFS-090', active: 'Y', updated_at: '', updated_by: 'admin1' }]);
  const snap = (f) => ({
    svc: live(f, 'SVC').map((x) => [x.svc_key, x.status, x.route, x.reason, x.expected, x.paid]),
    exc: live(f, 'EXC').map((x) => [x.type, x.risk]),
    cards: agg(f, 'cards'), ktb: counts(agg(f, 'ktb')),
  });
  assert.deepEqual(snap(withPairs), snap(fpgOnly));
  // TC/HDL has no FY 2569 price here: an excluded item, not a KTB one, and its KTB group adds nothing.
  const row = svcRow(withPairs, keyOf(tc, 'PPFS-063'));
  assert.deepEqual([row.status, row.route, row.reason], ['ineligible', 'none', 'ไม่มีราคาในปีงบนี้']);
  assert.equal(svcRow(withPairs, ktbKey(P(16), '2026-02-02', 'PPFS-063')), undefined);
});

test('Statement money that only fits a KTB-code item becomes statement-unmatched; its reason names the KTB item and status', () => {
  const p = P(19), q = P(20);
  const fpg = fpgVisit(p, '2026-04-01');
  const pay = stmOf(p, '2026-04-01', '690000601', '710601', 40);
  const other = stmOf(q, '2026-04-01', '690000602', '710602', 40);
  const f = setup({ visits: [fpg], stm: [pay, other], items: [ktb(p, '2026-04-01')] });
  sync(f);
  assert.equal(svcRow(f, keyOf(fpg, 'PPFS-062')).status, 'ktb-paid');
  const stmIdOf = (x) => live(f, 'STM').find((s) => s.stm_key === x.stm_key).stm_id;
  const jobOf = (x) => live(f, 'EXC').find((e) => e.stm_ids.split(',').includes(stmIdOf(x)));
  const j = jobOf(pay);
  assert.equal(j.type, 'statement-unmatched');
  const note = ' · รายการเดียวกันเบิกทาง KTB: ' + priceOf('PPFS-062').name + ' (จ่ายแล้วทาง KTB)';
  assert.ok(j.reason.endsWith(note), j.reason);
  assert.ok(j.reason.length > note.length, 'the engine reason comes first');
  // Another patient's money that day names no KTB item.
  assert.equal(jobOf(other).type, 'statement-unmatched');
  assert.ok(!jobOf(other).reason.includes('KTB'), jobOf(other).reason);
});

test('KTB rows carry the group REP; months, funds and services rows count ktb; an FPG-only service row shows a ktb-* topStatus', () => {
  const [p21, p22, p23] = [P(21), P(22), P(23)];
  const fpg = fpgVisit(p21, '2026-02-03');
  const tc = tcVisit(p22, '2026-02-04', { rep: '690000700' });
  const anc = ancVisit(p23, '2026-02-05');
  const f = setup({
    visits: [fpg, tc, anc],
    reps: [dmisRep(), dmisRep({ rep_no: 'DKTP690000000002', rep_date: '2026-12-01' })],
    deny: [{ code: 'KT005', fund: 'DKTP', description: 'ไม่อยู่ในเงื่อนไข', fixable: 'N', first_seen_rep: '', updated_by: 'import' }],
    items: [ktb(p21, '2026-02-03', { rep_no: 'DKTP690000000002', status: 'ไม่ชดเชย', pay: '0', deny_code: 'KT005' })],
  });
  sync(f);
  const rf = svcRow(f, keyOf(fpg, 'PPFS-062')), rt = svcRow(f, keyOf(tc, 'PPFS-063'));
  assert.deepEqual([rf.status, rf.rep, rf.reason, rf.paid], ['ktb-denied', 'DKTP690000000002', 'KTB ไม่ชดเชย · KT005 ไม่อยู่ในเงื่อนไข', '0']);
  // No group: the REP of the visit.
  assert.deepEqual([rt.status, rt.rep, rt.expected], ['ktb-missing', '690000700', '160']);

  const fpgPrice = priceOf('PPFS-062'), tcPrice = priceOf('PPFS-063'), ancPrice = priceOf('PPFS-001');
  const norm = (s) => s.trim().replace(/\s+/g, ' ');
  const months = agg(f, 'months'), funds = agg(f, 'funds'), services = agg(f, 'services');
  assert.deepEqual(months.map((m) => [m.month, m.count, m.ktb]), [['2026-02', 1, 2]]);
  assert.deepEqual(funds.find((x) => x.fund === norm(fpgPrice.category)),
    { fund: norm(fpgPrice.category), count: 0, people: 0, registered: 0, expected: 0, paid: 0, outstanding: 0, recovery: null, alert: null, ktb: 2 });
  assert.equal(funds.find((x) => x.fund === norm(ancPrice.category)).ktb, 0);
  assert.deepEqual(services.find((x) => x.service === fpgPrice.name),
    { service: fpgPrice.name, rate: 0, count: 1, expected: 0, paid: 0, topStatus: 'ktb-denied', price: 40, ineligible: 0, paidIneligible: 0, ktb: 1 });
  assert.deepEqual(services.find((x) => x.service === tcPrice.name),
    { service: tcPrice.name, rate: 0, count: 1, expected: 0, paid: 0, topStatus: 'ktb-missing', price: 160, ineligible: 0, paidIneligible: 0, ktb: 1 });
  // The engine's own row keeps its numbers.
  const a = services.find((x) => x.service === ancPrice.name);
  assert.deepEqual([a.count, a.expected, a.paid, a.topStatus, a.ktb], [1, 360, 0, 'unpaid', 0]);
  [...months, ...funds, ...services].forEach((x) => assert.equal(typeof x.ktb, 'number'));
  // cards.atRisk: the ANC unpaid 360 and the TC/HDL 160 ktb-missing.
  assert.equal(agg(f, 'cards').atRisk, 520);
});

test('DMIS not installed or unreadable: warning in SYNC_LOG, items ktb-waiting, no ktb-missing', () => {
  const fpg = fpgVisit(P(24), '2026-01-10');
  const modes = {
    'not-installed': () => setup({ visits: [fpg], installed: false }),
    unreadable: () => { const f = setup({ visits: [fpg] }); delete f.sheets.dmis.ITEMS_DKTP; return f; },
    // IRC-PP before setup() adds KTB_MAP: the seed pairs route the items, the read counts as unreadable.
    'no KTB_MAP': () => { const f = setup({ visits: [fpg] }); delete f.sheets.pp.KTB_MAP; return f; },
  };
  for (const [mode, make] of Object.entries(modes)) {
    const f = make();
    assert.equal(sync(f).status, 'ok', mode);
    const row = svcRow(f, keyOf(fpg, 'PPFS-062'));
    assert.deepEqual([row.status, row.route, row.reason], ['ktb-waiting', 'ktb', 'ยังอ่านข้อมูล KTB จาก DMIS ไม่ได้'], mode);
    assert.deepEqual([live(f, 'EXC').length, agg(f, 'cards').atRisk], [0, 0], mode);
    assert.ok(warningsOf(f).includes(WARN_UNREADABLE), mode);
    const k = agg(f, 'ktb');
    assert.deepEqual([k.skipped, k.warning, k.waiting], [mode === 'not-installed' ? 'not-installed' : 'unreadable', WARN_UNREADABLE, { count: 1, amount: 40 }], mode);
    assert.deepEqual(call(f, G, null, 'pp.dashboard', { fy: 2569 }).data.warnings, [WARN_UNREADABLE], mode);
  }
  // No KTB pair at all: nothing goes through KTB, so there is nothing to warn about.
  const bare = setup({ visits: [fpg], installed: false, map: false });
  sync(bare);
  assert.deepEqual([svcRow(bare, keyOf(fpg, 'PPFS-062')).route, svcRow(bare, keyOf(fpg, 'PPFS-062')).status], ['stm', 'unpaid']);
  assert.ok(!warningsOf(bare).includes(WARN_UNREADABLE));
  assert.deepEqual(call(bare, G, null, 'pp.dashboard', { fy: 2569 }).data.warnings, []);
});

test('latest DKTP REP older than 31 days: warning in SYNC_LOG and pp.dashboard.warnings; jobs still made', () => {
  const fpg = fpgVisit(P(25), '2026-01-10');
  const f = setup({ visits: [fpg], reps: [dmisRep({ rep_date: '2026-11-13' })] });
  sync(f);
  assert.ok(warningsOf(f).includes(WARN_STALE));
  assert.equal(svcRow(f, keyOf(fpg, 'PPFS-062')).status, 'ktb-missing');
  assert.deepEqual(live(f, 'EXC').map((x) => x.type), ['ktb-missing']);
  const d = call(f, G, null, 'pp.dashboard', { fy: 2569 }).data;
  assert.deepEqual(d.warnings, [WARN_STALE]);
  assert.deepEqual([d.ktb.stale, d.ktb.skipped, d.ktb.latestRepDate], [true, '', '2026-11-13']);
  // 31 days old is fresh enough.
  const fresh = setup({ visits: [fpg], reps: [dmisRep({ rep_date: '2026-11-14' })] });
  sync(fresh);
  assert.ok(!warningsOf(fresh).includes(WARN_STALE));
  assert.deepEqual(call(fresh, G, null, 'pp.dashboard', { fy: 2569 }).data.warnings, []);
});

test('one KTB read per run: KTB_MAP read once; ppKtbRead_ and ppKtbResolve_ get the run clock', () => {
  const f = setup({ visits: [fpgVisit(P(26), '2026-01-10'), tcVisit(P(27), '2026-02-10')], items: [ktb(P(26), '2026-01-10')] });
  // Every clock read moves 1 ms on, so a second read of the clock would show.
  const base = f.svc.clock.nowMs();
  let tick = 0;
  f.svc.clock.nowMs = () => base + (tick++);
  let mapReads = 0;
  const store = f.svc.store;
  f.svc.store = (name) => {
    const s = store.call(f.svc, name);
    if (name !== 'pp') return s;
    return { ...s, read: (sheet) => { if (sheet === 'KTB_MAP') mapReads++; return s.read(sheet); } };
  };
  const seen = {};
  const read = G.ppKtbRead_, resolve = G.ppKtbResolve_;
  G.ppKtbRead_ = (svc, nowMs, ...rest) => { seen.read = nowMs; return read(svc, nowMs, ...rest); };
  G.ppKtbResolve_ = (items, opts) => { seen.resolve = opts.nowMs; return resolve(items, opts); };
  let input;
  try { input = engineInput(() => assert.equal(sync(f).status, 'ok')); } finally { G.ppKtbRead_ = read; G.ppKtbResolve_ = resolve; f.svc.store = store; }
  assert.equal(mapReads, 1);
  assert.deepEqual([seen.read, seen.resolve], [input.nowMs, input.nowMs]);
});

test('AGG ktb.unmapped keeps the top 50 items by rows, ties by item name', () => {
  const items = [];
  const text = (i) => 'รายการ KTB ทดลอง ' + String(i).padStart(2, '0');
  // Items 50–59 have 3 rows each, 00–49 one: written in reverse so the input order says nothing.
  for (let i = 59; i >= 0; i--) {
    for (let r = 0; r < (i >= 50 ? 3 : 1); r++) items.push(ktb(P(30), '2026-01-0' + (r + 1), { item: text(i) }));
  }
  const f = setup({ visits: [ancVisit(P(29), '2026-01-05')], items });
  sync(f);
  const list = agg(f, 'ktb').unmapped;
  const want = [...Array.from({ length: 10 }, (_, i) => text(50 + i)), ...Array.from({ length: 40 }, (_, i) => text(i))];
  assert.deepEqual(list.map((u) => u.item), want);
  assert.deepEqual(list.map((u) => u.rows), [...Array(10).fill(3), ...Array(40).fill(1)]);
  assert.deepEqual(list[0], { item: text(50), rows: 3, amount: 120 });
  assertNoPpPii(list);
});

test('no CID or name from KTB rows in results, SYNC_LOG or AUDIT', () => {
  const people = [P(31), P(32), P(33), P(34)];
  const f = setup({
    visits: [fpgVisit(people[0], '2026-01-10'), fpgVisit(people[1], '2026-02-10'), ancVisit(people[2], '2026-03-03')],
    items: [
      ktb(people[1], '2026-02-10', { status: 'ไม่ชดเชย', pay: '0', deny_code: 'KT099' }),
      ktb(people[3], '2026-03-03'),
      ktb(people[3], '2026-03-04', { item: 'รายการทดลองที่ไม่ได้จับคู่' }),
    ],
  });
  const admin = loginAs(f, G, 'ADMIN');
  const res = call(f, G, admin, 'pp.sync.run', { fy: 2569 });
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.deepEqual(live(f, 'SVC').map((x) => x.status).sort(), ['ktb-missing', 'ktb-paid', 'ktb-sso', 'unpaid']);
  const outputs = [
    res, call(f, G, null, 'pp.dashboard', { fy: 2569 }), call(f, G, null, 'pp.dashboard', { fy: 2569, month: '2026-03' }),
    f.sheets.pp.SYNC_LOG, f.sheets.core.AUDIT, f.sheets.pp.CASES, f.sheets.pp.CASE_LOG,
  ];
  outputs.forEach((o) => {
    assertNoPpPii(o);
    const json = JSON.stringify(o);
    people.forEach((p) => assert.ok(!json.includes(p.cid), 'a KTB ID number left the backend'));
  });
});

// The CASES row of an SVC anchor, its CASE_LOG notes, and a rewrite of the FY 2569 Statement rows.
const caseOf = (f, key) => plain(f.sheets.pp.CASES.find((c) => c.case_key === G.ppSyncCaseKey_(f.svc, { kind: 'SVC', key })));
const notesOf = (f, c) => f.sheets.pp.CASE_LOG.filter((l) => l.case_id === c.case_id).map((l) => l.note);
const storeStm = (f, rows) => G.ppDataCommitWrites_(f.svc, [{ kind: 'STMROWS', fy: 2569, rows }], 'seed');

test('DMIS installed with no DKTP REP at all: a skipped read: the warning, FPG past 180 days waits, no ktb-missing job', () => {
  const fpg = fpgVisit(P(25), '2026-01-10');
  const f = setup({ visits: [fpg], reps: [] });
  assert.equal(sync(f).status, 'ok');
  assert.ok(warningsOf(f).includes(WARN_NONE));
  const row = svcRow(f, keyOf(fpg, 'PPFS-062'));
  assert.deepEqual([row.status, row.reason, row.expected], ['ktb-waiting', WARN_NONE, '40']);
  assert.deepEqual([live(f, 'EXC').length, f.sheets.pp.CASES.length, agg(f, 'cards').atRisk], [0, 0, 0]);
  const d = call(f, G, null, 'pp.dashboard', { fy: 2569 }).data;
  assert.deepEqual(d.warnings, [WARN_NONE]);
  assert.deepEqual([d.ktb.skipped, d.ktb.warning, d.ktb.latestRepDate], ['no-rep', WARN_NONE, '']);
  assert.deepEqual(counts(d.ktb), { ...ZERO_KTB, waiting: { count: 1, amount: 40 } });
});

test('a run whose KTB read is skipped (DMIS unreadable, not installed or with no DKTP REP) leaves open ktb-missing cases alone; other cases still close; a later good run closes them', () => {
  const modes = {
    unreadable: { off: (f) => { delete f.sheets.dmis.ITEMS_DKTP; }, on: () => {} },
    'not-installed': { off: (f) => f.svc.props.remove('DMIS_SPREADSHEET_ID'), on: (f) => f.svc.props.set('DMIS_SPREADSHEET_ID', 'dmis-id') },
    'no-rep': { off: (f) => { f.sheets.dmis.REPS = []; }, on: (f) => { f.sheets.dmis.REPS = [dmisRep()]; } },
  };
  for (const [mode, m] of Object.entries(modes)) {
    const fpg = fpgVisit(P(40), '2026-01-10');
    const anc = ancVisit(P(41), '2026-03-12', { rep: '690000541', seq: '5541' });
    const f = setup({ visits: [fpg, anc] });
    sync(f);
    const k1 = caseOf(f, keyOf(fpg, 'PPFS-062')), u1 = caseOf(f, keyOf(anc, 'PPFS-001'));
    assert.deepEqual([k1.exc_type, k1.open, u1.exc_type, u1.open], ['ktb-missing', 'TRUE', 'unpaid', 'TRUE'], mode);
    const kNotes = notesOf(f, k1);

    // Run 2: the KTB read is skipped, and a Statement row now pays the ANC.
    m.off(f);
    storeStm(f, [stmOf(P(41), '2026-03-12', '690000541', '710541', 360, { seq: '5541' })]);
    const r2 = sync(f);
    assert.equal(r2.status, 'ok', mode);
    assert.equal(agg(f, 'ktb').skipped, mode, mode);
    assert.deepEqual([svcRow(f, keyOf(fpg, 'PPFS-062')).status, svcRow(f, keyOf(fpg, 'PPFS-062')).reason],
      ['ktb-waiting', mode === 'no-rep' ? WARN_NONE : 'ยังอ่านข้อมูล KTB จาก DMIS ไม่ได้'], mode);
    assert.deepEqual(caseOf(f, keyOf(fpg, 'PPFS-062')), k1, mode + ': the ktb-missing case is not patched');
    assert.deepEqual(notesOf(f, k1), kNotes, mode + ': no CASE_LOG line for the ktb-missing case');
    assert.deepEqual([caseOf(f, keyOf(anc, 'PPFS-001')).open, notesOf(f, u1)], ['FALSE', ['ปิดจากข้อมูลต้นทาง']], mode + ': the unpaid case closes');

    // Run 3: KTB is read again and the DKTP REP now pays the FPG: the case closes.
    m.on(f);
    f.sheets.dmis.ITEMS_DKTP = [ktb(P(40), '2026-01-10')];
    sync(f);
    assert.equal(svcRow(f, keyOf(fpg, 'PPFS-062')).status, 'ktb-paid', mode);
    const k3 = caseOf(f, keyOf(fpg, 'PPFS-062'));
    assert.deepEqual([k3.open, k3.last_seen_run], ['FALSE', r2.runId], mode);
    assert.deepEqual(notesOf(f, k1).slice(kNotes.length), ['ปิดจากข้อมูลต้นทาง'], mode);
  }
});

test('a stale KTB read is not skipped: ktb-missing cases it no longer makes close', () => {
  // A stale REP pays the FPG.
  const fpg = fpgVisit(P(42), '2026-01-10');
  const f = setup({ visits: [fpg] });
  sync(f);
  const c1 = caseOf(f, keyOf(fpg, 'PPFS-062'));
  assert.deepEqual([c1.exc_type, c1.open], ['ktb-missing', 'TRUE']);
  f.sheets.dmis.REPS = [dmisRep({ rep_date: '2026-11-01' })];
  f.sheets.dmis.ITEMS_DKTP = [ktb(P(42), '2026-01-10')];
  sync(f);
  assert.deepEqual([agg(f, 'ktb').skipped, agg(f, 'ktb').warning, svcRow(f, keyOf(fpg, 'PPFS-062')).status], ['', WARN_STALE, 'ktb-paid']);
  assert.deepEqual([caseOf(f, keyOf(fpg, 'PPFS-062')).open, notesOf(f, c1)], ['FALSE', ['ปิดจากข้อมูลต้นทาง']]);
});

test('an FY 2568 FPG inside the read window, over 180 days with no group: a KTB item, but no SVC row and no ktb-missing job in FY 2569', () => {
  const old = fpgVisit(P(44), '2025-08-15');
  const anc = ancVisit(P(45), '2026-03-12');
  const f = setup({ visits: [old, anc], fys: [2568, 2569] });
  let res = null;
  const resolve = G.ppKtbResolve_;
  G.ppKtbResolve_ = (items, opts) => { const r = resolve(items, opts); res = plain(r); return r; };
  let input;
  try { input = engineInput(() => assert.equal(sync(f).status, 'ok')); } finally { G.ppKtbResolve_ = resolve; }
  const key = keyOf(old, 'PPFS-062');
  // It went the KTB way and is ktb-missing there (2025-08-15 + 180 days is long past) …
  assert.ok(!input.services.some((s) => s._key === key));
  assert.deepEqual(res.rows.filter((r) => r.item.key === key).map((r) => r.status), ['ktb-missing']);
  assert.deepEqual(res.jobs.map((j) => j.item.key), [key]);
  // … but FY 2569 gets no row, job, case or count for it.
  assert.equal(svcRow(f, key), undefined);
  assert.deepEqual(live(f, 'SVC').map((x) => x.svc_key), [keyOf(anc, 'PPFS-001')]);
  assert.deepEqual(live(f, 'EXC').map((x) => x.type), ['unpaid']);
  assert.ok(!f.sheets.pp.CASES.some((c) => c.exc_type === 'ktb-missing'));
  assert.deepEqual([agg(f, 'cards').atRisk, counts(agg(f, 'ktb'))], [360, ZERO_KTB]);
});

// The result-slot columns of ea4b264 (the Sheets-era IRC-PP every installation already holds): SVC had no reason and
// no route. STM, EXC and AGG are given a column short here, so the test shows every kind gets the current header.
const OLD_SVC = ['run_id', 'svc_id', 'svc_key', 'case_id', 'date', 'month', 'fund', 'service', 'hn', 'cid', 'name', 'rep', 'seq', 'ref_source', 'expected', 'paid', 'status', 'rule', 'stm_ids'];

test('old-header result slots (A and B made before this branch) take the current header: route and reason survive both syncs', () => {
  const p1 = P(46), p2 = P(47), p3 = P(48);
  const fpg = fpgVisit(p1, '2026-08-10'); // 127 days before the clock: waiting
  const anc = ancVisit(p2, '2026-08-12', { rep: '690000502', seq: '5502' });
  const brca = visit({ ...p3, date: '2026-08-14', time: '1100', bh: [BH.brca], age: '40-00-00' }); // switched off by default
  const f = setup({ visits: [fpg, anc, brca], stm: [stmOf(p2, '2026-08-12', '690000502', '710502', 360, { seq: '5502' })] });
  const cols = plain(ev('PP_RESULT_COLUMNS'));
  const raw = f.svc.store('pp:raw');
  ['A', 'B'].forEach((slot) => {
    raw.ensureSheet('SVC_2569_' + slot, OLD_SVC);
    ['STM', 'EXC', 'AGG'].forEach((kind) => raw.ensureSheet(kind + '_2569_' + slot, cols[kind].slice(0, -1)));
  });
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  ['A', 'B'].forEach((slot) => {
    assert.equal(sync(f).status, 'ok');
    assert.equal(G.ppActiveSlot_(f.svc, 2569).slot, slot);
    ['SVC', 'STM', 'EXC', 'AGG'].forEach((kind) => {
      const rows = live(f, kind);
      if (rows.length) assert.deepEqual(Object.keys(rows[0]), cols[kind], kind + '_2569_' + slot);
    });
    const ktbRow = svcRow(f, keyOf(fpg, 'PPFS-062')), brcaRow = live(f, 'SVC').find((x) => x.hn === p3.hn);
    assert.deepEqual([ktbRow.status, ktbRow.route, brcaRow.route, brcaRow.reason], ['ktb-waiting', 'ktb', 'none', 'ชนิดนี้ตั้งค่าไม่นับ'], slot);
    // The month view: มูลค่าตามสิทธิ is the ANC alone, the KTB block holds the waiting FPG.
    const m = call(f, G, null, 'pp.dashboard', { fy: 2569, month: '2026-08' }).data;
    assert.equal(m.cards.expected, 360, slot);
    assert.deepEqual(m.ktb.waiting, { count: 1, amount: 40 }, slot);
    // The audit list carries the reason and the route.
    const list = call(f, G, claim, 'pp.services.list', { fy: 2569 }).data.rows;
    assert.deepEqual(list.filter((r) => r.route !== 'stm').map((r) => [r.route, r.reason]).sort(), [['ktb', ''], ['none', 'ชนิดนี้ตั้งค่าไม่นับ']], slot);
    // pp.verify refuses the KTB row.
    const stm = live(f, 'STM').find((x) => x.pp === '360');
    const r = call(f, G, claim, 'pp.verify.save', { fy: 2569, stmId: stm.stm_id, alloc: [{ svcId: ktbRow.svc_id, qty: 1, amount: 360 }], note: 'ตรวจแล้ว' });
    assert.deepEqual(r.error, { code: 'INVALID_INPUT', message: 'บริการนี้ไม่ได้จับคู่กับ Statement จึงยืนยันไม่ได้' }, slot);
  });
});
