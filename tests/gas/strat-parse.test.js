import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { kpiSource, budgetSource } from '../fixtures/strat.js';
const { ctx: G } = loadGas();
const kpi = (src, fy = 2570) => plain(G.stratKpiParse_(src, fy));
const bud = (src, fy = 2570) => plain(G.stratBudgetParse_(src, fy));
const nulls = (n) => Array(n).fill(null);

test('stratKpiParse_: items, status per month and latest', () => {
  const o = kpi(kpiSource());
  assert.equal(o.state, 'ok'); assert.equal(o.fy, 2570);
  assert.deepEqual(o.items.map((i) => i.id), ['K01', 'K02', 'K03', 'K04', 'K05', 'K06', 'K07']);
  const by = (id) => o.items.find((i) => i.id === id);
  const k1 = by('K01');
  assert.deepEqual(k1.st, ['fail', 'pass', ...Array(10).fill('wait')]);
  assert.equal(k1.latestIdx, 1); assert.equal(k1.latestSt, 'pass'); assert.equal(k1.lastYearSt, 'fail');
  const k2 = by('K02');
  assert.equal(k2.target, 60); assert.equal(k2.targetOp, null); assert.equal(k2.strategy, 2);
  assert.deepEqual(k2.st.slice(0, 4), ['fail', 'pass', 'pass', 'wait']);
  assert.equal(k2.latestIdx, 2); assert.equal(k2.lastYearSt, 'pass');
  const k3 = by('K03');
  assert.equal(k3.latestIdx, null); assert.equal(k3.latestSt, 'wait'); assert.equal(k3.lastYearSt, 'wait'); assert.equal(k3.owner, null);
  assert.deepEqual(k3.monthly, nulls(12));
  const k4 = by('K04'); assert.equal(k4.latestSt, 'fail'); assert.equal(k4.lastYearSt, 'fail');
  for (const id of ['K05', 'K06']) { const k = by(id); assert.equal(k.target, null); assert.equal(k.latestSt, 'notarget'); assert.equal(k.st[0], 'notarget'); }
  const k7 = by('K07'); assert.equal(k7.targetOp, '<='); assert.equal(k7.monthly[0], 84.5); assert.equal(k7.latestSt, 'pass'); assert.equal(k7.strategy, 2);
  assert.equal(k1.owner, 'กลุ่มงานทดสอบ 1'); assert.equal(k1.lowerIsBetter, false); assert.equal(k2.lowerIsBetter, true);
  for (const i of o.items) assert.equal('weight' in i, false);
});

test('stratKpiParse_: warnings, months and labels', () => {
  const o = kpi(kpiSource());
  assert.equal(o.noTargetCount, 2); assert.deepEqual(o.warnings, ['ชีตบางแถวว่าง']);
  assert.equal(o.lastYearLabel, '2569'); assert.equal(o.months[0], 'ต.ค.69');
  const s = kpiSource(); delete s.months;
  const p = kpi(s);
  assert.equal(p.months.length, 12); assert.equal(p.months[0], 'ต.ค.69'); assert.equal(p.months[11], 'ก.ย.70');
});

test('stratKpiParse_: nodata, error and caps', () => {
  assert.deepEqual(kpi(null), { state: 'nodata', fy: 2570 });
  assert.deepEqual(kpi({ error: 'x' }), { state: 'error', message: 'อ่านชีต KPI ไม่สำเร็จ' });
  const n = kpi({ items: [{ id: '', strategy: 1, name: 'a' }, 'x'], warnings: ['เตือน'] });
  assert.equal(n.state, 'nodata'); assert.deepEqual(n.warnings, ['เตือน']);
  const big = { items: Array.from({ length: 200 }, (_, i) => ({ id: 'A' + i, strategy: 1, name: 'ตัวชี้วัดทดสอบ ' + i })) };
  assert.equal(kpi(big).items.length, 150);
});

test('stratBudgetParse_: projects, numbers and remaining', () => {
  const o = bud(budgetSource());
  assert.equal(o.state, 'ok'); assert.equal(o.projects.length, 3);
  assert.deepEqual(o.projects.map((p) => p.id), [1, 2, 3]);
  assert.deepEqual(o.projects[0], { id: 1, name: 'โครงการทดสอบ ก', strategy: '1 PP&P Excellence', strategyNo: 1, responsible: 'ผู้รับผิดชอบ ทดสอบ 1', budget: 100000, approved: 100000, spent: 40000, remaining: 60000, projectType: 'ในแผน', planType: 'เงินบำรุง', status: 'ดำเนินโครงการ', monthly: [10000, 30000, ...nulls(10)] });
  assert.equal(o.projects[1].remaining, 0);
  const c = o.projects[2];
  assert.equal(c.strategyNo, null); assert.equal(c.responsible, null); assert.equal(c.spent, null); assert.equal(c.remaining, null);
  assert.deepEqual(c.monthly, nulls(12));
  assert.equal(o.months[0], 'ต.ค.69'); assert.equal('totalBudget' in o, false);
});

test('stratBudgetParse_: nodata, error and caps', () => {
  assert.deepEqual(bud(null), { state: 'nodata', fy: 2570 });
  assert.deepEqual(bud({ error: 'x' }), { state: 'error', message: 'อ่านชีตแผนงบประมาณไม่สำเร็จ' });
  assert.equal(bud({ projects: [{ name: '' }] }).state, 'nodata');
  const big = { projects: Array.from({ length: 600 }, (_, i) => ({ name: 'โครงการทดสอบ ' + i })) };
  assert.equal(bud(big).projects.length, 500);
});

test('stratStatus_: operators and lowerIsBetter', () => {
  const s = (item, v) => G.stratStatus_(item, v);
  assert.equal(s({ target: 5, targetOp: '<' }, 4), 'pass'); assert.equal(s({ target: 5, targetOp: '<' }, 5), 'fail');
  assert.equal(s({ target: 5, targetOp: '<=' }, 5), 'pass');
  assert.equal(s({ target: 5, targetOp: null, lowerIsBetter: true }, 5), 'pass'); assert.equal(s({ target: 5, targetOp: null, lowerIsBetter: true }, 6), 'fail');
  assert.equal(s({ target: 5, targetOp: null }, 5), 'pass'); assert.equal(s({ target: 5, targetOp: null }, 4), 'fail');
  assert.equal(s({ target: null }, 1), 'notarget'); assert.equal(s({ target: 5 }, null), 'wait');
});
