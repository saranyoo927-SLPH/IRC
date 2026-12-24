import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs } from '../helpers/dmis.js';
import { AR_PII } from '../helpers/ar.js';
const { ctx: G } = loadGas();
const V = await import('../../web/js/views/ar-dashboard.js');

const FEW = 'ข้อมูลของช่วงที่เลือกยังไม่พอให้ IRIS วิเคราะห์';
const gem = (o) => ({ status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] }) });
const rw = (o) => ({ fn: 'UCS', db: 1000, cp: 800, pd: 300, ou: 500, md: '04/2567', st: 'ค้างชำระ', ag: '30 วัน', cl: 'ส่งแล้ว', ...o });
// mixed month shapes on purpose: BE, CE, the empty-date cell and nothing at all; 04/2567 and 10/2568 are fiscal year 2567 and 2569
const ROWS = [
  rw({}), rw({ fn: 'SSS', db: 200, cp: 150, pd: 50, ou: 100, md: '4/2567', ag: '90 วัน' }),
  rw({ fn: 'UCS', md: '10/2025', ag: 'เกิน 1 ปี', cl: 'รอส่ง', db: 700, ou: 250 }), rw({ fn: 'LGO', md: '12/1899', ag: 'ไม่เกิน 1 ปี', db: 90, cp: 0, pd: 0, ou: 90 }),
  rw({ fn: 'OFC', md: '', db: 10, ou: 10 }), rw({ fn: 'UCS', md: '09/2569', db: 40, cp: 30, pd: 30, ou: 0, cl: 'ชดเชยแล้ว' }),
  rw({ fn: 'SSS', md: '12/2569', db: 60, ou: 60, ag: '30 วัน' }),
];
let f, aiCalls, tok;
const build = (rows) => {
  const r = makeFakeSvc({ props: { PIN_PEPPER: 'pep', GEMINI_API_KEY: 'test-key-0123456789abcdefWXYZ' },
    fetch: () => ({ status: 200, text: JSON.stringify({ asOf: '16/12/2025', rows }) }), ai: () => gem({ summary: 'ทดสอบ', status: 'green' }) });
  f = r; aiCalls = r.aiCalls;
  tok = loginAs(f, G, 'VIEWER');
};
beforeEach(() => build(ROWS));
const call = (p) => G.handle_({ action: 'erp.ai', kind: 'dashAnalysis', page: 'ar-ipd', fy: 'all', token: tok, ...p }, f.svc);
const promptOf = (i) => aiCalls[i].body.contents[0].parts[0].text;
const data = (fy) => plain(G.irisDataAr_(f.svc, { user: { username: 'viewer1' } }, fy));
const prep = V.arPrepRows(ROWS);

test('parity: hub port equals the web helpers on mixed months, fy 2567, 2569, 2570 and all', () => {
  ['04/2567', '4/2567', ' 10/2025 ', '3/2026', '12/1899', '1/1900', '13/2567', '0/2567', 'ไม่ระบุ', 'ต.ค. 67', '', undefined, null]
    .forEach((s) => assert.equal(G.irisArMonthNorm_(s) ?? null, V.arMonthNorm(s) ?? null, String(s)));
  ['09/2569', '10/2569', '12/2568', '01/2567', 'ไม่ระบุ', '13/2567', undefined, ''].forEach((s) => assert.equal(G.irisArFyOf_(s), V.arFyOf(s), String(s)));
  [2567, 2569, 2570, 'all'].forEach((fy) => {
    const rows = fy === 'all' ? prep : prep.filter((r) => r.fy === fy);
    assert.deepEqual(plain(G.irisArTotals_(rows)), V.arTotals(rows), 'totals ' + fy);
    ['fn', 'ag', 'cl', 'md', 'st'].forEach((k) => [0, 2].forEach((lim) =>
      assert.deepEqual(plain(G.irisArAgg_(rows, k, lim)), V.arAgg(rows, k, lim), `agg ${k} ${lim} ${fy}`)));
  });
  assert.deepEqual(plain(G.irisArTotals_([])), V.arTotals([]));
});

test('fy all: totals are every row, with the month shapes merged', () => {
  const r = data('all');
  assert.equal(r.usable, true);
  assert.equal(r.asOf, '16/12/2025');
  assert.deepEqual(r.data.totals, V.arTotals(prep));
  assert.equal(r.data.totals.count, ROWS.length);
  assert.deepEqual(r.data.byAge.map((x) => x.name), ['30 วัน', '90 วัน', 'ไม่เกิน 1 ปี', 'เกิน 1 ปี']);
  assert.ok(r.data.byMonth.some((x) => x.name === '10/2568') && !r.data.byMonth.some((x) => x.name === '10/2025'));
  assert.ok(r.data.byGroup.length <= 10);
});

test('a fiscal year keeps only its months; rows without a month are in all only', () => {
  const r = data(2567);
  assert.equal(r.data.totals.count, 2);
  assert.deepEqual(r.data.totals, V.arTotals(prep.filter((x) => x.fy === 2567)));
  assert.equal(data(2569).data.totals.count, prep.filter((x) => x.fy === 2569).length);
  assert.equal(data(2575).usable, false);
});

test('no rows for the year → not usable, no Gemini call', () => {
  const r = call({ fy: 2575 });
  assert.equal(r.ok, false); assert.equal(r.error.message, FEW);
  assert.equal(aiCalls.length, 0);
});

test('bad fy is refused; all and a year are taken', () => {
  const r = call({ fy: 1999 });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'INVALID_INPUT');
  assert.equal(aiCalls.length, 0);
  const a = call({ fy: 'all' });
  assert.equal(a.ok, true); assert.equal(a.data.asOf, '16/12/2025');
});

test('prompt has no PII', () => {
  build(ROWS.map((r, i) => ({ ...r, 'ชื่อ': 'สมชาย ทดสอบ', HN: '990000101', AN: '990100201', name: 'สมหญิง ตัวอย่าง', owner: 'วิชัย สมมติ ' + i })));
  assert.equal(call().ok, true);
  const p = promptOf(0);
  AR_PII.forEach((w) => assert.ok(!p.includes(w), w));
  assert.ok(p.includes('UCS') && p.includes('byGroup'));
});
