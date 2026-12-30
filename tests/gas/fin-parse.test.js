import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { finSource, pfSource, FIN_MONTHS } from '../fixtures/fin.js';
const { ctx: G } = loadGas();
const parse = (src) => plain(G.finParse_(src));
const names = (list) => list.map((x) => x.name);
const rowName = (i) => finSource().table.rows[i].c[2].v;

test('finParse_: ok overview matches the legacy formulas', () => {
  const o = parse(finSource());
  assert.equal(o.state, 'ok'); assert.equal(o.fy, 2570); assert.equal(o.monthCount, 3);
  assert.deepEqual(o.monthLabels, ['ต.ค.69', 'พ.ย.69', 'ธ.ค.69']);
  assert.equal(o.lastMonthLabel, 'ธ.ค.69');
  assert.equal(o.period, 'ต.ค. 69 – ธ.ค. 69');
  assert.deepEqual(o.overview, { incTotal: 45.35, incPlanAccum: 43.35, incPlanYear: 173.4, incPctYear: 26.15, expTotal: 34.8, expPlanAccum: 29.1, expPlanYear: 116.4, expPctYear: 29.9, balTotal: 10.55, deficitMonths: 1, cashTotal: 29.25, cashSavings: 24.25, cashTreasury: 5, obligation: 30, netCash: -0.75 });
});

test('finParse_: charts and detail lists', () => {
  const c = parse(finSource()).charts;
  assert.deepEqual(c.incTotal, [16.5, 12.8, 16.05]);
  assert.deepEqual(c.expTotal, [10.2, 13.2, 11.4]);
  assert.deepEqual(c.balance, [6.3, -0.4, 4.65]);
  assert.deepEqual(c.cashTotal, [25, 24.6, 29.25]);
  assert.deepEqual(c.incUC, [12, 9, 11]); assert.deepEqual(c.incCBC, [3, 2.5, 3.5]); assert.deepEqual(c.incSVC, [1, 1, 1]);
  assert.deepEqual(c.incOther, [0.5, 0.3, 0.55]);
  assert.deepEqual(c.expPers, [3.5, 3.5, 3.7]); assert.deepEqual(c.expDrug, [5, 3, 6]); assert.deepEqual(c.expMed, [1, 1, 1]);
  assert.deepEqual(c.expOther, [0.7, 5.7, 0.7]);
  assert.equal(c.incPlanMonthly, 14.45); assert.deepEqual(c.incPlan, [14.45, 14.45, 14.45]);
  assert.deepEqual(names(c.incOpsDetail), [2, 3, 4, 7].map(rowName));
  assert.deepEqual(names(c.incOtherDetail), [5, 6].map(rowName));
  assert.deepEqual(names(c.expPersDetail), [10, 11].map(rowName));
  assert.deepEqual(names(c.expOpsDetail), [12, 13, 14].map(rowName));
  assert.deepEqual(names(c.expInvestDetail), [15].map(rowName));
  assert.deepEqual(names(c.expOtherDetail), [16].map(rowName));
  assert.deepEqual(c.incOtherDetail[1].monthly, [0, 0, 0.15]);
});

test('finParse_: balanceCards', () => {
  const b = parse(finSource()).balanceCards;
  assert.equal(b.length, 4);
  assert.deepEqual(b[0], { label: 'ต.ค.69', value: 6.3 });
  assert.deepEqual(b[3], { label: 'รวม 3 เดือน', value: 10.55 });
});

test('finParse_: non-consecutive active months', () => {
  const s = finSource(); s.table.rows[8].c[9] = { v: 0 };
  const o = parse(s);
  assert.equal(o.monthCount, 2); assert.deepEqual(o.monthLabels, ['ต.ค.69', 'ธ.ค.69']);
});

test('finParse_: states', () => {
  assert.deepEqual(parse(null), { state: 'nodata', fy: null });
  let s = finSource(); s.monthsFilled = 0;
  s.warnings = ['w1', '', 'w2'];
  let o = parse(s); assert.equal(o.state, 'nodata'); assert.deepEqual(o.warnings, ['w1', 'w2']); assert.equal(o.fy, 2570);
  s = finSource(); s.error = 'x';
  o = parse(s); assert.equal(o.state, 'error'); assert.equal(o.message, 'อ่านชีตแผนเงินบำรุงไม่สำเร็จ'); assert.equal(o.message.includes('x'), false);
  s = finSource(); delete s.table; assert.equal(parse(s).state, 'error');
  s = finSource(); s.monthLabels = FIN_MONTHS.slice(0, 11);
  o = parse(s); assert.equal(o.state, 'error'); assert.equal(o.message, 'ชีตแผนเงินบำรุงไม่มีชื่อเดือนครบ 12 เดือน');
  s = finSource(); s.table.rows = s.table.rows.slice(0, 19);
  o = parse(s); assert.equal(o.state, 'error'); assert.equal(o.message, 'ข้อมูลในชีตแผนเงินบำรุงไม่พอ');
  s = finSource(); s.table.rows[8].c[2] = { v: 'รวมรับ' };
  o = parse(s); assert.equal(o.state, 'error'); assert.equal(o.message, 'ไม่พบแถวรวมรายรับหรือรวมรายจ่ายในชีตแผนเงินบำรุง');
  s = finSource(); for (let m = 0; m < 12; m++) s.table.rows[8].c[5 + 4 * m] = { v: 0 };
  assert.equal(parse(s).state, 'nodata');
});

test('finParse_: missing rows give null', () => {
  let s = finSource(); s.table.rows.pop();
  let o = parse(s).overview; assert.equal(o.obligation, null); assert.equal(o.netCash, null);
  s = finSource(); s.table.rows[8].c[3] = { v: 0 };
  assert.equal(parse(s).overview.incPctYear, null);
});

test('finParse_: the "balance after obligations" row is not the obligation', () => {
  // The provincial form has this row right under the obligation row, filled in even when the obligation is blank.
  const after = { c: Array.from({ length: 50 }, () => ({ v: null })) };
  after.c[2] = { v: 'เงินคงเหลือหลังหักภาระผูกพันและกองทุนรอจัดสรร' }; after.c[3] = { v: 21.5e6 };
  let s = finSource(); s.table.rows.push(after);
  let o = parse(s).overview; assert.equal(o.obligation, 30); assert.equal(o.netCash, -0.75);
  s = finSource(); s.table.rows.at(-1).c[3] = { v: null }; s.table.rows.push(after);
  o = parse(s).overview; assert.equal(o.obligation, null); assert.equal(o.netCash, null);
});

test('finParse_: names are capped strings, not escaped', () => {
  let s = finSource(); s.table.rows[2].c[2] = { v: '<img src=x onerror=alert(1)>UC' };
  assert.equal(parse(s).charts.incOpsDetail[0].name, '<img src=x onerror=alert(1)>UC');
  s = finSource(); s.table.rows[7].c[2] = { v: 'ก'.repeat(300) };
  assert.equal(parse(s).charts.incOpsDetail.at(-1).name.length, 200);
});

test('pfClean_: ok', () => {
  const o = plain(G.pfClean_(pfSource()));
  assert.equal(o.state, 'ok'); assert.equal(o.fy, 2570); assert.equal(o.monthCount, 3); assert.equal(o.lastMonthLabel, 'ธ.ค.69');
  assert.deepEqual(o.revenue, { planYear: 180, planMonth: 45, actual: 46.8, pct: 4 });
  assert.deepEqual(o.expense, { planYear: 170, planMonth: 42.5, actual: 41, pct: -3.53 });
  assert.equal(o.netIncome, 5.8); assert.equal(o.ebitda, 7.1); assert.equal(o.niMargin, 12.39); assert.equal(o.assessment, 'ผ่าน 2/3');
  assert.equal(o.revItems[0].pct, 5); assert.equal(o.revItems[1].pct, null); assert.equal(o.expItems[0].pct, -6.67);
  assert.deepEqual(o.niMonthly, [2.5, 1.5, 1.8]);
  assert.deepEqual(o.trend.revAct, [16, 31, 46.8]); assert.deepEqual(o.pctDiff.exp, [-3.57, -4.59, -3.53]);
  assert.equal('secretRows' in o, false);
});

test('pfClean_: fallbacks and states', () => {
  let s = pfSource(); delete s.monthCount;
  assert.equal(plain(G.pfClean_(s)).monthCount, 3);
  s = pfSource(); s.status = 'error';
  assert.equal(plain(G.pfClean_(s)).state, 'nodata');
  s = pfSource(); s.error = 'SECRET';
  let o = plain(G.pfClean_(s)); assert.equal(o.state, 'error'); assert.equal(o.message, 'อ่านชีต PlanFin ไม่สำเร็จ'); assert.equal(o.message.includes('SECRET'), false);
  s = pfSource(); delete s.ebitda;
  assert.equal(plain(G.pfClean_(s)).ebitda, null);
  assert.deepEqual(plain(G.pfClean_(5)), { state: 'nodata', fy: null });
  s = pfSource(); s.trend.ni = [2.5, null, 5.8];
  assert.deepEqual(plain(G.pfClean_(s)).niMonthly, [2.5, null, null]);
});

test('pfClean_: only finite numbers count (no fake zeros)', () => {
  let s = pfSource(); s.niMargin = ' ';
  assert.equal(plain(G.pfClean_(s)).niMargin, null);
  s = pfSource(); s.trend.ni = [2.5, ' ', 5.8];
  assert.deepEqual(plain(G.pfClean_(s)).niMonthly, [2.5, null, null]);
  s = pfSource(); s.ebitda = { actualM: [] };
  assert.equal(plain(G.pfClean_(s)).ebitda, null);
});

test('pfClean_: *M wins over raw; lastMonthLabel fallback uses monthCount', () => {
  let s = pfSource(); s.revenue.planYearM = 180; s.revenue.planYear = 999e6;
  assert.equal(plain(G.pfClean_(s)).revenue.planYear, 180);
  s = pfSource(); delete s.lastMonthLabel; s.monthLabels = FIN_MONTHS.slice();
  assert.equal(plain(G.pfClean_(s)).lastMonthLabel, 'ธ.ค.69');
});

test('pfClean_: caps', () => {
  const s = pfSource();
  s.revItems = Array.from({ length: 70 }, (_, i) => ({ name: 'r' + i, planMonth: 1e6, actual: 1e6 }));
  s.monthLabels = FIN_MONTHS.concat(['x']); s.trend.ni = Array.from({ length: 15 }, (_, i) => i);
  const o = plain(G.pfClean_(s));
  assert.equal(o.revItems.length, 60); assert.equal(o.monthLabels.length, 12); assert.equal(o.trend.ni.length, 12);
});

test('finParse_: later total row wins; treasury before expense total is ignored', () => {
  let s = finSource();
  s.table.rows[1].c[2] = { v: 'รวมรายรับ' }; // earlier duplicate, no numbers
  assert.equal(parse(s).overview.incTotal, 45.35);
  s = finSource();
  s.table.rows[9].c[2] = { v: 'เงินฝากคลัง' }; // before the expense total
  s.table.rows[9].c[5] = { v: 99e6 };
  s.table.rows[20].c[2] = { v: '' }; // the real treasury row, so only the early one is labelled
  const o = parse(s);
  assert.equal(o.overview.cashTreasury, null); assert.deepEqual(o.charts.cashTreasury, []);
});

test('finParse_: ค่ายาและเวชภัณฑ์ is not the drug series', () => {
  const s = finSource(); s.table.rows[12].c[2] = { v: 'ค่ายาและเวชภัณฑ์' };
  assert.deepEqual(parse(s).charts.expDrug, [0, 0, 0]);
});

test('finParse_: control characters stripped, caps on details and warnings', () => {
  let s = finSource(); s.table.rows[2].c[2] = { v: 'UC\u0001ทดสอบ' };
  assert.equal(parse(s).charts.incOpsDetail[0].name, 'UCทดสอบ');
  s = finSource();
  const extra = Array.from({ length: 45 }, (_, i) => {
    const c = Array.from({ length: 50 }, () => ({ v: null }));
    c[2] = { v: 'รายรับUC' + i }; c[5] = { v: 1e6 }; c[3] = { v: 1e6 };
    return { c };
  });
  s.table.rows.splice(2, 0, ...extra);
  s.warnings = Array.from({ length: 15 }, (_, i) => 'w' + i);
  const o = parse(s);
  assert.equal(o.charts.incOpsDetail.length, 40); assert.equal(o.warnings.length, 10);
  assert.deepEqual(parse({ ...finSource(), warnings: 'text' }).warnings, []);
});

test('pfClean_: section pct comes from raw baht, not rounded millions', () => {
  let s = pfSource(); s.revenue = { planMonth: 45005000, actual: 46804999 };
  const r = plain(G.pfClean_(s)).revenue;
  assert.equal(r.actual, 46.8); assert.equal(r.planMonth, 45.01);
  assert.equal(r.pct, 4); // legacy raw-baht result; the rounded millions would give 3.98
  s = pfSource();
  const base = plain(G.pfClean_(s));
  assert.equal(base.revenue.pct, 4); assert.equal(base.expense.pct, -3.53);
  // only *M fields: use the million values
  s = pfSource(); s.revenue = { planMonthM: 45, actualM: 46.8 };
  assert.equal(plain(G.pfClean_(s)).revenue.pct, 4);
  // plan 0 / missing, or actual missing: null, never 0
  s = pfSource(); s.revenue = { planMonth: 0, actual: 5e6 };
  assert.equal(plain(G.pfClean_(s)).revenue.pct, null);
  s = pfSource(); s.revenue = { planMonthM: 45 };
  assert.equal(plain(G.pfClean_(s)).revenue.pct, null);
  s = pfSource(); s.expense = {};
  assert.equal(plain(G.pfClean_(s)).expense.pct, null);
});

test('finParse_: blank plan cells give no plan-average line (null, not 0)', () => {
  const s = finSource();
  s.table.rows.forEach((r) => { for (let m = 0; m < 12; m++) r.c[4 + 4 * m] = { v: null }; });
  const o = parse(s);
  assert.equal(o.state, 'ok');
  assert.equal(o.charts.incPlanMonthly, null);
  assert.equal(parse(finSource()).charts.incPlanMonthly, 14.45);
});
