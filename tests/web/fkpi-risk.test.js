import { test } from 'node:test';
import assert from 'node:assert/strict';
import { riskSource } from '../fixtures/fkpi.js';
import { loadGas, plain } from '../helpers/gas.js';

const { ctx: G } = loadGas();
const riskOut = () => plain(G.riskParse_(riskSource()));

globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location ??= { hash: '#/fkpi/risk', hostname: 'example.org' };

const C = await import('../../web/js/fkpi/common.js');
const R = await import('../../web/js/fkpi/risk.js');
const V = await import('../../web/js/views/fkpi-risk.js');

const XSS = '<img src=x onerror=alert(1)>';

test('riskTabOf and constants', () => {
  assert.equal(R.riskTabOf({ tab: 'liq' }), 'liq');
  assert.equal(R.riskTabOf({ tab: 'zzz' }), 'ov');
  assert.equal(R.riskTabOf(undefined), 'ov');
  assert.deepEqual(R.RISK_TABS.map((t) => t.key), ['ov', 'liq', 'nwc', 'ebitda', 'year']);
  assert.equal(R.RISK_LABELS[3], 'พอใช้');
  assert.deepEqual(R.RISK_BENCH, { currentRatio: 1.5, quickRatio: 1.0, cashRatio: 0.8 });
  assert.equal(R.riskSt(2), 'ok'); assert.equal(R.riskSt(3), 'warn'); assert.equal(R.riskSt(4), 'bad'); assert.equal(R.riskSt(null), 'none');
});

test('riskTiles: latest scored month', () => {
  const t = R.riskTiles(riskOut());
  assert.equal(t.length, 6);
  assert.deepEqual(t[0], { icon: 'shield-check', label: 'Risk Score ล่าสุด (ธ.ค.69)', value: '3 / 6', sub: 'ระดับ 3 = พอใช้', st: 'warn' });
  assert.equal(t[1].label, 'Current Ratio (ธ.ค.69)');
  assert.equal(t[1].value, '1.06 เท่า');
  assert.equal(t[1].st, 'warn');
  assert.equal(t[1].sub, 'ค่ากลาง 1.5 · ต่ำกว่าเกณฑ์');
  assert.equal(t[1].icon, 'percent');
  assert.equal(t[2].sub, 'ค่ากลาง 1.0 · ต่ำกว่าเกณฑ์');
  assert.equal(t[3].label, 'Cash Ratio (ธ.ค.69)');
  assert.equal(t[3].sub, 'ค่ากลาง 0.8 · ต่ำกว่าเกณฑ์');
  assert.deepEqual([t[4].label, t[4].value, t[4].st, t[4].sub, t[4].icon], ['NWC (ธ.ค.69)', '7.53 ลบ.', 'ok', 'เป็นบวก', 'wallet']);
  assert.deepEqual([t[5].label, t[5].value, t[5].st, t[5].sub, t[5].icon], ['เงินบำรุงคงเหลือสุทธิ (ธ.ค.69)', '-62.83 ลบ.', 'bad', 'ติดลบ', 'banknote']);
});

test('riskTiles: pass above benchmark, missing values are dashes', () => {
  const r = riskOut();
  r.latest = { ...r.latest, currentRatio: 1.6, quickRatio: null, nwc: null, netCash: 0, riskScore: null };
  const t = R.riskTiles(r);
  assert.equal(t[0].value, '—'); assert.equal(t[0].sub, ''); assert.equal(t[0].st, 'none');
  assert.deepEqual([t[1].st, t[1].sub], ['ok', 'ค่ากลาง 1.5 · ผ่านเกณฑ์']);
  assert.deepEqual([t[2].value, t[2].st], ['—', 'none']);
  assert.deepEqual([t[4].value, t[4].st], ['—', 'none']);
  assert.deepEqual([t[5].st, t[5].sub], ['ok', 'เป็นบวก']);
  const r2 = riskOut(); r2.latest = null;
  r2.monthly.push({ month: 'ม.ค.70', currentRatio: 2, quickRatio: null, cashRatio: null, nwc: null, niDep: null, ebitda: null, netCash: null, riskScore: null });
  const t2 = R.riskTiles(r2);
  assert.equal(t2[0].label, 'Risk Score ล่าสุด (ม.ค.70)');
  assert.equal(t2[0].value, '—');
  assert.equal(t2[1].value, '2 เท่า');
  const r3 = riskOut(); r3.latest = { ...r3.latest, month: '' };
  for (const x of R.riskTiles(r3)) assert.ok(x.label.includes('(—)') && !x.label.includes('()'));
  const r4 = riskOut(); r4.monthly[0].month = '';
  const ins = R.riskInsight(r4, 'ov');
  assert.equal(ins.strong, 'Risk Score —–ธ.ค.69');
  assert.ok(!ins.text.includes('undefined') && ins.text.startsWith('—=3'));
});

test('riskInsight: monthly scores and liquidity', () => {
  const r = riskOut();
  const a = R.riskInsight(r, 'ov');
  assert.deepEqual(a, { tone: 'warn', strong: 'Risk Score ต.ค.69–ธ.ค.69', text: 'ต.ค.69=3, พ.ย.69=4, ธ.ค.69=3' });
  r.monthly.forEach((m) => { m.riskScore = 2; });
  const g = R.riskInsight(r, 'ov');
  assert.equal(g.tone, 'good'); assert.equal(g.strong, 'Risk Score ระดับ 2 ทุกเดือน'); assert.equal(g.text, 'ต.ค.69–ธ.ค.69');
  const l = R.riskInsight(riskOut(), 'liq');
  assert.equal(l.strong, 'สภาพคล่องเทียบค่ากลาง');
  assert.equal(l.tone, 'warn');
  assert.ok(l.text.includes('Current Ratio ต่ำกว่าค่ากลาง 1.5 ทุกเดือน'));
  assert.ok(l.text.includes('Quick Ratio ต่ำกว่าค่ากลาง 1.0 ทุกเดือน'));
  assert.ok(l.text.includes('Cash Ratio ต่ำกว่าค่ากลาง 0.8 ทุกเดือน'));
  const p = riskOut(); p.monthly[0].currentRatio = 1.6;
  assert.ok(R.riskInsight(p, 'liq').text.includes('Current Ratio ต่ำกว่าค่ากลาง 1.5 2 จาก 3 เดือน'));
  p.monthly.forEach((m) => { m.currentRatio = 2; m.quickRatio = 2; m.cashRatio = 2; });
  const ok = R.riskInsight(p, 'liq');
  assert.equal(ok.tone, 'good');
  assert.ok(ok.text.includes('Current Ratio ผ่านเกณฑ์ทุกเดือน'));
  const nc = riskOut(); nc.monthly.forEach((m) => { m.cashRatio = null; m.currentRatio = 2; m.quickRatio = 2; });
  assert.equal(R.riskInsight(nc, 'liq').tone, 'warn');
  assert.equal(R.riskInsight(riskOut(), 'nwc'), null);
});

test('riskChartSpecs: colours by level and sign, no annual means no yearly chart', () => {
  const r = riskOut();
  const ov = R.riskChartSpecs(r, 'ov');
  assert.deepEqual(Object.keys(ov), ['risk_monthly', 'risk_yearly']);
  assert.deepEqual(ov.risk_monthly.series[0].colors, ['#f59e0b', '#f97316', '#f59e0b']);
  assert.deepEqual(ov.risk_monthly.options, { yMax: 6, yUnit: '' });
  assert.deepEqual(ov.risk_yearly.options, { yMax: 6, yUnit: '' });
  assert.equal(R.riskChartSpecs(r, 'liq').risk_ratios.options.yUnit, '');
  const nwcSpecs = R.riskChartSpecs(r, 'nwc');
  assert.equal(nwcSpecs.risk_nwc.options.yUnit, ' ลบ.'); assert.equal(nwcSpecs.risk_netcash.options.yUnit, ' ลบ.');
  assert.equal(R.riskChartSpecs(r, 'ebitda').risk_ebitda.options.yUnit, ' ลบ.');
  assert.ok(R.riskChartSpecs(r, 'liq').risk_ratios.series.filter((x) => x.ref).every((x) => x.pointRadius === 0));
  assert.equal(R.riskChartSpecs(r, 'year').risk_yrRatio.options.yUnit, '');
  assert.deepEqual(ov.risk_monthly.labels, ['ต.ค.69', 'พ.ย.69', 'ธ.ค.69']);
  assert.deepEqual(ov.risk_yearly.labels, ['2568', '2569']);
  assert.deepEqual(ov.risk_yearly.series[0].data, [6, 3]);
  assert.deepEqual(ov.risk_yearly.series[0].colors, ['#7c3aed', '#f59e0b']);
  const liq = R.riskChartSpecs(r, 'liq').risk_ratios;
  assert.equal(liq.type, 'line');
  assert.deepEqual(liq.series.slice(0, 3).map((s) => s.color), [C.INDIGO, C.GREEN, '#f97316']);
  assert.deepEqual(liq.series.slice(3).map((s) => [s.label, s.ref, s.dash]), [['ค่ากลาง CR 1.5', true, [5, 4]], ['ค่ากลาง QR 1.0', true, [5, 4]], ['ค่ากลาง Cash 0.8', true, [5, 4]]]);
  assert.deepEqual(liq.series[3].data, [1.5, 1.5, 1.5]);
  assert.deepEqual(liq.series.slice(3).map((s) => s.color), ['rgba(99,102,241,.4)', 'rgba(16,185,129,.4)', 'rgba(249,115,22,.4)']);
  const nwc = R.riskChartSpecs(r, 'nwc');
  assert.deepEqual(nwc.risk_nwc.series[0].colors, [C.GREEN, C.RED, C.GREEN]);
  assert.deepEqual(nwc.risk_netcash.series[0].colors, [C.RED, C.RED, C.RED]);
  const eb = R.riskChartSpecs(r, 'ebitda').risk_ebitda;
  assert.deepEqual(eb.series.map((s) => [s.label, s.color]), [['EBITDA', C.GREEN], ['Ni+Dep', C.INDIGO]]);
  const yr = R.riskChartSpecs(r, 'year').risk_yrRatio;
  assert.equal(yr.series.length, 3);
  assert.deepEqual(yr.labels, ['2568', '2569']);
  r.annual = [];
  assert.ok(!('risk_yearly' in R.riskChartSpecs(r, 'ov')));
  assert.deepEqual(R.riskChartSpecs(r, 'year'), {});
});

test('riskChartSpecs: unscored month is null and slate', () => {
  const r = riskOut(); r.monthly[1].riskScore = null;
  const s = R.riskChartSpecs(r, 'ov').risk_monthly.series[0];
  assert.deepEqual(s.data, [3, null, 3]);
  assert.deepEqual(s.colors, ['#f59e0b', C.SLATE, '#f59e0b']);
});

test('riskBodyHtml: empty chart cards keep their title', () => {
  const r = riskOut();
  r.monthly.forEach((m) => { m.currentRatio = null; m.quickRatio = null; m.cashRatio = null; m.netCash = null; });
  const liq = V.riskBodyHtml(r, 'liq', 2570).toString();
  assert.match(liq, /Current \/ Quick \/ Cash Ratio รายเดือน<\/h2><p class="muted">ยังไม่มีข้อมูล/);
  assert.ok(!liq.includes('ข้อมูลรายปี'));
  const nwc = V.riskBodyHtml(r, 'nwc', 2570).toString();
  assert.match(nwc, /เงินบำรุงคงเหลือสุทธิ \(ล้านบาท\)<\/h2><p class="muted">ยังไม่มีข้อมูล/);
  assert.ok(nwc.includes('id="risk_nwc"'));
  r.annual = [];
  assert.match(V.riskBodyHtml(r, 'year', 2570).toString(), /Ratios รายปี<\/h2><p class="muted">ยังไม่มีข้อมูล/);
});

test('riskBodyHtml: titles, tiles only on ov, empty states', () => {
  const r = riskOut();
  const ov = V.riskBodyHtml(r, 'ov', 2570).toString();
  assert.equal((ov.match(/class="v"/g) || []).length, 6);
  assert.ok(ov.includes('Risk Score รายเดือน') && ov.includes('Risk Score รายปี'));
  assert.ok(ov.includes('id="risk_monthly"') && ov.includes('id="risk_yearly"'));
  const liq = V.riskBodyHtml(r, 'liq', 2570).toString();
  assert.ok(!liq.includes('class="v"'));
  assert.ok(liq.includes('Current / Quick / Cash Ratio รายเดือน') && liq.includes('ต่ำกว่าค่ากลาง 1.5 ทุกเดือน'));
  const nwc = V.riskBodyHtml(r, 'nwc', 2570).toString();
  assert.ok(nwc.includes('NWC รายเดือน (ล้านบาท)') && nwc.includes('เงินบำรุงคงเหลือสุทธิ (ล้านบาท)') && !nwc.includes('class="v"'));
  assert.ok(V.riskBodyHtml(r, 'ebitda', 2570).toString().includes('EBITDA และ Ni+Dep รายเดือน (ล้านบาท)'));
  assert.ok(V.riskBodyHtml(r, 'year', 2570).toString().includes('Ratios รายปี'));
  assert.ok(V.riskBodyHtml({ state: 'nodata' }, 'ov', 2570).toString().includes('ยังไม่มีข้อมูล'));
  assert.ok(V.riskBodyHtml({ state: 'error', message: 'พัง' }, 'ov', 2570).toString().includes('พัง'));
  r.annual = [];
  const noAnn = V.riskBodyHtml(r, 'ov', 2570).toString();
  assert.match(noAnn, /Risk Score รายปี<\/h2><p class="muted">ยังไม่มีข้อมูล/);
  assert.ok(!noAnn.includes('id="risk_yearly"'));
  assert.ok(V.riskBodyHtml(r, 'year', 2570).toString().includes('ยังไม่มีข้อมูล'));
});

test('riskBodyHtml: sheet text is escaped', () => {
  const r = riskOut();
  r.period = XSS; r.warnings = [XSS];
  r.monthly.forEach((m) => { m.month = XSS; });
  r.latest.month = XSS;
  for (const tab of R.RISK_TABS.map((x) => x.key)) assert.ok(!V.riskBodyHtml(r, tab, 2570).toString().includes('<img'), tab);
  assert.ok(V.riskBodyHtml(r, 'ov', 2570).toString().includes('&lt;img'));
  assert.ok(!V.riskBodyHtml({ state: 'error', message: XSS }, 'ov', 2570).toString().includes('<img'));
});
