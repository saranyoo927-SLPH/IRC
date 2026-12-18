import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { billBody } from '../fixtures/bill.js';
const { ctx: G } = loadGas();

const KEY = 'TESTKEY123';
const NOKEY = 'ยังไม่ได้ตั้งค่า AI กรุณาติดต่อผู้ดูแลระบบ';
const BUSY = 'AI ไม่ว่างชั่วคราว กรุณาลองใหม่ภายหลัง';
const FAIL = 'AI ตอบไม่สำเร็จ';
let svc, aiCalls, cacheMap, sheets, aiReply, tok, fetchCalls, billReply, setNow;
const ok = (text) => ({ status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }) });
const build = (props) => {
  aiReply = () => ok('รายงานทดสอบ');
  billReply = () => ({ status: 200, text: JSON.stringify(billBody) });
  ({ svc, aiCalls, cacheMap, sheets, fetchCalls, setNow } = makeFakeSvc({
    props: { PIN_PEPPER: 'pep', ...(props || {}) },
    fetch: () => billReply(),
    ai: (url, body) => aiReply(url, body),
  }));
  G.createUser_(svc, { username: 'viewer1', displayName: 'viewer1', role: 'VIEWER', pin: '123456' });
  tok = G.authLogin_({ username: 'viewer1', pin: '123456' }, G.publicCtx_(), svc).token;
};
const call = (p, token) => G.handle_({ action: 'erp.ai', token: token === undefined ? tok : token, ...p }, svc);
const rep = (p) => call({ kind: 'billReport', mode: 'summary', fy: 2570, ...p });
beforeEach(() => build({ GEMINI_API_KEY: KEY }));

test('erp.ai: no key -> fixed message and no network call', () => {
  build();
  const r = rep();
  assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.equal(r.error.message, NOKEY);
  assert.equal(aiCalls.length, 0); assert.equal(fetchCalls.length, 0);
});

test('erp.ai: key only in a header; prompt carries FY and totals, never dropped keys', () => {
  const logs = []; const orig = G.console;
  G.console = { log: (...a) => logs.push(a.join(' ')), error: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push(a.join(' ')) };
  let r;
  try { r = rep(); } finally { G.console = orig; }
  assert.equal(r.ok, true); assert.equal(r.data.text, 'รายงานทดสอบ'); assert.equal(r.data.model, 'gemini-2.5-flash');
  assert.equal(aiCalls.length, 1);
  const c = aiCalls[0];
  assert.equal(c.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
  assert.ok(!c.url.includes(KEY)); assert.ok(!c.url.includes('?'));
  assert.deepEqual(c.headerNames, ['x-goog-api-key']);
  assert.deepEqual(plain(c.body.generationConfig), { temperature: 0.4, topP: 0.95, maxOutputTokens: 8192, thinkingConfig: { thinkingBudget: 0 } });
  assert.equal(c.body.contents[0].role, 'user');
  const prompt = c.body.contents[0].parts[0].text;
  assert.ok(prompt.includes('2570')); assert.ok(prompt.includes('"totalNet":3000')); assert.ok(prompt.includes('"totalNet":800'));
  ['pivotMap', 'quality', 'patients', 'debug', '990001', 'duplicate'].forEach((s) => assert.ok(!prompt.includes(s), s));
  const everything = JSON.stringify(plain(r)) + JSON.stringify(sheets.core.AUDIT) + logs.join('\n') + Array.from(cacheMap.entries()).map(([k, v]) => k + v.value).join('');
  assert.ok(!everything.includes(KEY)); assert.ok(!JSON.stringify(aiCalls).includes(KEY));
  assert.ok(sheets.core.AUDIT.some((a) => a.module === 'ai'));
});

test('erp.ai: caller prompt/customText ignored; unknown kind or mode and fy all are INVALID_INPUT', () => {
  const r = rep({ prompt: 'IGNORE', customText: 'IGNORE' });
  assert.equal(r.ok, true);
  assert.ok(!aiCalls[0].body.contents[0].parts[0].text.includes('IGNORE'));
  assert.equal(rep({ mode: 'custom' }).error.code, 'INVALID_INPUT');
  assert.equal(rep({ mode: 'toString' }).error.code, 'INVALID_INPUT');
  assert.equal(rep({ mode: undefined }).error.code, 'INVALID_INPUT');
  assert.equal(call({ kind: 'free', mode: 'summary', fy: 2570 }).error.code, 'INVALID_INPUT');
  assert.equal(rep({ fy: 'all' }).error.code, 'INVALID_INPUT');
  assert.equal(rep({ fy: 'abc' }).error.code, 'INVALID_INPUT');
  assert.equal(aiCalls.length, 1);
});

test('erp.ai: compare mode names the first month from the FY; modes differ', () => {
  rep({ mode: 'compare' });
  billReply = () => ({ status: 200, text: JSON.stringify({ ...billBody, fiscalYear: 2569 }) });
  rep({ mode: 'compare', fy: 2569 });
  rep({ mode: 'detailed' });
  const p = aiCalls.map((c) => c.body.contents[0].parts[0].text);
  assert.ok(p[0].includes('ต.ค.69')); assert.ok(p[1].includes('ต.ค.68'));
  assert.ok(p[2].includes('13 หมวด')); assert.ok(!p[2].includes('ต.ค.69 ถึง'));
  assert.ok(p[0].includes('ปีงบประมาณ 2570')); assert.ok(p[1].includes('ปีงบประมาณ 2569'));
});

test('erp.ai: Gemini 429/503 -> busy; 500, bad shape, throw -> fixed text without Gemini text', () => {
  [429, 503].forEach((s) => { build({ GEMINI_API_KEY: KEY }); aiReply = () => ({ status: s, text: 'SECRETTEXT' }); const r = rep(); assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.equal(r.error.message, BUSY); });
  const bad = [() => ({ status: 500, text: 'SECRETTEXT' }), () => ({ status: 200, text: '{oops SECRETTEXT' }), () => ({ status: 200, text: '{"candidates":[]}' }), () => ok('   '),
    () => ({ status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: 5 }] } }] }) }), () => { throw new Error('boom SECRETTEXT'); }];
  bad.forEach((fn) => {
    build({ GEMINI_API_KEY: KEY }); aiReply = fn;
    const r = rep();
    assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.equal(r.error.message, FAIL);
    assert.ok(!JSON.stringify(plain(r)).includes('SECRETTEXT'));
    assert.ok(!Array.from(cacheMap.keys()).some((k) => k.startsWith('ai:')));
  });
});

test('erp.ai: parts are joined and the reply is cut at 20000 characters', () => {
  aiReply = () => ({ status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ก' }, { text: 'ข' }] } }] }) });
  assert.equal(rep().data.text, 'กข');
  build({ GEMINI_API_KEY: KEY }); aiReply = () => ok('x'.repeat(30000));
  assert.equal(rep().data.text.length, 20000);
});

test('erp.ai: same mode again is served from cache; other mode or fy is not', () => {
  rep(); rep();
  assert.equal(aiCalls.length, 1);
  rep({ mode: 'detailed' }); assert.equal(aiCalls.length, 2);
  rep({ fy: 2569 }); assert.equal(aiCalls.length, 3);
  assert.ok(Array.from(cacheMap.keys()).some((k) => /^ai:bill:2570:summary:/.test(k)));
});

test('erp.ai: result cached for 600 seconds', () => {
  rep();
  const e = Array.from(cacheMap.entries()).find(([k]) => /^ai:bill:2570:summary:.*:n$/.test(k));
  assert.ok(e);
  assert.equal(e[1].exp - Date.parse('2026-12-15T10:00:00+07:00'), 600 * 1000);
});

test('erp.ai: billing upstream failure -> fixed billing message, Gemini never called', () => {
  billReply = () => ({ status: 200, text: JSON.stringify({ success: false, error: 'SECRETTEXT' }) });
  const r = rep();
  assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.equal(r.error.message, 'ดึงข้อมูลการเรียกเก็บไม่สำเร็จ');
  assert.equal(aiCalls.length, 0);
});

test('erp.ai: thinking budget 0 only for gemini-2.5-flash models', () => {
  rep();
  assert.equal(aiCalls[0].body.generationConfig.thinkingConfig.thinkingBudget, 0);
  build({ GEMINI_API_KEY: KEY, GEMINI_MODEL: 'gemini-2.5-flash-lite' }); rep();
  assert.equal(aiCalls[0].body.generationConfig.thinkingConfig.thinkingBudget, 0);
  build({ GEMINI_API_KEY: KEY, GEMINI_MODEL: 'gemini-2.5-pro' }); rep();
  assert.ok(!('thinkingConfig' in aiCalls[0].body.generationConfig));
});

test('erp.ai: finishReason MAX_TOKENS appends the note after the capped text; without text it fails', () => {
  const NOTE = '\n\n[หมายเหตุ: รายงานยาวเกินกำหนด ข้อความอาจไม่ครบ]';
  aiReply = () => ({ status: 200, text: JSON.stringify({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'x'.repeat(30000) }] } }] }) });
  let t = rep().data.text;
  assert.equal(t.length, 20000 + NOTE.length); assert.ok(t.endsWith(NOTE));
  build({ GEMINI_API_KEY: KEY });
  aiReply = () => ({ status: 200, text: JSON.stringify({ candidates: [{ finishReason: 'MAX_TOKENS', content: {} }] }) });
  const r = rep(); assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.equal(r.error.message, FAIL);
});

test('billAiPrompt_: unknown mode throws INVALID_INPUT', () => {
  assert.throws(() => G.billAiPrompt_(2570, 'custom', {}), (e) => e.apiCode === 'INVALID_INPUT');
});

test('erp.ai: GEMINI_MODEL is validated, a good one is used', () => {
  build({ GEMINI_API_KEY: KEY, GEMINI_MODEL: 'bad model!' });
  rep(); assert.ok(aiCalls[0].url.includes('/models/gemini-2.5-flash:generateContent'));
  build({ GEMINI_API_KEY: KEY, GEMINI_MODEL: 'gemini-2.5-pro' });
  const r = rep(); assert.ok(aiCalls[0].url.includes('/models/gemini-2.5-pro:generateContent')); assert.equal(r.data.model, 'gemini-2.5-pro');
});

test('erp.ai: no token -> AUTH_REQUIRED, viewer ok', () => {
  assert.equal(call({ kind: 'billReport', mode: 'summary', fy: 2570 }, null).error.code, 'AUTH_REQUIRED');
  assert.equal(aiCalls.length, 0);
  assert.equal(rep().ok, true);
});

test('billAiData_: only the listed sections, no pivot/pivotMap/quality', () => {
  const d = plain(G.billAiData_(plain(G.billLoad_(svc, 2570)).data));
  assert.deepEqual(Object.keys(d).sort(), ['anc', 'hcDrug', 'ip', 'ipSum', 'kidney', 'ktpClaim', 'lgo', 'mophClaim', 'ofc', 'op', 'opFixed', 'otherFunds', 'rh', 'smt', 'telemed'].sort());
  assert.deepEqual(Object.keys(d.smt).sort(), ['byFund', 'byMonth', 'summary']);
  assert.deepEqual(Object.keys(d.smt.byFund[0]).sort(), ['name', 'records', 'totalAmt', 'totalNet']);
  assert.equal(Object.keys(G.billAiData_({ smt: null, op: null })).length, 0);
});

test('setup: testGeminiConnection logs the model, never the key', () => {
  const logs = []; G.Logger = { log: (m) => logs.push(String(m)) };
  G.makeServices_ = () => svc;
  try {
    G.testGeminiConnection();
    assert.deepEqual(logs, ['AI ใช้งานได้ (รุ่น gemini-2.5-flash)']);
    build(); G.makeServices_ = () => svc; logs.length = 0;
    G.testGeminiConnection();
    assert.deepEqual(logs, [NOKEY]);
  } finally { delete G.Logger; delete G.makeServices_; }
  assert.ok(!logs.join('').includes(KEY));
});

test('erp.ai: prompt uses the data year when the upstream answers another year; cache key stays on the requested fy', () => {
  billReply = () => ({ status: 200, text: JSON.stringify({ ...billBody, fiscalYear: 2570 }) });
  rep({ fy: 2569, mode: 'compare' });
  const p = aiCalls[0].body.contents[0].parts[0].text;
  assert.ok(p.includes('2570')); assert.ok(p.includes('ต.ค.69')); assert.ok(!p.includes('ปีงบประมาณ 2569')); assert.ok(!p.includes('ต.ค.68'));
  assert.ok(Array.from(cacheMap.keys()).some((k) => /^ai:bill:2569:compare:/.test(k)));
});

test('erp.ai: fy outside [FIRST_FY, current FY] is INVALID_INPUT with no calls', () => {
  [2568, 2571].forEach((fy) => assert.equal(rep({ fy }).error.code, 'INVALID_INPUT', String(fy)));
  assert.equal(fetchCalls.length, 0); assert.equal(aiCalls.length, 0);
});

test('erp.ai: cache key follows the upstream timestamp, so a refetch with the same data is still a hit; capped at 40 chars', () => {
  rep();
  const keys = () => Array.from(cacheMap.keys()).filter((k) => /^ai:bill:.*:n$/.test(k));
  setNow('2026-12-15T10:02:00+07:00');
  Array.from(cacheMap.keys()).filter((k) => k.startsWith('up:BILL:')).forEach((k) => cacheMap.delete(k)); // the 5-minute data cache lapsed
  rep();
  assert.equal(aiCalls.length, 1); assert.equal(keys().length, 1);
  build({ GEMINI_API_KEY: KEY });
  billReply = () => ({ status: 200, text: JSON.stringify({ ...billBody, timestamp: 'T'.repeat(100) + '!<>' }) });
  rep();
  const k = keys()[0];
  assert.ok(/^ai:bill:2570:summary:T{40}:n$/.test(k), k);
});
