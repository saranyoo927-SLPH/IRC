import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { billBody } from '../fixtures/bill.js';
const { ctx: G, ev } = loadGas();

const BILL_URL = ev("upstreamUrl_({ props: { get: function () { return null; } } }, 'BILL')");
const NOKEY = 'ยังไม่ได้ตั้งค่า AI กรุณาติดต่อผู้ดูแลระบบ';
const BUSY = 'AI ไม่ว่างชั่วคราว กรุณาลองใหม่ภายหลัง';
const FAIL = 'AI ตอบไม่สำเร็จ';
const OFTEN = 'ขอใช้ AI ถี่เกินไป กรุณารอสักครู่';
let svc, aiCalls, cacheMap, sheets, setNow, fetchCalls, aiReply, bill, tok;
const json = (o) => ({ status: 200, text: JSON.stringify(o) });
const clone = (o) => JSON.parse(JSON.stringify(o));
const gem = (o) => ({ status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: typeof o === 'string' ? o : JSON.stringify(o) }] } }] }) });
const GOOD = {
  summary: 'ภาพรวมทดสอบ', status: 'green', statusText: 'ดี',
  findings: [{ level: 'high', title: 'หัวข้อ', detail: 'รายละเอียด', action: 'ข้อเสนอ' }],
  recommendations: ['ข้อเสนอแนะ'], reportText: ['ย่อหน้าที่หนึ่ง'],
};
const setup = (props) => {
  bill = () => json(clone(billBody));
  aiReply = () => gem(GOOD);
  ({ svc, aiCalls, cacheMap, sheets, setNow, fetchCalls } = makeFakeSvc({
    props: { PIN_PEPPER: 'pep', GEMINI_API_KEY: 'test-key-0123456789abcdefWXYZ', ...(props || {}) },
    fetch: (url) => (url.startsWith(BILL_URL) ? bill() : json({})), ai: (u, b) => aiReply(u, b),
  }));
  G.createUser_(svc, { username: 'viewer1', displayName: 'viewer1', role: 'VIEWER', pin: '123456' });
  tok = G.authLogin_({ username: 'viewer1', pin: '123456' }, G.publicCtx_(), svc).token;
};
beforeEach(() => setup());
const call = (p, token) => G.handle_({ action: 'erp.ai', kind: 'dashAnalysis', page: 'bill', fy: 2570, token: token === undefined ? tok : token, ...p }, svc);
const promptOf = (i) => aiCalls[i].body.contents[0].parts[0].text;
const adv = (s) => setNow(new Date(svc.clock.nowMs() + s * 1000).toISOString());
const err = (r, code, msg) => { assert.equal(r.ok, false); assert.equal(r.error.code, code); if (msg) assert.equal(r.error.message, msg); };

test('page whitelist', () => {
  ['exec', '__proto__', '', 5, null, undefined, 'constructor', 'unknownpage'].forEach((pg) => err(call({ page: pg }), 'INVALID_INPUT'));
  assert.equal(aiCalls.length, 0);
});

test('month only on pp and chart', () => {
  err(call({ month: '2026-10' }), 'INVALID_INPUT');
  err(call({ month: 5 }), 'INVALID_INPUT');
  assert.equal(aiCalls.length, 0);
  assert.equal(call({ month: '' }).ok, true);
});

test('no key first', () => {
  setup({ GEMINI_API_KEY: '' });
  err(call(), 'UPSTREAM_FAILED', NOKEY);
  assert.equal(fetchCalls.length, 0);
});

test('normalize', () => {
  const N = (o) => plain(G.irisNormalize_(o));
  assert.equal(N(null), null); assert.equal(N([]), null); assert.equal(N({ summary: '  ' }), null);
  assert.equal(N({ summary: 5 }), null);
  const r = N({ summary: 'x'.repeat(2000), status: 'PURPLE', statusText: 'y'.repeat(200), junk: 1,
    findings: [{ level: 'bad', title: 't'.repeat(300), detail: 'd'.repeat(900), action: 'a'.repeat(600), extra: 1 }, null, { title: '', detail: '' }].concat(Array.from({ length: 9 }, (_, i) => ({ title: 't' + i }))),
    recommendations: Array.from({ length: 9 }, () => 'r'.repeat(500)).concat(['']),
    reportText: Array.from({ length: 7 }, () => 'p'.repeat(2000)) });
  assert.deepEqual(Object.keys(r).sort(), ['findings', 'recommendations', 'reportText', 'status', 'statusText', 'summary']);
  assert.equal(r.summary.length, 1200); assert.equal(r.status, 'yellow'); assert.equal(r.statusText.length, 80);
  assert.equal(r.findings.length, 6);
  assert.equal(r.findings[0].level, 'info');
  assert.deepEqual(r.findings.map((f) => [f.title.length, f.detail.length, f.action.length]).slice(0, 1), [[150, 600, 400]]);
  assert.deepEqual(Object.keys(r.findings[0]).sort(), ['action', 'detail', 'level', 'title']);
  assert.equal(r.recommendations.length, 5); assert.equal(r.recommendations[0].length, 400);
  assert.equal(r.reportText.length, 4); assert.equal(r.reportText[0].length, 1500);
  assert.equal(N({ summary: 's', status: ' Red ', findings: [{ level: 'HIGH', title: 't' }] }).status, 'red');
  assert.equal(N({ summary: 's', findings: [{ level: 'HIGH', title: 't' }] }).findings[0].level, 'high');
  assert.deepEqual(N({ summary: 's' }).findings, []);
});

test('bad JSON → AI_FAILED, 429 → AI_BUSY', () => {
  aiReply = () => gem('ไม่ใช่ JSON');
  err(call(), 'UPSTREAM_FAILED', FAIL);
  aiReply = () => gem({ summary: '' });
  adv(11); err(call(), 'UPSTREAM_FAILED', FAIL);
  aiReply = () => ({ status: 429, text: 'quota GEMINI secret detail' });
  adv(11); const r = call(); err(r, 'UPSTREAM_FAILED', BUSY);
  assert.ok(!JSON.stringify(r).includes('secret detail'));
  assert.equal(sheets.core.AUDIT.filter((x) => x.module === 'ai').length, 0);
});

test('prompt', () => {
  const r = call();
  assert.equal(r.ok, true);
  assert.deepEqual(plain(r.data.result), GOOD);
  assert.equal(r.data.asOf, billBody.timestamp);
  assert.ok(r.data.model);
  const prompt = promptOf(0);
  assert.ok(prompt.includes('<DATA>') && prompt.includes('</DATA>'));
  const data = prompt.slice(prompt.lastIndexOf('<DATA>\n') + 7, prompt.lastIndexOf('\n</DATA>'));
  assert.ok(data.startsWith('{') && data.includes('totalNet') && !data.includes('<'));
  assert.ok(prompt.includes('Claim Center'));
  assert.ok(prompt.includes('JSON') && prompt.includes('ไม่ลงท้ายด้วย "ค่ะ"'));
  const gc = aiCalls[0].body.generationConfig;
  assert.equal(gc.responseMimeType, 'application/json'); assert.equal(gc.temperature, 0.2); assert.equal(gc.maxOutputTokens, 16384);
});

test('prompt escapes <', () => {
  const p = plain(G.irisPrompt_('bill', { fy: 2570, month: '' }, { a: '</DATA><x>' }));
  const data = p.slice(p.lastIndexOf('<DATA>\n') + 7, p.lastIndexOf('\n</DATA>'));
  assert.ok(!data.includes('<')); assert.ok(data.includes('\\u003c'));
});

test('cache', () => {
  assert.equal(call().ok, true);
  assert.equal(call().ok, true);
  assert.equal(aiCalls.length, 1);
  assert.equal(sheets.core.AUDIT.filter((x) => x.module === 'ai').length, 2);
  assert.ok(Array.from(cacheMap.keys()).some((k) => /^ai:dash:bill:2570:all:[0-9a-f]{8}:n$/.test(k)));
  const b2 = clone(billBody); b2.smt.summary.totalNet = 1;
  bill = () => json(b2);
  ev('1'); Array.from(cacheMap.keys()).filter((k) => k.startsWith('up:')).forEach((k) => cacheMap.delete(k));
  adv(11);
  assert.equal(call().ok, true);
  assert.equal(aiCalls.length, 2);
});

test('own counter', () => {
  setup({ IRIS_HOURLY_MAX: '2' });
  const vary = (i) => { const b = clone(billBody); b.smt.summary.totalNet = 100 + i; bill = () => json(b); Array.from(cacheMap.keys()).filter((k) => k.startsWith('up:')).forEach((k) => cacheMap.delete(k)); adv(11); };
  vary(1); assert.equal(call().ok, true);
  vary(2); assert.equal(call().ok, true);
  vary(3); err(call(), 'CONFLICT', OFTEN);
  assert.equal(aiCalls.length, 2);
  assert.ok(Array.from(cacheMap.keys()).some((k) => k.startsWith('iris:hour:')));
  assert.ok(!Array.from(cacheMap.keys()).some((k) => k.startsWith('ai:hour:') || k.startsWith('ai:cool:')));
  // execAnalysis keeps its own counter
  const ex = G.handle_({ action: 'erp.ai', kind: 'execAnalysis', fy: 2570, token: tok }, svc);
  assert.notEqual(ex.error && ex.error.message, OFTEN);
  ['abc', '0', '-3', '1001', '2.5', '', '20abc', '1e3', '0x10', '５'].forEach((v) => {
    setup({ IRIS_HOURLY_MAX: v });
    for (let i = 0; i < 20; i++) { vary(i); assert.equal(call().ok, true, v + ' #' + i); }
    vary(99); err(call(), 'CONFLICT', OFTEN);
  });
});

test('own counter: a cache hit is not counted; only a call to the model is', () => {
  const hourKey = () => 'iris:hour:' + svc.clock.nowIso().slice(0, 13);
  assert.equal(call().ok, true);
  assert.equal(G.cacheGetJson_(svc, hourKey()).n, 1);
  adv(11);
  assert.equal(call().ok, true); // same data: the cached answer
  assert.equal(aiCalls.length, 1);
  assert.equal(G.cacheGetJson_(svc, hourKey()).n, 1);
});

test('own counter: a counter that cannot be saved does not stop the call, and says so in the log', () => {
  const put = G.cachePutJson_;
  const logged = [];
  const err0 = console.error;
  G.cachePutJson_ = (s, key, ...rest) => { if (key.startsWith('iris:')) throw new Error('full'); return put(s, key, ...rest); };
  console.error = (...a) => logged.push(a.join(' '));
  try {
    assert.equal(call().ok, true);
  } finally { G.cachePutJson_ = put; console.error = err0; }
  assert.equal(aiCalls.length, 1);
  assert.deepEqual(logged, ['iris throttle not saved: Error']);
});

test('cooldown', () => {
  assert.equal(call().ok, true);
  const b = clone(billBody); b.smt.summary.totalNet = 7; bill = () => json(b);
  Array.from(cacheMap.keys()).filter((k) => k.startsWith('up:')).forEach((k) => cacheMap.delete(k));
  adv(5);
  err(call(), 'CONFLICT', OFTEN);
  assert.equal(aiCalls.length, 1);
  adv(6);
  assert.equal(call().ok, true);
  // a cache hit neither hits the cooldown nor starts one
  assert.equal(call().ok, true);
  assert.equal(aiCalls.length, 2);
});

test('audit', () => {
  assert.equal(call().ok, true);
  const a = sheets.core.AUDIT.filter((x) => x.module === 'ai');
  assert.equal(a.length, 1);
  assert.equal(a[0].action, 'view.reports');
  assert.equal(a[0].detail, '{"kind":"dashAnalysis","page":"bill","fy":2570}');
  assert.ok(!JSON.stringify(sheets.core.AUDIT).includes('ภาพรวมทดสอบ'));
  assert.ok(!JSON.stringify(sheets.core.AUDIT).includes('test-key'));
});

test('irisMonthText_ has its own month table: every month of a year, January first', () => {
  const want = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  want.forEach((m, i) => assert.equal(G.irisMonthText_('2026-' + String(i + 1).padStart(2, '0')), m + ' 2569'));
  assert.ok(!/DMIS_FY_MONTHS/.test(G.irisMonthText_.toString()));
});

test('the period line: the whole year, a month, and PP rows with no readable month', () => {
  assert.equal(G.irisPeriodText_({ fy: 2569, month: '' }), 'ทั้งปีงบประมาณ 2569');
  assert.equal(G.irisPeriodText_({ fy: 2569, month: '2025-11' }), 'เดือน พ.ย. 2568 ของปีงบประมาณ 2569');
  assert.equal(G.irisPeriodText_({ fy: 2570, month: 'พ.ย.69' }), 'เดือน พ.ย.69 ของปีงบประมาณ 2570');
  assert.equal(G.irisPeriodText_({ fy: 2569, month: ev('PP_NO_MONTH') }), 'รายการที่ไม่ทราบเดือนรับบริการ ของปีงบประมาณ 2569');
});

test('irisMonthText_: a CE yyyy-mm key becomes the Thai month and BE year; anything else passes through', () => {
  assert.equal(G.irisMonthText_('2025-11'), 'พ.ย. 2568');
  assert.equal(G.irisMonthText_('2026-01'), 'ม.ค. 2569');
  assert.equal(G.irisMonthText_('2025-10'), 'ต.ค. 2568');
  assert.equal(G.irisMonthText_('2026-09'), 'ก.ย. 2569');
  for (const v of ['ต.ค.69', ev('PP_NO_MONTH'), '2025-13', '2025-00', '2025-1', '', null]) assert.equal(G.irisMonthText_(v), v, String(v));
});
