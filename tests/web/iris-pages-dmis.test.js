import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, flush, fire } from '../helpers/fake-dom.js';

const { dmisIrisReport } = await import('../../web/js/iris/pages/dmis.js');
const { buildFundCards } = await import('../../web/js/views/dmis-funds.js');
const { fmtBaht } = await import('../../web/js/format.js');
const { _resetDocxLoader } = await import('../../web/js/report/docx.js');
const V = await import('../../web/js/views/dmis-funds.js');

const none = (code, name, description) => ({ code, name, description, icon: 'x', hasData: false, repCount: 0, itemCount: 0,
  claim: 0, pay: 0, deny: 0, pct: null, openCount: 0, openAmount: 0, recovered: 0 });
const funds = () => ({ fy: 2570, cards: [
  { code: 'OVERVIEW', name: 'ภาพรวมทุกกองทุน', description: 'รวมทุกกองทุน', icon: 'x', hasData: true, repCount: 2, itemCount: 5,
    claim: 1920, pay: 820, deny: 1100, pct: 42.708333, openCount: 2, openAmount: 1100, recovered: 300 },
  none('DCKD', 'ไตวายเรื้อรัง', 'บริการผู้ป่วยไตวายเรื้อรัง'),
  { code: 'DMTB', name: 'วัณโรค', description: 'บริการผู้ป่วยวัณโรค', icon: 'x', hasData: true, repCount: 1, itemCount: 3,
    claim: 420, pay: 320, deny: 100, pct: 76.190476, openCount: 1, openAmount: 100, recovered: 300 },
  none('DTDT', 'ธาลัสซีเมีย', 'บริการผู้ป่วยธาลัสซีเมีย'),
] });
const tlm = () => ({ stats: { totalRecords: 40, totalClaim: 50000, totalPaid: 42000, claimAmountRate: 84, successCount: 30,
  pendingCount: 6, pendingAmount: 5000, errorCCount: 4, errorCAmount: 3000, uniquePatientCount: 12 } });
const R = dmisIrisReport(funds(), tlm(), '');

const overlay = () => document.querySelector('.iris-report-overlay');
const reply = ({ tlmFails = false } = {}) => async (action) => {
  if (action === 'dmis.funds') return funds();
  if (action === 'tlm.summary') { if (tlmFails) throw new Error('tlm down'); return tlm(); }
  if (action === 'erp.ai') return { result: { summary: 'สรุปทดสอบ', status: 'green', statusText: 'ดี', findings: [], recommendations: [], reportText: ['ย่อหน้า 1'] }, model: 'm', asOf: null };
  throw new Error('no answer for ' + action);
};
let env;
afterEach(() => {
  if (globalThis.document) document.querySelectorAll('.iris-report-overlay').forEach((o) => o.remove());
  delete globalThis.Chart; delete globalThis.docx;
  _resetDocxLoader();
  env?.uninstall(); env = null;
});

test('title, shortName and the five overview tiles (TLM money included)', () => {
  assert.equal(R.title, 'Seamless For DMIS');
  assert.equal(R.shortName, 'DMIS');
  assert.deepEqual(R.tiles.map((t) => t.label), ['เรียกเก็บ', 'ชดเชย', 'อัตราชดเชย', 'ค้างแก้', 'ได้คืน']);
  assert.equal(R.tiles[0].value, fmtBaht(1920 + 50000));
  assert.equal(R.tiles[1].value, fmtBaht(820 + 42000));
  assert.equal(R.tiles[3].value, `2 รายการ · ${fmtBaht(1100)}`);
  assert.equal(R.tiles[4].value, fmtBaht(300));
});

test('chart: OVERVIEW is not in it, only funds with data', () => {
  assert.equal(R.charts.length, 1);
  const c = R.charts[0];
  assert.equal(c.type, 'group');
  assert.equal(c.title, 'ยอดเรียกเก็บเทียบยอดชดเชย แยกตามกองทุน');
  assert.ok(!c.labels.includes('ภาพรวมทุกกองทุน'));
  assert.deepEqual(c.labels, ['วัณโรค', 'รักษาธาลัสซีเมีย']);
  assert.deepEqual(c.datasets.map((d) => d.label), ['เรียกเก็บ', 'ชดเชย']);
  assert.deepEqual(c.datasets[0].data, [420, 50000]);
});

test('table: one row per fund, strings only, — where nothing is known', () => {
  const t = R.tables[0];
  assert.equal(t.title, 'รายกองทุน');
  assert.deepEqual(t.columns, ['รหัส', 'กองทุน', 'เรียกเก็บ', 'ชดเชย', 'ไม่ชดเชย', 'อัตราชดเชย (%)', 'รายการค้างแก้']);
  assert.equal(t.moreHref, '#/dmis');
  assert.ok(!t.rows.some((r) => r[0] === 'OVERVIEW'));
  assert.ok(t.rows.every((r) => r.length === 7 && r.every((v) => typeof v === 'string')));
  assert.deepEqual(t.rows.find((r) => r[0] === 'DCKD').slice(2), ['—', '—', '—', '—', '—']);
  assert.equal(t.rows.find((r) => r[0] === 'DMTB')[3], fmtBaht(320));
});

test('the report ignores filters: same table as the unfiltered model', () => {
  const all = buildFundCards(funds(), ['view.summary'], { tlm: tlm() }).cards.length - 1;
  assert.equal(R.tables[0].rows.length, all);
});

test('tlm failed: still a report, overview holds REP only, TLM row stays', () => {
  const r = dmisIrisReport(funds(), null, 'down');
  assert.equal(r.tiles[0].value, fmtBaht(1920));
  assert.ok(r.tables[0].rows.some((x) => x[0] === 'TLM'));
});

test('mount: IRIS buttons once the funds are in; the search box never filters the report', async () => {
  env = installDom({ api: reply() });
  await V.mount(env.root);
  await flush();
  const go = env.root.querySelector('.phead-actions #iris-go');
  assert.ok(go && !go.disabled);
  const q = env.root.querySelector('#dmis-q');
  q.value = 'วัณโรค';
  fire(q, 'input');
  await flush();
  env.root.querySelector('#iris-report').click();
  await flush();
  const o = overlay();
  assert.ok(o);
  assert.ok(o.textContent.includes('ไม่รวมตัวกรองอื่นที่ตั้งไว้'));
  assert.ok(o.textContent.includes('ไตวายเรื้อรัง'));
  const ai = env.calls.find((c) => c[0] === 'erp.ai');
  assert.deepEqual([ai[1].kind, ai[1].page, ai[1].fy], ['dashAnalysis', 'dmis', ai[1].fy]);
  assert.equal(typeof ai[1].fy, 'number');
});

test('mount: a filter chip never cuts the report, and the card note follows the chip', async () => {
  env = installDom({ api: reply() });
  await V.mount(env.root);
  await flush();
  env.root.querySelector('#iris-go').click();
  await flush();
  const note = () => env.root.querySelector('#iris-card [data-iris-note]').textContent;
  assert.equal(note(), '');
  const chip = env.root.querySelectorAll('#dmis-chips [data-filter]').find((b) => b.getAttribute('data-filter') !== 'all');
  assert.ok(chip, 'a chip other than all');
  chip.click();
  await flush();
  assert.equal(note(), 'วิเคราะห์ตามปีงบที่เลือก ไม่รวมตัวกรองอื่นที่ตั้งไว้');
  env.root.querySelector('#iris-report').click();
  await flush();
  const o = overlay();
  // every fund row of the unfiltered model is in the report, whatever the chip hides on the page
  for (const name of ['ไตวายเรื้อรัง', 'วัณโรค', 'ธาลัสซีเมีย']) assert.ok(o.textContent.includes(name), name);
  o.querySelector('#iris-close').click();
  env.root.querySelector('#dmis-chips [data-filter="all"]').click();
  await flush();
  assert.equal(note(), '');
  assert.equal(env.calls.filter((c) => c[0] === 'erp.ai').length, 1);
});

test('mount: tlm.summary fails, IRIS buttons still work', async () => {
  env = installDom({ api: reply({ tlmFails: true }) });
  await V.mount(env.root);
  await flush();
  assert.ok(!env.root.querySelector('#iris-go').disabled);
  env.root.querySelector('#iris-go').click();
  await flush();
  assert.ok(env.calls.some((c) => c[0] === 'erp.ai'));
});

test('signed out: login link only', async () => {
  env = installDom({ api: reply(), caps: null });
  await V.mount(env.root);
  await flush();
  assert.equal(env.root.querySelector('#iris-go'), null);
  const a = env.root.querySelector('.phead-actions a');
  assert.ok(a && a.getAttribute('href').startsWith('#/login'));
});
