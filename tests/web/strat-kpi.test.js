import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kpiSource } from '../fixtures/strat.js';
import { loadGas, plain } from '../helpers/gas.js';

const { ctx: G } = loadGas();
const kpiOut = () => plain(G.stratKpiParse_(kpiSource(), 2570));

globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location ??= { hash: '#/strat', hostname: 'example.org' };

const C = await import('../../web/js/strat/common.js');
const K = await import('../../web/js/strat/kpi.js');
const V = await import('../../web/js/views/strat-kpi.js');
const Pg = await import('../../web/js/fkpi/page.js');
const P = await import('../../web/js/fin/parts.js');

const XSS = '<img src=x onerror=alert(1)>';
const ids = (rows) => rows.map((r) => r.item.id);
const noFilter = { strategy: 'all', q: '', month: 'latest' };

test('kpiRows: latest by default, month index, strategy and search', () => {
  const k = kpiOut();
  const rows = K.kpiRows(k, noFilter);
  const r1 = rows.find((r) => r.item.id === 'K01');
  assert.equal(r1.value, 92); assert.equal(r1.st, 'pass');
  const r3 = rows.find((r) => r.item.id === 'K03');
  assert.equal(r3.value, null); assert.equal(r3.st, 'wait');
  const m0 = K.kpiRows(k, { ...noFilter, month: '0' }).find((r) => r.item.id === 'K01');
  assert.equal(m0.value, 80); assert.equal(m0.st, 'fail');
  assert.deepEqual(ids(K.kpiRows(k, { ...noFilter, strategy: 5 })), ['K05', 'K06']);
  assert.deepEqual(ids(K.kpiRows(k, { ...noFilter, strategy: '5' })), ['K05', 'K06']);
  assert.deepEqual(ids(K.kpiRows(k, { ...noFilter, q: 'รอคอย' })), ['K02']);
  assert.equal(K.kpiRows(null, noFilter).length, 0);
});

test('kpiMonthOptions: latest then the 12 months', () => {
  const k = kpiOut();
  const o = K.kpiMonthOptions(k);
  assert.equal(o.length, 13);
  assert.deepEqual(o[0], { value: 'latest', label: 'ผลงานล่าสุด' });
  assert.deepEqual(o[1], { value: '0', label: k.months[0] });
});

test('kpiTiles: counts and last-year tile', () => {
  const k = kpiOut();
  const t = K.kpiTiles(K.kpiRows(k, noFilter), k);
  assert.equal(t.length, 5);
  assert.deepEqual(t.slice(0, 4).map((x) => [x.label, x.value]), [['KPI ทั้งหมด', 7], ['ผ่านเกณฑ์', 3], ['ไม่ผ่านเกณฑ์', 1], ['รอข้อมูล', 3]]);
  assert.deepEqual(t.slice(0, 4).map((x) => [x.icon, x.st]), [['target', 'info'], ['check-circle', 'ok'], ['x-circle', 'bad'], ['clock', 'warn']]);
  assert.equal(t[4].label, 'ผลงานปี 2569 ผ่านเป้าปีนี้');
  assert.equal(t[4].value, '1/3'); assert.equal(t[4].sub, '2 ตัวยังไม่กำหนดเป้า');
  assert.equal(t[4].icon, 'calendar-check');
});

test('kpiStrategyRows: all items, latest', () => {
  const s = K.kpiStrategyRows(kpiOut());
  assert.deepEqual(s.map((r) => r.pct), [100, 100, 0, 0, 0]);
  assert.deepEqual(s.map((r) => r.n), [1, 2, 1, 1, 2]);
  assert.deepEqual(s.map((r) => r.name), C.STRAT_NAMES);
  assert.equal(K.kpiStrategyRows(null)[0].pct, null);
});

test('kpiBadge', () => {
  assert.deepEqual(K.kpiBadge('pass'), { text: '✓ ผ่าน', tone: 'ok' });
  assert.deepEqual(K.kpiBadge('fail'), { text: '✗ ไม่ผ่าน', tone: 'bad' });
  assert.deepEqual(K.kpiBadge('notarget'), { text: 'ยังไม่กำหนดเป้า', tone: 'warn' });
  assert.deepEqual(K.kpiBadge('wait'), { text: 'รอข้อมูล', tone: 'none' });
});

test('kpiChartSpecs: doughnut and strategy bar', () => {
  const k = kpiOut();
  const s = K.kpiChartSpecs(K.kpiRows(k, noFilter), k);
  assert.equal(s.kpi_pie.type, 'doughnut');
  assert.deepEqual(s.kpi_pie.values, [3, 1, 3]);
  assert.deepEqual(s.kpi_pie.colors, [C.ST_PASS, C.ST_FAIL, C.ST_WAIT]);
  assert.deepEqual(s.kpi_bar.series[0].data, [100, 100, 0, 0, 0]);
  assert.deepEqual(s.kpi_bar.series[0].colors, C.STRAT_COLORS);
  assert.deepEqual(s.kpi_bar.options, { horizontal: true, yMax: 100, yUnit: '%' });
});

test('common: names, colours, months', () => {
  assert.deepEqual(C.STRAT_NAMES, ['PP&P Excellence', 'Service Excellence', 'People Excellence', 'Governance Excellence', 'Health Economic']);
  assert.deepEqual(C.STRAT_COLORS, ['#6366f1', '#10b981', '#f97316', '#ec4899', '#8b5cf6']);
  assert.deepEqual([C.ST_PASS, C.ST_FAIL, C.ST_WAIT], ['#10b981', '#f43f5e', '#64748b']);
  assert.deepEqual(C.fyMonths(2570), kpiOut().months);
  assert.equal(C.fyMonths('x'), null);
  assert.equal(C.NAMES_NOTE, 'เข้าสู่ระบบเพื่อดูชื่อผู้รับผิดชอบ');
});

const ui = { month: 'latest', strategy: 'all', q: '' };

test('strat-kpi view: escapes every sheet string', () => {
  const k = kpiOut();
  k.months = k.months.map(() => XSS);
  k.lastYearLabel = XSS;
  k.warnings = [XSS];
  k.items.forEach((i) => { i.name = XSS; i.targetText = XSS; i.unit = XSS; if (i.owner !== null) i.owner = XSS; });
  const out = V.kpiBodyHtml(k, ui, { fy: 2570, fyNote: '', namesHidden: false }).toString();
  assert.doesNotMatch(out, /<img/);
  assert.match(out, /&lt;img/);
  const m = V.kpiFiltersHtml(k, ui).toString();
  assert.doesNotMatch(m, /<img/);
});

test('strat-kpi view: names hidden, nodata and error', () => {
  const k = kpiOut();
  const hidden = V.kpiBodyHtml(k, ui, { fy: 2570, fyNote: '', namesHidden: true }).toString();
  assert.match(hidden, new RegExp(C.NAMES_NOTE));
  assert.doesNotMatch(hidden, /กลุ่มงานทดสอบ/);
  assert.match(hidden, /<td>—<\/td>/);
  const shown = V.kpiBodyHtml(k, ui, { fy: 2570, fyNote: '', namesHidden: false }).toString();
  assert.match(shown, /กลุ่มงานทดสอบ 1/);
  assert.doesNotMatch(shown, new RegExp(C.NAMES_NOTE));
  assert.match(shown, /สรุปตามยุทธศาสตร์/);
  assert.match(shown, /รายละเอียดตัวชี้วัด/);
  const nd = V.kpiBodyHtml({ state: 'nodata' }, ui, { fy: 2570, fyNote: '', namesHidden: false }).toString();
  assert.match(nd, /ยังไม่มีข้อมูล/); assert.doesNotMatch(nd, /kpi-tile/);
  const er = V.kpiBodyHtml({ state: 'error', message: 'ข้อความทดสอบ' }, ui, { fy: 2570, fyNote: '', namesHidden: false }).toString();
  assert.match(er, /ข้อความทดสอบ/);
  const none = V.kpiBodyHtml(k, { ...ui, q: 'ไม่มีทางเจอ' }, { fy: 2570, fyNote: '', namesHidden: false }).toString();
  assert.match(none, /ไม่พบตัวชี้วัด/);
  assert.equal(V.kpiDesc(k), '7 ตัวชี้วัด');
  assert.equal(V.kpiDesc(null), 'ตัวชี้วัดตามแผนยุทธศาสตร์');
});

test('strat-kpi view: table headers, badge classes and FY note', () => {
  const k = kpiOut();
  const info = { fy: 2570, fyNote: 'ข้อมูลที่ได้เป็นของปีงบ 2569', namesHidden: false };
  const out = V.kpiBodyHtml(k, ui, info).toString();
  assert.match(out, /ข้อมูลที่ได้เป็นของปีงบ 2569/);
  const ths = [...out.match(/<thead><tr>(.*?)<\/tr><\/thead>/)[1].matchAll(/<th>(.*?)<\/th>/g)].map((m) => m[1]);
  assert.deepEqual(ths, ['ลำดับ', 'ยุทธศาสตร์', 'ตัวชี้วัด', 'เป้าหมาย', 'ผลงาน', 'ผลงานปี 2569', 'ผู้รับผิดชอบ', 'สถานะ']);
  assert.match(out, /badge-ok">✓ ผ่าน/);
  assert.match(out, /badge-error">✗ ไม่ผ่าน/);
  assert.match(out, /badge-warn">ยังไม่กำหนดเป้า/);
  assert.match(out, /badge-muted">รอข้อมูล/);
});

test('drawSpecs: doughnut and unstacked line', () => {
  const calls = [];
  const orig = globalThis.Chart;
  class FakeChart {
    static getChart() { return null; }
    constructor(canvas, cfg) { this.cfg = cfg; this.data = cfg.data; calls.push(cfg); }
    update() {} destroy() {}
  }
  globalThis.Chart = FakeChart;
  try {
    const canvases = { kpi_pie: { closest: () => null }, bar1: { closest: () => null } };
    const body = { querySelector: (sel) => canvases[sel.slice(1)] };
    const registry = { destroyAll() {}, track: (c) => c };
    Pg.drawSpecs(body, {
      kpi_pie: { type: 'doughnut', title: 't', labels: ['a', 'b'], values: [3, 1], colors: ['#111', '#222'] },
      bar1: { type: 'bar', title: 'u', labels: ['x'], series: [{ label: 'v', data: [1] }, { label: 'ln', data: [2], line: true }, { label: 'ln2', data: [3], line: true }], options: { stacked: true } },
    }, registry);
    assert.equal(calls[0].type, 'doughnut');
    assert.deepEqual(calls[0].data.datasets[0].data, [3, 1]);
    const bar = calls[1];
    const lines = bar.data.datasets.filter((d) => d.type === 'line');
    assert.equal(lines.length, 2);
    assert.ok(lines.every((d) => d.stack.startsWith('_line')));
    assert.notEqual(lines[0].stack, lines[1].stack);
    assert.ok(bar.data.datasets.filter((d) => d.type !== 'line').every((d) => d.stack === undefined));
  } finally { globalThis.Chart = orig; }
  assert.equal(P.specHasData({ type: 'doughnut', values: [0, 0, 0] }), false);
  assert.equal(P.specHasData({ type: 'doughnut', values: [0, 2, 0] }), true);
});
