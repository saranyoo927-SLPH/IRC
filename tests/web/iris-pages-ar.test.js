import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, flush, fire } from '../helpers/fake-dom.js';

const { arIrisReport } = await import('../../web/js/iris/pages/ar-ipd.js');
const V = await import('../../web/js/views/ar-dashboard.js');
const { fmtNum } = await import('../../web/js/format.js');
const { _resetDocxLoader } = await import('../../web/js/report/docx.js');

const rw = (o) => ({ fn: 'UCS', db: 1000, cp: 800, pd: 300, ou: 500, md: '04/2567', st: 'ค้างชำระ', ag: '30 วัน', cl: 'ส่งแล้ว', ...o });
const RAW = [
  rw({}), rw({ fn: 'SSS', db: 200, cp: 150, pd: 50, ou: 100, md: '05/2567', ag: '90 วัน' }),
  rw({ fn: 'LGO', md: '10/2568', ag: 'เกิน 1 ปี', cl: 'รอส่ง', db: 700, ou: 250 }), rw({ fn: 'OFC', md: '11/2568', db: 90, cp: 0, pd: 0, ou: 90, ag: 'ไม่เกิน 1 ปี' }),
];
const prep = V.arPrepRows(RAW);
const R = arIrisReport(V.arApplyFilters(prep, { fy: 2569 }));

const overlay = () => document.querySelector('.iris-report-overlay');
const reply = async (action) => {
  if (action === 'ar.data') return { asOf: '16/12/2025', rows: RAW };
  if (action === 'erp.ai') return { result: { summary: 'สรุปทดสอบ', status: 'green', statusText: 'ดี', findings: [], recommendations: [], reportText: ['ย่อหน้า 1'] }, model: 'm', asOf: '16/12/2025' };
  throw new Error('no answer for ' + action);
};
let env;
afterEach(() => {
  if (globalThis.document) document.querySelectorAll('.iris-report-overlay').forEach((o) => o.remove());
  delete globalThis.Chart; delete globalThis.docx;
  _resetDocxLoader();
  env?.uninstall(); env = null;
});
const pick = async (el, v) => { el.value = v; fire(el, 'change'); await flush(); };
const aiCalls = () => env.calls.filter((c) => c[0] === 'erp.ai');

test('title, shortName and the four tiles with plain-text sub lines', () => {
  assert.equal(R.title, 'ลูกหนี้ค่ารักษาพยาบาลผู้ป่วยใน (IPD)');
  assert.equal(R.shortName, 'ลูกหนี้IPD');
  const t = V.arTotals(V.arApplyFilters(prep, { fy: 2569 }));
  assert.deepEqual(R.tiles.map((x) => x.label), ['ภาระหนี้ (เรียกเก็บ)', 'ประมาณการชดเชย', 'รับชำระแล้ว', 'ลูกหนี้คงเหลือ']);
  assert.equal(R.tiles[0].value, fmtNum(t.db));
  assert.equal(R.tiles[3].value, fmtNum(t.ou));
  assert.ok(R.tiles.every((x) => typeof x.sub === 'string' && !x.sub.includes('<')));
  assert.ok(R.tiles[1].sub.startsWith('คิดเป็น '));
});

test('five charts in the page order, ages in AGE_ORDER', () => {
  assert.deepEqual(R.charts.map((c) => [c.type, c.title]), [
    ['group', 'กลุ่มสิทธิ (Top 10)'], ['hbar', 'อัตราจัดเก็บตามกลุ่มสิทธิ (%)'], ['bar', 'ยอดคงเหลือแยกตามช่วงอายุหนี้'],
    ['bar', 'ยอดคงเหลือตามสถานะการเคลม (Top 10)'], ['line', 'แนวโน้มรายเดือน']]);
  assert.equal(R.charts[0].datasets.length, 4);
  assert.deepEqual(R.charts[2].labels, ['ไม่เกิน 1 ปี', 'เกิน 1 ปี']);
});

test('table: one row per group and a total row, strings only', () => {
  const t = R.tables[0];
  assert.equal(t.title, 'ตารางสรุปรายกลุ่มสิทธิ');
  assert.equal(t.moreHref, '#/ar');
  const ft = V.arFundTable(V.arApplyFilters(prep, { fy: 2569 }));
  assert.equal(t.rows.length, ft.rows.length + 1);
  assert.equal(t.rows.at(-1)[0], 'รวมทั้งหมด');
  assert.ok(t.rows.every((r) => r.length === t.columns.length && r.every((v) => typeof v === 'string')));
});

test('mount: params follow #a-fy ("all" and a year), report follows the fy', async () => {
  env = installDom({ api: reply });
  await V.mount(env.root);
  await flush();
  const go = env.root.querySelector('.phead-actions #iris-go');
  assert.ok(go && !go.disabled);
  await pick(env.root.querySelector('#a-fy'), '');
  go.click(); await flush();
  assert.deepEqual([aiCalls()[0][1].kind, aiCalls()[0][1].page, aiCalls()[0][1].fy], ['dashAnalysis', 'ar-ipd', 'all']);
  await pick(env.root.querySelector('#a-fy'), '2569');
  env.root.querySelector('#iris-go').click(); await flush();
  assert.equal(aiCalls().at(-1)[1].fy, 2569);
  assert.equal(typeof aiCalls().at(-1)[1].fy, 'number');
});

test('fy all: the report totals every row', async () => {
  env = installDom({ api: reply });
  await V.mount(env.root);
  await flush();
  await pick(env.root.querySelector('#a-fy'), '');
  env.root.querySelector('#iris-go').click(); await flush();
  assert.ok(env.root.textContent.includes('ทุกปีงบ (สะสม)'));
  env.root.querySelector('#iris-report').click(); await flush();
  const o = overlay();
  assert.ok(o);
  assert.ok(o.textContent.includes(fmtNum(V.arTotals(prep).db)));
});

test('filters ignored: #a-fn does not cut the report, the filter note shows', async () => {
  env = installDom({ api: reply });
  await V.mount(env.root);
  await flush();
  await pick(env.root.querySelector('#a-fy'), '2569');
  env.root.querySelector('#iris-report').click(); await flush();
  assert.ok(!overlay().textContent.includes('ไม่รวมตัวกรองอื่นที่ตั้งไว้'));
  overlay().remove();
  const fn = env.root.querySelector('#a-fn');
  await pick(fn, 'LGO');
  env.root.querySelector('#iris-report').click(); await flush();
  const o = overlay();
  assert.ok(o.textContent.includes('ไม่รวมตัวกรองอื่นที่ตั้งไว้'));
  assert.ok(o.textContent.includes('OFC') && o.textContent.includes('LGO'));
});

test('clear button resets the year and asks IRIS for all again', async () => {
  env = installDom({ api: reply });
  await V.mount(env.root);
  await flush();
  await pick(env.root.querySelector('#a-fy'), '2569');
  env.root.querySelector('#iris-go').click(); await flush();
  env.root.querySelector('#ar-clear').click(); await flush();
  env.root.querySelector('#iris-go').click(); await flush();
  assert.equal(aiCalls().at(-1)[1].fy, 'all');
});

test('signed out: login link only', async () => {
  env = installDom({ api: reply, caps: null });
  await V.mount(env.root);
  await flush();
  assert.equal(env.root.querySelector('#iris-go'), null);
  assert.ok(env.root.querySelector('.phead-actions a').getAttribute('href').startsWith('#/login'));
});
