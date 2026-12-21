import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tpsSource } from '../fixtures/fkpi.js';
import { loadGas, plain } from '../helpers/gas.js';

const { ctx: G } = loadGas();
const tpsOut = () => plain(G.tpsParse_(tpsSource()));

globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location ??= { hash: '#/fkpi', hostname: 'example.org' };

const C = await import('../../web/js/fkpi/common.js');
const T = await import('../../web/js/fkpi/tps.js');
const V = await import('../../web/js/views/fkpi-tps.js');
const P = await import('../../web/js/fin/parts.js');
const PF = await import('../../web/js/fin/planfin.js');
const { MODULES, navFor } = await import('../../web/js/nav.js');

const XSS = '<img src=x onerror=alert(1)>';

test('fmtVal and fmtInt', () => {
  assert.equal(C.fmtVal(120), '120');
  assert.equal(C.fmtVal(1038), '1,038');
  assert.equal(C.fmtVal(-1.5), '-1.5');
  assert.equal(C.fmtVal(1.234), '1.23');
  assert.equal(C.fmtVal(null), '—');
  assert.equal(C.fmtInt(1234.6), '1,235');
  assert.equal(C.ST_COLOR.bad, C.RED);
});

test('tpsTabOf: unknown falls back to ov', () => {
  assert.equal(T.tpsTabOf({ tab: 'p3' }), 'p3');
  assert.equal(T.tpsTabOf({ tab: 'zzz' }), 'ov');
  assert.equal(T.tpsTabOf(undefined), 'ov');
  assert.equal(T.TPS_TABS.length, 6);
});

test('tpsGradeInfo', () => {
  assert.deepEqual(T.tpsGradeInfo('C'), { grade: 'C', label: 'พอใช้', st: 'warn' });
  assert.equal(T.tpsGradeInfo('A').st, 'ok');
  assert.equal(T.tpsGradeInfo('B').st, 'info');
  assert.equal(T.tpsGradeInfo('F').st, 'bad');
  assert.equal(T.tpsGradeInfo(null), null);
  assert.equal(T.tpsGradeInfo('Z'), null);
});

test('tpsCatRows: seven categories plus the total', () => {
  const rows = T.tpsCatRows(tpsOut());
  assert.equal(rows.length, 8);
  assert.deepEqual(rows[0], { key: 'planfin', label: rows[0].label, score: 1, max: 2, pct: 50, st: 'warn' });
  const acc = rows.find((r) => r.key === 'accounting');
  assert.equal(acc.pct, 100); assert.equal(acc.st, 'ok');
  const tot = rows[7];
  assert.deepEqual(tot, { key: 'total', label: 'รวมทั้งหมด', score: 9.5, max: 15, pct: 63, st: 'warn' });
});

test('tpsCatRows: no numbers is none, never a red zero bar', () => {
  const t = tpsOut();
  t.cats[0].score = null; t.cats[0].max = null;
  t.cats[1].max = 0;
  t.summary = { totalScore: null, totalMax: null, grade: null };
  const rows = T.tpsCatRows(t);
  assert.equal(rows[0].st, 'none'); assert.equal(rows[0].pct, 0);
  assert.equal(rows[1].st, 'none');
  assert.equal(rows[7].st, 'none'); assert.equal(rows[7].pct, 0);
  const h = V.tpsBodyHtml({ ...t, state: 'ok' }, 'ov', 2570).toString();
  assert.ok(h.includes('— / —'));
  assert.ok(!h.includes('>0 / 0<'));
  assert.ok(h.includes('ยังไม่มีข้อมูล'));
});

test('tpsTiles: p2 tiles carry criteria, result and score', () => {
  const t = tpsOut();
  const p2 = T.tpsTiles(t, 'p2');
  assert.equal(p2.length, 4);
  assert.equal(p2[0].label, '1.2.1 ระยะเวลาชำระเจ้าหนี้การค้า');
  assert.equal(p2[0].value, '120 วัน');
  assert.equal(p2[0].st, 'bad');
  assert.equal(p2[0].icon, 'gauge');
  assert.ok(p2[0].sub.includes('เกณฑ์ ≤ 90 วัน'));
  assert.ok(p2[0].sub.includes('คะแนน 0/1'));
  assert.equal(p2.find((x) => x.label.startsWith('1.2.2')).st, 'ok');
  const p3 = T.tpsTiles(t, 'p3');
  const lc = p3.find((x) => x.label.startsWith('1.3.1.3'));
  assert.equal(lc.st, 'info');
  assert.ok(lc.sub.includes('ไม่คิดคะแนน'));
});

test('unscored TPS indicators: none, never a fake zero (F2, F6)', () => {
  const t = tpsOut();
  t.indicators.filter((i) => i.code.startsWith('1.2.')).forEach((i) => { i.score = null; });
  assert.equal(T.tpsAlert(t, 'p2'), null);
  const p2 = T.tpsTiles(t, 'p2');
  assert.ok(p2.every((x) => x.st === 'none' && x.sub.includes('ยังไม่ประเมิน') && !x.sub.includes('คะแนน 0')));
  assert.equal(T.tpsIndSt({ maxScore: 1, score: null }), 'none');
  const t2 = tpsOut();
  t2.indicators.find((i) => i.code === '2.2.2').score = null;
  const a = T.tpsAlert(t2, 'r2');
  assert.ok(a === null || !a.strong.includes('/' + 0));
  t2.cats.find((c) => c.key === 'asset').score = null;
  const row = T.tpsCatRows(t2).find((r) => r.key === 'asset');
  assert.equal(row.st, 'none'); assert.equal(row.pct, 0);
  assert.ok(V.tpsBodyHtml(t2, 'ov', 2570).toString().includes('ยังไม่มีข้อมูล'));
});

test('TPS indicator without an actual value shows a bare dash (F6)', () => {
  const t = tpsOut();
  const ind = t.indicators.find((i) => i.code === '1.2.1'); ind.actual = null;
  assert.equal(T.tpsTiles(t, 'p2')[0].value, '—');
  const a = T.tpsAlert(t, 'p2');
  if (a && a.text.includes('พบค่า')) assert.ok(!a.text.includes('— วัน') && !a.text.includes('— คะแนน'));
});

test('tpsAlert: full pass and first failure', () => {
  const t = tpsOut();
  const a = T.tpsAlert(t, 'p3');
  assert.equal(a.tone, 'bad');
  assert.equal(a.strong, 'ไม่ผ่านเกณฑ์ (4/5 คะแนน)');
  assert.ok(a.text.startsWith('OPD Unit Cost พบค่า 1,038 บาท/ครั้ง (เกณฑ์: ค่ากลาง 1,010)'));
  t.indicators.find((i) => i.code === '2.2.2').score = 1;
  const g = T.tpsAlert(t, 'r2');
  assert.deepEqual(g, { tone: 'good', strong: 'ผ่านเต็ม 2/2 คะแนน', text: 'NWC และ Cash Ratio อยู่ในเกณฑ์' });
  assert.equal(T.tpsAlert(t, 'ov'), null);
});

test('tpsChartSpecs: one chart per unit', () => {
  const t = tpsOut();
  const s = T.tpsChartSpecs(t, 'p3');
  assert.equal(Object.keys(s).length, 5);
  const pct = Object.values(s).find((x) => x.title === 'ค่าจริงเทียบเกณฑ์ (%)');
  assert.deepEqual(pct.labels, ['1.3.1.3 LC ค่าแรงบุคลากร', '1.3.3.1 อัตราครองเตียง']);
  assert.deepEqual(pct.series[1].data, [49.09, 80]);
  assert.deepEqual(pct.series[0].colors, ['1.3.1.3', '1.3.3.1'].map((c) => C.ST_COLOR[T.tpsIndSt(t.indicators.find((i) => i.code === c))]));
  const score = Object.values(s).find((x) => x.title === 'ค่าจริงเทียบเกณฑ์ (คะแนน)');
  assert.equal(score.series.length, 1);
  assert.ok(Object.values(s).some((x) => x.title === 'ค่าจริงเทียบเกณฑ์'));
  assert.deepEqual(Object.keys(s), ['tps_p3_0', 'tps_p3_1', 'tps_p3_2', 'tps_p3_3', 'tps_p3_4']);
  assert.equal(pct.options.yUnit, '%'); assert.equal(score.options.yUnit, '');
  assert.ok(Object.values(s).every((x) => x.options.yUnit === (x === pct ? '%' : '')));
  const ov = T.tpsChartSpecs(t, 'ov');
  assert.equal(ov.tps_score.options.yUnit, '');
  assert.deepEqual(ov.tps_score.series[0].data, [1, 1.5, 1, 1, 2, 2, 1]);
  assert.equal(ov.tps_score.labels.length, 7);
  t.cats[0].score = null;
  assert.equal(T.tpsChartSpecs(t, 'ov').tps_score.series[0].data[0], null);
});

test('tpsBodyHtml: grade C, criteria table, no fallback numbers', () => {
  const t = tpsOut();
  const s = V.tpsBodyHtml(t, 'ov', 2570).toString();
  assert.ok(s.includes('C พอใช้'));
  assert.ok(s.includes('คะแนน 9.5 / 15'));
  assert.equal((s.match(/aria-current="true"/g) || []).length, 1);
  assert.match(s, /<tr[^>]*aria-current="true"[^>]*>.*?พอใช้.*?← 9\.5 คะแนน/);
  assert.ok(s.includes('id="tps_score"'));
  const empty = V.tpsBodyHtml({ ...t, summary: { totalScore: null, totalMax: null, grade: null } }, 'ov', 2570).toString();
  assert.ok(empty.includes('<strong class="v" style="--fit-len:1">—</strong>'), empty);
  assert.ok(!empty.includes('aria-current'));
  assert.ok(!empty.includes('/ 15'));
  assert.ok(V.tpsBodyHtml({ state: 'nodata' }, 'ov', 2570).toString().includes('ยังไม่มีข้อมูล'));
  assert.ok(V.tpsBodyHtml({ state: 'error', message: 'พัง' }, 'ov', 2570).toString().includes('พัง'));
  const p2 = V.tpsBodyHtml(t, 'p2', 2570).toString();
  assert.ok(p2.includes('1.2.1 ระยะเวลาชำระเจ้าหนี้การค้า'));
});

test('tpsBodyHtml: sheet text is escaped', () => {
  const t = tpsOut();
  t.period = XSS; t.warnings = [XSS];
  for (const i of t.indicators) { i.code = XSS; i.name = XSS; i.unit = XSS; i.criteria = XSS; i.result = XSS; }
  t.cats.forEach((c) => { c.label = XSS; });
  for (const tab of T.TPS_TABS.map((x) => x.key)) {
    const s = V.tpsBodyHtml(t, tab, 2570).toString();
    assert.ok(!s.includes('<img'), tab);
  }
  assert.ok(V.tpsBodyHtml(t, 'p1', 2570).toString().includes('&lt;img'));
  assert.ok(!V.tpsBodyHtml({ state: 'error', message: XSS }, 'ov', 2570).toString().includes('<img'));
});

test('specHasData: shared by FIN and PlanFin', () => {
  assert.equal(P.specHasData({ type: 'bar', series: [{ ref: true, data: [1] }] }), false);
  assert.equal(P.specHasData({ type: 'bar', series: [{ data: [null, 2] }] }), true);
  assert.equal(P.specHasData({ type: 'doughnut', values: [1] }), true);
  assert.equal(P.specHasData({ type: 'doughnut', values: [null] }), false);
  assert.equal(P.specHasData(undefined), false);
  assert.equal(PF.pfSpecHasData, P.specHasData);
});

test('nav: FKPI is live with three links', () => {
  const fkpi = MODULES.find((m) => m.code === 'FKPI');
  assert.equal(fkpi.live, true);
  assert.deepEqual(fkpi.routes, { dashboard: '#/fkpi' });
  const hrefs = navFor(['view.summary']).flatMap((g) => g.items).filter((i) => i.href.startsWith('#/fkpi')).map((i) => i.href);
  assert.deepEqual(hrefs, ['#/fkpi', '#/fkpi/risk', '#/fkpi/unitcost']);
});

test('page helper exports', async () => {
  const Pg = await import('../../web/js/fkpi/page.js');
  assert.equal(typeof Pg.mountFkpi, 'function');
  assert.equal(typeof Pg.drawSpecs, 'function');
});
