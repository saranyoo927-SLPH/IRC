import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pfSource } from '../fixtures/fin.js';
import { loadGas, plain } from '../helpers/gas.js';

const { ctx: G } = loadGas();
const pf = () => plain(G.pfClean_(pfSource()));

globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location ??= { hash: '#/fin/planfin', hostname: 'example.org' };

const M = await import('../../web/js/fin/planfin.js');
const V = await import('../../web/js/views/fin-planfin.js');

const XSS = '<img src=x onerror=alert(1)>';
const noRaw = (s) => { assert.ok(!s.includes('<img'), 'raw <img'); assert.ok(s.includes('&lt;img'), 'escaped'); };

test('pfDerived', () => {
  const d = M.pfDerived(pf());
  assert.deepEqual(d, { revPct: 4, expPct: -3.53, niPlan: 2.5, niDiffPct: 132, margin: 12.39, expSaved: 1.5 });
  const a = pf(); a.niMargin = null;
  assert.equal(M.pfDerived(a).margin, 12.4);
  const b = pf(); b.revenue.planMonth = null; b.revenue.pct = null;
  assert.equal(M.pfDerived(b).revPct, null);
  assert.equal(M.pfDerived(b).niPlan, null);
  assert.equal(M.pfDerived(b).niDiffPct, null);
});

test('pfTiles', () => {
  const t = M.pfTiles(pf());
  assert.equal(t.length, 6);
  assert.ok(t[0].sub.includes('▲ +4.00% vs แผน'));
  assert.ok(t[0].sub.includes('แผน 45.00 ลบ. · ปี 180.00 ลบ.'));
  assert.equal(t[0].st, 'ok');
  assert.ok(t[1].sub.includes('ประหยัด'));
  assert.equal(t[1].st, 'ok');
  assert.equal(t[4].value, 'ผ่าน 2/3');
  assert.equal(t[5].value, '12.39%');
  const n = pf(); n.assessment = null; n.ebitda = null;
  assert.equal(M.pfTiles(n)[4].value, '—');
  assert.equal(M.pfTiles(n)[3].value, '—');
  const over = pf(); over.expense.pct = null; over.expense.actual = 50;
  assert.equal(M.pfTiles(over)[1].st, 'bad');
  assert.ok(M.pfTiles(over)[1].sub.includes('▲ เกิน +'));
});

test('pfInsight', () => {
  const i = M.pfInsight(pf());
  assert.equal(i.strong, 'NI สะสม 5.80 ล้านบาท');
  assert.ok(i.text.includes('ประหยัด 1.50'));
  assert.equal(i.tone, 'good');
  const o = pf(); o.expense.actual = 44;
  assert.ok(M.pfInsight(o).text.includes('เกิน 1.50'));
  const n = pf(); n.expense.planMonth = null;
  assert.equal(M.pfInsight(n).text, '');
  const neg = pf(); neg.netIncome = -1;
  assert.equal(M.pfInsight(neg).tone, 'warn');
});

test('pfRevKpis', () => {
  const k = M.pfRevKpis(pf());
  assert.equal(k.length, 3);
  assert.equal(k[1].sub, 'รายได้ค่ารักษา UC');
  assert.equal(k[2].sub, 'รายได้ค่ารักษา UC');
  assert.equal(k[2].st, 'warn');
  assert.deepEqual(M.pfRevKpis({ revItems: [] }), []);
});

test('pfItemRows, pfTotalRow, pfFundCards', () => {
  const r = M.pfItemRows(pf().revItems);
  assert.equal(r[0].diff, 1.5);
  assert.equal(r[0].status, 'สูงกว่า');
  assert.equal(r[1].pct, null);
  assert.equal(r[1].status, '—');
  const tot = M.pfTotalRow(pf().revItems);
  assert.equal(tot.actual, 31.8);
  assert.equal(tot.planMonth, 30);
  const p0 = pf();
  const st = M.pfTotalRow(p0.revItems, p0.revenue, 'รวมรายได้');
  assert.deepEqual(st, { name: 'รวมรายได้', planYear: 180, planMonth: 45, actual: 46.8, diff: 1.8, pct: 4, status: 'สูงกว่า' });
  const half = pf(); half.revenue.actual = null; half.revenue.pct = null;
  const hf = M.pfTotalRow(half.revItems, half.revenue);
  assert.equal(hf.planMonth, 45); assert.equal(hf.actual, 31.8); assert.equal(hf.diff, null); assert.equal(hf.pct, null);
  const c = M.pfFundCards(pf().revItems);
  assert.equal(c[0].barPct, 100);
  assert.equal(c[1].barPct, null);
  const q = pf(); q.revItems = [{ name: 'a', planMonth: 100, actual: 103, pct: 3 }, { name: 'b', planMonth: 100, actual: 97, pct: -3 }, { name: 'c', planMonth: 100, actual: 90, pct: -10 }];
  const t3 = M.pfFundCards(q.revItems);
  assert.deepEqual(t3.map((x) => x.st), ['ok', 'warn', 'bad']);
  assert.equal(t3[2].barPct, 90);
  assert.deepEqual(M.pfItemRows(q.revItems).map((x) => x.status), ['สูงกว่า', 'ใกล้เคียง', 'ต่ำกว่า']);
  const part = pf(); part.revItems[0].planMonth = null;
  const pt = M.pfTotalRow(part.revItems);
  assert.equal(pt.diff, null);
  assert.equal(pt.pct, null);
  assert.equal(pt.status, '—');
});

test('pfTiles: tile 1 tiers, NI direction, total tile comparison', () => {
  const lo = pf(); lo.revenue.pct = null; lo.revenue.actual = 42;
  assert.equal(M.pfTiles(lo)[0].st, 'warn');
  assert.ok(M.pfTiles(lo)[0].sub.includes('▼ 6.67% vs แผน'));
  assert.equal(M.pfRevKpis(lo)[0].st, 'bad');
  const mid = pf(); mid.revenue.pct = null; mid.revenue.actual = 44;
  assert.equal(M.pfRevKpis(mid)[0].st, 'warn');
  const bad = pf(); bad.revenue.pct = null; bad.revenue.actual = 40;
  assert.equal(M.pfRevKpis(bad)[0].st, 'bad');
  const k = M.pfRevKpis(pf())[0];
  assert.equal(k.st, 'ok');
  assert.ok(k.sub.includes('▲ +4.00% vs แผน'));
  const n = pf(); n.revenue.planMonth = null; n.revenue.pct = null;
  assert.equal(M.pfRevKpis(n)[0].st, 'none');
  assert.ok(M.pfTiles(pf())[2].sub.includes('▲ +132.0% vs แผน'));
  const d = pf(); d.netIncome = 1;
  assert.ok(M.pfTiles(d)[2].sub.includes('▼ 60.0% vs แผน'));
});

test('pfDerived and tiles prefer the section pct (raw-baht result) over rounded millions', () => {
  const p = pf(); p.revenue.planMonth = 45.01; p.revenue.actual = 46.8; p.revenue.pct = 4;
  assert.equal(M.pfDerived(p).revPct, 4); // rounded millions would give 3.98
  assert.ok(M.pfTiles(p)[0].sub.includes('▲ +4.00% vs แผน'));
  assert.ok(M.pfRevKpis(p)[0].sub.includes('▲ +4.00% vs แผน'));
  p.expense.pct = -3.5; p.expense.planMonth = 42.5; p.expense.actual = 41;
  assert.equal(M.pfDerived(p).expPct, -3.5);
  assert.ok(M.pfTiles(p)[1].sub.includes('ประหยัด 3.50%'));
});

test('pfTabOf', () => {
  assert.equal(M.pfTabOf({ tab: 'assess' }), 'assess');
  assert.equal(M.pfTabOf({ tab: 'x' }), 'ov');
  assert.equal(M.pfTabOf(undefined), 'ov');
  assert.equal(M.PF_TABS.length, 4);
});

test('pfBodyHtml escapes sheet text everywhere', () => {
  const p = pf();
  p.lastMonthLabel = XSS; p.monthLabels = [XSS, XSS, XSS];
  p.revItems[0].name = XSS; p.expItems[0].name = XSS; p.assessment = XSS; p.period = XSS;
  for (const tab of ['ov', 'rev', 'exp', 'assess']) {
    const s = V.pfBodyHtml(p, tab, 2570).toString();
    noRaw(s);
  }
});

test('PlanFin table footer shows the section totals, matching the tile', () => {
  const rev = V.pfBodyHtml(pf(), 'rev', 2570).toString();
  const foot = rev.split('<tfoot>')[1].split('</tfoot>')[0];
  assert.ok(foot.includes('<td>รวมรายได้</td>') && foot.includes('<td>45.00</td>') && foot.includes('<td>46.80</td>') && foot.includes('<td>1.80</td>') && foot.includes('+4.00%'));
  assert.ok(rev.includes('46.80 ล้านบาท')); // the total tile
  const exp = V.pfBodyHtml(pf(), 'exp', 2570).toString().split('<tfoot>')[1].split('</tfoot>')[0];
  assert.ok(exp.includes('<td>รวมค่าใช้จ่าย</td>') && exp.includes('<td>42.50</td>') && exp.includes('<td>41.00</td>'));
});

test('pfBodyHtml tables and states', () => {
  const rev = V.pfBodyHtml(pf(), 'rev', 2570).toString();
  assert.ok(rev.includes('แผนปีงบ 2570') && rev.includes('id="pf_pie"') && rev.includes('data-tab="assess"'));
  const exp = V.pfBodyHtml(pf(), 'exp', 2570).toString();
  assert.ok(exp.includes('แผนปีงบ 2570') && exp.includes('id="pf_exp"') && !exp.includes('kpi-tile'));
  assert.ok(V.pfBodyHtml({ state: 'nodata' }, 'ov', 2570).toString().includes('ยังไม่มีข้อมูล'));
  assert.ok(!V.pfBodyHtml({ state: 'nodata' }, 'ov', 2570).toString().includes('kpi-tile'));
  assert.ok(V.pfBodyHtml({ state: 'error', message: 'ข' }, 'ov', 2570).toString().includes('ข'));
  const p = pf(); p.fy = 2569;
  const s = V.pfBodyHtml(p, 'ov', 2570).toString();
  assert.ok(s.includes('ข้อมูลที่ได้เป็นของปีงบ 2569'));
  assert.ok(V.pfBodyHtml(p, 'rev', 2570).toString().includes('แผนปีงบ 2569'));
  const ok = V.pfBodyHtml(pf(), 'ov', 2570).toString();
  assert.ok(ok.includes('pf_trend') && ok.includes('pf_ni') && !ok.includes('badge-warn'));
  assert.ok(ok.indexOf('NI สะสม') < ok.indexOf('pf_trend'));
});

test('pfChartSpecs', () => {
  const ov = M.pfChartSpecs(pf(), 'ov');
  assert.deepEqual(ov.pf_trend.series.map((s) => !!s.dash), [true, false, true, false]);
  assert.equal(ov.pf_trend.options.yUnit, ' ลบ.');
  assert.deepEqual(ov.pf_ni.series[0].data, [2.5, 1.5, 1.8]);
  const neg = pf(); neg.niMonthly = [1, null, -2];
  const ni = M.pfChartSpecs(neg, 'ov').pf_ni.series[0];
  assert.deepEqual(ni.data, [1, null, -2]);
  assert.equal(ni.colors[2], '#ef4444');
  const rev = M.pfChartSpecs(pf(), 'rev');
  assert.deepEqual(Object.keys(rev), ['pf_pie']);
  assert.deepEqual(rev.pf_pie.labels, ['รายได้ค่ารักษา UC', 'รายได้อื่น']);
  const exp = M.pfChartSpecs(pf(), 'exp').pf_exp;
  assert.deepEqual(exp.series[0].data, [15]);
  assert.equal(exp.series[1].colors[0], '#10b981');
  const np = pf(); np.expItems[0].planMonth = null; np.expItems[0].actual = 20;
  assert.deepEqual(M.pfChartSpecs(np, 'exp').pf_exp.series[0].data, [null]);
  const as = M.pfChartSpecs(pf(), 'assess');
  assert.deepEqual(as.pf_revpct.series[1].data, [-5, -5, -5]);
  assert.deepEqual(as.pf_exppct.series[1].data, [5, 5, 5]);
  assert.equal(as.pf_revpct.options.yUnit, '%');
  const z = pf(); z.revItems = [{ name: 'a', actual: 0, planMonth: 1 }];
  assert.deepEqual(M.pfChartSpecs(z, 'rev').pf_pie.values, []);
});

test('fund card without plan or pct: no bar, neutral dash; positive pct has plus', () => {
  const p = pf();
  const s = V.pfBodyHtml(p, 'rev', 2570).toString();
  assert.ok(s.includes('+5.00%'));
  const card = s.split('class="card kpi-tile" data-st="none"')[1].split('</div></div>')[0];
  assert.ok(!card.includes('fund-bar') && !card.includes('badge'));
  const n = pf(); n.revItems[1].actual = null;
  assert.ok(V.pfBodyHtml(n, 'rev', 2570).toString().includes('<strong class="v" style="--fit-len:1">—</strong>'));
  assert.ok(!s.includes('<strong class="v">'), 'every fund-card figure carries --fit-len');
  assert.match(s, /<strong class="v" style="--fit-len:\d+">[^<]+ ลบ\.<\/strong>/);
});

test('charts without data show the empty note; month limit slices series', () => {
  const p = pf(); p.pctDiff = { rev: [], exp: [null, null, null] };
  const s = V.pfBodyHtml(p, 'assess', 2570).toString();
  assert.ok(!s.includes('id="pf_revpct"') && !s.includes('id="pf_exppct"') && s.includes('ยังไม่มีข้อมูล'));
  const z = pf(); z.revItems = [{ name: 'a', actual: 0, planMonth: 1 }];
  assert.ok(!V.pfBodyHtml(z, 'rev', 2570).toString().includes('id="pf_pie"'));
  const e = pf(); e.expItems = [];
  assert.ok(!V.pfBodyHtml(e, 'exp', 2570).toString().includes('id="pf_exp"'));
  assert.ok(V.pfBodyHtml(pf(), 'ov', 2570).toString().includes('id="pf_trend"'));
  const long = pf();
  long.monthLabels = Array.from({ length: 12 }, (_, i) => 'm' + i);
  for (const k of ['revPlan', 'revAct', 'expPlan', 'expAct', 'ni']) long.trend[k] = Array.from({ length: 12 }, (_, i) => i);
  long.niMonthly = long.pctDiff.rev = long.pctDiff.exp = Array.from({ length: 12 }, () => 1);
  const ov = M.pfChartSpecs(long, 'ov');
  assert.equal(ov.pf_trend.labels.length, 3);
  assert.ok(ov.pf_trend.series.every((x) => x.data.length === 3));
  assert.equal(ov.pf_ni.series[0].data.length, 3);
  assert.equal(ov.pf_ni.series[0].colors.length, 3);
  const as = M.pfChartSpecs(long, 'assess');
  assert.ok(as.pf_revpct.series.every((x) => x.data.length === 3) && as.pf_exppct.series.every((x) => x.data.length === 3));
});

test('route registered', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../../web/js/app.js', import.meta.url), 'utf8');
  assert.ok(src.includes("pattern: 'fin/planfin'"));
});
