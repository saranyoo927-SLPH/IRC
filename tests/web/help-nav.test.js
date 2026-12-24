import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { NAV_GROUPS, navFor, searchIndex, pageTitleFor, capOf } = await import('../../web/js/nav.js');
const { HELP_TOPICS, helpTopic, ROLE_START } = await import('../../web/js/help/menu.js');
const { searchItems } = await import('../../web/js/ui/cmdk.js');

const PUBLIC = ['view.summary'];
const ADMIN = ['view.summary','account','view.reports','view.individual','unmask','view.hn','dmis.cases.edit','dmis.import','inst.price.edit','dmis.dnap.individual','ar.import','ar.edit','admin'];
const items = (g) => g.flatMap((x) => x.items);

test('help group sits just above the admin group and holds the hub then 14 topics under one parent', () => {
  for (const caps of [PUBLIC, ADMIN]) {
    const g = navFor(caps);
    // Admin is the bottom group; accounts without it see the manual last.
    const help = caps === ADMIN ? g.at(-2) : g.at(-1);
    assert.equal(help.group, 'คู่มือการใช้งาน');
    assert.deepEqual(help.items.map((i) => i.href), ['#/help', ...HELP_TOPICS.map((t) => '#/help/' + t.key)]);
    assert.ok(help.items.every((i) => i.parent === 'คู่มือการใช้งาน' && i.parentIcon === 'book-open'));
  }
  assert.deepEqual(NAV_GROUPS.slice(-2), ['คู่มือการใช้งาน', 'ผู้ดูแลระบบ']);
  assert.deepEqual(HELP_TOPICS.map((t) => t.key), ['start','exec','bill','dmis','pp','fin','ar-ipd','ar-opd','ar-settings','chart','ct','inst','strat','admin']);
});
test('help items: full label for crumb and search, short title in the menu', () => {
  const dmis = items(navFor(PUBLIC)).find((i) => i.href === '#/help/dmis');
  assert.equal(dmis.label, 'คู่มือ Seamless For DMIS');
  assert.equal(dmis.short, 'Seamless For DMIS');
  assert.deepEqual(pageTitleFor('#/help/dmis', navFor(PUBLIC)), { group: 'คู่มือการใช้งาน', title: 'คู่มือ Seamless For DMIS' });
  assert.deepEqual(pageTitleFor('#/help', navFor(PUBLIC)), { group: 'คู่มือการใช้งาน', title: 'สารบัญคู่มือ' });
});
test('admin topic is locked for everyone but admins; other topics open to the public', () => {
  const pub = items(navFor(PUBLIC)).filter((i) => i.href.startsWith('#/help'));
  assert.deepEqual(pub.filter((i) => i.locked).map((i) => i.href), ['#/help/admin']);
  assert.ok(items(navFor(ADMIN)).filter((i) => i.href.startsWith('#/help')).every((i) => !i.locked));
});
test('search finds every topic by the word คู่มือ; ลูกหนี้ still lists #/ar first and only AR pages or AR manuals', () => {
  const hits = searchItems(searchIndex(PUBLIC), 'คู่มือ').map((i) => i.href);
  for (const t of HELP_TOPICS) assert.ok(hits.includes(t.href), t.key);
  assert.ok(hits.includes('#/help'));
  const ar = searchItems(searchIndex(PUBLIC), 'ลูกหนี้');
  assert.equal(ar[0].href, '#/ar');
  assert.ok(ar.every((i) => i.href.startsWith('#/ar') || i.href.startsWith('#/help/ar-') || i.href === '#/import'));
  assert.equal(searchIndex(PUBLIC).find((i) => i.href === '#/help/admin').locked, true);
});
test('capOf maps menu pages to their capability', () => {
  assert.equal(capOf('#/bill'), 'view.summary');
  assert.equal(capOf('#/bill/report'), 'view.reports');
  assert.equal(capOf('#/tlm/patients'), 'view.individual');
  assert.equal(capOf('#/dmis/OVERVIEW/summary'), 'view.reports');
  assert.equal(capOf('#/dmis/import'), 'dmis.import');
  assert.equal(capOf('#/ar/OPD_UC/settings'), 'admin');
  assert.equal(capOf('#/import'), 'ar.import');
  assert.equal(capOf('#/admin/users'), 'admin');
  assert.equal(capOf('#/account'), 'account');
  assert.equal(capOf('#/'), 'view.summary');
  assert.equal(capOf('#/login'), 'view.summary');
  assert.equal(capOf('#/help/admin'), 'admin');
  assert.equal(capOf('#/ar/IPD/cases?q=1'), 'view.individual');
  assert.equal(capOf('#/nope'), null);
  assert.equal(capOf(undefined), null);
});
test('helpTopic rejects unknown and prototype keys', () => {
  assert.equal(helpTopic('dmis').title, 'Seamless For DMIS');
  for (const k of ['xyz', 'constructor', '__proto__', 'toString', '../x', '', undefined]) assert.equal(helpTopic(k), null, String(k));
});
test('ROLE_START names real topics for every role', () => {
  assert.deepEqual(Object.keys(ROLE_START), ['VIEWER','EXECUTIVE','AUDITOR','CLAIM_STAFF','ADMIN']);
  for (const keys of Object.values(ROLE_START)) for (const k of keys) assert.ok(helpTopic(k), k);
});
test('topic descriptions are one short line and avoid the admin-only badge phrase', () => {
  for (const t of HELP_TOPICS) {
    assert.ok(t.desc && t.desc.length <= 60 && !t.desc.includes('\n'), t.key);
    assert.ok(!t.desc.includes('เฉพาะผู้ดูแลระบบ'), t.key);
  }
});
test('search finds a topic by a page name inside it', () => {
  const hits = searchItems(searchIndex(PUBLIC), 'นำเข้าไฟล์ REP').map((i) => i.href);
  assert.ok(hits.includes('#/help/dmis'));
});
test('menu markup: the manual submenu is open on a help page and the topic link is current', async () => {
  globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const { menuHtmlFor } = await import('../../web/js/shell.js');
  const groups = navFor(PUBLIC);
  const head = /<div class="sub open"><button type="button" class="tab sub-head [^"]*" data-sub="คู่มือการใช้งาน" aria-expanded="true"/;
  const s = menuHtmlFor(groups, '#/help/dmis', '').toString();
  assert.match(s, head);
  assert.match(s, /<a class="tab active "[^>]*href="#\/help\/dmis"[^>]*aria-current="page"/);
  assert.equal((s.match(/aria-current="page"/g) || []).length, 1);
  assert.match(menuHtmlFor(groups, '#/help/xyz', '').toString(), head);
});
