import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installDom, flush, fire } from '../helpers/fake-dom.js';

const { ppIrisReport } = await import('../../web/js/iris/pages/pp.js');
const V = await import('../../web/js/views/pp-dashboard.js');
const { dashboardModel } = await import('../../web/js/pp/model.js');
const { _resetDocxLoader } = await import('../../web/js/report/docx.js');

const D = {
  fy: 2570, syncedAt: '2026-12-20T19:14:00Z', syncedBy: 'nightly', lastRun: { status: 'ok', finished_at: '' },
  cards: { expected: 1000, paid: 800, atRisk: 200, matchRate: 80, critical: 3 },
  months: [{ month: '2026-10', expected: 400, paid: 300 }, { month: '2026-11', expected: 600, paid: 500 }],
  funds: [{ fund: 'กองทุน ก', count: 5, people: 4, expected: 900, paid: 700, outstanding: 200, recovery: 77.8, alert: { level: 'critical', score: 9, reasons: ['ยอดค้างสูง'] } }],
  services: [{ service: 'ANC', price: 300, count: 3, rate: 66.7, expected: 900, paid: 700, topStatus: 'paid' }],
};
const DM = { ...D, cards: { expected: 600, paid: 500, atRisk: 0, matchRate: 90, critical: 0 }, funds: [{ ...D.funds[0], alert: null }] };
const m = (d) => dashboardModel(d, 2570);
const ALL = ppIrisReport(m(D), '');
const ONE = ppIrisReport(m(DM), '2026-11');

let env;
afterEach(() => {
  if (globalThis.document) document.querySelectorAll('.iris-report-overlay').forEach((o) => o.remove());
  delete globalThis.Chart; delete globalThis.docx;
  _resetDocxLoader();
  env?.uninstall(); env = null;
});
const pick = async (el, v) => { el.value = v; fire(el, 'change'); await flush(); };
const aiCalls = () => env.calls.filter((c) => c[0] === 'erp.ai');
let failDash = false;
const reply = async (action, params) => {
  if (action === 'pp.dashboard') { if (failDash) throw new Error('down'); return params.month ? DM : D; }
  if (action === 'erp.ai') return { result: { summary: 'สรุปทดสอบ', status: 'green', statusText: 'ดี', findings: [], recommendations: [], reportText: ['ย่อหน้า 1'] }, model: 'm', asOf: null };
  throw new Error('no answer for ' + action);
};

test('title, shortName and the five tiles', () => {
  assert.equal(ALL.title, 'PP Claim');
  assert.equal(ALL.shortName, 'PPClaim');
  assert.deepEqual(ALL.tiles.map((t) => t.label), ['มูลค่าตามสิทธิ', 'PP(AI) ที่ได้รับ', 'Revenue at Risk', 'อัตราจับคู่', 'งานวิกฤต']);
  assert.ok(ALL.tiles.every((t) => typeof t.sub === 'string'));
});

test('monthly chart follows the month shown', () => {
  assert.equal(ALL.charts[0].type, 'group');
  assert.equal(ALL.charts[0].title, 'รายเดือน (มูลค่าตามสิทธิ / PP(AI) ที่ได้รับ)');
  assert.deepEqual(ALL.charts[0].labels.length, 2);
  assert.equal(ONE.charts[0].labels.length, 1);
  assert.deepEqual(ONE.charts[0].datasets.map((d) => d.data), [[600], [500]]);
});

test('tables: funds with the alert as text, services; strings only; no SMT PP', () => {
  assert.deepEqual(ALL.tables.map((t) => t.title), ['รายกองทุน', 'PP(AI) รายบริการ']);
  // the fund rows are PPFS price categories (บริการ 1 บริการฝากครรภ์…), not insurance funds: the column says so, as the page does
  assert.equal(ALL.tables[0].columns[0], 'หมวดบริการ');
  assert.equal(ALL.tables[0].columns.at(-1), 'Executive Alert');
  assert.equal(ALL.tables[0].rows[0].at(-1), 'วิกฤต');
  assert.equal(ONE.tables[0].rows[0].at(-1), '—');
  ALL.tables.forEach((t) => assert.ok(t.rows.every((r) => r.length === t.columns.length && r.every((v) => typeof v === 'string'))));
  assert.doesNotMatch(JSON.stringify(ALL), /SMT PP/);
  assert.ok(readFileSync('web/js/iris/pages/pp.js', 'utf8').indexOf('SMT PP') === -1);
  // a service paid for items outside the criteria says so beside its PP(AI), as the page does
  const paidCol = ALL.tables[1].columns.indexOf('PP(AI) ที่ได้รับ');
  assert.equal(ALL.tables[1].rows[0][paidCol], '฿700');
  const pi = ppIrisReport(m({ ...D, services: [{ ...D.services[0], paidIneligible: 40 }] }), '');
  assert.equal(pi.tables[1].rows[0][paidCol], '฿700 (ได้เงินแม้เกินเกณฑ์ ฿40)');
});

test('mount: params follow #pp-month and the report follows the month', async () => {
  env = installDom({ api: reply });
  await V.mount(env.root);
  await flush();
  const go = env.root.querySelector('.phead-actions #iris-go');
  assert.ok(go && !go.disabled);
  assert.ok(env.root.querySelector('.phead-actions').innerHTML.indexOf('pp-month') < env.root.querySelector('.phead-actions').innerHTML.indexOf('iris-go'));
  go.click(); await flush();
  assert.deepEqual([aiCalls()[0][1].kind, aiCalls()[0][1].page, aiCalls()[0][1].fy], ['dashAnalysis', 'pp', 2570]);
  assert.ok(!('month' in aiCalls()[0][1]));
  await pick(env.root.querySelector('#pp-month'), '2026-11');
  env.root.querySelector('#iris-go').click(); await flush();
  assert.equal(aiCalls().at(-1)[1].month, '2026-11');
  assert.equal(aiCalls().length, 2);
  env.root.querySelector('#iris-report').click(); await flush();
  const o = document.querySelector('.iris-report-overlay');
  assert.ok(o.textContent.includes('600') || o.textContent.includes('฿600'));
});

test('the ไม่ทราบเดือน choice: the card and report name it as it is, never "เดือน —"', async () => {
  const NO = 'ไม่ทราบเดือน';
  const withNo = { ...D, months: [...D.months, { month: NO, expected: 50, paid: 0 }] };
  env = installDom({ api: async (action, params) => (action === 'pp.dashboard' ? (params.month ? { ...DM, months: withNo.months } : withNo) : reply(action, params)) });
  await V.mount(env.root);
  await flush();
  await pick(env.root.querySelector('#pp-month'), NO);
  env.root.querySelector('#iris-go').click(); await flush();
  assert.equal(aiCalls().at(-1)[1].month, NO);
  const card = env.root.querySelector('#iris-card').textContent;
  assert.ok(card.includes('ปีงบ 2570 · ไม่ทราบเดือน'), card);
  assert.ok(!card.includes('เดือน —'));
  // a real month still reads 'เดือน …'
  await pick(env.root.querySelector('#pp-month'), '2026-11');
  env.root.querySelector('#iris-go').click(); await flush();
  assert.ok(env.root.querySelector('#iris-card').textContent.includes('ปีงบ 2570 · เดือน พ.ย. 2569'));
});

test('changing the month hides the old card', async () => {
  env = installDom({ api: reply });
  await V.mount(env.root);
  await flush();
  env.root.querySelector('#iris-go').click(); await flush();
  assert.equal(env.root.querySelector('#iris-card').hidden, false);
  await pick(env.root.querySelector('#pp-month'), '2026-10');
  assert.equal(env.root.querySelector('#iris-card').hidden, true);
});

test('dashboard fails: buttons stay off', async () => {
  failDash = true;
  try {
    env = installDom({ api: reply });
    await V.mount(env.root);
    await flush();
    assert.equal(env.root.querySelector('#iris-go').disabled, true);
    assert.equal(env.root.querySelector('#iris-report').disabled, true);
  } finally { failDash = false; }
});

test('empty (not synced): buttons stay off', async () => {
  env = installDom({ api: async (a) => ({ fy: 2570, empty: 'not-synced' }) });
  await V.mount(env.root);
  await flush();
  assert.equal(env.root.querySelector('#iris-go').disabled, true);
});

test('signed out: login link only', async () => {
  env = installDom({ api: reply, caps: null });
  await V.mount(env.root);
  await flush();
  assert.equal(env.root.querySelector('#iris-go'), null);
  assert.ok(env.root.querySelector('.phead-actions a').getAttribute('href').startsWith('#/login'));
});
