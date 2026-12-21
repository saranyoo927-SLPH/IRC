import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { billBody } from '../fixtures/bill.js';
import { finSource, pfSource } from '../fixtures/fin.js';
import { tpsSource, riskSource, ucSource } from '../fixtures/fkpi.js';
import { kpiBody } from '../fixtures/strat.js';
const { ctx: G, ev } = loadGas();

const urlOf = (k) => ev(`upstreamUrl_({ props: { get: function () { return null; } } }, '${k}')`);
const BILL_URL = urlOf('BILL'), D70_URL = urlOf('D70'), KPI_URL = urlOf('KPI');
let svc, fetchCalls, cacheMap, bill, d70, kpi, over;
const json = (o) => ({ status: 200, text: JSON.stringify(o) });
const clone = (o) => JSON.parse(JSON.stringify(o));
const d70Body = (x) => ({
  success: true, fiscalYear: 2570, fin: finSource(), planfin: pfSource(),
  tps: tpsSource(), risk: riskSource(), uc: ucSource(), hrd: { staff: [{ name: 'ก' }] }, ...(x || {}),
});
const route = (url) => {
  const pick = url.startsWith(BILL_URL) ? bill : url.startsWith(D70_URL) ? d70 : kpi;
  return pick();
};
const build = () => {
  bill = () => json(clone(billBody)); d70 = () => json(d70Body()); kpi = () => json(kpiBody());
  ({ svc, fetchCalls, cacheMap } = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, fetch: (url) => route(url) }));
};
const call = (p, action = 'erp.exec') => G.handle_({ action, ...p }, svc);
beforeEach(() => build());

test('erp.exec: all three loaders ok gives 8 ok sections and exact keys', () => {
  const r = call({ fy: 2570 });
  assert.equal(r.ok, true);
  const d = plain(r.data);
  assert.deepEqual(Object.keys(d), ['fy', 'smt', 'planfin', 'fin', 'tps', 'risk', 'uc', 'kpi', 'budget']);
  assert.equal(d.fy, 2570);
  ['smt', 'planfin', 'fin', 'tps', 'risk', 'uc', 'kpi', 'budget'].forEach((k) => assert.equal(d[k].state, 'ok', k));
  assert.equal(d.smt.totalNet, 3000);
  assert.deepEqual(d.smt.months, [{ month: 'ต.ค. 69', net: 900 }, { month: 'พ.ย. 69', net: 2100 }]);
  assert.deepEqual(d.smt.funds, [{ name: 'ผู้ป่วยใน', net: 2200 }, { name: 'ผู้ป่วยนอก', net: 800 }]);
  assert.deepEqual(d.planfin.revenue, { planYear: 180, planMonth: 45, actual: 46.8, pct: 4 });
  assert.equal(d.fin.overview.incTotal, 45.35);
  assert.equal(d.fin.firstMonthLabel, 'ต.ค.69');
  assert.equal(d.tps.summary.grade, 'C');
  assert.equal(d.risk.latest.riskScore, 3);
  assert.deepEqual(d.uc.own, { opdCost: 1038, opdMean: 1010, ipdCost: 10743, ipdMean: 16120 });
  assert.equal(d.kpi.counts.total, 7);
  assert.equal(d.kpi.strategies.length, 5);
  assert.deepEqual(d.kpi.strategies.map((s) => s.no), [1, 2, 3, 4, 5]);
  const items = kpiBody().kpi.items.filter((i) => i && typeof i === 'object' && i.id);
  const seen = new Set(); const uniq = items.filter((i) => (seen.has(i.id) ? false : seen.add(i.id)));
  const total = (n) => uniq.filter((i) => Number(i.strategy) === n).length;
  assert.deepEqual(d.kpi.strategies.map((s) => s.total), [1, 2, 3, 4, 5].map(total));
  assert.ok(d.kpi.strategies.reduce((a, s) => a + s.total, 0) === d.kpi.counts.total);
  // from the fixture: K01 (92 >= 90) passes; K02 (45 <= 60) and K07 (84.5 <= 85) pass; K04 (3 > 3) fails; K03/K05/K06 do not pass
  assert.deepEqual(d.kpi.strategies.map((s) => s.pass), [1, 2, 0, 0, 0]);
});

test('erp.exec: whitelist', () => {
  const t = JSON.stringify(plain(call({ fy: 2570 }).data));
  ['990001', '"byFund"', 'hospitals', 'indicators', 'monthly', '"items"', 'projects', 'owner', 'responsible'].forEach((w) => assert.ok(!t.includes(w), w));
});

test('erp.exec: BILL upstream fails, other sections still ok', () => {
  bill = () => ({ status: 200, text: '<html>' });
  const r = call({ fy: 2570 });
  assert.equal(r.ok, true);
  assert.equal(r.data.smt.state, 'error'); assert.equal(typeof r.data.smt.message, 'string');
  assert.equal(r.data.planfin.state, 'ok'); assert.equal(r.data.kpi.state, 'ok');
});
test('erp.exec: D70 upstream fails, five sections error', () => {
  d70 = () => ({ status: 200, text: '<html>' });
  const r = call({ fy: 2570 });
  assert.equal(r.ok, true);
  ['planfin', 'fin', 'tps', 'risk', 'uc'].forEach((k) => { assert.equal(r.data[k].state, 'error', k); assert.equal(typeof r.data[k].message, 'string'); });
  assert.equal(r.data.smt.state, 'ok'); assert.equal(r.data.budget.state, 'ok');
});
test('erp.exec: KPI upstream fails, kpi and budget error', () => {
  kpi = () => ({ status: 200, text: '<html>' });
  const r = call({ fy: 2570 });
  assert.equal(r.ok, true);
  assert.equal(r.data.kpi.state, 'error'); assert.equal(r.data.budget.state, 'error');
  assert.equal(r.data.smt.state, 'ok'); assert.equal(r.data.uc.state, 'ok');
});

test('erp.exec: empty SMT is nodata', () => {
  bill = () => { const b = clone(billBody); b.smt.byMonth = []; return json(b); };
  const r = call({ fy: 2570 });
  assert.equal(r.data.smt.state, 'nodata');
  assert.equal(r.data.smt.fy, 2570);
});

test('erp.exec: fy of each section', () => {
  bill = () => json({ ...clone(billBody), fiscalYear: 2569 });
  const r = call({ fy: 2570 });
  assert.equal(r.data.smt.fy, 2569);
  assert.equal(r.data.planfin.fy, 2570); assert.equal(r.data.kpi.fy, 2570); assert.equal(r.data.budget.fy, 2570);
});

test('erp.exec: top projects', () => {
  const proj = (i, spent, status) => ({ name: 'โครงการทดสอบ ' + i, strategy: '1 ทดสอบ', budget: 1000, spent, status });
  const projects = [];
  for (let i = 1; i <= 12; i++) projects.push(proj(i, i * 100, 'ปิดโครงการ'));
  projects.push(proj(13, null, 'ดำเนินโครงการ'));
  projects.push(proj(14, 0, 'ยังไม่ดำเนินการ'));
  kpi = () => { const b = kpiBody(); b.budget.projects = projects; return json(b); };
  const top = plain(call({ fy: 2570 }).data.budget.top);
  assert.equal(top.length, 10);
  assert.deepEqual(top.map((p) => p.spent), [1200, 1100, 1000, 900, 800, 700, 600, 500, 400, 300]);
  // the null-spent active project counts as 0: it qualifies but ranks below every spender
  build();
  kpi = () => { const b = kpiBody(); b.budget.projects = projects.slice(10, 14); return json(b); };
  const t2 = plain(call({ fy: 2570 }).data.budget.top).map((p) => p.name);
  assert.deepEqual(t2, ['โครงการทดสอบ 12', 'โครงการทดสอบ 11', 'โครงการทดสอบ 13']);
  assert.ok(!t2.includes('โครงการทดสอบ 14'));
});

test('erp.exec: reuses loader caches', () => {
  call({ fy: 2570 }, 'erp.billing'); call({ fy: 2570 }, 'erp.fin'); call({ fy: 2570 }, 'erp.kpi');
  const n = fetchCalls.length;
  assert.equal(n, 3);
  const r = call({ fy: 2570 });
  assert.equal(fetchCalls.length, n);
  assert.ok(r.meta.cachedAt);
  assert.ok(r.meta.cachedAt <= svc.clock.nowIso());
});

test('erp.exec: cachedAt is the oldest loader stamp', () => {
  G.cachePutJson_(svc, 'up:D70', { fiscalYear: 2570, fin: { state: 'nodata', fy: null }, planfin: { state: 'nodata', fy: null }, tps: { state: 'nodata', fy: null }, risk: { state: 'nodata', fy: null }, uc: { state: 'nodata', fy: null }, fetchedAt: '2020-01-01T00:00:00.000Z' }, 600);
  const r = call({ fy: 2570 });
  assert.equal(r.meta.cachedAt, '2020-01-01T00:00:00.000Z');
  assert.equal(r.data.planfin.state, 'nodata');
});

test('erp.exec: invalid fy; public caller allowed', () => {
  assert.equal(call({ fy: 2570 }).ok, true);
  [2500, 'all'].forEach((fy) => assert.equal(call({ fy }).error.code, 'INVALID_INPUT', String(fy)));
});

const homeCard = () => G.handle_({ action: 'home.summary', fy: 2570 }, svc).data.cards;
test('home: EXEC card', () => {
  assert.deepEqual(plain(homeCard().EXEC), { state: 'ok', badge: null, metrics: [{ label: 'รายได้รวม', value: 46.8, unit: 'ล้านบาท', dp: 2 }, { label: '% เทียบแผน', value: 4, unit: '%', signed: true }] });
});
test('home: EXEC card nodata on year mismatch, error isolated, null pct', () => {
  d70 = () => json(d70Body({ planfin: { ...pfSource(), fy: 2569 } }));
  assert.deepEqual(plain(homeCard().EXEC), { state: 'nodata' });
  build();
  d70 = () => json(d70Body({ planfin: { error: 'x' } }));
  const c = homeCard();
  assert.equal(c.EXEC.state, 'error'); assert.equal(c.EXEC.message, 'อ่านชีต PlanFin ไม่สำเร็จ');
  assert.equal(c.FIN.state, 'ok');
  build();
  const pf = pfSource(); pf.revenue = { planYear: 180e6, planMonth: 0, actual: 46.8e6 };
  d70 = () => json(d70Body({ planfin: pf }));
  const m = plain(homeCard().EXEC).metrics;
  assert.equal(m[0].value, 46.8); assert.equal(m[1].value, null);
});

test('erp.exec: a non-API throw in a builder marks the section error and logs only the error name', () => {
  const orig = ev('execSmt_');
  ev("execSmt_ = function () { throw new TypeError('SECRETWORD'); }");
  const logged = []; const origErr = console.error; console.error = (...a) => logged.push(a);
  let r;
  try { r = call({ fy: 2570 }); } finally { console.error = origErr; G.execSmt_ = orig; }
  assert.equal(r.ok, true);
  assert.equal(r.data.smt.state, 'error');
  assert.equal(r.data.planfin.state, 'ok');
  assert.deepEqual(logged, [['INTERNAL', 'erp.exec', 'TypeError']]);
  assert.ok(!JSON.stringify(r).includes('SECRETWORD'));
});
