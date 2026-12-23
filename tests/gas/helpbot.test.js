import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { KB_FILES } from '../fixtures/helpbot-kb.js';
const { ctx: G } = loadGas();

const KEY = 'TESTKEY123';
const NOT_READY = 'IRIS ยังไม่พร้อมค่ะ กรุณาลองใหม่ภายหลัง';
const ROLE_OFF = 'IRIS ยังไม่เปิดให้บทบาทนี้ค่ะ';
const PATIENT = 'พบข้อความที่อาจเป็นข้อมูลผู้ป่วย (เช่น HN, AN, เลขบัตร, เบอร์โทร หรือชื่อ) กรุณาลบออกก่อนถาม';
const OFF_TOPIC = 'IRIS ตอบได้เฉพาะวิธีใช้ระบบ IRC และหลักเกณฑ์การเบิกจ่าย สปสช. ค่ะ';
const NOT_FOUND = 'IRIS ไม่พบเรื่องนี้ในคู่มือและหลักเกณฑ์ทดสอบ ค่ะ ลองถามให้เจาะจงขึ้น หรือติดต่อผู้ดูแลระบบนะคะ';
const BUSY = 'AI ไม่ว่างชั่วคราว กรุณาลองใหม่ภายหลัง';
const FAIL = 'AI ตอบไม่สำเร็จ';
let svc, aiCalls, fetchCalls, sheets, setNow, cacheMap, adminTok, viewerTok, route, answer, kbStatus, aiStatus;
const gem = (obj) => ({ status: aiStatus, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] }) });
const build = (p) => {
  route = { topics: ['ar-opd'], sections: ['nhso-t:a'], offTopic: false };
  answer = { found: true, answer: 'กดนำเข้า REP ค่ะ', sources: [{ kind: 'manual', topic: 'ar-opd', card: 1 }, { kind: 'criteria', doc: 'nhso-t', pages: [1, 2] }] };
  kbStatus = 200; aiStatus = 200;
  ({ svc, aiCalls, fetchCalls, sheets, setNow, cacheMap } = makeFakeSvc({
    props: { PIN_PEPPER: 'pep', GEMINI_API_KEY: KEY, HELPBOT_KB_URL: 'https://kb.test/kb/', HELPBOT_ROLES: 'ADMIN,VIEWER', ...(p || {}) },
    now: '2026-12-23T09:00:00+07:00',
    fetch: (url) => {
      const name = String(url).split('/').pop();
      return kbStatus === 200 && KB_FILES[name] ? { status: 200, text: KB_FILES[name] } : { status: 404, text: '' };
    },
    ai: (url, body) => {
      const first = body.contents[0].parts[0].text.split('\n')[0];
      if (aiStatus !== 200) return { status: aiStatus, text: '' };
      return gem(first === 'IRIS-STEP: route' ? route : answer);
    },
  }));
  G.createUser_(svc, { username: 'admin1', displayName: 'admin1', role: 'ADMIN', pin: '123456' });
  G.createUser_(svc, { username: 'viewer1', displayName: 'viewer1', role: 'VIEWER', pin: '123456' });
  adminTok = G.authLogin_({ username: 'admin1', pin: '123456' }, G.publicCtx_(), svc).token;
  viewerTok = G.authLogin_({ username: 'viewer1', pin: '123456' }, G.publicCtx_(), svc).token;
};
const ask = (token, p) => G.handle_({ action: 'help.ask', token, ...p }, svc);
const wait = () => setNow(new Date(svc.clock.nowMs() + 10000).toISOString());
const dayN = () => { try { return JSON.parse(svc.props.get('HELPBOT_DAY')).n; } catch (e) { return 0; } };
beforeEach(() => build());

test('admin asks: two Gemini calls, sources mapped, picked shown, audit has no text', () => {
  const r = ask(adminTok, { question: 'นำเข้า REP OPD ยังไง' });
  assert.equal(r.ok, true); assert.equal(aiCalls.length, 2);
  assert.ok(aiCalls[0].body.contents[0].parts[0].text.startsWith('IRIS-STEP: route'));
  assert.ok(aiCalls[1].body.contents[0].parts[0].text.startsWith('IRIS-STEP: answer'));
  assert.equal(r.data.found, true); assert.equal(r.data.cached, false);
  assert.deepEqual(plain(r.data.sources[0]), { kind: 'manual', label: 'คู่มือ ลูกหนี้ OPD › นำเข้า REP', href: '#/help/ar-opd?card=1', page: '#/ar/opd/rep' });
  assert.deepEqual(plain(r.data.sources[1]), { kind: 'criteria', label: 'หลักเกณฑ์ทดสอบ หน้า 1–2' });
  assert.deepEqual(plain(r.data.picked), { topics: ['ลูกหนี้ OPD'], sections: ['เรื่องก'] });
  const row = sheets.core.AUDIT.at(-1); assert.equal(row.action, 'help.ask'); assert.ok(!row.detail.includes('REP OPD'));
  assert.ok(!row.detail.includes('กดนำเข้า'));
  assert.deepEqual(JSON.parse(row.detail), { found: true, topics: ['ar-opd'], sections: ['nhso-t:a'], cached: false });
  assert.ok(!JSON.stringify(aiCalls).includes(KEY));
});

test('a card with no link has no page; a single-page range has no dash', () => {
  route = { topics: ['ar-opd'], sections: ['nhso-t:b'], offTopic: false };
  answer = { found: true, answer: 'ตอบค่ะ', sources: [{ kind: 'manual', topic: 'ar-opd', card: 0 }, { kind: 'criteria', doc: 'nhso-t', pages: [3, 3] }] };
  const r = ask(adminTok, { question: 'ทะเบียน' });
  assert.deepEqual(plain(r.data.sources[0]), { kind: 'manual', label: 'คู่มือ ลูกหนี้ OPD › ทะเบียนลูกหนี้', href: '#/help/ar-opd?card=0' });
  assert.equal(r.data.sources[1].label, 'หลักเกณฑ์ทดสอบ หน้า 3');
  const p = aiCalls[1].body.contents[0].parts[0].text;
  assert.ok(p.includes('หน้าสาม') && !p.includes('หน้าหนึ่ง'));
});

test('a role outside HELPBOT_ROLES is refused before any network call', () => {
  build({ HELPBOT_ROLES: 'ADMIN' });
  const r = ask(viewerTok, { question: 'นำเข้า REP' });
  assert.equal(r.error.code, 'FORBIDDEN'); assert.equal(r.error.message, ROLE_OFF);
  assert.equal(aiCalls.length, 0); assert.equal(fetchCalls.length, 0);
});

test('patient data is refused before KB, quota and Gemini', () => {
  const r = ask(adminTok, { question: 'ดู HN 991234 หน่อย' });
  assert.equal(r.error.code, 'INVALID_INPUT'); assert.equal(r.error.message, PATIENT);
  assert.equal(aiCalls.length, 0); assert.equal(fetchCalls.length, 0); assert.equal(dayN(), 0);
  const row = sheets.core.AUDIT.at(-1); assert.deepEqual(JSON.parse(row.detail), { blocked: 'patient' }); assert.ok(!row.detail.includes('991234'));
  const r2 = ask(adminTok, { question: 'ต่อ', history: [{ role: 'user', text: 'HN 991234' }] });
  assert.equal(r2.error.message, PATIENT); assert.equal(aiCalls.length, 0);
});

test('a follow-up after an answer quoting a long number is not refused', () => {
  const r = ask(adminTok, { question: 'แล้วขั้นต่อไป', history: [{ role: 'user', text: 'นำเข้า REP' }, { role: 'bot', text: 'รหัส 1234567 นายทะเบียนตรวจ' }] });
  assert.equal(r.ok, true);
  const p = aiCalls[0].body.contents[0].parts[0].text;
  assert.ok(p.includes('[ตัวเลข]')); assert.ok(!p.includes('1234567'));
});

test('off-topic and nothing-picked skip the second call', () => {
  route = { topics: [], sections: [], offTopic: true };
  let r = ask(adminTok, { question: 'สูตรต้มยำ' });
  assert.equal(r.data.answer, OFF_TOPIC); assert.equal(r.data.found, false); assert.deepEqual(plain(r.data.sources), []); assert.equal(aiCalls.length, 1);
  wait(); route = { topics: [], sections: [], offTopic: false };
  r = ask(adminTok, { question: 'เรื่องอื่นที่ไม่มี' });
  assert.equal(r.data.answer, NOT_FOUND); assert.equal(aiCalls.length, 2);
});

test('found=false or an unsent source gives the not-found text', () => {
  answer = { found: false, answer: '', sources: [] };
  assert.equal(ask(adminTok, { question: 'a1' }).data.answer, NOT_FOUND);
  wait();
  answer = { found: true, answer: 'ตอบ', sources: [{ kind: 'manual', topic: 'bill', card: 0 }] };
  const r = ask(adminTok, { question: 'a2' });
  assert.equal(r.data.found, false); assert.equal(r.data.answer, NOT_FOUND); assert.deepEqual(plain(r.data.sources), []);
});

test('a repeated first question is served from cache without quota or Gemini', () => {
  ask(adminTok, { question: 'นำเข้า REP OPD ยังไง' });
  const n = dayN(); const calls = aiCalls.length;
  const r = ask(adminTok, { question: '  นำเข้า   rep opd ยังไง ' });
  assert.equal(r.data.cached, true); assert.equal(aiCalls.length, calls); assert.equal(dayN(), n);
  assert.equal(r.data.picked, undefined);
  assert.equal(r.data.sources[0].label, 'คู่มือ ลูกหนี้ OPD › นำเข้า REP');
  assert.equal(JSON.parse(sheets.core.AUDIT.at(-1).detail).cached, true);
});

test('cache never holds the question; follow-ups and failures are not cached', () => {
  ask(adminTok, { question: 'คำถามลับมาก' });
  assert.ok(!Array.from(cacheMap.entries()).map(([k, v]) => k + v.value).join('').includes('คำถามลับมาก'));
  setNow(new Date(svc.clock.nowMs() + 10000).toISOString());
  ask(adminTok, { question: 'ถามต่อ', history: [{ role: 'user', text: 'x' }] });
  setNow(new Date(svc.clock.nowMs() + 10000).toISOString());
  const calls = aiCalls.length;
  ask(adminTok, { question: 'ถามต่อ', history: [{ role: 'user', text: 'x' }] });
  assert.equal(aiCalls.length, calls + 2);
});

test('KB not ready: fixed message, no Gemini, no quota', () => {
  build({ HELPBOT_KB_URL: 'https://kb.test/kb/' }); kbStatus = 404;
  const r = ask(adminTok, { question: 'นำเข้า REP' });
  assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.equal(r.error.message, NOT_READY);
  assert.equal(aiCalls.length, 0); assert.equal(dayN(), 0);
});

test('no key: AI_NOKEY and no network call', () => {
  build({ GEMINI_API_KEY: undefined });
  const r = ask(adminTok, { question: 'นำเข้า REP' });
  assert.equal(r.error.message, 'ยังไม่ได้ตั้งค่า AI กรุณาติดต่อผู้ดูแลระบบ'); assert.equal(fetchCalls.length, 0);
});

test('Gemini 429 gives AI_BUSY; broken JSON gives AI_FAILED; neither is cached', () => {
  aiStatus = 429;
  let r = ask(adminTok, { question: 'q1' });
  assert.equal(r.error.message, BUSY);
  aiStatus = 200; route = 'not json at all';
  setNow(new Date(svc.clock.nowMs() + 10000).toISOString());
  r = ask(adminTok, { question: 'q1' });
  assert.equal(r.error.message, FAIL);
  route = { topics: ['ar-opd'], sections: [], offTopic: false }; answer = 'broken';
  setNow(new Date(svc.clock.nowMs() + 10000).toISOString());
  r = ask(adminTok, { question: 'q1' });
  assert.equal(r.error.message, FAIL);
  answer = { found: true, answer: 'ok', sources: [] };
  setNow(new Date(svc.clock.nowMs() + 10000).toISOString());
  r = ask(adminTok, { question: 'q1' });
  assert.equal(r.ok, true); assert.equal(r.data.cached, false);
});

test('bad input', () => {
  const bad = [{ question: '' }, { question: '   ' }, { question: 'ก'.repeat(501) }, { question: 5 },
    { question: 'q', history: Array.from({ length: 7 }, () => ({ role: 'user', text: 'a' })) },
    { question: 'q', history: [{ role: 'system', text: 'a' }] }, { question: 'q', history: [{ role: 'user', text: 'ก'.repeat(1501) }] },
    { question: 'q', history: 'x' }, { question: 'q', history: [null] }];
  bad.forEach((p) => assert.equal(ask(adminTok, p).error.code, 'INVALID_INPUT', JSON.stringify(p).slice(0, 60)));
  assert.equal(aiCalls.length, 0);
  assert.equal(ask(adminTok, { question: 'ก'.repeat(500) }).ok, true);
});

test('non-admins get no picked', () => {
  const r = ask(viewerTok, { question: 'นำเข้า REP OPD ยังไง' });
  assert.equal(r.ok, true); assert.equal(r.data.picked, undefined);
  assert.ok(!('picked' in plain(r.data)));
});

test('an admin-only topic is not offered to a viewer', () => {
  route = { topics: ['admin'], sections: [], offTopic: false };
  const r = ask(viewerTok, { question: 'จัดการผู้ใช้' });
  assert.equal(r.data.answer, NOT_FOUND); assert.equal(aiCalls.length, 1);
});
