import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, flush, fire } from '../helpers/fake-dom.js';

const { chartIrisReport } = await import('../../web/js/iris/pages/chart.js');
const V = await import('../../web/js/views/chart-dashboard.js');
const { fmtNum } = await import('../../web/js/format.js');
const { _resetDocxLoader } = await import('../../web/js/report/docx.js');

const S = {
  fy: 2570, months: ['ต.ค.69', 'พ.ย.69'],
  overall: { patients: 4, due: 3, notDue: 1, insSent: 2, dueNotSent: 2, onTime: 1, late: 1, lateDaysDist: { '10': 1, '2': 3 } },
  monthly: {
    'ต.ค.69': { patients: 2, due: 1, notDue: 1, insSent: 1, dueNotSent: 1, onTime: 1, late: 0, lateDaysDist: {} },
    'พ.ย.69': { patients: 2, due: 2, notDue: 0, insSent: 1, dueNotSent: 1, onTime: 0, late: 1, lateDaysDist: { '10': 1 } },
  },
};
const ALL = chartIrisReport(S, 'all');
const ONE = chartIrisReport(S, 'พ.ย.69');

const overlay = () => document.querySelector('.iris-report-overlay');
let failSummary = false;
const reply = async (action) => {
  if (action === 'chart.summary') { if (failSummary) throw new Error('down'); return S; }
  if (action === 'erp.ai') return { result: { summary: 'สรุปทดสอบ', status: 'green', statusText: 'ดี', findings: [], recommendations: [], reportText: ['ย่อหน้า 1'] }, model: 'm', asOf: null };
  throw new Error('no answer for ' + action);
};
let env;
afterEach(() => {
  failSummary = false;
  if (globalThis.document) document.querySelectorAll('.iris-report-overlay').forEach((o) => o.remove());
  delete globalThis.Chart; delete globalThis.docx;
  _resetDocxLoader();
  env?.uninstall(); env = null;
});
const pick = async (el, v) => { el.value = v; fire(el, 'change'); await flush(); };
const aiCalls = () => env.calls.filter((c) => c[0] === 'erp.ai');

test('title, shortName and the five tiles from chartKpiTiles', () => {
  assert.equal(ALL.title, 'ติดตามชาร์ต IP');
  assert.equal(ALL.shortName, 'ชาร์ตIP');
  const t = V.chartKpiTiles(S.overall);
  assert.deepEqual(ALL.tiles.map((x) => [x.label, x.value]), t.map((x) => [x.label, x.value]));
  assert.ok(ALL.tiles.every((x) => typeof x.sub === 'string'));
  assert.deepEqual(chartIrisReport({ ...S, overall: null }, 'all').tiles, []);
});

test('four charts in the page order', () => {
  assert.deepEqual(ALL.charts.map((c) => [c.type, c.title]), [
    ['group', 'ส่งชาร์ตรายเดือน'], ['doughnut', 'ส่งทันเวลา / ชาร์ตช้า'],
    ['group', 'สัดส่วนส่งทันเวลารายเดือน (%)'], ['bar', 'จำนวนวันที่เกินกำหนด']]);
  assert.equal(ALL.charts[0].stacked, true);
  assert.equal(ALL.charts[2].unit, '%');
  assert.deepEqual(ALL.charts[0].labels, ['ต.ค.69', 'พ.ย.69']);
  assert.deepEqual(ALL.charts[3].labels, ['2 วัน', '10 วัน']);
  assert.deepEqual(ALL.charts[3].datasets[0].data, [3, 1]);
});

test('one month: charts carry that month only; empty charts are left out', () => {
  assert.deepEqual(ONE.charts[0].labels, ['พ.ย.69']);
  assert.deepEqual(ONE.charts[2].labels, ['พ.ย.69']);
  assert.equal(ONE.tiles[0].value, fmtNum(2));
  const oct = chartIrisReport(S, 'ต.ค.69');
  assert.deepEqual(oct.charts.map((c) => c.title), ['ส่งชาร์ตรายเดือน', 'ส่งทันเวลา / ชาร์ตช้า', 'สัดส่วนส่งทันเวลารายเดือน (%)']);
});

test('table: one row per month, strings only', () => {
  const t = ALL.tables[0];
  assert.equal(t.title, 'รายเดือน');
  assert.deepEqual(t.columns, ['เดือน', 'ส่งแล้ว', 'รอส่ง', 'ค้างส่ง', 'ส่งทันเวลา (%)']);
  const ms = V.chartMonthSeries(S.months, S.monthly, 'all');
  assert.equal(t.rows.length, ms.labels.length);
  assert.deepEqual(t.rows[0].slice(0, 4), ['ต.ค.69', '1', '0', '1']);
  assert.equal(t.rows[1][4], '0.0');
  assert.ok(t.rows.every((r) => r.length === 5 && r.every((v) => typeof v === 'string')));
  assert.equal(chartIrisReport(S, 'พ.ย.69').tables[0].rows.length, 1);
});

test('mount: params follow #c-month and the report follows the month', async () => {
  env = installDom({ api: reply });
  await V.mount(env.root);
  await flush();
  const go = env.root.querySelector('.phead-actions #iris-go');
  assert.ok(go && !go.disabled);
  go.click(); await flush();
  assert.deepEqual([aiCalls()[0][1].kind, aiCalls()[0][1].page, aiCalls()[0][1].fy], ['dashAnalysis', 'chart', 2570]);
  assert.ok(!('month' in aiCalls()[0][1]));
  await pick(env.root.querySelector('#c-month'), 'พ.ย.69');
  env.root.querySelector('#iris-go').click(); await flush();
  assert.equal(aiCalls().at(-1)[1].month, 'พ.ย.69');
  assert.equal(aiCalls().length, 2);
  assert.ok(env.root.textContent.includes('เดือน พ.ย.69'));
  env.root.querySelector('#iris-report').click(); await flush();
  const o = overlay();
  assert.ok(o.textContent.includes('พ.ย.69'));
  assert.ok(!o.textContent.includes('ต.ค.69'));
});

test('changing the month hides the old card', async () => {
  env = installDom({ api: reply });
  await V.mount(env.root);
  await flush();
  env.root.querySelector('#iris-go').click(); await flush();
  assert.equal(env.root.querySelector('#iris-card').hidden, false);
  await pick(env.root.querySelector('#c-month'), 'ต.ค.69');
  assert.equal(env.root.querySelector('#iris-card').hidden, true);
});

test('summary fails: buttons stay off', async () => {
  failSummary = true;
  env = installDom({ api: reply });
  await V.mount(env.root);
  await flush();
  assert.equal(env.root.querySelector('#iris-go').disabled, true);
  assert.equal(env.root.querySelector('#iris-report').disabled, true);
});

test('signed out: login link only', async () => {
  env = installDom({ api: reply, caps: null });
  await V.mount(env.root);
  await flush();
  assert.equal(env.root.querySelector('#iris-go'), null);
  assert.ok(env.root.querySelector('.phead-actions a').getAttribute('href').startsWith('#/login'));
});
