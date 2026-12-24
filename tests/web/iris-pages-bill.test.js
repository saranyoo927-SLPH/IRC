import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { billBody as rawBody } from '../fixtures/bill.js';
import { loadGas, plain } from '../helpers/gas.js';
import { installDom, flush } from '../helpers/fake-dom.js';

const { ctx: G } = loadGas();
const billBody = plain(G.billClean_(JSON.parse(JSON.stringify(rawBody)))); // hub-shaped, as erp.billing returns it

const { billIrisReport } = await import('../../web/js/iris/pages/bill.js');
const M = await import('../../web/js/bill/model.js');
const { billFundSummary } = await import('../../web/js/bill/summary.js');
const { fmtBaht } = await import('../../web/js/format.js');
const { _resetDocxLoader } = await import('../../web/js/report/docx.js');
const V = await import('../../web/js/views/bill-dashboard.js');

const R = billIrisReport(billBody);
const overlay = () => document.querySelector('.iris-report-overlay');
const reply = (extra = {}) => async (action) => {
  if (action === 'erp.billing') return { data: billBody, fyReturned: 2570, ...extra };
  if (action === 'erp.ai') return { result: { summary: 'สรุปทดสอบ', status: 'green', statusText: 'ดี', findings: [], recommendations: [], reportText: ['ย่อหน้า 1'] }, model: 'm', asOf: '2026-12-18T03:00:00.000Z' };
  throw new Error('no answer for ' + action);
};
let env;
afterEach(() => {
  if (globalThis.document) document.querySelectorAll('.iris-report-overlay').forEach((o) => o.remove());
  delete globalThis.Chart; delete globalThis.docx;
  _resetDocxLoader();
  env?.uninstall(); env = null;
});

test('tiles are the 7 hero tiles', () => {
  const hero = M.billHeroTiles(billBody);
  assert.equal(R.tiles.length, 7);
  assert.deepEqual(R.tiles, hero.map((t) => ({ label: t.label, value: t.value, sub: t.sub })));
  assert.equal(R.shortName, 'ClaimCenter');
  assert.equal(R.title, 'รายงานการเรียกเก็บชดเชยค่าบริการทางการแพทย์');
});

test('chart is the SMT line from billSmtSeries', () => {
  const s = M.billSmtSeries(billBody);
  assert.equal(R.charts.length, 1);
  const c = R.charts[0];
  assert.equal(c.type, 'line');
  assert.equal(c.title, 'แนวโน้ม SMT รายเดือน');
  assert.deepEqual(c.labels, s.labels);
  assert.deepEqual(c.datasets.map((x) => x.label), ['ยอดรวม', 'ชะลอ', 'หักชำระ', 'คงเหลือ']);
  assert.deepEqual(c.datasets.map((x) => x.data), [s.amount, s.deferred, s.deducted, s.remain]);
});

test('table has one row per fund card, strings only', () => {
  const S = billFundSummary(billBody);
  assert.equal(R.tables.length, 1);
  const t = R.tables[0];
  assert.equal(t.title, 'สรุปการชดเชยตามรายกองทุน');
  assert.deepEqual(t.columns, ['กองทุน', 'ชื่อกองทุน', 'กลุ่ม', 'ยอด (บาท)', 'ที่มา', 'สัดส่วน (%)']);
  assert.equal(t.moreHref, '#/bill');
  assert.equal(t.rows.length, S.length);
  assert.equal(t.rows[0][3], fmtBaht(S[0].amount));
  assert.ok(t.rows.every((r) => r.length === 6 && r.every((v) => typeof v === 'string')));
});

test('mount: IRIS buttons in .phead-actions once the data is in', async () => {
  env = installDom({ api: reply() });
  const p = V.mount(env.root);
  assert.ok(env.root.querySelector('.phead-actions #iris-go').disabled);
  await p;
  await flush();
  const go = env.root.querySelector('.phead-actions #iris-go');
  assert.ok(go && !go.disabled);
  assert.ok(!env.root.querySelector('.phead-actions #iris-report').disabled);
  assert.ok(env.root.querySelector('#iris-card'));
  assert.ok(env.root.querySelector('#bill-body').textContent.includes('แนวโน้ม SMT รายเดือน'));
});

test('mount: no data keeps the buttons disabled', async () => {
  env = installDom({ api: reply({ data: { ...billBody, smt: { ...billBody.smt, byMonth: [] } } }) });
  await V.mount(env.root);
  await flush();
  assert.ok(env.root.querySelector('#iris-go').disabled);
});

test('mount: data of another fiscal year keeps the buttons disabled; the page note says why', async () => {
  env = installDom({ api: reply({ fyReturned: 2560 }) });
  await V.mount(env.root);
  await flush();
  assert.ok(env.root.querySelector('#bill-body').textContent.includes('ข้อมูลที่ได้เป็นของปีงบ 2560'));
  assert.ok(env.root.querySelector('#iris-go').disabled && env.root.querySelector('#iris-report').disabled);
  env.root.querySelector('#iris-report').click();
  await flush();
  assert.equal(overlay(), null);
  assert.equal(env.calls.filter((c) => c[0] === 'erp.ai').length, 0);
});

test('signed out: login link, page still draws', async () => {
  env = installDom({ api: reply(), caps: null });
  await V.mount(env.root);
  await flush();
  const a = env.root.querySelector('.phead-actions a');
  assert.ok(a && a.getAttribute('href').startsWith('#/login'));
  assert.equal(env.root.querySelector('#iris-go'), null);
  assert.ok(env.root.querySelector('#bill-body').textContent.includes('แนวโน้ม SMT รายเดือน'));
});

test('report window: the table once, a no-chart note without Chart.js; the call asks for bill + fy', async () => {
  env = installDom({ api: reply() });
  await V.mount(env.root);
  await flush();
  env.root.querySelector('#iris-report').click();
  await flush();
  const o = overlay();
  assert.ok(o);
  assert.equal(o.textContent.split('สรุปการชดเชยตามรายกองทุน').length - 1, 1);
  assert.equal(o.querySelectorAll('table').length, 2); // the tiles table and the one fund table
  assert.ok(o.textContent.includes('4.1 สรุปการชดเชยตามรายกองทุน') && !o.textContent.includes('4.2'));
  assert.ok(o.textContent.includes('ไม่มีกราฟ'));
  assert.ok(o.querySelector('#iris-word'));
  const ai = env.calls.find((c) => c[0] === 'erp.ai');
  assert.equal(ai[1].kind, 'dashAnalysis');
  assert.equal(ai[1].page, 'bill');
  assert.equal(typeof ai[1].fy, 'number');
});
