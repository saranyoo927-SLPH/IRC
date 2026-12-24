import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installDom, fire, flush } from '../helpers/fake-dom.js';

const { canUseHelpbot, historyFor, greetingText, labelsOf } = await import('../../web/js/helpbot/model.js');
const main = await import('../../web/js/helpbot/panel.js');
const { hasIcon, iconSvg } = await import('../../web/js/icons.js');

const CONFIG = { helpbot: { roles: ['ADMIN'] } };
const ADMIN = { username: 'admin', role: 'ADMIN' };
const CLAIM = { username: 'claim', role: 'CLAIM_STAFF' };
const CAPS = ['ar.import', 'view.summary'];
const LABEL = 'หลักเกณฑ์ สปสช. ปี 2569';
const INDEX = { manual: 'manual.json', docs: [{ file: 'criteria-2569.json', id: 'nhso-2569', label: LABEL, fy: 2569 }] };
const EXAMPLES = ['นำเข้า REP OPD ยังไง', 'ตรวจ FPG เบิก PP ได้ปีละกี่ครั้ง', 'ดูลูกหนี้คงเหลือสะสมทุกปีงบยังไง'];
const PATIENT = 'พบข้อความที่อาจเป็นข้อมูลผู้ป่วย (เช่น HN, AN, เลขบัตร, เบอร์โทร หรือชื่อ) กรุณาลบออกก่อนถาม';
const NOT_READY = 'IRIS ยังไม่พร้อมค่ะ กรุณาลองใหม่ภายหลัง';
const AI_LINE = 'คำตอบจาก AI ตรวจกับที่มาก่อนนำไปใช้';
const ok = (answer, more = {}) => ({ found: true, answer, sources: [], cached: false, ...more });
const apiError = (code, message) => Object.assign(new Error(message), { code });
const signIn = (user, caps = CAPS) => globalThis.sessionStorage.setItem('irc.session', JSON.stringify({ token: 't', caps, user }));
const signOut = () => globalThis.sessionStorage.removeItem('irc.session');

// A fake DOM with an #iris host and a signed-in user, IRIS drawn by `panel` (a module instance of panel.js).
// Signing out after the test clears the module's conversation for the next test.
function setup(t, { api = async (a) => { throw new Error('unexpected ' + a); }, user = ADMIN, caps = CAPS, config = CONFIG, files = { 'kb/index.json': INDEX }, panel = main } = {}) {
  const dom = installDom({ api, caps, user, files });
  const host = dom.document.createElement('div');
  host.id = 'iris';
  dom.document.body.append(host);
  panel.syncHelpbot(config);
  t.after(() => { signOut(); panel.syncHelpbot(config); dom.uninstall(); });
  const $ = (s) => dom.document.querySelector(s);
  const $$ = (s) => dom.document.querySelectorAll(s);
  return {
    dom, host, $, $$,
    sync: (c = config) => panel.syncHelpbot(c),
    open: async () => { $('.iris-fab').click(); await flush(); },
    // Types into the box and presses Enter (init: { shiftKey: true } for Shift+Enter). Returns the keydown event.
    type: async (text, init = {}) => {
      const ta = $('.iris-q');
      ta.value = text;
      const ev = fire(ta, 'keydown', { key: 'Enter', ...init });
      await flush();
      return ev;
    },
    asks: () => dom.calls.filter(([a]) => a === 'help.ask').map(([, p]) => p),
    bots: () => $$('.iris-log .iris-bot').filter((e) => !e.classList.contains('iris-greet')),
    users: () => $$('.iris-log .iris-user').map((e) => e.textContent),
  };
}

// help.ask answers held until released (by request number, oldest first); a reply that throws fails that request.
function held(reply) {
  const waiting = [];
  return {
    api: (action, params) => {
      if (action !== 'help.ask') throw new Error('unexpected ' + action);
      return new Promise((resolve, reject) => waiting.push(() => { try { resolve(reply(params)); } catch (e) { reject(e); } }));
    },
    release: async (i) => { waiting[i](); await flush(); },
  };
}

// The SVG createIcons draws for a name, as the fake DOM serialises it.
function svgOf(document, name) {
  const t = document.createElement('template');
  t.innerHTML = iconSvg(name);
  return t.firstElementChild.outerHTML;
}

test('button only for roles in helpbot.roles', (t) => {
  const p = setup(t);
  const fab = p.$('#iris .iris-fab');
  assert.equal(fab.textContent.trim(), 'ถาม IRIS');
  assert.ok(fab.querySelector('img[src="img/iris/iris-small.svg"]'), 'the IRIS image, not an icon');
  assert.equal(p.$('#iris-panel').hidden, true, 'the panel starts closed');

  signIn(CLAIM);
  p.sync();
  assert.equal(p.$('.iris-fab'), null, 'claim staff is not in the trial roles');
  signIn(ADMIN);
  p.sync({ helpbot: null });
  assert.equal(p.$('.iris-fab'), null, 'helpbot off');
  p.sync(null);
  assert.equal(p.$('.iris-fab'), null, 'meta.config did not load');
  p.sync();
  assert.ok(p.$('.iris-fab'));
  signOut();
  p.sync();
  assert.equal(p.$('.iris-fab'), null, 'signed out');
  assert.equal(p.host.innerHTML, '');

  assert.equal(canUseHelpbot(CONFIG, { user: ADMIN }), true);
  assert.equal(canUseHelpbot({ helpbot: { roles: ['ADMIN', 'CLAIM_STAFF'] } }, { user: CLAIM }), true);
  assert.equal(canUseHelpbot(CONFIG, { user: CLAIM }), false);
  assert.equal(canUseHelpbot({ helpbot: null }, { user: ADMIN }), false);
  assert.equal(canUseHelpbot(null, { user: ADMIN }), false);
  assert.equal(canUseHelpbot(CONFIG, { token: 't', caps: [] }), false);
  assert.equal(canUseHelpbot(CONFIG, null), false);
});

test('ask shows an escaped answer with sources and an open-page button', async (t) => {
  const answer = ok('ทำแบบนี้ค่ะ <b>\nขั้นที่ 2', { sources: [
    { kind: 'manual', label: 'คู่มือ ลูกหนี้ OPD › นำเข้า REP', href: '#/help/ar-opd?card=1', page: '#/ar/OPD_UC/rep' },
    { kind: 'manual', label: 'คู่มือ DMIS › นำเข้าไฟล์ REP', href: '#/help/dmis?card=0', page: '#/dmis/import' },
    { kind: 'manual', label: 'คู่มือ เริ่มต้น › เข้าสู่ระบบ', href: '#/help/start?card=0' },
    { kind: 'manual', label: 'ลิงก์แปลก', href: 'javascript:alert(1)', page: 'javascript:alert(1)' },
    { kind: 'criteria', label: LABEL + ' หน้า 84–86' },
  ] });
  const p = setup(t, { api: async () => answer });
  await p.open();
  await p.type('นำเข้า REP OPD ยังไง');

  assert.deepEqual(p.asks(), [{ question: 'นำเข้า REP OPD ยังไง', history: [] }]);
  assert.deepEqual(p.users(), ['นำเข้า REP OPD ยังไง']);
  const [bot] = p.bots();
  assert.equal(bot.querySelector('.iris-text').textContent, 'ทำแบบนี้ค่ะ <b>\nขั้นที่ 2', 'text as typed, line break kept');
  assert.equal(bot.querySelector('b'), null, 'no markup from the answer');
  assert.match(bot.querySelector('.iris-text').innerHTML, /&lt;b&gt;/);
  assert.equal(bot.querySelector('img').getAttribute('src'), 'img/iris/iris-small.svg');
  assert.equal(bot.querySelector('.iris-src h3').textContent, 'ที่มา');

  const items = bot.querySelectorAll('.iris-src li');
  assert.deepEqual(items.map((li) => li.querySelector('a')?.getAttribute('href') ?? null),
    ['#/help/ar-opd?card=1', '#/help/dmis?card=0', '#/help/start?card=0', null, null]);
  assert.equal(items[0].querySelector('a').textContent, 'คู่มือ ลูกหนี้ OPD › นำเข้า REP');
  assert.equal(items[3].textContent, 'ลิงก์แปลก', 'a link that is not an app page stays text');
  assert.equal(items[4].textContent, LABEL + ' หน้า 84–86');
  const doc = p.dom.document;
  assert.equal(items[0].querySelector('svg').outerHTML, svgOf(doc, 'open-book'));
  assert.equal(items[4].querySelector('svg').outerHTML, svgOf(doc, 'document'));

  const open = bot.querySelectorAll('.iris-open');
  assert.equal(open.length, 1, 'only the page this user can open (ar.import); not dmis.import, not without a page');
  assert.equal(open[0].getAttribute('href'), '#/ar/OPD_UC/rep');
  assert.equal(open[0].textContent, 'เปิดหน้านี้');
  assert.equal(open[0].querySelector('svg').outerHTML, svgOf(doc, 'external-link'));
  assert.equal(items[0].contains(open[0]), true);

  assert.equal(bot.querySelector('.iris-note').textContent, AI_LINE);
  assert.equal(bot.querySelector('.iris-picked'), null, 'no picked line without picked');
  assert.equal(p.$('.iris-q').value, '');
  assert.equal(p.$('.iris-q').disabled, false);
  assert.equal(doc.activeElement, p.$('.iris-q'));
  assert.equal(p.$$('.iris-log i[data-lucide]').length, 0, 'every icon drawn');
});

test('a not-found answer shows only its text (the admin still sees what was picked)', async (t) => {
  const text = 'IRIS ไม่พบเรื่องนี้ในคู่มือและ' + LABEL + ' ค่ะ ลองถามให้เจาะจงขึ้น หรือติดต่อผู้ดูแลระบบนะคะ';
  const p = setup(t, { api: async () => ({ found: false, answer: text, sources: [{ kind: 'criteria', label: LABEL }], cached: false, picked: { topics: [], sections: ['ฝากครรภ์'] } }) });
  await p.open();
  await p.type('ถามอะไรสักอย่าง');
  const [bot] = p.bots();
  assert.equal(bot.querySelector('.iris-text').textContent, text);
  assert.equal(bot.querySelector('.iris-src'), null);
  assert.equal(bot.querySelector('.iris-note'), null);
  assert.equal(bot.querySelector('.iris-picked').textContent, 'เรื่องที่เลือก: ฝากครรภ์');
});

test('history sent on the follow-up holds earlier turns only', async (t) => {
  const p = setup(t, { api: async (a, prm) => ok('ตอบ ' + prm.question) });
  await p.open();
  await p.type('คำถามแรก');
  await p.type('คำถามที่สอง');
  assert.deepEqual(p.asks(), [
    { question: 'คำถามแรก', history: [] },
    { question: 'คำถามที่สอง', history: [{ role: 'user', text: 'คำถามแรก' }, { role: 'bot', text: 'ตอบ คำถามแรก' }] },
  ]);
  const ev = await p.type('บรรทัดแรก', { shiftKey: true });
  assert.equal(ev.defaultPrevented, false, 'Shift+Enter is a new line');
  assert.equal(p.asks().length, 2);
  assert.equal(p.$('.iris-q').value, 'บรรทัดแรก');
  assert.deepEqual(p.users(), ['คำถามแรก', 'คำถามที่สอง']);
});

test('patient-data refusal keeps the text in the box and out of the conversation', async (t) => {
  let n = 0;
  const p = setup(t, { api: async () => { n += 1; if (n === 1) throw apiError('INVALID_INPUT', PATIENT); return ok('ได้ค่ะ'); } });
  await p.open();
  await p.type('HN 991234 นำเข้ายังไง');

  const ta = p.$('.iris-q');
  assert.equal(ta.value, 'HN 991234 นำเข้ายังไง', 'the text stays to edit');
  assert.equal(ta.disabled, false);
  const warn = p.$('.iris-warn');
  assert.equal(warn.hidden, false);
  assert.equal(warn.textContent, PATIENT);
  assert.equal(warn.querySelector('svg').outerHTML, svgOf(p.dom.document, 'warning'));
  assert.deepEqual(p.users(), [], 'not in the conversation');
  assert.deepEqual(p.bots(), [], 'no bubble');
  assert.deepEqual(p.$$('.iris-example').map((b) => b.textContent), EXAMPLES, 'still an empty conversation');

  await p.type('นำเข้ายังไง');
  assert.deepEqual(p.asks()[1], { question: 'นำเข้ายังไง', history: [] }, 'the refused question is not sent as history');
  assert.equal(warn.hidden, true, 'the warning goes with the next question');
  assert.deepEqual(p.users(), ['นำเข้ายังไง']);
});

test('other errors show the backend message in a bubble with ลองใหม่, which asks the same question again', async (t) => {
  let n = 0;
  const p = setup(t, { api: async () => { n += 1; if (n === 1) throw apiError('UPSTREAM_FAILED', NOT_READY); return ok('ตอบค่ะ'); } });
  await p.open();
  await p.type('ดูลูกหนี้ยังไง');
  assert.deepEqual(p.users(), ['ดูลูกหนี้ยังไง']);
  const err = p.$('.iris-error');
  assert.equal(err.querySelector('.iris-text').textContent, NOT_READY);
  assert.equal(err.querySelector('.iris-retry').textContent, 'ลองใหม่');
  assert.equal(p.$('.iris-q').value, '');
  assert.equal(p.$('.iris-warn').hidden, true);

  err.querySelector('.iris-retry').click();
  await flush();
  assert.deepEqual(p.asks(), [{ question: 'ดูลูกหนี้ยังไง', history: [] }, { question: 'ดูลูกหนี้ยังไง', history: [] }],
    'the same question; the failed turn is not history');
  assert.equal(p.$('.iris-error'), null);
  assert.deepEqual(p.users(), ['ดูลูกหนี้ยังไง']);
  assert.equal(p.bots()[0].querySelector('.iris-text').textContent, 'ตอบค่ะ');
});

test('one request at a time; a late answer after เริ่มใหม่ or logout is dropped', async (t) => {
  const h = held((prm) => ok('ตอบ ' + prm.question));
  const p = setup(t, { api: h.api });
  await p.open();
  await p.type('ข้อแรก');
  const ta = p.$('.iris-q');
  assert.equal(ta.disabled, true);
  assert.equal(p.$('.iris-send').disabled, true);
  assert.equal(p.$('.iris-wait').textContent, 'กำลังหาคำตอบ…');
  assert.deepEqual(p.users(), ['ข้อแรก']);
  await p.type('ข้อแรก');
  p.$('.iris-send').click();
  await flush();
  assert.equal(p.asks().length, 1, 'Enter again while waiting sends nothing');

  p.$('.iris-reset').click();
  assert.equal(p.$('.iris-wait'), null);
  assert.deepEqual(p.users(), []);
  assert.equal(p.$$('.iris-example').length, 3);
  assert.equal(ta.disabled, false);
  await p.type('ข้อสอง');
  await h.release(0);
  assert.equal(p.$$('.iris-log').map((e) => e.textContent).join('').includes('ตอบ ข้อแรก'), false, 'the answer after เริ่มใหม่ is dropped');
  assert.equal(ta.disabled, true, 'the newer question still waits');
  assert.ok(p.$('.iris-wait'));
  await h.release(1);
  assert.deepEqual(p.users(), ['ข้อสอง']);
  assert.deepEqual(p.bots().map((b) => b.querySelector('.iris-text').textContent), ['ตอบ ข้อสอง']);
  assert.deepEqual(p.asks()[1], { question: 'ข้อสอง', history: [] });

  await p.type('ข้อสาม');
  signOut();
  p.sync();
  assert.equal(p.$('.iris-fab'), null);
  signIn(ADMIN);
  p.sync();
  await p.open();
  await h.release(2);
  assert.deepEqual(p.users(), [], 'logout cleared the conversation');
  assert.deepEqual(p.bots(), [], 'and dropped the late answer');
  assert.equal(p.$('.iris-q').disabled, false);

  await p.type('ข้อสี่');
  signIn({ username: 'admin2', role: 'ADMIN' });
  p.sync();
  assert.equal(p.$('#iris-panel').hidden, true, 'another user: the panel closes');
  await h.release(3);
  await p.open();
  assert.deepEqual(p.users(), []);
  assert.deepEqual(p.bots(), []);
});

test('while a question waits, focus stays inside the panel and Esc closes it', async (t) => {
  let n = 0;
  const h = held((prm) => { n += 1; if (n === 2) throw apiError('UPSTREAM_FAILED', NOT_READY); return ok('ตอบ ' + prm.question); });
  const p = setup(t, { api: h.api });
  const doc = p.dom.document;
  const panel = p.$('#iris-panel');
  const inPanel = () => panel.contains(doc.activeElement);
  // Keys go where the browser sends them: to the focused element.
  const key = (k) => fire(doc.activeElement, 'keydown', { key: k });
  await p.open();

  key('Enter'); // nothing typed: nothing sent
  p.$('.iris-q').value = 'ข้อแรก';
  key('Enter');
  await flush();
  assert.equal(p.$('.iris-q').disabled, true);
  assert.equal(inPanel(), true, 'the box was disabled, focus moved inside the panel');
  assert.equal(doc.activeElement, p.$('.iris-log'));
  key('Escape');
  assert.equal(panel.hidden, true, 'Esc closes the panel during the wait');
  assert.equal(doc.activeElement, p.$('.iris-fab'));

  await p.open();
  assert.equal(inPanel(), true, 'opened during the wait: focus inside, not on the disabled box');
  assert.equal(doc.activeElement, p.$('.iris-log'));
  await h.release(0);
  assert.equal(doc.activeElement, p.$('.iris-q'), 'the answer gives the box its focus back');

  p.$('.iris-reset').click();
  const ex = p.$$('.iris-example')[0];
  ex.focus(); // a click focuses the button in Chrome
  ex.click();
  await flush();
  assert.equal(ex.isConnected, false, 'the examples go');
  assert.equal(doc.activeElement, p.$('.iris-log'));
  await h.release(1);
  const retry = p.$('.iris-retry');
  retry.focus();
  retry.click();
  await flush();
  assert.equal(retry.isConnected, false, 'the failed turn goes');
  assert.equal(inPanel(), true);
  key('Escape');
  assert.equal(panel.hidden, true);
  await h.release(2);
  assert.deepEqual(p.bots().map((b) => b.querySelector('.iris-text').textContent), ['ตอบ ' + EXAMPLES[0]]);
});

test('admin sees picked; Esc closes; reopening keeps the conversation', async (t) => {
  const p = setup(t, { api: async () => ok('ตอบค่ะ', { sources: [{ kind: 'criteria', label: LABEL + ' หน้า 90' }], picked: { topics: ['ลูกหนี้ OPD'], sections: ['ตรวจคัดกรองเบาหวาน (FPG)', 'ฝากครรภ์'] } }) });
  await p.open();
  const panel = p.$('#iris-panel');
  assert.equal(panel.getAttribute('role'), 'dialog');
  assert.equal(panel.getAttribute('aria-label'), 'IRIS ผู้ช่วยตอบคำถาม');
  assert.equal(p.$('.iris-log').getAttribute('aria-live'), 'polite');
  assert.equal(p.$('.iris-fab').getAttribute('aria-expanded'), 'true');
  await p.type('ถามหน่อย');
  assert.equal(p.bots()[0].querySelector('.iris-picked').textContent, 'เรื่องที่เลือก: ลูกหนี้ OPD, ตรวจคัดกรองเบาหวาน (FPG), ฝากครรภ์');

  const esc = fire(p.$('.iris-q'), 'keydown', { key: 'Escape' });
  assert.equal(esc.defaultPrevented, true);
  assert.equal(panel.hidden, true);
  assert.equal(p.$('.iris-fab').getAttribute('aria-expanded'), 'false');
  assert.equal(p.dom.document.activeElement, p.$('.iris-fab'), 'focus back on the button');

  await p.open();
  assert.equal(panel.hidden, false);
  assert.equal(p.dom.document.activeElement, p.$('.iris-q'));
  assert.deepEqual(p.users(), ['ถามหน่อย']);
  assert.equal(p.bots().length, 1);

  p.$('.iris-close').click();
  assert.equal(panel.hidden, true);
  assert.equal(p.$('.iris-close').getAttribute('aria-label'), 'ปิด');
});

test('model: historyFor trims bot text and keeps the last 6; greetingText', () => {
  const msgs = [];
  for (let i = 1; i <= 4; i++) msgs.push({ role: 'user', text: 'q' + i }, { role: 'bot', text: i === 4 ? 'ก'.repeat(2000) : 'a' + i });
  msgs.splice(4, 0, { role: 'user', text: 'พัง' }, { role: 'bot', text: 'ผิดพลาด', error: true });
  assert.deepEqual(historyFor(msgs), [
    { role: 'user', text: 'q2' }, { role: 'bot', text: 'a2' },
    { role: 'user', text: 'q3' }, { role: 'bot', text: 'a3' },
    { role: 'user', text: 'q4' }, { role: 'bot', text: 'ก'.repeat(1500) },
  ]);
  assert.deepEqual(historyFor([]), []);
  assert.deepEqual(historyFor([{ role: 'user', text: 'q' }]), [], 'a question without its answer is not history');
  assert.deepEqual(historyFor(null), []);

  assert.equal(greetingText(['หลักเกณฑ์ สปสช. ปี 2569']), 'สวัสดีค่ะ ไอริสเองค่ะ 👋 ถามวิธีใช้ระบบ IRIS หรือหลักเกณฑ์ สปสช. ปี 2569 ได้เลยนะคะ');
  assert.equal(greetingText(['ก', 'ข']), 'สวัสดีค่ะ ไอริสเองค่ะ 👋 ถามวิธีใช้ระบบ IRIS หรือก และ ข ได้เลยนะคะ');
  assert.equal(greetingText(null), 'สวัสดีค่ะ ไอริสเองค่ะ 👋 ถามวิธีใช้ระบบ IRIS หรือหลักเกณฑ์การเบิกจ่าย สปสช. ได้เลยนะคะ');

  assert.deepEqual(labelsOf(INDEX), [LABEL]);
  assert.deepEqual(labelsOf({ docs: [{ label: 'ก' }, { label: '' }, {}, { label: 'ข' }] }), ['ก', 'ข']);
  assert.equal(labelsOf({ docs: [] }), null);
  assert.equal(labelsOf(null), null);
});

test('empty panel shows the greeting with the IRIS avatar and three example questions that ask at once', async (t) => {
  const panel = await import('../../web/js/helpbot/panel.js?greeting'); // own module state: counts its own kb/index.json reads
  let reads = 0;
  const files = { get 'kb/index.json'() { reads += 1; return INDEX; } };
  const p = setup(t, { panel, files, api: async () => ok('ตอบค่ะ') });
  assert.equal(reads, 0, 'nothing loads before the panel opens');
  await p.open();

  assert.equal(p.$('.iris-head img').getAttribute('src'), 'img/iris/iris.svg');
  assert.equal(p.$('.iris-title h2').textContent, 'IRIS');
  assert.equal(p.$('.iris-title small').textContent, 'มองเห็นทุกบาท ไม่พลาดทุกเคลม');
  assert.equal(p.$('.iris-reset').textContent, 'เริ่มใหม่');
  const doc = p.dom.document;
  assert.equal(p.$('.iris-reset svg').outerHTML, svgOf(doc, 'rotate-ccw'));
  assert.equal(p.$('.iris-close svg').outerHTML, svgOf(doc, 'close-circle'));
  assert.equal(p.$('.iris-send svg').outerHTML, svgOf(doc, 'send'));

  const greet = p.$('.iris-greet');
  assert.equal(greet.hidden, false);
  assert.equal(greet.querySelector('.iris-text').textContent, 'สวัสดีค่ะ ไอริสเองค่ะ 👋 ถามวิธีใช้ระบบ IRIS หรือหลักเกณฑ์ สปสช. ปี 2569 ได้เลยนะคะ');
  assert.equal(greet.querySelector('img').getAttribute('src'), 'img/iris/iris-small.svg');
  assert.deepEqual(p.$$('.iris-example').map((b) => b.textContent), EXAMPLES);
  const ta = p.$('.iris-q');
  assert.equal(doc.activeElement, ta, 'focus in the box');
  assert.equal(ta.getAttribute('maxlength'), '500');
  assert.equal(ta.getAttribute('placeholder'), 'พิมพ์คำถาม…');
  assert.equal(p.$('.iris-hint').textContent, 'ห้ามใส่ชื่อ HN AN เลขบัตร หรือเบอร์โทรผู้ป่วย ถ้าระบบพบ จะไม่ส่งคำถาม');
  assert.equal(p.$('.iris-hint svg').outerHTML, svgOf(doc, 'warning'));

  p.$$('.iris-example')[1].click();
  await flush();
  assert.deepEqual(p.asks(), [{ question: 'ตรวจ FPG เบิก PP ได้ปีละกี่ครั้ง', history: [] }]);
  assert.deepEqual(p.users(), ['ตรวจ FPG เบิก PP ได้ปีละกี่ครั้ง']);
  assert.equal(p.$$('.iris-example').length, 0, 'the examples go once the conversation starts');
  assert.ok(p.$('.iris-greet'));

  p.$('.iris-close').click();
  await p.open();
  p.$('.iris-reset').click();
  await flush();
  assert.deepEqual(p.users(), []);
  assert.deepEqual(p.$$('.iris-example').map((b) => b.textContent), EXAMPLES, 'เริ่มใหม่ brings the examples back');
  assert.equal(p.$('.iris-greet .iris-text').textContent, greetingText([LABEL]));
  assert.equal(reads, 1, 'kb/index.json is read once');
});

test('the greeting falls back to the NHSO label when kb/index.json cannot load', async (t) => {
  const panel = await import('../../web/js/helpbot/panel.js?fallback');
  const p = setup(t, { panel, files: {} });
  await p.open();
  assert.equal(p.$('.iris-greet').hidden, false);
  assert.equal(p.$('.iris-greet .iris-text').textContent, greetingText(null));
});

test('the conversation is kept in memory only', () => {
  for (const f of ['web/js/helpbot/panel.js', 'web/js/helpbot/model.js']) {
    const src = readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /localStorage|sessionStorage/, f);
    assert.doesNotMatch(src, /\braw\(/, f + ': no raw() on AI or KB text');
  }
});

test('the send icon exists', () => {
  assert.equal(hasIcon('send'), true);
  assert.match(iconSvg('send'), /M21 3L14 20\.5/);
  for (const n of ['rotate-ccw', 'close-circle', 'open-book', 'document', 'external-link', 'warning']) assert.equal(hasIcon(n), true, n);
});

// PR #53 deferred items
test('ลองใหม่ keeps a draft in the box; a typed question still empties it', async (t) => {
  let n = 0;
  const p = setup(t, { api: async () => { n += 1; if (n === 1) throw apiError('UPSTREAM_FAILED', NOT_READY); return ok('ตอบค่ะ'); } });
  await p.open();
  await p.type('ดูลูกหนี้ยังไง');
  assert.equal(p.$('.iris-q').value, '', 'the typed question left the box');
  p.$('.iris-q').value = 'ร่างคำถามถัดไป';
  p.$('.iris-retry').click();
  await flush();
  assert.equal(p.bots()[0].querySelector('.iris-text').textContent, 'ตอบค่ะ');
  assert.equal(p.$('.iris-q').value, 'ร่างคำถามถัดไป');
});
test('an answer moves focus to the box only while focus is in the panel (or nowhere); a page field keeps it', async (t) => {
  const h = held(() => ok('ตอบค่ะ'));
  const p = setup(t, { api: h.api });
  await p.open();
  const field = p.dom.document.createElement('input');
  p.dom.document.body.append(field);
  await p.type('ถามหนึ่ง');
  field.focus();
  await h.release(0);
  assert.equal(p.dom.document.activeElement, field, 'the page field keeps the focus');
  await p.type('ถามสอง');
  await h.release(1);
  assert.equal(p.dom.document.activeElement, p.$('.iris-q'), 'focus waited in the panel, so the box takes it');
});
test('an empty pick reads (ไม่มี); a refusal message is shown trimmed', async (t) => {
  const { pickedLine } = await import('../../web/js/helpbot/model.js');
  assert.equal(pickedLine({ topics: [], sections: [] }), 'เรื่องที่เลือก: (ไม่มี)');
  assert.equal(pickedLine({ topics: ['ก'], sections: [] }), 'เรื่องที่เลือก: ก');
  const p = setup(t, { api: async () => { throw apiError('INVALID_INPUT', '  ' + PATIENT + '\n'); } });
  await p.open();
  await p.type('HN 991234');
  assert.equal(p.$('.iris-warn span').textContent, PATIENT);
});
test('the IRIS styles: the page pad for the floating button is screen-only, and a disabled box looks disabled', () => {
  const css = readFileSync(new URL('../../web/css/app.css', import.meta.url), 'utf8');
  assert.match(css, /@media screen\s*\{\s*body:has\(\.iris-fab\) \.wrap \{ padding-bottom:96px; \}/);
  assert.match(css, /\.iris-q:disabled \{[^}]*opacity:/);
});
test('on a narrow screen a source link closes the panel (the chat stays); on a wide one it stays open', async (t) => {
  const was = globalThis.matchMedia;
  let narrow = true;
  globalThis.matchMedia = (q) => ({ matches: narrow && q === '(max-width: 640px)' });
  t.after(() => { globalThis.matchMedia = was; });
  const p = setup(t, { api: async () => ok('ตอบค่ะ', { sources: [{ kind: 'manual', label: 'คู่มือ ก › ข', href: '#/help/ar-opd?card=1' }] }) });
  await p.open();
  await p.type('ถาม');
  p.$('.iris-src a').click();
  assert.equal(p.$('.iris-panel').hidden, true);
  await p.open();
  assert.equal(p.bots().length, 1, 'the conversation is kept');
  narrow = false;
  p.$('.iris-src a').click();
  assert.equal(p.$('.iris-panel').hidden, false);
});
