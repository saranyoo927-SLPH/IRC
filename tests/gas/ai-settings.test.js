import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
const { ctx: G } = loadGas();

const KEY = 'test-key-0123456789abcdefWXYZ';
const NOKEY = 'ยังไม่ได้ตั้งค่า AI กรุณาติดต่อผู้ดูแลระบบ';
const BUSY = 'AI ไม่ว่างชั่วคราว กรุณาลองใหม่ภายหลัง';
const OFTEN = 'ขอใช้ AI ถี่เกินไป กรุณารอสักครู่';
const KEY_BAD = 'รูปแบบคีย์ไม่ถูกต้อง';
const MODEL_BAD = 'ชื่อรุ่นไม่ถูกต้อง';
const ACTIONS = ['admin.ai.get', 'admin.ai.save', 'admin.ai.test', 'admin.ai.clear'];
const gem = (t) => ({ status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] }) });
let svc, aiCalls, cacheMap, propsMap, sheets, setNow, aiReply, adminTok, viewTok;
const call = (action, token, p) => G.handle_({ action, token, ...(p || {}) }, svc);
const A = (action, p) => call(action, adminTok, p);
const login = (u) => G.authLogin_({ username: u, pin: '123456' }, G.publicCtx_(), svc).token;
const adv = (s) => setNow(new Date(svc.clock.nowMs() + s * 1000).toISOString());
beforeEach(() => {
  aiReply = () => gem('OK');
  ({ svc, aiCalls, cacheMap, propsMap, sheets, setNow } = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, ai: (u, b) => aiReply(u, b) }));
  G.createUser_(svc, { username: 'admin1', displayName: 'admin1', role: 'ADMIN', pin: '123456' });
  G.createUser_(svc, { username: 'viewer1', displayName: 'viewer1', role: 'VIEWER', pin: '123456' });
  adminTok = login('admin1'); viewTok = login('viewer1');
});

test('only admin', () => {
  ACTIONS.forEach((a) => {
    assert.equal(call(a, viewTok).error.code, 'FORBIDDEN', a);
    assert.equal(call(a, undefined).error.code, 'AUTH_REQUIRED', a);
  });
});

test('get without key', () => {
  assert.deepEqual(plain(A('admin.ai.get').data), {
    hasKey: false, keyTail: '', setAt: null, setBy: null, model: 'gemini-2.5-flash', defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  });
});

test('save key', () => {
  const r = A('admin.ai.save', { key: '  ' + KEY + '  ' });
  assert.equal(r.ok, true);
  assert.equal(propsMap.get('GEMINI_API_KEY'), KEY);
  assert.equal(r.data.hasKey, true);
  assert.equal(r.data.keyTail, 'WXYZ');
  assert.equal(r.data.setBy, 'admin1');
  assert.equal(r.data.setAt, svc.clock.nowIso());
  assert.equal(aiCalls.length, 0);
  assert.deepEqual(plain(A('admin.ai.get').data), plain(r.data));
});

test('blank key keeps the old one', () => {
  A('admin.ai.save', { key: KEY });
  const at = propsMap.get('AI_KEY_SET_AT');
  adv(60);
  [{ key: '' }, {}, { key: '   ' }, { model: 'gemini-2.5-pro' }].forEach((p) => {
    const r = A('admin.ai.save', p);
    assert.equal(r.ok, true);
    assert.equal(propsMap.get('GEMINI_API_KEY'), KEY);
    assert.equal(r.data.setAt, at);
  });
});

test('bad key', () => {
  A('admin.ai.save', { key: KEY });
  const before = Array.from(propsMap.entries());
  ['short', 'has space inside 0123456789', 'x'.repeat(101), 12345678901234567890, ['a'], {}, true].forEach((key) => {
    const r = A('admin.ai.save', { key });
    assert.equal(r.error.code, 'INVALID_INPUT');
    assert.equal(r.error.message, KEY_BAD);
  });
  assert.deepEqual(Array.from(propsMap.entries()), before);
});

test('a good key with a bad model saves nothing: the old key, its time and the model all stay', () => {
  A('admin.ai.save', { key: KEY, model: 'gemini-2.5-pro' });
  const before = Array.from(propsMap.entries());
  adv(60);
  const r = A('admin.ai.save', { key: 'other-key-9876543210zyxwvuABCD', model: 'Bad Model!' });
  assert.equal(r.error.code, 'INVALID_INPUT');
  assert.equal(r.error.message, MODEL_BAD);
  assert.deepEqual(Array.from(propsMap.entries()), before);
  assert.equal(sheets.core.AUDIT.filter((x) => x.action === 'ai.settings.save').length, 1);
});

test('keyTail is the last four characters exactly, never more', () => {
  const k = 'abcdefghij0123456789KLMNOPQR';
  const r = A('admin.ai.save', { key: k });
  assert.equal(r.data.keyTail, 'OPQR');
  const all = JSON.stringify(r) + JSON.stringify(A('admin.ai.get'));
  for (let n = 5; n <= k.length; n++) assert.ok(!all.includes(k.slice(-n)), String(n));
});

test('model', () => {
  assert.equal(A('admin.ai.save', { model: 'gemini-2.5-pro' }).data.model, 'gemini-2.5-pro');
  assert.equal(propsMap.get('GEMINI_MODEL'), 'gemini-2.5-pro');
  A('admin.ai.save', {});
  assert.equal(propsMap.get('GEMINI_MODEL'), 'gemini-2.5-pro');
  const bad = A('admin.ai.save', { model: 'Bad Model!' });
  assert.equal(bad.error.code, 'INVALID_INPUT');
  assert.equal(bad.error.message, MODEL_BAD);
  assert.equal(A('admin.ai.save', { model: 7 }).error.message, MODEL_BAD);
  assert.equal(propsMap.get('GEMINI_MODEL'), 'gemini-2.5-pro');
  assert.equal(A('admin.ai.save', { model: '' }).data.model, 'gemini-2.5-flash');
  assert.equal(propsMap.has('GEMINI_MODEL'), false);
  A('admin.ai.save', { model: 'gemini-2.5-pro' });
  A('admin.ai.save', { model: 'gemini-2.5-flash' });
  assert.equal(propsMap.has('GEMINI_MODEL'), false);
});

test('clear', () => {
  A('admin.ai.save', { key: KEY, model: 'gemini-2.5-pro' });
  const r = A('admin.ai.clear');
  assert.equal(r.ok, true);
  assert.equal(r.data.hasKey, false);
  ['GEMINI_API_KEY', 'AI_KEY_SET_AT', 'AI_KEY_SET_BY'].forEach((k) => assert.equal(propsMap.has(k), false, k));
  const ex = call('erp.ai', viewTok, { kind: 'execAnalysis', fy: 2570 });
  assert.equal(ex.error.message, NOKEY);
});

test('test ok / test fail', () => {
  assert.deepEqual(plain(A('admin.ai.test').data), { ok: false, message: NOKEY });
  adv(11);
  A('admin.ai.save', { key: KEY });
  adv(11);
  const ok = A('admin.ai.test');
  assert.deepEqual(plain(ok.data), { ok: true, message: 'AI ใช้งานได้ (รุ่น gemini-2.5-flash)' });
  assert.equal(aiCalls.length, 1);
  const again = A('admin.ai.test');
  assert.equal(again.error.code, 'CONFLICT');
  assert.equal(again.error.message, OFTEN);
  assert.equal(aiCalls.length, 1);
  adv(11);
  aiReply = () => ({ status: 429, text: '{"error":"quota"}' });
  assert.deepEqual(plain(A('admin.ai.test').data), { ok: false, message: BUSY });
  adv(11);
  aiReply = () => ({ status: 500, text: 'boom' });
  assert.equal(A('admin.ai.test').data.ok, false);
});

test('audit', () => {
  A('admin.ai.save', { key: KEY });
  A('admin.ai.test');
  A('admin.ai.clear');
  const rows = sheets.core.AUDIT;
  const d = (a) => rows.find((r) => r.action === a);
  assert.equal(d('ai.settings.save').detail, '{"keyChanged":true,"model":"gemini-2.5-flash"}');
  assert.equal(d('ai.settings.test').detail, '{"ok":true}');
  assert.ok(d('ai.settings.clear'));
  assert.equal(d('ai.settings.save').module, 'admin');
});

test('key never leaves', () => {
  const outs = [];
  outs.push(A('admin.ai.save', { key: KEY, model: 'gemini-2.5-pro' }));
  outs.push(A('admin.ai.get'));
  outs.push(A('admin.ai.test'));
  adv(11);
  aiReply = () => ({ status: 500, text: 'echo ' + KEY });
  outs.push(A('admin.ai.test'));
  outs.push(A('admin.ai.save', { key: 'bad ' + KEY }));
  outs.push(A('admin.ai.clear'));
  const hay = outs.map((o) => JSON.stringify(plain(o))).join('\n');
  [KEY, KEY.slice(0, 8)].forEach((s) => {
    assert.ok(!hay.includes(s), 'result ' + s);
    assert.ok(!JSON.stringify(sheets.core.AUDIT).includes(s), 'audit ' + s);
    assert.ok(!JSON.stringify(Array.from(cacheMap.values())).includes(s), 'cache ' + s);
  });
  assert.ok(!hay.includes('WXYZ') || outs[0].data.keyTail === 'WXYZ');
});
