import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
globalThis.location = { hash: '#/chart', hostname: 'example.org' };

const { chartKpiTiles, chartMonthSeries, chartHistSeries } = await import('../../web/js/views/chart-dashboard.js');
const { lineReportText } = await import('../../web/js/views/chart-report.js');
const { navFor, MODULES } = await import('../../web/js/nav.js');
const { doughnutChart, barChart, lineChart } = await import('../../web/js/ui/charts.js');
const { fmtBaht } = await import('../../web/js/format.js');

const stat = { patients: 100, due: 80, notDue: 20, insSent: 70, dueNotSent: 10, onTime: 60, late: 20, lateDaysDist: { '10': 2, '2': 5, '1': 3 } };

test('chartKpiTiles: five tiles, bad only when overdue > 0', () => {
  const t = chartKpiTiles(stat);
  assert.deepEqual(t.map((x) => x.label), ['ผู้ป่วยจำหน่าย', 'ถึงกำหนดส่ง', 'ยังไม่ถึงกำหนด', 'ส่งแล้ว', 'ค้างส่ง']);
  assert.deepEqual(t.map((x) => x.value), ['100', '80', '20', '70', '10']);
  assert.equal(t[4].st, 'bad');
  assert.ok(t.every((x) => x.icon && x.st));
  assert.notEqual(chartKpiTiles({ ...stat, dueNotSent: 0 })[4].st, 'bad');
  assert.deepEqual(chartKpiTiles(null), []);
});

test('chartMonthSeries: waiting never negative, pct sums to 100.0', () => {
  const months = ['ต.ค.', 'พ.ย.'];
  const monthly = {
    'ต.ค.': { patients: 10, insSent: 8, dueNotSent: 4, onTime: 1, late: 2 },
    'พ.ย.': { patients: 10, insSent: 5, dueNotSent: 2, onTime: 0, late: 0 },
  };
  const s = chartMonthSeries(months, monthly, 'all');
  assert.deepEqual(s.labels, months);
  assert.deepEqual(s.sent, [8, 5]);
  assert.deepEqual(s.waiting, [0, 3]);
  assert.deepEqual(s.overdue, [4, 2]);
  assert.equal(s.onTimePct[0], 33.3);
  assert.equal(s.latePct[0], 66.7);
  assert.equal(Number((s.onTimePct[0] + s.latePct[0]).toFixed(1)), 100);
  assert.equal(s.onTimePct[1], null); // no data is not 0%
  assert.equal(s.latePct[1], null);
  const one = chartMonthSeries(months, monthly, 'พ.ย.');
  assert.deepEqual(one.labels, ['พ.ย.']);
  assert.deepEqual(one.sent, [5]);
  assert.deepEqual(chartMonthSeries(months, monthly, 'ม.ค.').labels, []);
});

test('chartHistSeries sorts numerically', () => {
  const h = chartHistSeries(stat.lateDaysDist);
  assert.deepEqual(h.labels, ['1 วัน', '2 วัน', '10 วัน']);
  assert.deepEqual(h.values, [3, 5, 2]);
  assert.deepEqual(chartHistSeries(null), { labels: [], values: [] });
});

const rows = [
  { hn: '99*****01', an: '6900001', name: 'สมมติ ท***', cid: '9*********123', admitDate: '01/10/2569', dcDate: '05/10/2569', dueDate: '20/10/2569', lateDays: 12 },
  { hn: '99*****02', an: '6900002', name: 'ทดสอบ ก***', cid: '9*********456', admitDate: '02/10/2569', dcDate: '06/10/2569', dueDate: '21/10/2569', lateDays: 0 },
];
const today = new Date('2026-12-17T03:00:00Z');

test('lineReportText: header, order, masked values only', () => {
  const t = lineReportText({ rows, fy: 2570, month: 'all', today });
  const lines = t.split('\n');
  assert.equal(lines[0], '🚨 รายงานติดตามชาร์ทค้างส่ง (เกินกำหนด)');
  assert.equal(lines[1], 'ประจำวันที่: 17 ธันวาคม 2569');
  assert.equal(lines[2], 'ปีงบ 2570 (ต.ค.69–ก.ย.70)');
  assert.ok(t.includes('📌 จำนวนที่ค้างส่ง: 2 ราย'));
  assert.ok(t.includes('1. HN: 99*****01 | AN: 6900001\n   ชื่อ-สกุล: สมมติ ท*** | เลขบัตร: 9*********123\n   Admit: 01/10/2569 | DC: 05/10/2569 | กำหนดส่ง: 20/10/2569\n   สถานะ: ค้างส่ง (เกินกำหนด 12 วัน)'));
  assert.ok(t.includes('สถานะ: ค้างส่ง (เกินกำหนด)\n'));
  assert.ok(t.indexOf('99*****01') < t.indexOf('99*****02'));
  assert.ok(!/\d{13}/.test(t));
  assert.ok(!t.includes('ข้อมูลเฉพาะเดือน'));
  assert.ok(lineReportText({ rows, fy: 2570, month: 'ต.ค.', today }).includes('ข้อมูลเฉพาะเดือน: ต.ค.'));
});

test('lineReportText: empty', () => {
  const t = lineReportText({ rows: [], fy: 2570, month: 'all', today });
  assert.ok(t.includes('📌 จำนวนที่ค้างส่ง: 0 ราย'));
  assert.ok(t.endsWith('✅ ยอดเยี่ยม! วันนี้ไม่มีชาร์ทค้างส่งครับ'));
});

test('nav: CHART is live with three entries and icons', () => {
  const c = MODULES.find((m) => m.code === 'CHART');
  assert.equal(c.live, true);
  assert.deepEqual(c.routes, { dashboard: '#/chart', individual: '#/chart/patients' });
  const g = navFor(['view.summary', 'view.individual']).find((x) => x.group === 'ระบบติดตาม Chart IP');
  assert.deepEqual(g.items.map((i) => i.href), ['#/chart', '#/chart/patients', '#/chart/report']); // the group holds CHART only
  const items = g.items.filter((i) => i.href.startsWith('#/chart'));
  assert.deepEqual(items.map((i) => i.href), ['#/chart', '#/chart/patients', '#/chart/report']);
  assert.ok(items.every((i) => i.icon && !i.locked));
  assert.equal(items[2].label, 'รายงานส่งกลุ่ม LINE');
  assert.equal(navFor([]).find((x) => x.group === 'ระบบติดตาม Chart IP').items.find((i) => i.href === '#/chart/report').locked, true);
});

test('charts without Chart.js return null', () => {
  assert.equal(doughnutChart({}, { labels: ['a'], values: [1], colors: ['#000'] }), null);
  assert.equal(barChart({}, { labels: ['a'], series: [], horizontal: true, yMax: 100, yUnit: '%' }), null);
});

test('doughnut and bar options', () => {
  let cfg;
  globalThis.Chart = class { constructor(c, o) { cfg = o; } static getChart() { return null; } };
  try {
    doughnutChart({}, { labels: ['a', 'b'], values: [1, 2], colors: ['#1', '#2'] });
    assert.equal(cfg.type, 'doughnut');
    assert.deepEqual(cfg.data.datasets[0].data, [1, 2]);
    barChart({}, { labels: ['a'], series: [{ label: 'x', data: [1] }], stacked: true, horizontal: true, yMax: 100, yUnit: '%' });
    assert.equal(cfg.options.indexAxis, 'y');
    const vAxis = cfg.options.scales.x.max === 100 ? cfg.options.scales.x : cfg.options.scales.y;
    assert.equal(vAxis.max, 100);
    assert.equal(cfg.options.plugins.tooltip.callbacks.label({ dataset: { label: 'x' }, parsed: { y: 5, x: 5 } }), 'x: 5%');
  } finally { delete globalThis.Chart; }
});

test('barChart default tooltip: baht from the value axis (x when horizontal, y otherwise)', () => {
  let cfg;
  globalThis.Chart = class { constructor(c, o) { cfg = o; } static getChart() { return null; } };
  try {
    barChart({}, { labels: ['a'], series: [{ label: 'งบประมาณ', data: [5000] }], horizontal: true });
    const h = cfg.options.plugins.tooltip.callbacks.label({ parsed: { x: 5000, y: 0 }, dataset: { label: 'งบประมาณ' } });
    assert.equal(h, 'งบประมาณ: ' + fmtBaht(5000));
    assert.ok(!h.includes(fmtBaht(0)));
    barChart({}, { labels: ['a'], series: [{ label: 'งบประมาณ', data: [5000] }] });
    assert.equal(cfg.options.plugins.tooltip.callbacks.label({ parsed: { x: 0, y: 5000 }, dataset: { label: 'งบประมาณ' } }), 'งบประมาณ: ' + fmtBaht(5000));
  } finally { delete globalThis.Chart; }
});

test('chartKpiTiles: patients 0 is no data', () => {
  assert.deepEqual(chartKpiTiles({ ...stat, patients: 0 }), []);
});

test('chartSearchHint / chartEmptyText / Q_MAX', async () => {
  const m = await import('../../web/js/views/chart-patients.js');
  assert.equal(m.CHART_Q_MAX, 40);
  assert.equal(m.chartSearchHint(), 'ค้นหาด้วย HN หรือ AN (พิมพ์บางส่วนได้)');
  assert.equal(m.chartEmptyText({ q: '', status: 'all', month: 'all' }), 'ยังไม่มีข้อมูล');
  assert.equal(m.chartEmptyText({ q: 'x', status: 'all', month: 'all' }), 'ไม่พบข้อมูลตามเงื่อนไขที่เลือก');
  assert.equal(m.chartEmptyText({ q: '', status: 'sent', month: 'all' }), 'ไม่พบข้อมูลตามเงื่อนไขที่เลือก');
  assert.equal(m.chartEmptyText({ q: '', status: 'all', month: 'ต.ค.69' }), 'ไม่พบข้อมูลตามเงื่อนไขที่เลือก');
});

test('chart registry destroys previous instances', async () => {
  const { chartRegistry } = await import('../../web/js/ui/charts.js');
  const reg = chartRegistry();
  const log = [];
  const mk = (n) => ({ destroy: () => log.push(n) });
  assert.equal(reg.track(null), null);
  reg.track(mk('a')); reg.track(mk('b'));
  reg.destroyAll();
  assert.deepEqual(log, ['a', 'b']);
  reg.destroyAll();
  assert.deepEqual(log, ['a', 'b']);
});

test('lineChart honours a series pointRadius and leaves the default alone otherwise', () => {
  let cfg;
  globalThis.Chart = class { constructor(c, o) { cfg = o; } static getChart() { return null; } };
  try {
    lineChart({}, { labels: ['a'], series: [{ label: 'ref', data: [1], pointRadius: 0 }, { label: 'v', data: [2] }], yUnit: '' });
    assert.equal(cfg.data.datasets[0].pointRadius, 0);
    assert.ok(!('pointRadius' in cfg.data.datasets[1]));
    assert.equal(cfg.options.plugins.tooltip.callbacks.label({ dataset: { label: 'v' }, parsed: { y: 1.06 } }), 'v: 1.06');
  } finally { delete globalThis.Chart; }
});
