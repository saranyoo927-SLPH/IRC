import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finSource } from '../fixtures/fin.js';
import { loadGas, plain } from '../helpers/gas.js';

const { ctx: G } = loadGas();
const finOut = () => plain(G.finParse_(finSource()));

globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location ??= { hash: '#/fin', hostname: 'example.org' };

const M = await import('../../web/js/fin/model.js');
const V = await import('../../web/js/views/fin-dashboard.js');
const C = await import('../../web/js/ui/charts.js');
const { MODULES, navFor } = await import('../../web/js/nav.js');

const XSS = '<img src=x onerror=alert(1)>';
const noRaw = (s) => { assert.ok(!s.includes('<img'), 'raw <img'); assert.ok(s.includes('&lt;img'), 'escaped'); };

test('finTiles: four tiles from the fixture', () => {
  const t = M.finTiles(finOut());
  assert.equal(t.length, 4);
  assert.equal(t[0].value, '45.35 ล้านบาท');
  assert.ok(t[0].sub.includes('43.35'));
  assert.ok(t[0].sub.includes((26.15).toFixed(1) + '%'));
  assert.equal(t[0].st, 'warn');
  assert.equal(t[1].st, 'warn');
  assert.ok(t[2].value.startsWith('+'));
  assert.equal(t[2].st, 'ok');
  assert.equal(t[3].label, 'เงินคงเหลือ ธ.ค.69');
  assert.equal(t[3].value, '29.25 ล้านบาท');
  assert.ok(t[3].sub.includes('ฝากคลัง 5.00 ลบ.'));
});

test('finTiles: unknown plan share gives st none and a dash; no cash gives a dash', () => {
  const f = finOut();
  f.overview.incPctYear = null; f.overview.cashTotal = null;
  const t = M.finTiles(f);
  assert.equal(t[0].st, 'none');
  assert.equal(t[0].sub, 'แผนสะสม 43.35 ลบ.'); // the accumulated plan stays; only the yearly share goes
  assert.ok(!t[0].sub.includes('ของแผนปี'));
  assert.equal(t[3].value, '—');
  f.overview.expPctYear = null;
  assert.equal(M.finTiles(f)[1].sub, 'แผนสะสม 29.10 ลบ.');
  f.overview.incPlanAccum = 0; f.overview.expPlanAccum = null;
  assert.equal(M.finTiles(f)[0].sub, '—');
  assert.equal(M.finTiles(f)[1].sub, '—');
});

test('finInsights', () => {
  const f = finOut();
  assert.equal(M.finInsights(f).ov.tone, 'good');
  const d = finOut(); d.overview.balTotal = -3; d.overview.deficitMonths = 0;
  const ov = M.finInsights(d).ov;
  assert.equal(ov.tone, 'warn');
  assert.ok(!(ov.strong + ov.text).includes('0 เดือน'));
  assert.equal(M.finInsights(f).income, null);
  const u = finOut(); u.charts.incUC = [30, 9, 11];
  assert.ok(M.finInsights(u).income.text.includes('+108%'));
  const e = M.finInsights(f).expense;
  assert.ok(e.strong.includes('ธ.ค.69'));
  assert.equal(M.finInsights(f).cash.tone, 'warn');
  const n = finOut(); n.overview.obligation = null;
  assert.equal(M.finInsights(n).cash, null);
});

test('finBalanceCards', () => {
  const c = M.finBalanceCards(finOut());
  assert.equal(c.length, 4);
  assert.equal(c[1].st, 'warn');
  assert.equal(c[1].pill, 'ลบ ✗');
  assert.equal(c[1].value, '−0.40 M฿');
  assert.equal(c[3].pill, 'เกินดุล');
});

test('finCumulative and finTabOf', () => {
  assert.deepEqual(M.finCumulative(finOut()).inc, [16.5, 29.3, 45.35]);
  assert.equal(M.finTabOf({ tab: 'cash' }), 'cash');
  assert.equal(M.finTabOf({ tab: 'x' }), 'ov');
  assert.equal(M.finTabOf(undefined), 'ov');
  assert.equal(M.FIN_TABS.length, 5);
});

test('finDetailSeries: colours cycle and labels are shortened', () => {
  const s = M.finDetailSeries([{ name: 'รายรับค่ารักษาพยาบาล UC', monthly: [1] }, { name: 'b', monthly: [2] }, { name: 'c', monthly: [3] }], ['#111', '#222'], M.FIN_DETAIL.incOps.label);
  assert.deepEqual(s.map((x) => x.color), ['#111', '#222', '#111']);
  assert.equal(s[0].label, 'UC');
  assert.equal(M.FIN_DETAIL.expPers.label('x'.repeat(40)).length, 25);
  assert.equal(M.FIN_DETAIL.expOps.label('x'.repeat(40)).length, 20);
});

test('fmtM: always two decimals, dash for null', () => {
  assert.equal(M.fmtM(5), '5.00');
  assert.equal(M.fmtM(null), '—');
});

test('finBodyHtml escapes month names, period, warnings and item text', () => {
  const f = finOut();
  f.monthLabels = [XSS, XSS, XSS]; f.lastMonthLabel = XSS; f.period = XSS; f.warnings = [XSS];
  f.balanceCards = f.balanceCards.map((c) => ({ ...c, label: XSS }));
  f.charts.incUC = [30, 9, 11];
  for (const tab of ['ov', 'income', 'expense', 'balance', 'cash']) noRaw(V.finBodyHtml(f, tab, 2570).toString());
});

test('finBodyHtml states', () => {
  assert.ok(V.finBodyHtml({ state: 'nodata' }, 'ov', 2570).toString().includes('ยังไม่มีข้อมูล'));
  assert.ok(!V.finBodyHtml({ state: 'nodata' }, 'ov', 2570).toString().includes('kpi-tile'));
  assert.ok(V.finBodyHtml({ state: 'error', message: 'ข' }, 'ov', 2570).toString().includes('ข'));
  const f = finOut(); f.fy = 2569;
  assert.ok(V.finBodyHtml(f, 'ov', 2570).toString().includes('ข้อมูลที่ได้เป็นของปีงบ 2569'));
  const ok = V.finBodyHtml(finOut(), 'ov', 2570).toString();
  assert.ok(ok.includes('data-tab="cash"') && ok.includes('fin_cumulative'));
});

test('balance cards: each figure carries --fit-len so it shrinks to fit its card on one line', () => {
  const s = V.finBodyHtml(finOut(), 'balance', 2570).toString();
  assert.ok(s.includes('<strong class="v" style="--fit-len:8">−0.40 M฿</strong>'), s);
  assert.ok(!s.includes('<strong class="v">'));
});

test('finBodyHtml: FY note is a warn badge, period is muted text, warnings are warn badges', () => {
  const f = finOut(); f.fy = 2569; f.warnings = ['เตือนหนึ่ง'];
  const s = V.finBodyHtml(f, 'ov', 2570).toString();
  assert.ok(s.includes('<span class="badge badge-warn">ข้อมูลที่ได้เป็นของปีงบ 2569'));
  assert.ok(s.includes('<p class="muted">ต.ค. 69 – ธ.ค. 69</p>'));
  assert.ok(s.includes('<span class="badge badge-warn">เตือนหนึ่ง</span>'));
  assert.ok(!s.includes('badge-warn">ต.ค. 69'));
  const ok = V.finBodyHtml(finOut(), 'ov', 2570).toString();
  assert.ok(!ok.includes('badge-warn') && ok.includes('<p class="muted">ต.ค. 69 – ธ.ค. 69</p>'));
});

test('finBodyHtml: insight renders before the charts on income, expense and cash tabs', () => {
  const f = finOut(); f.charts.incUC = [30, 9, 11];
  const at = (tab, chartId) => { const s = V.finBodyHtml(f, tab, 2570).toString(); return [s.indexOf('ควรติดตาม'), s.indexOf('id="' + chartId + '"')]; };
  for (const [tab, id] of [['income', 'fin_inc'], ['expense', 'fin_expStack'], ['cash', 'fin_cash']]) {
    const [i, c] = at(tab, id);
    assert.ok(i >= 0 && c >= 0 && i < c, tab);
  }
});

test('finBodyHtml: cash tab with no cash row shows the empty note and no canvas', () => {
  for (const cashTotal of [[], [null, null, null]]) {
    const f = finOut(); f.charts.cashTotal = cashTotal;
    const s = V.finBodyHtml(f, 'cash', 2570).toString();
    assert.ok(!s.includes('<canvas') && !s.includes('fin_cash') && s.includes('ยังไม่มีข้อมูล'));
  }
  assert.ok(V.finBodyHtml(finOut(), 'cash', 2570).toString().includes('id="fin_cash"'));
});

test('finBodyHtml: bad balance pill uses badge-error, good uses badge-ok', () => {
  const f = finOut(); f.balanceCards[1].value = -5;
  const s = V.finBodyHtml(f, 'balance', 2570).toString();
  assert.ok(s.includes('badge badge-error">ลบ ✗') && s.includes('badge badge-ok">บวก ✓'));
});

test('finChartSpecs: cash has one dataset and no target/mean line; plan-average only when > 0', () => {
  const cash = M.finChartSpecs(finOut(), 'cash').fin_cash;
  assert.equal(cash.series.length, 1);
  assert.equal(cash.series[0].label, 'เงินคงเหลือ');
  assert.deepEqual(cash.series[0].data, [25, 24.6, 29.25]);
  assert.equal(cash.mean, null);
  assert.ok(!JSON.stringify(cash).includes('เป้าหมาย'));
  const none = finOut(); none.charts.cashTotal = [];
  assert.deepEqual(M.finChartSpecs(none, 'cash'), {});
  assert.equal(M.finChartSpecs(finOut(), 'ov').fin_bar.mean, 14.45);
  assert.equal(M.finChartSpecs(finOut(), 'income').fin_inc.mean, 14.45);
  for (const v of [null, 0, undefined]) {
    const f = finOut(); f.charts.incPlanMonthly = v;
    assert.equal(M.finChartSpecs(f, 'ov').fin_bar.mean, null);
    assert.equal(M.finChartSpecs(f, 'income').fin_inc.mean, null);
  }
  assert.deepEqual(Object.keys(M.finChartSpecs(finOut(), 'balance')), ['fin_bal_compare', 'fin_bal_bar']);
});

test('finBodyHtml: empty detail group shows the empty note instead of a chart', () => {
  const f = finOut(); f.charts.incOtherDetail = [];
  const s = V.finBodyHtml(f, 'income', 2570).toString();
  assert.ok(!s.includes('id="fin_inc_other"') && s.includes('ยังไม่มีข้อมูล'));
});

test('charts: colors, dash and yUnit', () => {
  const seen = [];
  globalThis.Chart = class { constructor(c, cfg) { seen.push(cfg); } static getChart() { return null; } };
  try {
    C.barChart({}, { labels: ['a'], series: [{ label: 'x', data: [1], colors: ['#1', '#2'] }] });
    assert.deepEqual(seen[0].data.datasets[0].backgroundColor, ['#1', '#2']);
    C.lineChart({}, { labels: ['a'], series: [{ label: 'x', data: [1], dash: [6, 3] }], yUnit: ' ลบ.' });
    assert.deepEqual(seen[1].data.datasets[0].borderDash, [6, 3]);
    assert.equal(seen[1].options.scales.y.ticks.callback(5), '5 ลบ.');
    assert.ok(seen[1].options.plugins.tooltip.callbacks.label({ dataset: { label: 'x' }, parsed: { y: 2 } }).endsWith('2 ลบ.'));
    C.lineChart({}, { labels: ['a'], series: [{ label: 'x', data: [1] }] });
    assert.equal(seen[2].data.datasets[0].borderDash, undefined);
  } finally { delete globalThis.Chart; }
});

test('nav: FIN is live with the finance submenu (TPS, Risk Score and Unit Cost follow its pages)', () => {
  const fin = MODULES.find((m) => m.code === 'FIN');
  assert.equal(fin.live, true);
  assert.deepEqual(fin.routes, { dashboard: '#/fin' });
  const items = navFor(['view.summary']).flatMap((g) => g.items).filter((i) => i.parent === 'การเงินการคลัง');
  assert.deepEqual(items.map((i) => i.short), ['แผนเงินบำรุง', 'PlanFin', 'TPS', 'Risk Score', 'Unit Cost']);
  assert.deepEqual(items.map((i) => i.href), ['#/fin', '#/fin/planfin', '#/fkpi', '#/fkpi/risk', '#/fkpi/unitcost']);
});
