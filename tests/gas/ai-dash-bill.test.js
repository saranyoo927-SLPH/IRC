import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { billBody } from '../fixtures/bill.js';
const { ctx: G, ev } = loadGas();

const BILL_URL = ev("upstreamUrl_({ props: { get: function () { return null; } } }, 'BILL')");
const FEW = 'ข้อมูลของช่วงที่เลือกยังไม่พอให้ IRIS วิเคราะห์';
let svc, aiCalls, bill, tok;
const json = (o) => ({ status: 200, text: JSON.stringify(o) });
const clone = (o) => JSON.parse(JSON.stringify(o));
const gem = (o) => ({ status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] }) });
beforeEach(() => {
  bill = () => json(clone(billBody));
  ({ svc, aiCalls } = makeFakeSvc({
    props: { PIN_PEPPER: 'pep', GEMINI_API_KEY: 'test-key-0123456789abcdefWXYZ' },
    fetch: (url) => (url.startsWith(BILL_URL) ? bill() : json({})),
    ai: () => gem({ summary: 'ทดสอบ', status: 'green' }),
  }));
  G.createUser_(svc, { username: 'viewer1', displayName: 'viewer1', role: 'VIEWER', pin: '123456' });
  tok = G.authLogin_({ username: 'viewer1', pin: '123456' }, G.publicCtx_(), svc).token;
});
const call = (p) => G.handle_({ action: 'erp.ai', kind: 'dashAnalysis', page: 'bill', fy: 2570, token: tok, ...p }, svc);
const promptOf = (i) => aiCalls[i].body.contents[0].parts[0].text;

test('bill data', () => {
  const r = plain(G.irisDataBill_(svc, { user: { username: 'viewer1' } }, 2570));
  assert.equal(r.usable, true);
  assert.equal(r.data.smt.summary.totalNet, billBody.smt.summary.totalNet);
  assert.deepEqual(r.data.pivot, { totalAmount: 4000, funds: [{ name: 'กองทุนผู้ป่วยนอก', amount: 1000 }, { name: 'กองทุนผู้ป่วยใน', amount: 3000 }] });
  assert.equal(r.asOf, billBody.timestamp);
  assert.ok(!('quality' in r.data.smt) && !('pivotMap' in r.data));
});

test('fy mismatch', () => {
  bill = () => json({ ...clone(billBody), fiscalYear: 2569 });
  const r = call();
  assert.equal(r.ok, false); assert.equal(r.error.code, 'INVALID_INPUT'); assert.equal(r.error.message, FEW);
  assert.equal(aiCalls.length, 0);
});

test('no month → not usable', () => {
  const b = clone(billBody); b.smt.byMonth = [];
  bill = () => json(b);
  const r = call();
  assert.equal(r.error.message, FEW); assert.equal(aiCalls.length, 0);
});

test('prompt has no PII', () => {
  const b = clone(billBody);
  b.smt.quality = { note: 'สมชาย ทดสอบ', other: 'HN 990000101' };
  b.pivotMap = { mappings: [{ shortCode: 'OP', mainFund: 'สมชาย ทดสอบ', subFund: 'HN 990000101' }] };
  bill = () => json(b);
  assert.equal(call().ok, true);
  const p = promptOf(0);
  ['สมชาย', '990000101', '990001', 'SHEET_SECRET_ID', 'ผู้ป่วยทดสอบ'].forEach((w) => {
    assert.ok(!p.includes(w), w);
  });
  assert.ok(!p.includes('สมชาย ทดสอบ'));
  assert.ok(p.includes('กองทุนผู้ป่วยนอก'));
});

test('dev fake', async () => {
  const { makeGeminiFake } = await import('../../scripts/dev-data.mjs');
  const res = makeGeminiFake()('u', { generationConfig: { responseMimeType: 'application/json' } });
  const text = JSON.parse(res.text).candidates[0].content.parts[0].text;
  const o = G.aiJsonParse_(text);
  const n = plain(G.irisNormalize_(o));
  assert.ok(n && n.summary.startsWith('[ตัวอย่างจากระบบทดลอง]'));
  assert.ok(n.findings.length > 0 && n.reportText.length > 0);
  assert.ok(G.execAiNormalize_(o));
});
