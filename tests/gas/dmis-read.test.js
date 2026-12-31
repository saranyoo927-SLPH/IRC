import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadGas } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { billBody } from '../fixtures/bill.js';
import { loginAs, call, importRep, seedDmis } from '../helpers/dmis.js';
import { PEOPLE, REPS } from '../fixtures/dmis/reps.js';
import tlmFx from '../fixtures/tlm-upstream.js';

const { ctx: G } = loadGas();

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, (msg || '') + ' ' + a + ' != ' + b);
const okData = (r) => { assert.equal(r.ok, true, JSON.stringify(r.error)); return r.data; };
const imp = (f, t, key) => assert.equal(importRep(f, G, t, REPS[key]).ok, true, 'import ' + key);
const card = (data, code) => data.cards.find((c) => c.code === code);

// A, B, C (DMTB) and D (DNAP) imported through the real actions.
function setup(extra = {}) {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, ...extra });
  seedDmis(f, G, []);
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  ['A', 'B', 'C', 'D'].forEach((k) => imp(f, claim, k));
  return { f, claim };
}

test('dmis.funds fy 2570', () => {
  const { f, claim } = setup();
  const d = okData(call(f, G, claim, 'dmis.funds', { fy: 2570 }));
  assert.equal(d.fy, 2570);
  assert.equal(d.cards[0].code, 'OVERVIEW');
  assert.deepEqual(d.cards.slice(1).map((c) => c.code), ['DCKD', 'DDSA', 'DTTM', 'DMOR', 'DMTB', 'DTDT', 'DKTP', 'DNAP']);
  const o = card(d, 'OVERVIEW');
  assert.deepEqual([o.repCount, o.itemCount, o.claim, o.pay, o.deny, o.openCount, o.openAmount, o.recovered, o.hasData],
    [2, 5, 1920, 820, 1100, 2, 1100, 300, true]);
  near(o.pct, 42.708333);
  const t = card(d, 'DMTB');
  assert.deepEqual([t.repCount, t.itemCount, t.claim, t.pay, t.deny, t.openCount, t.openAmount, t.recovered],
    [1, 3, 420, 320, 100, 1, 100, 300]);
  near(t.pct, 76.190476);
  assert.equal(t.name, 'วัณโรค');
  const n = card(d, 'DNAP');
  assert.deepEqual([n.claim, n.pay, n.deny, n.openCount, n.openAmount, n.recovered], [1500, 500, 1000, 1, 1000, 0]);
  near(n.pct, 33.333333);
  const k = card(d, 'DCKD');
  assert.deepEqual([k.hasData, k.pct, k.claim, k.repCount, k.itemCount], [false, null, 0, 0, 0]);
});

test('dmis.funds fy 2569 and PUBLIC access', () => {
  const { f } = setup();
  const d = okData(call(f, G, undefined, 'dmis.funds', { fy: 2569 }));
  const t = card(d, 'DMTB');
  assert.deepEqual([t.repCount, t.itemCount, t.claim, t.pay, t.recovered], [2, 7, 840, 20, 200]);
  near(t.pct, 2.380952);
  ['x', 2499, 2701, undefined, 'all'].forEach((fy) => assert.equal(call(f, G, undefined, 'dmis.funds', { fy }).error.code, 'INVALID_INPUT', String(fy)));
});

test('parsers', () => {
  assert.equal(G.dmisParseFy_('2570'), 2570);
  assert.throws(() => G.dmisParseFy_(2570.5));
  assert.equal(G.dmisParseFund_('OVERVIEW'), 'OVERVIEW');
  assert.equal(G.dmisParseFund_('DMTB', { allowOverview: false }), 'DMTB');
  assert.throws(() => G.dmisParseFund_('OVERVIEW', { allowOverview: false }));
  ['dmtb', 'D', 'DMTB9', '', 5, null].forEach((v) => assert.throws(() => G.dmisParseFund_(v), String(v)));
});

test('stale importing REP is invisible everywhere', () => {
  const { f, claim } = setup();
  const snap = () => ({
    funds: okData(call(f, G, claim, 'dmis.funds', { fy: 2570 })),
    dash: okData(call(f, G, claim, 'dmis.dashboard', { fy: 2570, fund: 'OVERVIEW' })),
    dmtb: okData(call(f, G, claim, 'dmis.dashboard', { fy: 2570, fund: 'DMTB' })),
    reps: okData(call(f, G, claim, 'dmis.reps', { fy: 2570, fund: 'OVERVIEW' })),
    items: okData(call(f, G, claim, 'dmis.items', { fund: 'OVERVIEW' })),
    names: okData(call(f, G, claim, 'dmis.itemNames', { fund: 'OVERVIEW' })),
    cases: okData(call(f, G, claim, 'dmis.cases.list', { fund: 'OVERVIEW', fy: 2570 })),
    home: okData(call(f, G, undefined, 'home.summary', { fy: 2570 })).cards.DMIS,
  });
  const before = snap();
  const ver = f.svc.props.get('DMIS_VER');
  const def = REPS.E;
  const begin = call(f, G, claim, 'dmis.importBegin', { rep: def.rep, denyCodes: def.denyCodes, fileName: 'E.xls', rowCount: def.items.length });
  assert.equal(begin.ok, true);
  const chunk = call(f, G, claim, 'dmis.importChunk', { importId: begin.data.importId, seq: 0, rows: def.items });
  assert.equal(chunk.ok, true);
  assert.equal(f.svc.props.get('DMIS_VER'), ver);
  assert.ok(f.sheets.dmis.REPS.some((r) => r.rep_no === def.rep.rep_no && r.state === 'importing'));
  assert.ok(f.sheets.dmis.ITEMS_DMTB.some((r) => r.rep_no === def.rep.rep_no));
  // An AGG row of the importing REP with a name no active REP has: it must not reach the รายการ suggestions.
  const planted = 'รายการของ REP ที่ยังนำเข้าไม่เสร็จ';
  f.sheets.dmis.AGG.push({ rep_no: def.rep.rep_no, fund: 'DMTB', fy: '2570', rep_month: '2026-12', dimension: 'item', key: planted, n: '9', claim: '0', pay: '0', deny: '0' });
  assert.deepEqual(snap(), before);
  // Fresh computations (no cache) agree too.
  [...f.cacheMap.keys()].filter((k) => /^(dmis|home):/.test(k)).forEach((k) => f.cacheMap.delete(k));
  assert.deepEqual(snap(), before);
  assert.ok(!okData(call(f, G, claim, 'dmis.itemNames', { fund: 'OVERVIEW' })).names.includes(planted));
  const s = okData(call(f, G, claim, 'dmis.search', { q: def.rep.rep_no }));
  assert.deepEqual(s.results, []);
});

test('dmis.dashboard DMTB fy 2569', () => {
  const { f } = setup();
  const d = okData(call(f, G, undefined, 'dmis.dashboard', { fy: 2569, fund: 'DMTB' }));
  assert.equal(d.fund, 'DMTB'); assert.equal(d.fy, 2569);
  assert.equal(d.monthly.length, 12);
  d.monthly.forEach((m, i) => {
    if (i === 10) assert.deepEqual([m.monthKey, m.pay, m.deny], ['2026-08', 20, 520]);
    else if (i === 11) assert.deepEqual([m.monthKey, m.pay, m.deny], ['2026-09', 0, 300]);
    else assert.deepEqual([m.pay, m.deny], [null, null], 'slot ' + i);
  });
  assert.equal(d.monthly[0].monthKey, '2025-10');
  assert.equal(d.monthly[3].monthKey, '2026-01');
  assert.deepEqual(d.topDeny.map((x) => [x.code, x.n, x.amount]), [['TB305', 2, 600], ['TB301', 1, 200], ['TB104', 1, 20], ['KT099', 1, 0]]);
  assert.deepEqual(d.topDeny.map((x) => x.fixable), [true, true, false, false]);
  assert.equal(d.topDeny[0].description, 'ไม่พบผลตรวจ');
  const cr = Object.fromEntries(d.codeResults.map((c) => [c.code, c]));
  assert.deepEqual(d.codeResults.map((c) => c.code), ['TB305', 'TB301']); // KT099 is unfixable: no row
  assert.deepEqual([cr.TB305.cases, cr.TB305.amount, cr.TB305.resubmitted, cr.TB305.paidAfter, cr.TB305.successPct, cr.TB305.warn], [1, 300, 1, 1, 100, false]);
  assert.deepEqual([cr.TB301.cases, cr.TB301.amount, cr.TB301.resubmitted, cr.TB301.paidAfter, cr.TB301.successPct], [1, 200, 1, 1, 100]);
  assert.deepEqual([d.kpi.claim, d.kpi.pay, d.kpi.deny, d.kpi.netPay, d.kpi.openCount, d.kpi.recovered], [840, 20, 820, 20, 1, 300 + 200 - 300]);
  near(d.kpi.pct, 2.380952);
  assert.equal(d.byRight.length > 0, true);
  assert.ok(d.byItem.length <= 20);
  assert.equal(call(f, G, undefined, 'dmis.dashboard', { fy: 2569, fund: 'bad' }).error.code, 'INVALID_INPUT');
});

test('codeResults follows the fixable flag saved in settings', () => {
  const { f } = setup();
  const admin = loginAs(f, G, 'ADMIN');
  const codes = () => okData(call(f, G, undefined, 'dmis.dashboard', { fy: 2569, fund: 'DMTB' })).codeResults.map((c) => c.code);
  const save = (code, fixable) => okData(call(f, G, admin, 'dmis.settings.saveCode', { code, fixable }));
  assert.deepEqual(codes(), ['TB305', 'TB301']);
  save('TB305', 'N');
  assert.deepEqual(codes(), ['TB301']);
  save('KT099', 'Y');
  assert.deepEqual(codes(), ['TB301', 'KT099']);
});

test('dmis.compare 2570 vs 2569 OVERVIEW', () => {
  const { f } = setup();
  const d = okData(call(f, G, undefined, 'dmis.compare', { fy: 2570, baseFy: 2569 }));
  assert.equal(d.months.length, 12); assert.equal(d.months[0], 'ต.ค.'); assert.equal(d.months[11], 'ก.ย.');
  assert.equal(d.series.fy[0], 320); assert.equal(d.series.fy[1], 500);
  d.series.fy.forEach((v, i) => { if (i > 1) assert.equal(v, null, 'fy ' + i); });
  assert.equal(d.series.base[10], 20); assert.equal(d.series.base[11], 0);
  d.series.base.forEach((v, i) => { if (i < 10) assert.equal(v, null, 'base ' + i); });
  const m = d.byFund.find((x) => x.code === 'DMTB');
  assert.deepEqual([m.fy.claim, m.fy.pay, m.base.claim, m.base.pay], [420, 320, 840, 20]);
  near(m.fy.pct, 76.190476); near(m.base.pct, 2.380952);
  assert.equal(d.byFund.find((x) => x.code === 'DCKD').fy.pct, null);
});

test('dmis.reps needs VIEWER; appeal columns present', () => {
  const { f } = setup();
  assert.equal(call(f, G, undefined, 'dmis.reps', { fy: 2569, fund: 'DMTB' }).error.code, 'AUTH_REQUIRED');
  const viewer = loginAs(f, G, 'VIEWER');
  const d = okData(call(f, G, viewer, 'dmis.reps', { fy: 2569, fund: 'DMTB' }));
  assert.deepEqual(d.rows.map((r) => r.rep_no), [REPS.B.rep.rep_no, REPS.A.rep.rep_no]);
  const a = d.rows[1];
  assert.equal(a.normal_claim, 540); assert.equal(a.appeal_add, 0); assert.equal(a.appeal_recall_n, 0); assert.equal(a.netPay, 20);
  assert.equal(typeof a.normal_pay, 'number');
  near(a.pct, 3.703704);
  assert.equal(Object.keys(a).filter((k) => k.startsWith('appeal_')).length, 12);
  assert.equal(Object.keys(a).filter((k) => k.startsWith('normal_')).length, 6);
});

test('dmis.codes lists funds and codes', () => {
  const { f } = setup();
  const d = okData(call(f, G, undefined, 'dmis.codes', {}));
  assert.equal(d.funds.length, 8);
  assert.deepEqual(d.codes.find((c) => c.code === 'TB104'), { code: 'TB104', description: 'เคยจ่ายแล้ว', fixable: false });
  assert.deepEqual(d.codes.find((c) => c.code === 'TB305'), { code: 'TB305', description: 'ไม่พบผลตรวจ', fixable: true });
});

test('dmis.items masking + DNAP gate + paging + audit without query', () => {
  const { f, claim } = setup();
  const exec = loginAs(f, G, 'EXECUTIVE');
  const r = call(f, G, exec, 'dmis.items', { fund: 'OVERVIEW' });
  const d = okData(r);
  assert.equal(r.meta.masked, true);
  assert.equal(d.total, 10); assert.equal(d.rows.length, 10); assert.equal(d.pageSize, 100);
  assert.ok(d.rows.every((x) => !x.pid.startsWith('ANTIHIV')));
  const json = JSON.stringify(r);
  Object.values(PEOPLE).forEach((p) => {
    assert.ok(!json.includes(p.pid), p.pid);
    if (p.name) assert.ok(!json.includes(p.name), p.name);
  });
  ['case_key', 'import_id', '|'].forEach((s) => assert.ok(!json.includes(s), s));
  assert.deepEqual(Object.keys(d.rows[0]).sort(), ['add', 'an', 'claim', 'deny', 'deny_code', 'hn', 'item', 'pay', 'pid', 'name', 'recall',
    'rep_no', 'right', 'service_date', 'status', 'stm_note', 'trans_id'].sort());
  // newest REP first, sheet order within a REP
  assert.equal(d.rows[0].rep_no, REPS.C.rep.rep_no);
  assert.equal(d.rows[0].trans_id, REPS.C.items[0].trans_id);
  assert.equal(d.rows[3].rep_no, REPS.B.rep.rep_no);

  const aud = okData(call(f, G, loginAs(f, G, 'AUDITOR'), 'dmis.items', { fund: 'DMTB' }));
  assert.ok(aud.rows.every((x) => x.hn === ''));
  assert.equal(d.rows[0].hn, '-');

  assert.equal(call(f, G, exec, 'dmis.items', { fund: 'DNAP' }).error.code, 'FORBIDDEN');
  const dn = okData(call(f, G, claim, 'dmis.items', { fund: 'DNAP' }));
  assert.equal(dn.total, 2);
  assert.equal(okData(call(f, G, claim, 'dmis.items', { fund: 'OVERVIEW' })).total, 12);

  const q = okData(call(f, G, exec, 'dmis.items', { fund: 'OVERVIEW', q: PEOPLE.P2.pid }));
  assert.equal(q.total, 3);
  assert.deepEqual(q.rows.map((x) => x.trans_id), [REPS.C.items[0].trans_id, REPS.B.items[0].trans_id, REPS.A.items[2].trans_id]);
  assert.equal(okData(call(f, G, exec, 'dmis.items', { q: PEOPLE.P2.pid.slice(0, 8) })).total, 0);
  assert.equal(okData(call(f, G, exec, 'dmis.items', { q: REPS.C.items[1].trans_id })).total, 1);

  // filters
  assert.equal(okData(call(f, G, exec, 'dmis.items', { fund: 'DMTB', rep: REPS.B.rep.rep_no })).total, 3);
  assert.equal(okData(call(f, G, exec, 'dmis.items', { fund: 'DMTB', status: 'ชดเชย' })).total, 3);
  assert.equal(okData(call(f, G, exec, 'dmis.items', { fund: 'DMTB', code: 'TB305' })).total, 2);
  assert.equal(okData(call(f, G, exec, 'dmis.items', { fund: 'DMTB', right: 'WEL' })).total, 1);
  assert.equal(okData(call(f, G, exec, 'dmis.items', { fund: 'DMTB', from: '2026-08-05', to: '2026-08-07' })).total, 5);
  ['x', 1].forEach((v) => assert.equal(call(f, G, exec, 'dmis.items', { status: v }).error.code, 'INVALID_INPUT'));
  assert.equal(call(f, G, exec, 'dmis.items', { page: 0 }).error.code, 'INVALID_INPUT');
  assert.equal(call(f, G, exec, 'dmis.items', { from: '2026-13-40' }).error.code, 'INVALID_INPUT');

  // paging
  vm.runInContext('CONFIG.DMIS_PAGE_SIZE = 4', G);
  try {
    const p1 = okData(call(f, G, exec, 'dmis.items', { fund: 'DMTB', page: 1 }));
    const p3 = okData(call(f, G, exec, 'dmis.items', { fund: 'DMTB', page: 3 }));
    assert.deepEqual([p1.rows.length, p1.total, p1.pageSize, p3.rows.length, p3.page], [4, 10, 4, 2, 3]);
  } finally { vm.runInContext('CONFIG.DMIS_PAGE_SIZE = 100', G); }

  const audit = f.sheets.core.AUDIT.filter((a) => a.module === 'dmis.items' && a.username === 'exec1');
  assert.ok(audit.length > 0);
  assert.ok(audit.every((a) => a.action === 'view.individual'));
  assert.deepEqual(JSON.parse(audit[0].detail), { rep: '', page: 1, hasQuery: false });
  assert.ok(audit.some((a) => JSON.parse(a.detail).hasQuery === true));
  const allAudit = JSON.stringify(f.sheets.core.AUDIT);
  assert.ok(!allAudit.includes(PEOPLE.P2.pid) && !allAudit.includes(REPS.C.items[1].trans_id));
});

test('dmis.search: REP prefix, exact trans_id, exact PID only, DNAP gated', () => {
  const { f, claim } = setup();
  const exec = loginAs(f, G, 'EXECUTIVE');
  const r1 = okData(call(f, G, exec, 'dmis.search', { q: 'dmtb6909' }));
  assert.deepEqual(r1.results, [{ kind: 'rep', rep_no: REPS.B.rep.rep_no, fund: 'DMTB', rep_date: '2026-09-15' }]);
  assert.equal(okData(call(f, G, exec, 'dmis.search', { q: 'DMTB6909' })).results.length, 1);
  const c2 = REPS.C.items[1];
  const r2 = okData(call(f, G, exec, 'dmis.search', { q: ' ' + c2.trans_id + ' ' }));
  assert.deepEqual(r2.results, [{ kind: 'item', rep_no: REPS.C.rep.rep_no, trans_id: c2.trans_id, fund: 'DMTB',
    pid: G.maskId_(c2.pid), service_date: '2026-10-02', item: 'ค่าบริการ' }]);
  assert.ok(!JSON.stringify(r2).includes(c2.pid));
  assert.equal(okData(call(f, G, exec, 'dmis.search', { q: '90000000000' })).results.length, 0);
  assert.equal(okData(call(f, G, exec, 'dmis.search', { q: PEOPLE.P2.pid.slice(0, 10) })).results.length, 0);
  const byPid = okData(call(f, G, exec, 'dmis.search', { q: PEOPLE.P2.pid }));
  assert.equal(byPid.results.length, 3);
  assert.ok(byPid.results.every((x) => x.kind === 'item' && x.pid !== PEOPLE.P2.pid));
  assert.equal(okData(call(f, G, exec, 'dmis.search', { q: 'abc' })).results.length, 0);
  assert.equal(okData(call(f, G, exec, 'dmis.search', {})).results.length, 0);
  assert.equal(call(f, G, exec, 'dmis.search', { q: 5 }).error.code, 'INVALID_INPUT');

  const nq = PEOPLE.N1.pid;
  assert.equal(okData(call(f, G, exec, 'dmis.search', { q: nq })).results.length, 0);
  assert.equal(okData(call(f, G, exec, 'dmis.search', { q: REPS.D.rep.rep_no })).results.length, 0);
  assert.equal(okData(call(f, G, claim, 'dmis.search', { q: nq })).results.length, 2);
  assert.equal(okData(call(f, G, claim, 'dmis.search', { q: REPS.D.rep.rep_no })).results.length, 1);
  assert.equal(okData(call(f, G, claim, 'dmis.search', { q: REPS.D.items[0].trans_id })).results.length, 1);

  const audit = f.sheets.core.AUDIT.filter((a) => a.action === 'search');
  assert.ok(audit.length >= 5);
  audit.forEach((a) => { assert.equal(a.module, 'dmis'); assert.deepEqual(Object.keys(JSON.parse(a.detail)).sort(), ['hasQuery', 'results']); });
  assert.deepEqual(JSON.parse(audit[0].detail), { hasQuery: true, results: 1 });
  const text = JSON.stringify(f.sheets.core.AUDIT);
  assert.ok(!JSON.stringify(audit).includes('DMTB6909'));
  [PEOPLE.P2.pid, nq, c2.trans_id].forEach((s) => assert.ok(!text.includes(s), s));
});

test('cache: second call cached, version bump invalidates', () => {
  const { f, claim } = setup();
  const first = call(f, G, undefined, 'dmis.funds', { fy: 2570 });
  assert.equal(first.meta.cachedAt, null);
  const second = call(f, G, undefined, 'dmis.funds', { fy: 2570 });
  assert.equal(second.meta.cachedAt, '2026-12-15T10:00:00+07:00');
  assert.deepEqual(second.data, first.data);
  f.setNow('2026-12-15T10:05:00+07:00');
  assert.equal(call(f, G, undefined, 'dmis.funds', { fy: 2570 }).meta.cachedAt, '2026-12-15T10:00:00+07:00');
  assert.equal(call(f, G, undefined, 'dmis.funds', { fy: 2569 }).meta.cachedAt, null);
  f.setNow('2026-12-15T10:10:01+07:00');
  assert.equal(call(f, G, undefined, 'dmis.funds', { fy: 2570 }).meta.cachedAt, null);

  const id = okData(call(f, G, claim, 'dmis.cases.list', { fund: 'DMTB', state: 'TODO' })).rows[0].id;
  assert.equal(call(f, G, undefined, 'dmis.funds', { fy: 2570 }).meta.cachedAt === null, false);
  assert.equal(call(f, G, claim, 'dmis.cases.update', { id, note: 'ติดตามแล้ว' }).ok, true);
  assert.equal(call(f, G, undefined, 'dmis.funds', { fy: 2570 }).meta.cachedAt, null);
  assert.equal(call(f, G, undefined, 'dmis.funds', { fy: 2570 }).meta.cachedAt === null, false);
});

test('home.summary includes DMIS card and refreshes after import', () => {
  const { f, claim } = setup({ fetch: (url) => ({ status: 200, text: JSON.stringify(String(url).includes('action=all') ? billBody : tlmFx) }) });
  const r = call(f, G, undefined, 'home.summary', { fy: 2570 });
  const c = okData(r).cards.DMIS;
  assert.equal(c.state, 'ok');
  assert.equal(c.badge.label, 'ชดเชย'); assert.equal(c.badge.unit, '%'); near(c.badge.value, 42.708333);
  assert.deepEqual(c.metrics[0], { label: 'ชดเชย', value: 820, unit: 'บาท' });
  assert.deepEqual(c.metrics[1], { label: 'REP · รายการ', value: 2, unit: 'REP', value2: 5, unit2: 'รายการ' });
  assert.equal(okData(call(f, G, undefined, 'home.summary', { fy: 2570 })).cards.DMIS.metrics[1].value, 2);
  assert.ok([...f.cacheMap.keys()].some((k) => k.startsWith('home:2570:' + f.svc.props.get('DMIS_VER') + ':')));
  imp(f, claim, 'F');
  const after = okData(call(f, G, undefined, 'home.summary', { fy: 2570 })).cards.DMIS;
  assert.equal(after.metrics[1].value, 3); assert.equal(after.metrics[1].value2, 6);
  assert.deepEqual(okData(call(f, G, undefined, 'home.summary', { fy: 2571 })).cards.DMIS, { state: 'nodata' });
});

test('permission table for every individual-level DMIS action', () => {
  const { f, claim } = setup();
  const viewer = loginAs(f, G, 'VIEWER');
  const exec = loginAs(f, G, 'EXECUTIVE');
  const id = okData(call(f, G, claim, 'dmis.cases.list', { fund: 'DMTB' })).rows[0].id;
  [['dmis.items', {}], ['dmis.itemNames', {}], ['dmis.search', { q: 'DMTB' }], ['dmis.cases.list', {}], ['dmis.cases.history', { id }]].forEach(([action, p]) => {
    assert.equal(call(f, G, undefined, action, p).error.code, 'AUTH_REQUIRED', action);
    assert.equal(call(f, G, viewer, action, p).error.code, 'FORBIDDEN', action);
    const r = call(f, G, exec, action, p);
    assert.equal(r.ok, true, action + JSON.stringify(r.error));
    assert.equal(r.meta.masked, true, action);
  });
});

test('dmis.items: rep filter must be a REP number; AUDIT never echoes free text', () => {
  const { f } = setup();
  const exec = loginAs(f, G, 'EXECUTIVE');
  const pid = PEOPLE.P2.pid;
  const r = call(f, G, exec, 'dmis.items', { fund: 'OVERVIEW', rep: pid });
  assert.equal(r.error.code, 'INVALID_INPUT');
  assert.equal(r.error.message, 'เลข REP ไม่ถูกต้อง');
  assert.equal(call(f, G, exec, 'dmis.items', { rep: 'xyz' }).error.code, 'INVALID_INPUT');
  okData(call(f, G, exec, 'dmis.items', { q: pid, code: pid, right: pid }));
  okData(call(f, G, exec, 'dmis.items', { fund: 'DMTB', rep: REPS.B.rep.rep_no }));
  const allAudit = JSON.stringify(f.sheets.core.AUDIT);
  assert.ok(!allAudit.includes(pid), 'PID in AUDIT');
  assert.ok(!JSON.stringify(r).includes(pid), 'PID in error');
});

test('dmis.items: item filter matches part of the name, any case, any spacing', () => {
  const { f, claim } = setup();
  const exec = loginAs(f, G, 'EXECUTIVE');
  const total = (who, p) => okData(call(f, G, who, 'dmis.items', p)).total;
  assert.equal(total(exec, { fund: 'DMTB', item: 'ค่ายา' }), 4);
  assert.equal(total(exec, { fund: 'DMTB', item: 'afb' }), 3);
  assert.equal(total(exec, { fund: 'DMTB', item: ' เสมหะ  AFB ' }), 3); // A[1] is stored as 'ตรวจเสมหะ  AFB'
  const paid = okData(call(f, G, exec, 'dmis.items', { fund: 'DMTB', item: 'ค่ายา', status: 'ชดเชย' }));
  assert.deepEqual(paid.rows.map((x) => x.trans_id), [REPS.C.items[0].trans_id]);
  assert.equal(total(exec, { fund: 'OVERVIEW', item: 'ยา' }), 4); // DNAP hidden
  assert.equal(total(claim, { fund: 'OVERVIEW', item: 'ยา' }), 5); // + ยาต้านไวรัส
  assert.equal(total(exec, { fund: 'DMTB', item: '   ' }), 10);
  assert.equal(total(exec, { fund: 'DMTB', item: 'ค่า.ยา' }), 0);
  assert.equal(total(exec, { fund: 'DMTB', item: '.' }), 0); // a RegExp would match all 10 rows
  assert.equal(total(exec, { fund: 'DMTB', item: '(' }), 0); // a RegExp would throw
  assert.equal(total(exec, { fund: 'DMTB', item: 'ก'.repeat(100) }), 0);
  [5, 'ก'.repeat(101)].forEach((v) => assert.equal(call(f, G, exec, 'dmis.items', { item: v }).error.code, 'INVALID_INPUT', String(v).slice(0, 5)));
  const audit = f.sheets.core.AUDIT.filter((a) => a.module === 'dmis.items');
  assert.ok(audit.length > 0);
  assert.ok(audit.every((a) => Object.keys(JSON.parse(a.detail)).sort().join() === 'hasQuery,page,rep'));
});

test('dmis.itemNames: names by row count, DNAP gated, cached per DNAP view', () => {
  const { f, claim } = setup();
  const exec = loginAs(f, G, 'EXECUTIVE');
  const names = (who, p) => okData(call(f, G, who, 'dmis.itemNames', p)).names;
  const DMTB = ['ค่ายา', 'ค่าบริการ', 'ตรวจเสมหะ AFB']; // 4, 3, 3 rows (A's two spellings of AFB count as one)
  assert.deepEqual(names(exec, { fund: 'OVERVIEW' }), DMTB);
  assert.deepEqual(names(claim, { fund: 'OVERVIEW' }), [...DMTB, 'ตรวจ CD4', 'ยาต้านไวรัส']); // not exec's cached list
  assert.deepEqual(names(exec, {}), DMTB); // not claim's cached list
  assert.deepEqual(names(exec, { fund: 'DMTB' }), DMTB);
  assert.deepEqual(names(claim, { fund: 'DNAP' }), ['ตรวจ CD4', 'ยาต้านไวรัส']);
  assert.equal(call(f, G, exec, 'dmis.itemNames', { fund: 'DNAP' }).error.code, 'FORBIDDEN');
  assert.equal(call(f, G, exec, 'dmis.itemNames', { fund: 'dmtb' }).error.code, 'INVALID_INPUT');
  assert.equal(f.sheets.core.AUDIT.filter((a) => a.module === 'dmis.itemNames').length, 0);
  vm.runInContext('CONFIG.DMIS_ITEM_NAMES_MAX = 2', G);
  try {
    const g = setup();
    assert.deepEqual(okData(call(g.f, G, g.claim, 'dmis.itemNames', { fund: 'DMTB' })).names, ['ค่ายา', 'ค่าบริการ']);
  } finally { vm.runInContext('CONFIG.DMIS_ITEM_NAMES_MAX = 500', G); }
});

test('dmis.itemNames: a cache hit reads no DMIS sheet, and FORBIDDEN needs none', () => {
  const { f } = setup();
  const exec = loginAs(f, G, 'EXECUTIVE');
  const reads = [];
  const store = f.svc.store.bind(f.svc);
  f.svc.store = (db) => {
    const s = store(db);
    return db === 'dmis' ? { ...s, read: (sheet) => { reads.push(sheet); return s.read(sheet); } } : s;
  };
  assert.equal(call(f, G, exec, 'dmis.itemNames', { fund: 'DNAP' }).error.code, 'FORBIDDEN');
  assert.deepEqual(reads, []);
  okData(call(f, G, exec, 'dmis.itemNames', { fund: 'DMTB' }));
  assert.deepEqual([...new Set(reads)].sort(), ['AGG', 'REPS']);
  reads.length = 0;
  assert.deepEqual(okData(call(f, G, exec, 'dmis.itemNames', { fund: 'DMTB' })).names, ['ค่ายา', 'ค่าบริการ', 'ตรวจเสมหะ AFB']);
  assert.deepEqual(reads, []);
});

test('dmis.items masks AN like HN', () => {
  const { f } = setup();
  const an = '6912345678';
  f.sheets.dmis.ITEMS_DMTB.forEach((r) => { r.an = an; });
  const exec = loginAs(f, G, 'EXECUTIVE');
  const d = okData(call(f, G, exec, 'dmis.items', { fund: 'DMTB' }));
  assert.ok(d.rows.every((x) => x.an !== an && x.an.includes('*')), JSON.stringify(d.rows[0].an));
  assert.ok(!JSON.stringify(d).includes(an));
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const c = okData(call(f, G, claim, 'dmis.items', { fund: 'DMTB' }));
  assert.ok(c.rows.every((x) => x.an === an || x.an.includes('*')));
});

test('dmis.items: fy keeps the REPs of that fiscal year, as the fund cards count them; none = every year', () => {
  const { f, claim } = setup();
  const items = (p) => okData(call(f, G, claim, 'dmis.items', p));
  for (const fund of ['OVERVIEW', 'DMTB', 'DNAP']) {
    let sum = 0;
    for (const fy of [2569, 2570]) {
      const n = items({ fund, fy: String(fy) }).total;
      assert.equal(n, card(okData(call(f, G, claim, 'dmis.funds', { fy })), fund).itemCount, fund + fy);
      sum += n;
    }
    assert.equal(items({ fund }).total, sum);
    assert.equal(items({ fund, fy: '' }).total, sum);
  }
  assert.equal(items({ fund: 'DMTB', fy: 2571 }).total, 0);
  ['x', 2499, null, 'all'].forEach((fy) => assert.equal(call(f, G, claim, 'dmis.items', { fy }).error.code, 'INVALID_INPUT', String(fy)));
  // the DNAP gate holds in a year without DNAP REP too
  assert.equal(call(f, G, loginAs(f, G, 'EXECUTIVE'), 'dmis.items', { fund: 'DNAP', fy: 2571 }).error.code, 'FORBIDDEN');
});
