import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs } from '../helpers/dmis.js';
import { AR_PII } from '../helpers/ar.js';
import { dashBody, monthlySums, FAKE_NAME, FAKE_HN } from '../fixtures/inst.js';
const { ctx: G } = loadGas();

const FEW = 'ข้อมูลของช่วงที่เลือกยังไม่พอให้ IRIS วิเคราะห์';
const gem = (o) => ({ status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] }) });
let f, aiCalls, tok, body;
beforeEach(() => {
  body = dashBody;
  const r = makeFakeSvc({ props: { PIN_PEPPER: 'pep', GEMINI_API_KEY: 'test-key-0123456789abcdefWXYZ' },
    fetch: () => ({ status: 200, text: JSON.stringify(body) }), ai: () => gem({ summary: 'ทดสอบ', status: 'green' }) });
  f = r; aiCalls = r.aiCalls;
  tok = loginAs(f, G, 'VIEWER');
});
const call = (p) => G.handle_({ action: 'erp.ai', kind: 'dashAnalysis', page: 'inst', fy: 2570, token: tok, ...p }, f.svc);
const promptOf = (i) => aiCalls[i].body.contents[0].parts[0].text;
const data = () => plain(G.irisDataInst_(f.svc, { user: { username: 'viewer1' } }, 2570, ''));

test('inst data: the summary figures and the as-of stamp', () => {
  const r = data();
  assert.equal(r.usable, true);
  assert.ok(typeof r.asOf === 'string' && r.asOf !== '');
  assert.deepEqual(Object.keys(r.data).sort(), ['ipComp', 'ipCount', 'monthly', 'opComp', 'opCount', 'topIpComp', 'topIpUsage', 'topOpComp', 'topOpUsage']);
  assert.equal(r.data.opComp, monthlySums.opComp);
  assert.equal(r.data.topOpComp.labels.length, 10);
});

test('no equipment data → not usable', () => {
  body = { monthly: [], total: [] };
  const r = call();
  assert.equal(r.ok, false); assert.equal(r.error.message, FEW);
  assert.equal(aiCalls.length, 0);
});

test('any fy gives the same cache key', () => {
  assert.equal(call({ fy: 2570 }).ok, true);
  const again = call({ fy: 2575 });
  assert.equal(again.ok, true);
  assert.equal(aiCalls.length, 1);
});

test('prompt has no PII', () => {
  body = { ...dashBody, patients: AR_PII.map((p) => ({ hn: p, name: p })), note: AR_PII.join(' '),
    monthly: dashBody.monthly.map((m, i) => ({ ...m, 'ชื่อผู้ป่วย': AR_PII[i], HN: AR_PII[i + 3] })) };
  assert.equal(call().ok, true);
  const p = promptOf(0);
  [...AR_PII, FAKE_NAME, FAKE_HN].forEach((w) => assert.ok(!p.includes(w), w));
  assert.ok(p.includes('ลิ้นหัวใจเทียมทดสอบ'));
});
