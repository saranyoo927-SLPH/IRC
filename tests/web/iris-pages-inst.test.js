import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, flush } from '../helpers/fake-dom.js';

const { instIrisReport } = await import('../../web/js/iris/pages/inst.js');
const V = await import('../../web/js/views/inst-dashboard.js');
const { instDashTiles, instShortLabel, instMonthLabel } = await import('../../web/js/inst/calc.js');
const { _resetDocxLoader } = await import('../../web/js/report/docx.js');

const LONG = 'อุปกรณ์ชื่อยาวมากทดสอบการตัดชื่อบนแกนกราฟให้สั้นลง';
const S = {
  opCount: 12, opComp: 3000.5, ipCount: 4, ipComp: 9000,
  monthly: { labels: ['2568-10-01T07:00:00.000Z', 'ม.ค.70'], op: [1000, 2000.5], ip: [4000, 5000] },
  topOpComp: { labels: [LONG, 'ข้อเข่า'], data: [5, 3] }, topIpComp: { labels: ['ลิ้น'], data: [7] },
  topOpUsage: { labels: [], data: [] }, topIpUsage: { labels: ['ลิ้น'], data: [2] },
};
const R = instIrisReport(S);
let env, failLoad = false, loads = 0;
const reply = async (action) => {
  if (action === 'inst.dashboard') { loads++; if (failLoad) throw new Error('down'); return { summary: S }; }
  if (action === 'erp.ai') return { result: { summary: 'สรุปทดสอบ', status: 'green', statusText: 'ดี', findings: [], recommendations: [], reportText: ['ย่อหน้า 1'] }, model: 'm', asOf: null };
  throw new Error('no answer for ' + action);
};
afterEach(() => {
  failLoad = false; loads = 0;
  if (globalThis.document) document.querySelectorAll('.iris-report-overlay').forEach((o) => o.remove());
  delete globalThis.Chart; delete globalThis.docx;
  _resetDocxLoader();
  env?.uninstall(); env = null;
});
const aiCalls = () => env.calls.filter((c) => c[0] === 'erp.ai');

test('title, shortName and tiles from instDashTiles', () => {
  assert.equal(R.title, 'อุปกรณ์/อวัยวะเทียม');
  assert.equal(R.shortName, 'อุปกรณ์');
  assert.deepEqual(R.tiles.map((t) => [t.label, t.value]), instDashTiles(S).map((t) => [t.label, t.value]));
  assert.deepEqual(instIrisReport(null).tiles, []);
});

test('charts: month trend plus the filled top lists; empty lists are not drawn', () => {
  assert.deepEqual(R.charts.map((c) => [c.type, c.title]), [
    ['group', 'แนวโน้มยอดชดเชยรายเดือน OP / IP'], ['hbar', 'Top 10 ยอดชดเชย OP'], ['hbar', 'Top 10 ยอดชดเชย IP'], ['hbar', 'Top 10 ปริมาณการใช้ IP']]);
  assert.deepEqual(R.charts[0].labels, S.monthly.labels.map(instMonthLabel));
  assert.equal(R.charts[1].labels[0], instShortLabel(LONG));
  assert.deepEqual(R.charts[1].datasets[0].data, [5, 3]);
});

test('charts keep the page colours, in the report picture too', async () => {
  const { TOPS } = await import('../../web/js/views/inst-dashboard.js');
  const { chartConfig } = await import('../../web/js/report/docx.js');
  const { CHART_COLORS } = await import('../../web/js/ui/charts.js');
  assert.deepEqual(R.charts[0].datasets.map((d) => d.color), [CHART_COLORS[0], CHART_COLORS[2]]);
  for (const c of R.charts.slice(1)) {
    const top = TOPS.find((t) => t[2] === c.title);
    assert.ok(top, c.title);
    assert.equal(c.datasets[0].color, top[4], c.title);
    const cfg = chartConfig(c);
    assert.ok(cfg.data.datasets[0].backgroundColor.every((x) => x === top[4]), c.title);
  }
  // a Claim Center bar (no colour given) keeps its own palette
  const bill = chartConfig({ id: 'b', title: 't', type: 'bar', labels: ['a', 'b'], datasets: [{ data: [1, 2], highlightLast: true }], width: 800, height: 400 });
  assert.notEqual(bill.data.datasets[0].backgroundColor[0], bill.data.datasets[0].backgroundColor[1]);
});

test('table: one row per month, strings only', () => {
  const t = R.tables[0];
  assert.equal(t.title, 'รายเดือน');
  assert.deepEqual(t.columns, ['เดือน', 'OP ชดเชย (บาท)', 'IP ชดเชย (บาท)']);
  assert.equal(t.rows.length, 2);
  assert.equal(t.rows[0][0], instMonthLabel(S.monthly.labels[0]));
  assert.ok(t.rows.every((r) => r.length === 3 && r.every((v) => typeof v === 'string')));
});

test('mount: params after load, refresh button first, scopeChanged after each load', async () => {
  env = installDom({ api: reply });
  await V.mount(env.root);
  await flush();
  const acts = env.root.querySelector('.phead-actions');
  assert.equal(acts.children[0].id, 'inst-refresh');
  const go = acts.querySelector('#iris-go');
  assert.ok(go && !go.disabled);
  go.click(); await flush();
  assert.deepEqual([aiCalls()[0][1].kind, aiCalls()[0][1].page, aiCalls()[0][1].fy], ['dashAnalysis', 'inst', 'all']);
  assert.ok(env.root.textContent.includes('ข้อมูลล่าสุดจากระบบอุปกรณ์'));
  env.root.querySelector('#inst-refresh').click(); await flush();
  assert.equal(loads, 2);
  assert.equal(env.root.querySelector('#iris-card').hidden, true);
});

test('load fails: buttons stay off, refresh failing turns them off again', async () => {
  failLoad = true;
  env = installDom({ api: reply });
  await V.mount(env.root);
  await flush();
  assert.equal(env.root.querySelector('#iris-go').disabled, true);
  failLoad = false;
  env.root.querySelector('#inst-refresh').click(); await flush();
  assert.equal(env.root.querySelector('#iris-go').disabled, false);
  failLoad = true;
  env.root.querySelector('#inst-refresh').click(); await flush();
  assert.equal(env.root.querySelector('#iris-go').disabled, true);
});

test('signed out: login link only', async () => {
  env = installDom({ api: reply, caps: null });
  await V.mount(env.root);
  await flush();
  assert.equal(env.root.querySelector('#iris-go'), null);
});
