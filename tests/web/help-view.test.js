import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.location = { hash: '#/', hostname: 'example.org' };
const store = new Map();
globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

const { loadGas, plain } = await import('../helpers/gas.js');
const { ROLE_CAPS, whoCanOpen } = await import('../../web/js/help/access.js');
const { loadTopic } = await import('../../web/js/help/content.js');
const { HELP_TOPICS, ROLE_START, helpTopic } = await import('../../web/js/help/menu.js');
const { ROLES, roleLabel } = await import('../../web/js/auth-ui.js');
const { renderTopic, renderHub, mount } = await import('../../web/js/views/help.js');

const META = helpTopic('dmis');
const T = { intro: 'นำ <b> & "x"', pages: [
  { title: 'นำเข้าไฟล์ REP', href: '#/dmis/import', what: 'ยอด < 0', steps: ['ขั้น 1', 'ขั้น 2'], notes: ['ระวัง'] },
  { title: 'งานประจำ', href: null, what: 'ทั่วไป', steps: ['ทำ'] }] };

test('ROLE_CAPS copy matches the backend', () => {
  const { ev } = loadGas();
  for (const r of ['PUBLIC', ...ROLES]) assert.deepEqual(ROLE_CAPS[r], plain(ev('capsOf_')(r)), r);
});
test('whoCanOpen', () => {
  assert.equal(whoCanOpen('view.summary'), 'ทุกคน ไม่ต้องเข้าสู่ระบบ');
  assert.equal(whoCanOpen('dmis.import'), 'เจ้าหน้าที่ประกัน, ผู้ดูแลระบบ');
  assert.equal(whoCanOpen('admin'), 'ผู้ดูแลระบบ');
  assert.equal(whoCanOpen(null), '');
  assert.equal(whoCanOpen('no.such'), '');
});
test('renderTopic escapes text, shows who can open and the open button only for real pages', () => {
  const s = renderTopic(META, T, ROLE_CAPS.CLAIM_STAFF, true).toString();
  assert.ok(!s.includes('<b>') && s.includes('&lt;b&gt;') && s.includes('ยอด &lt; 0'));
  assert.match(s, /เปิดได้: เจ้าหน้าที่ประกัน, ผู้ดูแลระบบ/);
  assert.equal((s.match(/>เปิดหน้านี้</g) || []).length, 1);
  assert.match(s, /href="#\/dmis\/import"/);
  assert.match(s, /ข้อควรระวัง/);
  assert.match(s, /<ol>.*ขั้น 1.*ขั้น 2.*<\/ol>/s);
  assert.match(s, /href="#\/help"/);
  assert.match(s, /href="#\/help\/bill"/);   // previous topic
  assert.match(s, /href="#\/help\/pp"/);     // next topic
});
test('the open button shows a lock when the reader cannot open the page: disabled when signed in, a sign-in link when not', () => {
  const signedIn = renderTopic(META, T, ROLE_CAPS.VIEWER, true).toString();
  assert.match(signedIn, /<button class="btn" type="button" disabled title="บัญชีนี้ไม่มีสิทธิ์"><i data-lucide="lock"><\/i> เปิดหน้านี้<\/button>/);
  assert.doesNotMatch(signedIn, /href="#\/dmis\/import"/);
  const out = renderTopic(META, T, ['view.summary'], false).toString();
  assert.ok(out.includes('<a class="btn" href="#/login?returnTo=' + encodeURIComponent('#/dmis/import') + '"><i data-lucide="lock"></i> เปิดหน้านี้</a>'), out);
  assert.match(renderTopic(META, T, ROLE_CAPS.CLAIM_STAFF, true).toString(), /<a class="btn" href="#\/dmis\/import">เปิดหน้านี้<\/a>/);
});
test('mount draws the lock from the reader\'s caps and sign-in state', async () => {
  const root = { innerHTML: '' };
  await mount(root, { params: { topic: 'dmis' } }, { load: async () => T, caps: () => ROLE_CAPS.VIEWER, signedIn: () => true });
  assert.match(root.innerHTML, /disabled title="บัญชีนี้ไม่มีสิทธิ์"><i data-lucide="lock"><\/i> เปิดหน้านี้/);
  const r2 = { innerHTML: '' };
  await mount(r2, { params: { topic: 'dmis' } }, { load: async () => T, caps: () => ['view.summary'], signedIn: () => false });
  assert.match(r2.innerHTML, /href="#\/login\?returnTo=%23%2Fdmis%2Fimport"><i data-lucide="lock"><\/i> เปิดหน้านี้/);
});
test('renderHub lists every topic, the role table, and marks the admin topic for non-admins', () => {
  const s = renderHub(['view.summary']).toString();
  for (const t of HELP_TOPICS) assert.ok(s.includes('href="#/help/' + t.key + '"'), t.key);
  for (const r of Object.keys(ROLE_START)) assert.ok(s.includes(roleLabel(r)), r);
  assert.equal((s.match(/เฉพาะผู้ดูแลระบบ/g) || []).length, 1);
  assert.equal((renderHub(ROLE_CAPS.ADMIN).toString().match(/เฉพาะผู้ดูแลระบบ/g) || []).length, 0);
});
test('mount: hub, missing topic, prototype keys never load', async () => {
  const load = async () => { throw new Error('must not load'); };
  for (const topic of ['xyz', 'constructor', '__proto__', '../x']) {
    const root = { innerHTML: '' };
    await mount(root, { params: { topic } }, { load, caps: () => ['view.summary'], signedIn: () => true });
    assert.match(root.innerHTML, /ไม่พบหัวข้อนี้/, topic);
  }
  const root = { innerHTML: '' };
  await mount(root, { params: {} }, { load });
  assert.match(root.innerHTML, /สารบัญคู่มือ/);
});
test('mount: admin topic sends signed-out users to login and shows a lock to other roles', async () => {
  let went = '';
  const root = { innerHTML: '' };
  await mount(root, { params: { topic: 'admin' } }, { caps: () => ['view.summary'], signedIn: () => false, go: (h) => { went = h; }, load: async () => T });
  assert.equal(went, '#/login?returnTo=' + encodeURIComponent('#/help/admin'));
  const r2 = { innerHTML: '' };
  await mount(r2, { params: { topic: 'admin' } }, { caps: () => ROLE_CAPS.VIEWER, signedIn: () => true, load: async () => T });
  assert.match(r2.innerHTML, /หัวข้อนี้สำหรับ ผู้ดูแลระบบ/);
});
test('mount: a slower earlier load never overwrites a later topic; a failed load shows an error', async () => {
  let release;
  const slow = new Promise((r) => { release = r; });
  const root = { innerHTML: '' };
  const first = mount(root, { params: { topic: 'dmis' } }, { load: () => slow.then(() => ({ intro: 'เก่า', pages: [] })), caps: () => ['view.summary'] });
  await mount(root, { params: { topic: 'bill' } }, { load: async () => ({ intro: 'ใหม่', pages: [] }), caps: () => ['view.summary'] });
  release(); await first;
  assert.match(root.innerHTML, /ใหม่/);
  assert.doesNotMatch(root.innerHTML, /เก่า/);
  const r3 = { innerHTML: '' };
  await mount(r3, { params: { topic: 'bill' } }, { load: async () => { throw new Error('x'); }, caps: () => ['view.summary'] });
  assert.match(r3.innerHTML, /โหลดคู่มือไม่สำเร็จ/);
});
test('loadTopic returns null for unknown keys', async () => {
  assert.equal(await loadTopic('constructor'), null);
  assert.equal(await loadTopic('../views/home'), null);
});
test('app.js routes #/help and #/help/:topic to the help view', () => {
  const src = readFileSync(new URL('../../web/js/app.js', import.meta.url), 'utf8');
  assert.match(src, /pattern: 'help', view: \(\) => import\('\.\/views\/help\.js'\)/);
  assert.match(src, /pattern: 'help\/:topic', view: \(\) => import\('\.\/views\/help\.js'\)/);
});
test('renderTopic gives each card id help-card-<i> on its outer .card', () => {
  const s = renderTopic(META, T, ROLE_CAPS.CLAIM_STAFF, true).toString();
  assert.match(s, /<div class="card help-page" id="help-card-0">/);
  assert.match(s, /<div class="card help-page" id="help-card-1">/);
  assert.doesNotMatch(s, /help-card-2/);
});
const cardRoot = (n = 2) => {
  const cards = Array.from({ length: n }, () => {
    const set = new Set();
    return { classList: { add: (c) => set.add(c) }, set, scrolled: null, scrollIntoView(o) { this.scrolled = o; } };
  });
  return { innerHTML: '', cards, querySelector(sel) { const m = /^#help-card-(\d+)$/.exec(sel); return m ? (cards[+m[1]] ?? null) : null; } };
};
test('mount: ?card=1 highlights and scrolls to the second card, after the content renders', async () => {
  const root = cardRoot();
  await mount(root, { params: { topic: 'dmis' }, query: { card: '1' } }, { load: async () => T, caps: () => ['view.summary'] });
  assert.ok(root.cards[1].set.has('help-card-hit'));
  assert.deepEqual(root.cards[1].scrolled, { block: 'start' });
  assert.equal(root.cards[0].set.size, 0);
});
test('mount: a bad ?card does nothing and never throws', async () => {
  for (const card of ['99', 'x', '-1', '', '1.5', undefined]) {
    const root = cardRoot();
    await mount(root, { params: { topic: 'dmis' }, query: { card } }, { load: async () => T, caps: () => ['view.summary'] });
    assert.equal(root.cards[0].set.size + root.cards[1].set.size, 0, String(card));
  }
  const root = cardRoot();
  await mount(root, { params: { topic: 'dmis' } }, { load: async () => T, caps: () => ['view.summary'] });
  assert.equal(root.cards[0].set.size, 0);
});
test('mount: a card element without scrollIntoView still gets the class', async () => {
  const root = cardRoot();
  delete root.cards[0].scrollIntoView;
  await mount(root, { params: { topic: 'dmis' }, query: { card: '0' } }, { load: async () => T, caps: () => ['view.summary'] });
  assert.ok(root.cards[0].set.has('help-card-hit'));
});

// PR #53 deferred items
test('mount: ?card takes a plain card number only ("007" and "01" are not card 7 or 1)', async () => {
  for (const card of ['007', '01', '00']) {
    const root = cardRoot(8);
    await mount(root, { params: { topic: 'dmis' }, query: { card } }, { load: async () => ({ ...T, pages: Array.from({ length: 8 }, () => T.pages[0]) }), caps: () => ['view.summary'] });
    assert.equal(root.cards.reduce((n, c) => n + c.set.size, 0), 0, card);
  }
  const root = cardRoot(8);
  await mount(root, { params: { topic: 'dmis' }, query: { card: '0' } }, { load: async () => T, caps: () => ['view.summary'] });
  assert.ok(root.cards[0].set.has('help-card-hit'));
});
test('mount: ?card is ignored when the topic fails to load, is locked, or a newer mount has started', async () => {
  const failed = cardRoot();
  await mount(failed, { params: { topic: 'dmis' }, query: { card: '1' } }, { load: async () => { throw new Error('x'); }, caps: () => ['view.summary'] });
  assert.equal(failed.cards[1].set.size, 0);
  assert.match(failed.innerHTML, /โหลดคู่มือไม่สำเร็จ/);
  const locked = cardRoot();
  await mount(locked, { params: { topic: 'admin' }, query: { card: '0' } }, { load: async () => T, caps: () => ['view.summary'], signedIn: () => true });
  assert.equal(locked.cards[0].set.size, 0);
  let release;
  const slow = cardRoot();
  const first = mount(slow, { params: { topic: 'dmis' }, query: { card: '1' } }, { load: () => new Promise((r) => { release = r; }), caps: () => ['view.summary'] });
  const fresh = cardRoot();
  await mount(fresh, { params: { topic: 'dmis' }, query: { card: '0' } }, { load: async () => T, caps: () => ['view.summary'] });
  release(T); await first;
  assert.equal(slow.cards[1].set.size, 0, 'the stale load paints nothing');
  assert.ok(fresh.cards[0].set.has('help-card-hit'));
});
