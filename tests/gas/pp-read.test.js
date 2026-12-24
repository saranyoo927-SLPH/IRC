import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { PP_PII, assertNoPpPii } from '../helpers/pp.js';
import { BH, cid13, visit, ktbRow, dmisRep, ppFake, ppSlotReaders } from '../helpers/pp-data.js';
import { PP_VISITS, PP_STMROWS, PP_STM, stmOf } from '../fixtures/pp/visits.js';

const { ctx: G, ev } = loadGas();

// The fixture's visits and Statement rows in IRC-PP-DATA, with the FY 2569 seed prices (and those of `fys`).
const seeded = ({ visits = PP_VISITS, stm = PP_STMROWS, fys = [2569], now } = {}) => ppFake(G, { visits, stm, fys, now });
const { sync, live: slotRows } = ppSlotReaders(G);
const synced = (o) => { const f = seeded(o); sync(f); return f; };
const num = (v) => (v === '' || v === null || v === undefined ? 0 : Number(v));
const sum = (rows, k) => rows.reduce((a, r) => a + num(r[k]), 0);
const keysDeep = (v, out = new Set()) => {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { out.add(k); keysDeep(x, out); });
  return out;
};
const NOT_COUNTED = ['ineligible', 'paid-ineligible'];

test('pp dashboard: no-data, not-synced, then numbers from AGG', () => {
  const bare = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  assert.deepEqual(call(bare, G, null, 'pp.dashboard', { fy: 2569 }).data, { fy: 2569, empty: 'no-data', dataFys: [] });
  // Statement rows alone are no data to show.
  const stmOnly = seeded({ visits: [] });
  assert.deepEqual(call(stmOnly, G, null, 'pp.dashboard', { fy: 2569 }).data, { fy: 2569, empty: 'no-data', dataFys: [] });

  // the fixture's visits of FY 2570 are named; its one visit of FY 2568 is before the year filter's first FY
  const f = seeded();
  assert.deepEqual(call(f, G, null, 'pp.dashboard', { fy: 2569 }).data, { fy: 2569, empty: 'not-synced', dataFys: [2570] });

  const r = sync(f);
  assert.equal(r.status, 'ok');
  const d = call(f, G, null, 'pp.dashboard', { fy: 2569 });
  assert.equal(d.ok, true);
  const agg = (kind) => JSON.parse(slotRows(f, 'AGG').find((x) => x.kind === kind).value_json);
  assert.deepEqual(d.data.cards, agg('cards'));
  assert.deepEqual(d.data.months, agg('months'));
  assert.deepEqual(d.data.funds, agg('funds'));
  assert.deepEqual(d.data.services, agg('services'));
  assert.deepEqual(d.data.criteria, agg('criteria'));
  assert.deepEqual(d.data.criteria.byReason, [{ reason: 'ชนิดนี้ตั้งค่าไม่นับ', count: 1 }, { reason: 'อายุไม่อยู่ในเกณฑ์ (35–59 ปี)', count: 1 }]);
  assert.equal(d.data.syncedAt, G.ppActiveSlot_(f.svc, 2569).syncedAt);
  assert.deepEqual(d.data.lastRun, { status: 'ok', finished_at: f.sheets.pp.SYNC_LOG[0].finished_at });
  assert.ok(d.data.cards.paid > 0);
  assert.equal(d.data.staleSource, undefined);
  // Invalid input.
  assert.equal(call(f, G, null, 'pp.dashboard', { fy: 'x' }).ok, false);
  assert.equal(call(f, G, null, 'pp.dashboard', { fy: 2569, month: 'nope' }).ok, false);
});

test('pp dashboard: missingMonths are the finished FY months (up to last month, or the FY end) without imported visits', () => {
  // Today is 2026-12-15: FY 2569 is over, FY 2570 has run October to December so far; December is not over, so it
  // is not "missing" yet.
  const f = synced({ fys: [2569, 2570] });
  sync(f, 2570);
  const months = (fy) => call(f, G, null, 'pp.dashboard', { fy }).data.missingMonths;
  assert.deepEqual(months(2569), ['2025-10', '2026-06', '2026-08', '2026-09']);
  assert.deepEqual(months(2570), ['2026-11']);
  // A month view carries the same list.
  assert.deepEqual(call(f, G, null, 'pp.dashboard', { fy: 2569, month: '2025-11' }).data.missingMonths, months(2569));
  // No visits left: nothing is "missing", the slot is shown as stale.
  G.ppDataCommitWrites_(f.svc, [{ kind: 'VISITS', fy: 2570, rows: [] }], 'seed');
  const d = call(f, G, null, 'pp.dashboard', { fy: 2570 }).data;
  assert.deepEqual([d.missingMonths, d.staleSource], [[], true]);
});

test('pp dashboard and lists: an empty FY names the other FYs of the year filter that hold imported visits, newest first', () => {
  // Today is 2026-12-15, so the year filter offers 2570 and 2569 (CONFIG.FIRST_FY). The fixture holds visits in 2568, 2569, 2570.
  const f = seeded({ fys: [2569, 2570] });
  G.ppDataCommitWrites_(f.svc, [{ kind: 'VISITS', fy: 2570, rows: [] }], 'seed');
  const d = call(f, G, null, 'pp.dashboard', { fy: 2570 }).data;
  assert.deepEqual(d, { fy: 2570, empty: 'no-data', dataFys: [2569] });
  // 2568 is outside the year filter, and Statement rows alone are no imported data
  G.ppDataCommitWrites_(f.svc, [{ kind: 'STMROWS', fy: 2570, rows: PP_STMROWS.filter((r) => Number(r.fy) === 2569).map((r) => ({ ...r, fy: 2570 })) }], 'seed');
  assert.deepEqual(call(f, G, null, 'pp.dashboard', { fy: 2569 }).data, { fy: 2569, empty: 'not-synced', dataFys: [] });
  const t = loginAs(f, G, 'EXECUTIVE');
  for (const a of ['pp.services.list', 'pp.work.list']) {
    assert.deepEqual(call(f, G, t, a, { fy: 2570 }).data.dataFys, [2569], a);
    assert.deepEqual(call(f, G, t, a, { fy: 2569 }).data.dataFys, [], a);
  }
  // several FYs come newest first
  const late = ppFake(G, { visits: PP_VISITS, stm: [], fys: [2569, 2570], now: '2027-11-02T03:00:00Z' });
  assert.deepEqual(call(late, G, null, 'pp.dashboard', { fy: 2571 }).data.dataFys, [2570, 2569]);
  // a synced FY carries no dataFys
  const s = synced();
  assert.ok(!('dataFys' in call(s, G, null, 'pp.dashboard', { fy: 2569 }).data));
});

test('pp dashboard: stmN is the Statement rows the FY holds now (0 when none was imported)', () => {
  const f = synced();
  const held = G.ppDataOf_(G.ppSettings_(f.svc), 2569).stmN;
  assert.ok(held > 0);
  assert.equal(call(f, G, null, 'pp.dashboard', { fy: 2569 }).data.stmN, held);
  assert.equal(call(f, G, null, 'pp.dashboard', { fy: 2569, month: '2025-11' }).data.stmN, held);
  const none = synced({ stm: [] });
  assert.equal(call(none, G, null, 'pp.dashboard', { fy: 2569 }).data.stmN, 0);
});

test('ppDataMissingMonths_ leaves out the current month, by the Bangkok date', () => {
  const data = { visitsN: 3, months: { '2026-10': 3 } };
  assert.deepEqual(plain(G.ppDataMissingMonths_(data, 2570, '2026-12-15')), ['2026-11']);
  assert.deepEqual(plain(G.ppDataMissingMonths_(data, 2570, '2026-12-01')), ['2026-11']);
  assert.deepEqual(plain(G.ppDataMissingMonths_(data, 2570, '2026-11-30')), []);
  assert.deepEqual(plain(G.ppDataMissingMonths_(data, 2570, '2026-10-01')), []);
  // a finished FY: every month without visits, September included
  assert.deepEqual(plain(G.ppDataMissingMonths_({ visitsN: 1, months: { '2025-10': 1 } }, 2569, '2026-12-15')).slice(-2), ['2026-08', '2026-09']);
  // The run's clock: 00:30 on 1 December in Bangkok is still 30 November in UTC; December is the current month.
  const dec1 = seeded({ fys: [2570], now: '2026-12-01T00:30:00+07:00' });
  sync(dec1, 2570);
  assert.deepEqual(call(dec1, G, null, 'pp.dashboard', { fy: 2570 }).data.missingMonths, ['2026-11']);
  const nov30 = seeded({ fys: [2570], now: '2026-11-30T23:30:00+07:00' });
  sync(nov30, 2570);
  assert.deepEqual(call(nov30, G, null, 'pp.dashboard', { fy: 2570 }).data.missingMonths, []);
});

test('pp dashboard: a service\'s rate leaves its over-limit rows out (FY services and month view): rate 100, ineligible 1', () => {
  const who = { hn: '990000351', cid: '99003511', name: PP_PII[6] };
  const fpg = (date, time) => visit({ ...who, age: '40-00-00', date, time, bh: [BH.fpg], rep: '690000351' });
  const first = fpg('2026-03-05', '0900'), again = fpg('2026-03-20', '0900'); // the second: นับไปแล้ว (1 ครั้งต่อปีงบ)
  const f = synced({ visits: [first, again], stm: [stmOf(who, '2026-03-05', '690000351', '710351', 40)] });
  const rows = slotRows(f, 'SVC');
  assert.deepEqual(rows.map((r) => [r.date, r.status, r.route]).sort(), [['2026-03-05', 'paid', 'stm'], ['2026-03-20', 'ineligible', 'stm']]);
  const name = rows[0].service;
  const pick = (d) => d.services.find((x) => x.service === name);
  const fy = call(f, G, null, 'pp.dashboard', { fy: 2569 }).data;
  const month = call(f, G, null, 'pp.dashboard', { fy: 2569, month: '2026-03' }).data;
  [fy, month].forEach((d, i) => {
    const s = pick(d);
    assert.deepEqual([s.rate, s.ineligible, s.count], [100, 1, 2], i ? 'month' : 'FY');
    assert.equal(d.cards.matchRate, 100);
  });
});

test('pp dashboard: lastRun skips busy runs (a refused run is not a run)', () => {
  const f = synced();
  f.sheets.pp.SYNC_LOG.push({ run_id: 'zz', fy: '2569', trigger: 'nightly', by: 'system', started_at: 'x', finished_at: '2026-12-16T02:00:00+07:00', status: 'busy', slot: '', svc_rows: '0', stm_rows: '0', tabs_read: '0', tabs_skipped: '[]', warnings: '[]', ms: '1' });
  f.sheets.pp.SYNC_LOG.push({ run_id: 'yy', fy: '2570', trigger: 'nightly', by: 'system', started_at: 'x', finished_at: '2026-12-17T02:00:00+07:00', status: 'failed', slot: '', svc_rows: '0', stm_rows: '0', tabs_read: '0', tabs_skipped: '[]', warnings: '[]', ms: '1' });
  const d = call(f, G, null, 'pp.dashboard', { fy: 2569 }).data;
  assert.equal(d.lastRun.status, 'ok');
  f.sheets.pp.SYNC_LOG.push({ ...f.sheets.pp.SYNC_LOG[0], run_id: 'xx', status: 'failed', finished_at: '2026-12-18T02:00:00+07:00' });
  const d2 = call(f, G, null, 'pp.dashboard', { fy: 2569 }).data;
  assert.deepEqual(d2.lastRun, { status: 'failed', finished_at: '2026-12-18T02:00:00+07:00' });
});

test('pp dashboard: PUBLIC sees totals only (no per-person fields anywhere)', () => {
  const f = synced();
  const res = call(f, G, null, 'pp.dashboard', { fy: 2569 });
  assert.equal(res.ok, true);
  assertNoPpPii(res);
  const month = call(f, G, null, 'pp.dashboard', { fy: 2569, month: '2025-11' });
  assertNoPpPii(month);
  [res, month].forEach((r) => ['hn', 'cid', 'name', 'svc_ids', 'stm_ids', 'case_id'].forEach((k) => assert.ok(!keysDeep(r.data).has(k), k)));
});

test('pp dashboard: month filter recomputes from the active slot rows of that month; only counted STM-route rows make the rate', () => {
  const extra = visit({ hn: '990000301', cid: '99003011', name: PP_PII[5], date: '2025-11-20', time: '1000', bh: [BH.brca, BH.fpg], age: '70-00-00' });
  const f = synced({ visits: [...PP_VISITS, extra] });
  const fy = call(f, G, null, 'pp.dashboard', { fy: 2569 }).data;
  // The FY-level funds still carry alerts.
  assert.ok(fy.funds.some((x) => x.alert));
  const fyPrice = new Map(fy.services.map((x) => [x.service, x.price]));
  const seen = [];
  fy.months.map((m) => m.month).concat(['2026-04']).forEach((m) => {
    const all = slotRows(f, 'SVC').filter((r) => r.month === m);
    const svcM = all.filter((r) => r.route === 'stm');
    const counted = svcM.filter((r) => !NOT_COUNTED.includes(r.status));
    const stmM = slotRows(f, 'STM').filter((r) => r.month === m);
    const excM = slotRows(f, 'EXC').filter((r) => r.month === m);
    const d = call(f, G, null, 'pp.dashboard', { fy: 2569, month: m }).data;
    assert.equal(d.cards.expected, Math.round(sum(counted, 'expected') * 100) / 100, m);
    assert.equal(d.cards.paid, Math.round(sum(stmM, 'pp') * 100) / 100, m);
    const matched = counted.filter((r) => ['paid', 'partial', 'rep-confirmed', 'evidence-only'].includes(r.status)).length;
    assert.equal(d.cards.matchRate, counted.length ? matched / counted.length * 100 : 0, m);
    assert.equal(d.cards.atRisk, Math.round(sum(excM, 'risk') * 100) / 100, m);
    assert.equal(d.cards.critical, excM.filter((r) => r.level === 'critical').length, m);
    assert.deepEqual(Object.keys(d).sort(), ['cards', 'criteria', 'funds', 'fy', 'ktb', 'lastRun', 'missingMonths', 'months', 'services', 'stmN', 'syncedAt', 'syncedBy', 'warnings'], m);
    assert.equal(d.funds.reduce((a, x) => a + x.count, 0), counted.filter((r) => r.status !== 'evidence-only').length, m);
    assert.ok(d.funds.every((x) => x.alert === null), m);
    assert.equal(d.services.reduce((a, x) => a + x.count, 0), svcM.length, m);
    assert.equal(d.services.reduce((a, x) => a + x.ineligible, 0), all.filter((r) => NOT_COUNTED.includes(r.status)).length, m);
    d.services.forEach((x) => {
      assert.deepEqual(Object.keys(x).sort(), ['count', 'expected', 'ineligible', 'ktb', 'paid', 'paidIneligible', 'price', 'rate', 'service', 'topStatus'], m);
      // A month's service shows the PPFS price the FY summary gives its label.
      assert.equal(x.price, fyPrice.has(x.service) ? fyPrice.get(x.service) : null, x.service);
    });
    seen.push(...d.services);
  });
  assert.ok(seen.some((x) => x.price !== null) && seen.some((x) => x.price === null));
  // November holds an excluded and an ineligible item: neither moves the expected amount or the rate.
  const nov = call(f, G, null, 'pp.dashboard', { fy: 2569, month: '2025-11' }).data;
  assert.deepEqual([nov.cards.expected, nov.cards.matchRate], [360, 100]);
  assert.deepEqual(nov.services.find((x) => x.service === 'BRCA'), { service: 'BRCA', rate: 0, count: 0, expected: 0, paid: 0, topStatus: 'ineligible', price: null, ineligible: 1, ktb: 0, paidIneligible: 0 });
  // A month with no rows gives zeros, not an error.
  const empty = call(f, G, null, 'pp.dashboard', { fy: 2569, month: '2024-01' }).data;
  assert.deepEqual(empty.cards, { expected: 0, paid: 0, atRisk: 0, matchRate: 0, critical: 0 });
  assert.deepEqual([empty.funds, empty.services], [[], []]);
});

test('pp dashboard: ktb and warnings from the AGG; a month\'s ktb block from its KTB-route rows adds up to the FY\'s', () => {
  // Synthetic people with 13-digit ID numbers built at run time; DMIS with one active DKTP REP 34 days old (stale).
  const P = (n) => ({ hn: String(990500000 + n), cid: cid13('1', 990500 + n), name: PP_PII[5 + (n % 3)] });
  const fpg = (p, date, age = '40-00-00') => visit({ ...p, date, time: '0900', bh: [BH.fpg], age });
  const ktb = (p, date, o = {}) => ktbRow({ pid: p.cid, name: p.name, service_date: date, ...o });
  const visits = [
    fpg(P(1), '2026-01-10'), fpg(P(2), '2026-01-11'), fpg(P(3), '2026-02-12'), fpg(P(4), '2026-08-10'), fpg(P(5), '2026-02-13', '70-00-00'),
    visit({ ...P(6), date: '2026-03-02', time: '1000', bh: [BH.anc] }),
  ];
  const items = [
    ktb(P(1), '2026-01-10'), ktb(P(2), '2026-01-11', { status: 'ไม่ชดเชย', pay: '0', deny_code: 'KT005' }),
    ktb(P(7), '2026-03-20'), ktb(P(8), '2026-05-20', { status: 'ไม่ชดเชย', pay: '0', deny_code: 'KT099' }),
  ];
  const f = seeded({ visits, stm: [] });
  f.svc.props.set('DMIS_SPREADSHEET_ID', 'dmis-id');
  f.sheets.pp.KTB_MAP.push(...plain(G.ppKtbSeedRows_()));
  f.sheets.dmis.REPS.push(dmisRep({ rep_date: '2026-11-11' }));
  f.sheets.dmis.ITEMS_DKTP = items;
  sync(f);
  const stale = 'REP DKTP ล่าสุดใน Seamless For DMIS เก่ากว่า 1 เดือน ควรนำเข้า REP ใหม่ก่อนเชื่อผล ยังไม่พบใน KTB';
  const agg = (kind) => JSON.parse(slotRows(f, 'AGG').find((x) => x.kind === kind).value_json);
  const d = call(f, G, null, 'pp.dashboard', { fy: 2569 }).data;
  assert.deepEqual(d.ktb, agg('ktb'));
  assert.deepEqual(d.warnings, [stale]);
  const counts = (k) => [k.paid, k.denied, k.sso, k.waiting, k.missing, k.hosxpMissed, k.noRegistryMonth];
  // paid: P1 and the KTB-only P7 (March has the ANC visit); denied: P2; sso: the KTB-only P8 (May has no registry
  // row); waiting: P4 (127 days); missing: P3; P5 is outside the criteria.
  assert.deepEqual(counts(d.ktb), [{ count: 2, amount: 80 }, { count: 1 }, { count: 1 }, { count: 1, amount: 40 }, { count: 1, amount: 40 }, 1, 1]);

  // Each month's block counts its own rows; together they make the FY's. The read facts stay the run's.
  const total = counts(plain(G.ppKtbAgg_([], 2569, null, null)));
  const add = (a, b) => (typeof a === 'number' ? a + b : Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + b[k]])));
  ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'].forEach((m) => {
    const md = call(f, G, null, 'pp.dashboard', { fy: 2569, month: m }).data;
    assert.deepEqual([md.ktb.latestRepDate, md.ktb.stale, md.ktb.warning, md.warnings], ['2026-11-11', true, stale, [stale]], m);
    const rows = slotRows(f, 'SVC').filter((r) => r.month === m && r.route === 'ktb' && r.status.startsWith('ktb-'));
    assert.equal(md.services.reduce((a, x) => a + x.ktb, 0), rows.length, m);
    assert.equal(md.funds.reduce((a, x) => a + x.ktb, 0), rows.length, m);
    counts(md.ktb).forEach((v, i) => { total[i] = add(total[i], v); });
  });
  assert.deepEqual(total, counts(d.ktb));
  const jan = call(f, G, null, 'pp.dashboard', { fy: 2569, month: '2026-01' }).data;
  assert.deepEqual(jan.services.find((x) => x.ktb), { service: jan.services.find((x) => x.ktb).service, rate: 0, count: 2, expected: 0, paid: 0, topStatus: 'ktb-paid', price: 40, ineligible: 0, ktb: 2, paidIneligible: 0 });
  assert.deepEqual(jan.cards, { expected: 0, paid: 0, atRisk: 0, matchRate: 0, critical: 0 });
  assertNoPpPii(jan);

  // The status filter of the service list takes the KTB statuses.
  const exec = loginAs(f, G, 'EXECUTIVE');
  const missing = call(f, G, exec, 'pp.services.list', { fy: 2569, status: 'ktb-missing' }).data;
  assert.deepEqual([missing.total, missing.rows[0].route, missing.rows[0].expected], [1, 'ktb', 40]);

  // A slot written before the ktb AGG existed shows zeros and no warning.
  const old = synced();
  const live = slotRows(old, 'AGG');
  live.splice(live.findIndex((x) => x.kind === 'ktb'), 1);
  const od = call(old, G, null, 'pp.dashboard', { fy: 2569 }).data;
  assert.deepEqual([counts(od.ktb), od.warnings], [counts(plain(G.ppKtbAgg_([], 2569, null, null))), []]);
  assert.deepEqual(counts(od.ktb)[0], { count: 0, amount: 0 });
});

test('pp services: EXECUTIVE gets masked name/cid/hn; CLAIM_STAFF sees HN (view.hn)', () => {
  const f = synced();
  const exec = loginAs(f, G, 'EXECUTIVE'), staff = loginAs(f, G, 'CLAIM_STAFF');
  const e = call(f, G, exec, 'pp.services.list', { fy: 2569 });
  assert.equal(e.ok, true);
  assert.equal(e.data.total, slotRows(f, 'SVC').length);
  assertNoPpPii(e.data.rows);
  assert.ok(e.data.rows.every((r) => r.name.includes('*') && r.hn.includes('*')));
  const s = call(f, G, staff, 'pp.services.list', { fy: 2569 });
  assert.ok(s.data.rows.some((r) => r.hn === PP_PII[0]));
  assert.ok(s.data.rows.every((r) => !PP_PII.slice(5).some((n) => JSON.stringify(r).includes(n))), 'names stay masked');
  assert.ok(s.data.rows.every((r) => r.cid === '-' || r.cid.includes('*')));
  // PUBLIC cannot call it.
  assert.equal(call(f, G, null, 'pp.services.list', { fy: 2569 }).ok, false);
  assert.equal(call(f, G, null, 'pp.services.get', { fy: 2569, id: 'x' }).ok, false);
  // Before a sync there is nothing to list.
  const bare = seeded();
  const tok = loginAs(bare, G, 'EXECUTIVE');
  assert.deepEqual(call(bare, G, tok, 'pp.services.list', { fy: 2569 }).data, { rows: [], total: 0, page: 1, pages: 1, funds: [], months: [], pageSize: 100, empty: 'not-synced', dataFys: [2570] });
});

test('pp services: search by HN works for EXECUTIVE but rows stay masked', () => {
  const f = synced();
  const exec = loginAs(f, G, 'EXECUTIVE');
  const want = slotRows(f, 'SVC').filter((r) => r.hn === PP_PII[0]);
  assert.ok(want.length > 0);
  const r = call(f, G, exec, 'pp.services.list', { fy: 2569, q: PP_PII[0] });
  assert.equal(r.data.total, want.length);
  assertNoPpPii(r.data.rows);
  // Short HN is padded like the registry's; separators are ignored.
  assert.equal(call(f, G, exec, 'pp.services.list', { fy: 2569, q: 'HN ' + PP_PII[0].replace(/^0+/, '') }).data.total, want.length);
  // 13-digit ID number: exact match on the stored cid, built at runtime.
  const withCid = slotRows(f, 'SVC').find((x) => x.cid);
  assert.equal(withCid.cid.length, 13);
  const byCid = call(f, G, exec, 'pp.services.list', { fy: 2569, q: withCid.cid });
  assert.equal(byCid.data.total, slotRows(f, 'SVC').filter((x) => x.cid === withCid.cid).length);
  assert.ok(byCid.data.total > 0);
  assert.ok(!JSON.stringify(byCid).includes(withCid.cid));
  // Other lengths, or no digits, find nothing.
  assert.equal(call(f, G, exec, 'pp.services.list', { fy: 2569, q: withCid.cid.slice(0, 11) }).data.total, 0);
  assert.equal(call(f, G, exec, 'pp.services.list', { fy: 2569, q: 'abc' }).data.total, 0);
  assert.equal(call(f, G, exec, 'pp.services.list', { fy: 2569, q: '' }).data.total, slotRows(f, 'SVC').length);
});

test('pp services: filters fund/month/status and 100-row pages', () => {
  const many = [];
  for (let i = 0; i < 130; i++) {
    const day = String(1 + (i % 25)).padStart(2, '0');
    many.push(visit({ hn: '99' + String(100000 + i), cid: '', name: PP_PII[5], date: (i % 2 ? '2025-11-' : '2025-12-') + day, time: '0900', bh: [BH.anc] }));
  }
  const f = synced({ visits: many, stm: [PP_STM.paid] });
  const exec = loginAs(f, G, 'EXECUTIVE');
  const total = slotRows(f, 'SVC').length;
  assert.equal(total, 130);
  const p1 = call(f, G, exec, 'pp.services.list', { fy: 2569 }).data;
  const p2 = call(f, G, exec, 'pp.services.list', { fy: 2569, page: 2 }).data;
  assert.deepEqual([p1.rows.length, p1.total, p1.page, p1.pages, p2.rows.length, p2.page], [100, 130, 1, 2, 30, 2]);
  assert.equal(new Set([...p1.rows, ...p2.rows].map((r) => r.id)).size, 130);
  assert.deepEqual(p1.months, ['2025-11', '2025-12']);
  assert.equal(p1.funds.length, 1);
  const nov = call(f, G, exec, 'pp.services.list', { fy: 2569, month: '2025-11' }).data;
  assert.equal(nov.total, 65);
  assert.ok(nov.rows.every((r) => r.month === '2025-11'));
  assert.equal(call(f, G, exec, 'pp.services.list', { fy: 2569, fund: p1.funds[0], month: '2025-12' }).data.total, 65);
  assert.equal(call(f, G, exec, 'pp.services.list', { fy: 2569, fund: 'no-such' }).data.total, 0);
  const st = p1.rows[0].status;
  assert.equal(call(f, G, exec, 'pp.services.list', { fy: 2569, status: st }).data.total, slotRows(f, 'SVC').filter((r) => r.status === st).length);
  // Bad page or filter types.
  [0, -1, 1.5, '2'].forEach((page) => assert.equal(call(f, G, exec, 'pp.services.list', { fy: 2569, page }).ok, false, String(page)));
  assert.equal(call(f, G, exec, 'pp.services.list', { fy: 2569, fund: 5 }).ok, false);
});

test('pp services: the status filter takes any of PP_SVC_STATUSES and nothing else; rows carry reason and route', () => {
  const f = synced();
  const exec = loginAs(f, G, 'EXECUTIVE');
  const statuses = plain(ev('PP_SVC_STATUSES'));
  const rows = slotRows(f, 'SVC');
  statuses.forEach((s) => {
    const r = call(f, G, exec, 'pp.services.list', { fy: 2569, status: s });
    assert.equal(r.ok, true, s);
    assert.equal(r.data.total, rows.filter((x) => x.status === s).length, s);
  });
  const inel = call(f, G, exec, 'pp.services.list', { fy: 2569, status: 'ineligible' }).data.rows;
  assert.deepEqual(inel.map((r) => [r.reason, r.route]).sort(), [['ชนิดนี้ตั้งค่าไม่นับ', 'none'], ['อายุไม่อยู่ในเกณฑ์ (35–59 ปี)', 'stm']]);
  ['nope', 'PAID', 'allocated', 5].forEach((s) => assert.equal(call(f, G, exec, 'pp.services.list', { fy: 2569, status: s }).error.code, 'INVALID_INPUT', String(s)));
  const all = call(f, G, exec, 'pp.services.list', { fy: 2569 }).data.rows;
  assert.ok(all.every((r) => typeof r.reason === 'string' && ['stm', 'none'].includes(r.route)));
  const paid = all.find((r) => r.status === 'paid');
  assert.deepEqual([paid.reason, paid.route], ['', 'stm']);
});

test('pp services.get: masked service with its statements, rule, refSource and reason', () => {
  const f = synced();
  const staff = loginAs(f, G, 'CLAIM_STAFF');
  const row = slotRows(f, 'SVC').find((r) => r.stm_ids);
  const r = call(f, G, staff, 'pp.services.get', { fy: 2569, id: row.svc_id });
  assert.equal(r.ok, true);
  assertNoPpPii({ ...r.data, hn: '' });
  assert.equal(r.data.hn, row.hn);
  assert.equal(r.data.rule, row.rule);
  assert.equal(r.data.refSource, row.ref_source);
  assert.equal(r.data.reason, '');
  const stmIds = row.stm_ids.split(',');
  assert.equal(r.data.statements.length, stmIds.length);
  const stm = f.sheets.pp['STM_2569_' + G.ppActiveSlot_(f.svc, 2569).slot].find((x) => x.stm_id === stmIds[0]);
  assert.deepEqual(Object.keys(r.data.statements[0]).sort(), ['amount', 'date', 'pp', 'rep']);
  assert.deepEqual([r.data.statements[0].rep, r.data.statements[0].date, r.data.statements[0].pp], [stm.rep, stm.date, Number(stm.pp)]);
  // The reason an item is not counted comes with it.
  const age = slotRows(f, 'SVC').find((x) => x.status === 'ineligible' && x.route === 'stm');
  assert.equal(call(f, G, staff, 'pp.services.get', { fy: 2569, id: age.svc_id }).data.reason, 'อายุไม่อยู่ในเกณฑ์ (35–59 ปี)');
  assert.equal(call(f, G, staff, 'pp.services.get', { fy: 2569, id: 'nope' }).ok, false);
  assert.equal(call(f, G, staff, 'pp.services.get', { fy: 2569, id: 5 }).ok, false);
  const exec = loginAs(f, G, 'EXECUTIVE');
  assertNoPpPii(call(f, G, exec, 'pp.services.get', { fy: 2569, id: row.svc_id }));
});

test('pp read: cache key changes after a sync', () => {
  const f = synced();
  const exec = loginAs(f, G, 'EXECUTIVE');
  const run1 = G.ppActiveSlot_(f.svc, 2569).runId;
  const v1 = G.ppVersion_(f.svc);
  call(f, G, exec, 'pp.services.list', { fy: 2569 });
  assert.ok(f.cacheMap.has('pp:SVC:2569:' + run1 + ':n'));
  assert.deepEqual(plain(G.ppReadSlot_(f.svc, 2569, 'SVC')), plain(slotRows(f, 'SVC')));
  sync(f);
  const run2 = G.ppActiveSlot_(f.svc, 2569).runId;
  assert.notEqual(run1, run2);
  assert.notEqual(G.ppVersion_(f.svc), v1);
  call(f, G, exec, 'pp.services.list', { fy: 2569 });
  assert.ok(f.cacheMap.has('pp:SVC:2569:' + run2 + ':n'));
  assert.equal(G.ppReadSlot_(bareSvc(), 2569, 'SVC').length, 0);
});
function bareSvc() { return makeFakeSvc({ props: { PIN_PEPPER: 'pep' } }).svc; }

test('pp read: the slot cache is best effort, lives 600 s and skips a sheet over PP_CACHE_MAX_CHARS', () => {
  assert.equal(ev('CONFIG.PP_CACHE_MAX_CHARS'), 1000000);
  const f = synced();
  const exec = loginAs(f, G, 'EXECUTIVE');
  const key = (kind) => 'pp:' + kind + ':2569:' + G.ppActiveSlot_(f.svc, 2569).runId;
  assert.equal(call(f, G, exec, 'pp.services.list', { fy: 2569 }).ok, true);
  assert.equal(f.cacheMap.get(key('SVC') + ':n').exp - f.svc.clock.nowMs(), 600 * 1000);

  // A cache that refuses the put does not fail the read.
  const g = synced();
  const t = loginAs(g, G, 'EXECUTIVE');
  g.svc.cache.putAll = () => { throw new Error('cache full'); };
  const d = call(g, G, t, 'pp.services.list', { fy: 2569 });
  assert.equal(d.ok, true);
  assert.equal(d.data.total, slotRows(g, 'SVC').length);

  // A sheet whose JSON is over the cap is not cached: each request reads it from the sheet.
  const h = synced();
  const u = loginAs(h, G, 'EXECUTIVE');
  const big = slotRows(h, 'SVC');
  big.push({ ...big[0], svc_id: 'f'.repeat(16), service: 'x'.repeat(1000001) });
  let reads = 0;
  const store = h.svc.store;
  h.svc.store = (db) => {
    const s = store.call(h.svc, db);
    return db === 'pp:raw' ? { ...s, read: (name) => { if (name.startsWith('SVC_')) reads++; return s.read(name); } } : s;
  };
  const before = h.cacheMap.size;
  const r1 = call(h, G, u, 'pp.services.list', { fy: 2569 });
  const r2 = call(h, G, u, 'pp.services.list', { fy: 2569 });
  assert.equal(r1.ok, true);
  assert.equal(r2.data.total, big.length);
  assert.equal(reads, 2);
  assert.ok(![...h.cacheMap.keys()].some((k) => k.startsWith('pp:SVC:')), 'nothing of the big sheet in the cache');
  assert.ok(h.cacheMap.size >= before);
});

test('pp read: the cache keeps rows packed (column names once), so a sheet over the cap as objects still caches', () => {
  const h = synced();
  const u = loginAs(h, G, 'EXECUTIVE');
  const rows = slotRows(h, 'SVC');
  const cols = Object.keys(rows[0]);
  // copies of real rows until the objects' JSON passes the cap while the packed JSON stays under it
  const one = JSON.stringify(rows[0]).length;
  const packedOne = JSON.stringify(cols.map((k) => rows[0][k])).length;
  const n = Math.ceil(1000001 / one);
  assert.ok(n * packedOne + JSON.stringify(cols).length < 1000000, 'the test rows must fit when packed');
  for (let i = rows.length; i < n; i++) rows.push({ ...rows[0], svc_id: 's' + String(i).padStart(15, '0') });
  assert.ok(JSON.stringify(rows).length > 1000000);
  let reads = 0;
  const store = h.svc.store;
  h.svc.store = (db) => {
    const s = store.call(h.svc, db);
    return db === 'pp:raw' ? { ...s, read: (name) => { if (name.startsWith('SVC_')) reads++; return s.read(name); } } : s;
  };
  const first = plain(G.ppReadSlot_(h.svc, 2569, 'SVC'));
  const second = plain(G.ppReadSlot_(h.svc, 2569, 'SVC'));
  h.svc.store = store;
  assert.equal(reads, 1);
  assert.deepEqual(second, first);
  assert.deepEqual(second, plain(slotRows(h, 'SVC')));
  assert.equal(call(h, G, u, 'pp.services.list', { fy: 2569 }).data.total, rows.length);
});

test('pp read: no PII reaches the audit trail', () => {
  const f = synced();
  const exec = loginAs(f, G, 'EXECUTIVE');
  const hit = call(f, G, exec, 'pp.services.list', { fy: 2569, q: PP_PII[0] });
  call(f, G, exec, 'pp.services.get', { fy: 2569, id: hit.data.rows[0].id });
  assertNoPpPii(f.sheets.core.AUDIT);
});

test('pp dashboard: syncedBy is the trigger of the run behind the active slot', () => {
  const f = synced();
  assert.equal(call(f, G, null, 'pp.dashboard', { fy: 2569 }).data.syncedBy, 'manual');
  const row = f.sheets.pp.SYNC_LOG.find((r) => r.run_id === G.ppActiveSlot_(f.svc, 2569).runId);
  row.trigger = 'nightly';
  assert.equal(call(f, G, null, 'pp.dashboard', { fy: 2569 }).data.syncedBy, 'nightly');
  // a later failed run does not change who produced the live data
  f.sheets.pp.SYNC_LOG.push({ ...row, run_id: 'zz', trigger: 'manual', status: 'failed' });
  assert.equal(call(f, G, null, 'pp.dashboard', { fy: 2569 }).data.syncedBy, 'nightly');
  row.run_id = 'gone';
  assert.equal(call(f, G, null, 'pp.dashboard', { fy: 2569 }).data.syncedBy, '');
});

test('pp services.list: rows carry refSource (not PII) and the list has the data-time meta', () => {
  const f = synced();
  const exec = loginAs(f, G, 'EXECUTIVE');
  const d = call(f, G, exec, 'pp.services.list', { fy: 2569 }).data;
  const byId = Object.fromEntries(slotRows(f, 'SVC').map((r) => [r.svc_id, r.ref_source]));
  assert.ok(d.rows.length > 0);
  d.rows.forEach((r) => assert.equal(r.refSource, byId[r.id]));
  assert.equal(d.syncedAt, G.ppActiveSlot_(f.svc, 2569).syncedAt);
  assert.equal(d.syncedBy, 'manual');
  assert.equal(d.pageSize, 100);
  assert.ok(!('empty' in d));
  assert.ok(!JSON.stringify(d).includes('svc_key') && !JSON.stringify(d).includes('stm_key'));
});

test('pp lists: never-synced says not-synced, no imported visits says no-data (services and work)', () => {
  const bare = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  const t1 = loginAs(bare, G, 'EXECUTIVE');
  for (const a of ['pp.services.list', 'pp.work.list']) {
    const d = call(bare, G, t1, a, { fy: 2569 }).data;
    assert.equal(d.empty, 'no-data', a);
    assert.equal(d.pageSize, 100);
    assert.ok(!('syncedAt' in d));
  }
  const cfg = seeded();
  const t2 = loginAs(cfg, G, 'EXECUTIVE');
  for (const a of ['pp.services.list', 'pp.work.list']) assert.equal(call(cfg, G, t2, a, { fy: 2569 }).data.empty, 'not-synced', a);
  // Statement rows without visits are no data.
  const stmOnly = seeded({ visits: [] });
  const t4 = loginAs(stmOnly, G, 'EXECUTIVE');
  for (const a of ['pp.services.list', 'pp.work.list']) assert.equal(call(stmOnly, G, t4, a, { fy: 2569 }).data.empty, 'no-data', a);
  const f = synced();
  const t3 = loginAs(f, G, 'EXECUTIVE');
  const at = G.ppActiveSlot_(f.svc, 2569).syncedAt;
  for (const a of ['pp.services.list', 'pp.work.list']) {
    const d = call(f, G, t3, a, { fy: 2569 }).data;
    assert.equal(d.syncedAt, at, a);
    assert.equal(d.syncedBy, 'manual', a);
    assert.ok(!('empty' in d), a);
  }
  // A live slot is shown even after the FY's visits are removed.
  G.ppDataCommitWrites_(f.svc, [{ kind: 'VISITS', fy: 2569, rows: [] }], 'seed');
  assert.ok(!('empty' in call(f, G, t3, 'pp.work.list', { fy: 2569 }).data));
  const d = call(f, G, null, 'pp.dashboard', { fy: 2569 }).data;
  assert.ok(!('empty' in d));
  assert.equal(d.staleSource, true);
});
