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
  const b = pf(); b.revenue.planMonth = null;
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
  const over = pf(); over.expense.actual = 50;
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
  const c = M.pfFundCards(pf().revItems);
  assert.equal(c[0].barPct, 100);
  assert.equal(c[1].barPct, null);
  const e = M.pfFundCards(pf().expItems);
  assert.equal(e[0].st, 'bad');
  assert.ok(Math.abs(e[0].barPct - 93.33) < 0.01);
});

test('pfTabOf', () => {
  assert.equal(M.pfTabOf({ tab: 'assess' }), 'assess');
  assert.equal(M.pfTabOf({ tab: 'x' }), 'ov');
  assert.equal(M.pfTabOf(undefined), 'ov');
  assert.equal(M.PF_TABS.length, 4);
});

test('pfBodyHtml escapes sheet text everywhere', () => {
  const p = pf();
  p.revItems[0].name = XSS; p.expItems[0].name = XSS; p.assessment = XSS; p.period = XSS;
  for (const tab of ['ov', 'rev', 'exp', 'assess']) {
    const s = V.pfBodyHtml(p, tab, 2570).toString();
    noRaw(s);
  }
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

test('route registered', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../../web/js/app.js', import.meta.url), 'utf8');
  assert.ok(src.includes("pattern: 'fin/planfin'"));
});
