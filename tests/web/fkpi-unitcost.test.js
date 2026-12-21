import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ucSource } from '../fixtures/fkpi.js';
import { loadGas, plain } from '../helpers/gas.js';

const { ctx: G } = loadGas();
const ucOut = () => plain(G.ucParse_(ucSource(), '11069', 'เสลภูมิ'));

globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location ??= { hash: '#/fkpi/unitcost', hostname: 'example.org' };

const C = await import('../../web/js/fkpi/common.js');
const U = await import('../../web/js/fkpi/unitcost.js');
const V = await import('../../web/js/views/fkpi-unitcost.js');

const XSS = '<img src=x onerror=alert(1)>';
const noMean = () => { const u = ucOut(); u.hospitals.forEach((h) => { h.opdMean = null; h.ipdMean = null; }); u.own.opdMean = null; u.own.ipdMean = null; return u; };

test('ucTabOf and tabs', () => {
  assert.deepEqual(U.UC_TABS.map((t) => [t.key, t.label]), [['ov', 'ภาพรวม'], ['prov', 'เทียบในจังหวัด'], ['zone', 'เทียบทั้งเขต'], ['sum', 'สรุป']]);
  assert.equal(U.ucTabOf({ tab: 'zone' }), 'zone');
  assert.equal(U.ucTabOf({ tab: 'x' }), 'ov');
  assert.equal(U.ucTabOf(undefined), 'ov');
});

test('ucDerived: pass, percent and IPD rank', () => {
  const d = U.ucDerived(ucOut());
  assert.equal(d.opdPass, false); assert.equal(d.opdPct, 2.8);
  assert.equal(d.ipdPass, true); assert.equal(d.ipdPct, -33.4);
  assert.equal(d.rank, 1); assert.equal(d.rankN, 4); assert.equal(d.rankText, 'อันดับ 1/4 (ต่ำสุด)');
  assert.equal(d.province.length, 3);
  const src = ucSource(); src.data[0].B = '';
  const byName = plain(G.ucParse_(src, '11069', 'เสลภูมิ'));
  assert.equal(byName.own.code, ''); assert.equal(byName.hospitals.filter((h) => h.isOwn).length, 1);
  const dn = U.ucDerived(byName);
  assert.deepEqual([dn.rank, dn.rankN, dn.opdPass], [1, 4, false]);
  assert.match(V.ucBodyHtml(byName, 'ov', 2570).toString(), /<h2>รพ\.เสลภูมิ · ร้อยเอ็ด<\/h2>/);
  assert.deepEqual(U.ucChartSpecs(byName, 'prov').uc_opdProv.labels[0], 'รพ.เสลภูมิ ★');
  const u2 = ucOut(); u2.hospitals[0].ipdCost = 20000; u2.own.ipdCost = 20000;
  const d2 = U.ucDerived(u2);
  assert.deepEqual([d2.rank, d2.rankText], [4, 'อันดับ 4/4']);
  const u3 = ucOut(); u3.own.ipdCost = null; u3.hospitals[0].ipdCost = null;
  const d3 = U.ucDerived(u3);
  assert.deepEqual([d3.rank, d3.rankN, d3.rankText, d3.ipdPass, d3.ipdPct], [null, 3, '', null, null]);
  const u4 = ucOut(); u4.own.opdMean = 0; u4.own.province = '';
  const d4 = U.ucDerived(u4);
  assert.equal(d4.opdPct, null); assert.equal(d4.opdPass, null);
  assert.deepEqual(d4.province, [u4.own]);
  assert.equal(U.ucDerived({ state: 'nodata' }).own, null);
});

test('ucTiles: legacy tile wording', () => {
  const t = U.ucTiles(ucOut());
  assert.equal(t.length, 4);
  assert.deepEqual(t[0], { icon: 'calculator', label: 'OPD Unit Cost', value: '1,038 บาท/ครั้ง', sub: 'Mean+1SD 1,010 · เกิน 2.8%', st: 'warn' });
  assert.deepEqual([t[1].label, t[1].value, t[1].sub, t[1].st, t[1].icon], ['IPD Unit Cost', '10,743 บาท/AdjRW', 'Mean+1SD 16,120 · อันดับ 1/4 (ต่ำสุด)', 'ok', 'calculator']);
  assert.deepEqual([t[2].label, t[2].value, t[2].sub, t[2].st, t[2].icon], ['ผลประเมิน OPD', 'ไม่ผ่าน', 'OPD เกิน Mean+1SD', 'bad', 'check-circle']);
  assert.deepEqual([t[3].label, t[3].value, t[3].sub, t[3].st], ['ผลประเมิน IPD', 'ผ่าน', 'IPD ≤ Mean+1SD', 'ok']);
  const n = U.ucTiles(noMean());
  assert.equal(n[0].sub, 'ไม่มีค่า Mean+1SD'); assert.equal(n[0].st, 'none');
  assert.equal(n[1].sub, 'ไม่มีค่า Mean+1SD · อันดับ 1/4 (ต่ำสุด)');
  assert.deepEqual([n[2].value, n[2].sub, n[2].st], ['—', '', 'none']);
  assert.deepEqual([n[3].value, n[3].sub, n[3].st], ['—', '', 'none']);
});

test('ucInsights and ucSummary', () => {
  const i = U.ucInsights(ucOut());
  assert.deepEqual(i[0], { tone: 'warn', strong: 'OPD Unit Cost 1,038 บาท/ครั้ง', text: 'สูงกว่า Mean+1SD (1,010) เกิน 2.8%' });
  assert.equal(i[1].tone, 'good'); assert.equal(i[1].strong, 'IPD Unit Cost 10,743 บาท/AdjRW');
  assert.equal(i[1].text, 'ผ่านเกณฑ์ ต่ำกว่า Mean+1SD (16,120) · อันดับ 1/4 (ต่ำสุด)');
  assert.deepEqual(U.ucInsights(noMean()), []);
  const s = U.ucSummary(ucOut());
  assert.deepEqual(s.good, ['IPD Unit Cost อันดับ 1/4 (ต่ำสุด)', 'IPD 10,743 ต่ำกว่า Mean+1SD 16,120']);
  assert.deepEqual(s.warn, ['OPD 1,038 เกิน Mean+1SD (1,010)']);
  const e = U.ucSummary(noMean());
  assert.deepEqual(e.warn, ['OPD ยังประเมินไม่ได้ (ไม่มีค่า Mean+1SD)', 'IPD ยังประเมินไม่ได้ (ไม่มีค่า Mean+1SD)']);
  assert.deepEqual(e.good, ['IPD Unit Cost อันดับ 1/4 (ต่ำสุด)']);
  const u = ucOut(); u.hospitals.forEach((h) => { h.ipdCost = null; h.opdMean = null; }); u.own.ipdCost = null; u.own.opdMean = null;
  assert.deepEqual(U.ucSummary(u).good, ['ยังไม่มีข้อมูล']);
  const ok = ucOut(); ok.own.opdMean = 2000; ok.own.ipdCost = 20000; ok.own.ipdMean = 30000; ok.hospitals[0].ipdCost = 20000;
  assert.deepEqual(U.ucSummary(ok).warn, ['ผ่านเกณฑ์ทั้งหมด']);
  const half = ucOut(); half.own.opdMean = null;
  const costGone = ucOut(); costGone.own.opdCost = null; costGone.own.ipdCost = null;
  assert.deepEqual(U.ucSummary(costGone).warn, ['OPD ยังประเมินไม่ได้ (ไม่มีค่า Unit Cost)', 'IPD ยังประเมินไม่ได้ (ไม่มีค่า Unit Cost)']);
  assert.deepEqual(U.ucSummary(half).warn, ['OPD ยังประเมินไม่ได้ (ไม่มีค่า Mean+1SD)']);
  const none = ucOut(); none.own.ipdCost = 20000; none.hospitals[0].ipdCost = 20000;
  none.hospitals.forEach((h) => { if (!h.isOwn) h.ipdCost = 1; });
  none.own.ipdMean = 10000;
  assert.deepEqual(U.ucSummary(none).good, ['ไม่มีรายการที่ผ่านเกณฑ์']);
});

test('ucChartSpecs: province from column A, zone order', () => {
  const u = ucOut();
  const p = U.ucChartSpecs(u, 'prov');
  assert.deepEqual(Object.keys(p), ['uc_opdProv', 'uc_ipdProv']);
  assert.deepEqual(p.uc_opdProv.labels, ['รพ.เสลภูมิ ★', 'รพ.ทดสอบเหนือ', 'รพ.ทดสอบใต้']);
  assert.equal(p.uc_opdProv.title, 'OPD Unit Cost ในจังหวัด');
  assert.equal(p.uc_ipdProv.title, 'IPD Unit Cost ในจังหวัด');
  assert.deepEqual(p.uc_opdProv.series[0].colors, [C.INDIGO, C.OTHER, C.OTHER]);
  assert.equal(p.uc_opdProv.series[0].label, 'บาท/ครั้ง');
  assert.equal(p.uc_ipdProv.series[0].label, 'บาท/AdjRW');
  assert.deepEqual(p.uc_opdProv.series[1], { label: 'Mean+1SD 1,010', data: [1010, 1010, 1010], color: C.AMBER, line: true, ref: true });
  const z = U.ucChartSpecs(u, 'zone');
  assert.deepEqual(Object.keys(z), ['uc_opdZone', 'uc_ipdZone']);
  assert.deepEqual(z.uc_opdZone.labels, ['รพ.ทดสอบเหนือ', 'รพ.ทดสอบใต้', 'รพ.เสลภูมิ ★', 'รพ.ทดสอบตะวันออก']);
  assert.deepEqual(z.uc_ipdZone.series[0].data, [10743, 13667, 16097, 16628]);
  assert.deepEqual(z.uc_ipdZone.series[0].colors, [C.INDIGO, C.OTHER, C.OTHER, C.OTHER]);
  assert.equal(z.uc_opdZone.title, 'OPD Unit Cost ทั้งเขต (เรียงมากไปน้อย)');
  assert.equal(z.uc_ipdZone.title, 'IPD Unit Cost ทั้งเขต (เรียงน้อยไปมาก)');
  assert.deepEqual(z.uc_ipdZone.series[1].data, [16120, 16120, 16120, 16120]);
  for (const tab of ['prov', 'zone']) for (const s of Object.values(U.ucChartSpecs(noMean(), tab))) assert.ok(!s.series.some((x) => x.line));
  assert.deepEqual(U.ucChartSpecs(u, 'ov'), {}); assert.deepEqual(U.ucChartSpecs(u, 'sum'), {});
  const b = ucOut(); b.hospitals[1].name = '';
  assert.ok(U.ucChartSpecs(b, 'prov').uc_opdProv.labels.includes('—'));
});

test('ucBodyHtml: tabs and cards', () => {
  const u = ucOut();
  const ov = V.ucBodyHtml(u, 'ov', 2570).toString();
  assert.match(ov, /<h2>รพ\.เสลภูมิ · ร้อยเอ็ด<\/h2>/);
  assert.equal((ov.match(/class="v"/g) || []).length, 4);
  assert.ok(ov.includes('OPD Unit Cost 1,038 บาท/ครั้ง'));
  const prov = V.ucBodyHtml(u, 'prov', 2570).toString();
  assert.ok(prov.includes('id="uc_opdProv"') && prov.includes('id="uc_ipdProv"') && !prov.includes('class="v"'));
  assert.ok(V.ucBodyHtml(u, 'zone', 2570).toString().includes('id="uc_ipdZone"'));
  const sum = V.ucBodyHtml(u, 'sum', 2570).toString();
  assert.ok(sum.includes('จุดแข็ง') && sum.includes('ต้องติดตาม') && sum.includes('<li>IPD 10,743 ต่ำกว่า Mean+1SD 16,120</li>'));
  const nm = noMean();
  for (const tab of ['prov', 'zone']) assert.match(V.ucBodyHtml(nm, tab, 2570).toString(), /id="uc_/);
  const e = noMean(); e.hospitals.forEach((h) => { h.opdCost = null; }); e.own.opdCost = null;
  assert.match(V.ucBodyHtml(e, 'prov', 2570).toString(), /OPD Unit Cost ในจังหวัด<\/h2><p class="muted">ยังไม่มีข้อมูล/);
  const nb = V.ucBodyHtml(nm, 'ov', 2570).toString();
  assert.ok(!nb.includes('1,010') && !nb.includes('16,120'));
  const nn = u; nn.own.name = ''; nn.own.province = '';
  assert.match(V.ucBodyHtml(nn, 'ov', 2570).toString(), /<h2>—<\/h2>/);
});

test('ucBodyHtml: empty states and escaping', () => {
  assert.ok(V.ucBodyHtml({ state: 'nodata' }, 'ov', 2570).toString().includes('ยังไม่มีข้อมูล'));
  assert.ok(V.ucBodyHtml({ state: 'error', message: 'พัง' }, 'ov', 2570).toString().includes('พัง'));
  assert.ok(!V.ucBodyHtml({ state: 'error', message: XSS }, 'ov', 2570).toString().includes('<img'));
  const u = ucOut();
  u.period = XSS; u.warnings = [XSS];
  for (const h of u.hospitals) { h.name = XSS; h.province = XSS; h.code = XSS; }
  u.own.name = XSS; u.own.province = XSS; u.own.code = XSS;
  for (const tab of U.UC_TABS.map((x) => x.key)) assert.ok(!V.ucBodyHtml(u, tab, 2570).toString().includes('<img'), tab);
  assert.ok(V.ucBodyHtml(u, 'ov', 2570).toString().includes('&lt;img'));
});

test('swapped verdicts: OPD passes, IPD fails', () => {
  const u = ucOut();
  for (const o of [u.own, u.hospitals[0]]) { o.opdCost = 900; o.ipdCost = 17000; }
  const t = U.ucTiles(u);
  assert.deepEqual([t[0].sub, t[0].st], ['Mean+1SD 1,010', 'ok']);
  assert.deepEqual([t[1].sub, t[1].st], ['Mean+1SD 16,120 · เกิน 5.5% · อันดับ 4/4', 'warn']);
  assert.deepEqual([t[2].value, t[2].st, t[3].value, t[3].st, t[3].sub], ['ผ่าน', 'ok', 'ไม่ผ่าน', 'bad', 'IPD เกิน Mean+1SD']);
  const i = U.ucInsights(u);
  assert.deepEqual(i[0], { tone: 'good', strong: 'OPD Unit Cost 900 บาท/ครั้ง', text: 'ผ่านเกณฑ์ ต่ำกว่า Mean+1SD (1,010)' });
  assert.deepEqual(i[1], { tone: 'warn', strong: 'IPD Unit Cost 17,000 บาท/AdjRW', text: 'สูงกว่า Mean+1SD (16,120) เกิน 5.5% · อันดับ 4/4' });
  const s = U.ucSummary(u);
  assert.deepEqual(s.good, ['OPD ผ่านเกณฑ์ Mean+1SD']);
  assert.deepEqual(s.warn, ['IPD 17,000 เกิน Mean+1SD (16,120)']);
});

test('Mean+1SD of 0 is missing; null cost has no unit', () => {
  const u = ucOut(); u.own.opdMean = 0; u.hospitals[0].opdMean = 0;
  const t = U.ucTiles(u);
  assert.deepEqual([t[0].sub, t[0].st, t[2].value], ['ไม่มีค่า Mean+1SD', 'none', '—']);
  assert.deepEqual(U.ucInsights(u).map((x) => x.strong), ['IPD Unit Cost 10,743 บาท/AdjRW']);
  assert.ok(!U.ucSummary(u).warn.some((x) => x.includes('(0)')));
  assert.ok(!U.ucChartSpecs(u, 'prov').uc_opdProv.series.some((x) => x.line));
  assert.ok(!U.ucChartSpecs(u, 'zone').uc_opdZone.series.some((x) => x.line));
  const n = ucOut(); n.own.opdCost = null; n.own.ipdCost = null;
  const nt = U.ucTiles(n);
  assert.equal(nt[0].value, '—'); assert.equal(nt[1].value, '—');
});

test('strengths card empty wording', () => {
  const none = ucOut(); none.own.ipdCost = 20000; none.hospitals[0].ipdCost = 20000; none.own.ipdMean = 10000; none.hospitals.forEach((h) => { if (!h.isOwn) h.ipdCost = 1; });
  assert.match(V.ucBodyHtml(none, 'sum', 2570).toString(), /จุดแข็ง<\/h2><ul><li>ไม่มีรายการที่ผ่านเกณฑ์<\/li>/);
  const nd = noMean(); nd.own.ipdCost = null; nd.hospitals.forEach((h) => { h.ipdCost = null; });
  assert.match(V.ucBodyHtml(nd, 'sum', 2570).toString(), /จุดแข็ง<\/h2><ul><li>ยังไม่มีข้อมูล<\/li>/);
});
