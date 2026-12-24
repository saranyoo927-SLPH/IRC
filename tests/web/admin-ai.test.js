import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installDom, flush } from '../helpers/fake-dom.js';
import { navFor, searchIndex, capOf } from '../../web/js/nav.js';

const { mount, aiStatusText, aiSaveParams } = await import('../../web/js/views/admin-ai.js');

const KEY = 'test-key-0123456789abcdefWXYZ';
const MODELS = ['gemini-2.5-flash', 'gemini-2.5-pro'];
const NOKEY = { hasKey: false, keyTail: '', setAt: '', setBy: '', model: MODELS[0], defaultModel: MODELS[0], models: MODELS };
const WITHKEY = { ...NOKEY, hasKey: true, keyTail: 'WXYZ', setAt: '2026-12-23T03:04:00.000Z', setBy: 'admin1' };

function setup(t, { caps = ['view.summary', 'admin'], handlers = {} } = {}) {
  const state = { cur: NOKEY };
  const dom = installDom({
    caps,
    api: async (action, params) => {
      if (handlers[action]) return handlers[action](params, state);
      if (action === 'admin.ai.get') return state.cur;
      if (action === 'admin.ai.save') return (state.cur = { ...WITHKEY, model: params.model || MODELS[0] });
      if (action === 'admin.ai.clear') return (state.cur = NOKEY);
      throw new Error(`unexpected ${action}`);
    },
  });
  // openModal listens for Escape in the capture phase, which the fake DOM refuses; the test does not press keys.
  const add = dom.document.addEventListener.bind(dom.document);
  dom.document.addEventListener = (type, fn) => add(type, fn);
  t.after(() => dom.uninstall());
  return dom;
}
const calls = (dom, a) => dom.calls.filter((c) => c[0] === a);

test('aiStatusText', () => {
  assert.equal(aiStatusText(NOKEY), 'ยังไม่ได้ตั้งค่า');
  assert.equal(aiStatusText(WITHKEY), 'ตั้งค่าแล้ว · ลงท้าย …WXYZ · ตั้งเมื่อ 23/12/2569 10:04 น. โดย admin1');
  // a key set in Script Properties has no time or name: no "ตั้งเมื่อ — น. โดย —"
  assert.equal(aiStatusText({ ...WITHKEY, setAt: '', setBy: '' }), 'ตั้งค่าแล้ว · ลงท้าย …WXYZ');
  assert.equal(aiStatusText({ ...WITHKEY, setBy: '' }), 'ตั้งค่าแล้ว · ลงท้าย …WXYZ · ตั้งเมื่อ 23/12/2569 10:04 น.');
  assert.equal(aiStatusText({ ...WITHKEY, setAt: '' }), 'ตั้งค่าแล้ว · ลงท้าย …WXYZ · ตั้งโดย admin1');
  assert.ok(!aiStatusText({ ...WITHKEY, setAt: '', setBy: '' }).includes('—'));
});

test('aiSaveParams', () => {
  assert.deepEqual(aiSaveParams({ key: ` ${KEY} `, modelChoice: 'gemini-2.5-pro', modelOther: 'x' }), { key: KEY, model: 'gemini-2.5-pro' });
  assert.deepEqual(aiSaveParams({ key: KEY, modelChoice: 'other', modelOther: ' gemini-x ' }), { key: KEY, model: 'gemini-x' });
  assert.deepEqual(aiSaveParams({ key: '   ', modelChoice: 'gemini-2.5-flash', modelOther: '' }), { model: 'gemini-2.5-flash' });
  assert.deepEqual(aiSaveParams({ key: '', modelChoice: 'other', modelOther: '  ' }), { model: '' });
});

test('mount shows status and the form controls', async (t) => {
  const dom = setup(t);
  await mount(dom.root);
  await flush();
  assert.equal(dom.root.querySelector('#ai-status').getAttribute('role'), 'status');
  assert.equal(dom.root.querySelector('#ai-status').textContent, 'ยังไม่ได้ตั้งค่า');
  const key = dom.root.querySelector('#ai-key');
  assert.equal(key.getAttribute('type'), 'password');
  assert.equal(key.getAttribute('autocomplete'), 'off');
  assert.equal(key.value, '');
  assert.deepEqual(dom.root.querySelectorAll('#ai-model option').map((o) => o.value), [...MODELS, 'other']);
  for (const id of ['#ai-save', '#ai-test', '#ai-clear']) assert.ok(dom.root.querySelector(id), id);
});

test('save sends the typed key, empties the field and renders the returned state; key never leaves', async (t) => {
  const dom = setup(t);
  await mount(dom.root);
  await flush();
  dom.root.querySelector('#ai-key').value = KEY;
  dom.root.querySelector('#ai-save').click();
  await flush();
  assert.deepEqual(calls(dom, 'admin.ai.save')[0][1], { key: KEY, model: MODELS[0] });
  assert.equal(dom.root.querySelector('#ai-key').value, '');
  assert.match(dom.root.querySelector('#ai-status').textContent, /^ตั้งค่าแล้ว · ลงท้าย …WXYZ/);
  assert.ok(!dom.document.body.innerHTML.includes(KEY));
  assert.ok(!String(globalThis.sessionStorage.getItem('irc.session')).includes(KEY));
  const src = readFileSync(new URL('../../web/js/views/admin-ai.js', import.meta.url), 'utf8');
  assert.ok(!/localStorage/.test(src));
});

test('the page shows the tail the hub returns for the key typed, and no more of the key', async (t) => {
  const typed = 'abcdefghij0123456789KLMNOPQR';
  const dom = setup(t, { handlers: { 'admin.ai.save': (p, st) => (st.cur = { ...WITHKEY, keyTail: p.key.slice(-4) }) } });
  await mount(dom.root);
  await flush();
  dom.root.querySelector('#ai-key').value = typed;
  dom.root.querySelector('#ai-save').click();
  await flush();
  const status = dom.root.querySelector('#ai-status').textContent;
  assert.match(status, /^ตั้งค่าแล้ว · ลงท้าย …OPQR( |$)/);
  const page = dom.document.body.innerHTML;
  for (let n = 5; n <= typed.length; n++) assert.ok(!page.includes(typed.slice(-n)), String(n));
});

test('save with an empty key keeps the old key (no key param)', async (t) => {
  const dom = setup(t);
  await mount(dom.root);
  await flush();
  dom.root.querySelector('#ai-save').click();
  await flush();
  assert.deepEqual(calls(dom, 'admin.ai.save')[0][1], { model: MODELS[0] });
});

test('clear asks first: closing does not call, confirming does', async (t) => {
  const dom = setup(t, { handlers: { 'admin.ai.get': () => WITHKEY } });
  await mount(dom.root);
  await flush();
  dom.root.querySelector('#ai-clear').click();
  const modal = dom.document.querySelector('.modal');
  assert.ok(modal);
  // the help chatbot falls back to GEMINI_API_KEY (HelpBotKb.js), so the confirm text warns it stops too
  assert.ok(modal.textContent.includes('"ถาม IRIS"') && modal.textContent.includes('คีย์แยก'));
  modal.querySelector('[data-cancel]').click();
  await flush();
  assert.equal(dom.document.querySelector('.modal'), null);
  assert.equal(calls(dom, 'admin.ai.clear').length, 0);
  dom.root.querySelector('#ai-clear').click();
  dom.document.querySelector('.modal [data-confirm]').click();
  await flush();
  assert.equal(calls(dom, 'admin.ai.clear').length, 1);
  assert.equal(dom.document.querySelector('.modal'), null);
  assert.equal(dom.root.querySelector('#ai-status').textContent, 'ยังไม่ได้ตั้งค่า');
});

test('test button shows the message in #ai-status; a rejected call shows its message', async (t) => {
  let n = 0;
  const dom = setup(t, { handlers: { 'admin.ai.test': () => {
    if (n++) throw new Error('ขอใช้ AI ถี่เกินไป กรุณารอสักครู่');
    return { ok: true, message: 'AI ใช้งานได้ (gemini-2.5-flash)' };
  } } });
  await mount(dom.root);
  await flush();
  dom.root.querySelector('#ai-test').click();
  await flush();
  assert.equal(dom.root.querySelector('#ai-status').textContent, 'AI ใช้งานได้ (gemini-2.5-flash)');
  dom.root.querySelector('#ai-test').click();
  await flush();
  assert.equal(dom.root.querySelector('#ai-status').textContent, 'ขอใช้ AI ถี่เกินไป กรุณารอสักครู่');
});

test('a viewer gets the no-permission card and no API call', async (t) => {
  const dom = setup(t, { caps: ['view.summary'] });
  await mount(dom.root);
  await flush();
  assert.match(dom.root.textContent, /บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้/);
  assert.equal(dom.calls.length, 0);
});

test('nav: admin menu, search and capability', () => {
  const EXEC = ['view.summary', 'view.reports', 'view.individual'];
  const ADMIN = [...EXEC, 'admin'];
  const hrefs = navFor(ADMIN).find((g) => g.group === 'ผู้ดูแลระบบ').items.map((i) => i.href);
  assert.equal(hrefs.indexOf('#/admin/ai'), hrefs.indexOf('#/admin/audit') + 1);
  assert.ok(!navFor(EXEC).flatMap((g) => g.items).some((i) => i.href === '#/admin/ai'));
  const hit = searchIndex(ADMIN).find((i) => i.href === '#/admin/ai');
  assert.ok(hit.keywords.includes('gemini'));
  assert.equal(capOf('#/admin/ai'), 'admin');
});
