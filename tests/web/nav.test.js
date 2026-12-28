import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { parseHash, matchRoute } = await import('../../web/js/router.js');
const { MODULES, NAV_GROUPS, capOf, navFor, searchIndex, pageTitleFor, menuHashFor, readCollapsed, writeCollapsed } = await import('../../web/js/nav.js');
const { searchItems } = await import('../../web/js/ui/cmdk.js');
const { makeTlmUpstream } = await import('../../scripts/dev-data.mjs');

// Menu group headings (.grp) in menu markup, by name; the heading's tag and other attributes do not matter.
const GRP = /<[a-z]+\b[^>]*\bclass="grp"[^>]*>([^<]*)</g;
const groupsIn = (s) => [...s.matchAll(GRP)].map((m) => m[1]);
// The markup of one group: from its heading to the next heading.
const groupBlock = (s, name) => {
  const ms = [...s.matchAll(GRP)];
  const i = ms.findIndex((m) => m[1] === name);
  return i < 0 ? '' : s.slice(ms[i].index, ms[i + 1]?.index ?? s.length);
};

const PUBLIC = ['view.summary'];
const EXEC = ['view.summary', 'account', 'view.reports', 'view.individual'];
const ADMIN = [...EXEC, 'unmask', 'view.hn', 'admin'];
const allItems = (groups) => groups.flatMap((g) => g.items);
const ZZZ = { code: 'ZZZ', title: 'ทดสอบ', desc: 'x', icon: 'layout-dashboard', group: 'ภาพรวม', live: false, routes: {} };
const WITH_ZZZ = [...MODULES, ZZZ];
const find = (groups, href) => allItems(groups).find((i) => i.href === href);

test('parseHash', () => assert.deepEqual(parseHash('#/tlm/patients?month=2026-11'), { path: ['tlm', 'patients'], query: { month: '2026-11' } }));
test('parseHash empty forms', () => {
  for (const h of ['', '#', '#/']) assert.deepEqual(parseHash(h), { path: [], query: {} });
});
test('parseHash decodes and survives malformed escapes', () => {
  assert.deepEqual(parseHash('#/login?returnTo=%23%2Ftlm'), { path: ['login'], query: { returnTo: '#/tlm' } });
  assert.deepEqual(parseHash('#/a%/b?q=%E0%A4%A'), { path: ['a%', 'b'], query: { q: '%E0%A4%A' } });
});
test('matchRoute params and no match', () => {
  const routes = [{ pattern: '', view: 'home' }, { pattern: 'dmis/:fund/dashboard', view: 'd' }, { pattern: 'tlm', view: 't' }];
  assert.equal(matchRoute(routes, []).route.view, 'home');
  const m = matchRoute(routes, ['dmis', 'DMTB', 'dashboard']);
  assert.equal(m.route.view, 'd');
  assert.deepEqual(m.params, { fund: 'DMTB' });
  assert.equal(matchRoute(routes, ['nope']), null);
  assert.equal(matchRoute(routes, ['tlm', 'x']), null);
});

test('modules', () => assert.deepEqual(MODULES.map(m => m.code), ['EXEC','BILL','DMIS','PP','FIN','FKPI','STRAT','AR','AROPD','CHART','CT','TLM','INST']));
test('only EXEC, BILL, DMIS, PP, FIN, FKPI, STRAT, AR, CHART, TLM and INST are live', () => {
  assert.deepEqual(MODULES.filter((m) => m.live).map((m) => m.code), ['EXEC', 'BILL', 'DMIS', 'PP', 'FIN', 'FKPI', 'STRAT', 'AR', 'AROPD', 'CHART', 'CT', 'TLM', 'INST']);
  assert.deepEqual(MODULES.find((m) => m.code === 'EXEC').routes, { dashboard: '#/exec' });
  assert.deepEqual(MODULES.find((m) => m.code === 'TLM').routes, { dashboard: '#/tlm', individual: '#/tlm/patients' });
});
test('reserved words stay unique', () => {
  const hit = (re, fields) => MODULES.filter((m) => fields.some((f) => re.test(m[f]))).map((m) => m.code);
  assert.deepEqual(hit(/ลูกหนี้/, ['title', 'desc']), ['AR', 'AROPD']);
  assert.deepEqual(hit(/tlm/i, ['code', 'title', 'desc']), ['TLM']);
});

test('navFor public hides admin group, locks individual pages', () => {
  const g = navFor(PUBLIC);
  assert.ok(!g.some((x) => x.group === 'ผู้ดูแลระบบ'));
  assert.equal(find(g, '#/tlm/patients').locked, true);
  assert.equal(find(g, '#/tlm').locked, false);
  assert.equal(find(g, '#/').label, 'หน้าแรก');
});
test('navFor admin shows admin items', () => {
  const g = navFor(ADMIN);
  assert.equal(find(g, '#/admin/users').locked, false);
  assert.equal(find(g, '#/admin/audit').locked, false);
  assert.equal(g.at(-2).group, 'คู่มือการใช้งาน');
  assert.equal(g.at(-1).group, 'ผู้ดูแลระบบ');
});
test('navFor executive: patients open, no admin', () => {
  const g = navFor(EXEC);
  assert.equal(find(g, '#/tlm/patients').locked, false);
  assert.ok(!find(g, '#/admin/users'));
});
test('navFor group order follows NAV_GROUPS and omits empties', () => {
  const names = navFor(PUBLIC).map((g) => g.group);
  assert.deepEqual(names, NAV_GROUPS.filter((n) => n !== 'ผู้ดูแลระบบ'));
});
test('non-live items are soon without legacy URL, external with one', () => {
  const soon = allItems(navFor(PUBLIC, { ZZZ: '' }, WITH_ZZZ)).find((i) => i.label === 'ทดสอบ');
  assert.deepEqual(soon, { label: 'ทดสอบ', href: '', soon: true, locked: false, icon: 'layout-dashboard' });
  const ext = allItems(navFor(PUBLIC, { ZZZ: 'https://x.example/fin' }, WITH_ZZZ)).find((i) => i.label === 'ทดสอบ');
  assert.deepEqual(ext, { label: 'ทดสอบ', href: 'https://x.example/fin', external: true, locked: false, icon: 'layout-dashboard' });
});

test('cmdk search Thai/English', () => {
  const idx = searchIndex(PUBLIC);
  assert.ok(searchItems(idx, 'tlm').some((i) => i.href === '#/tlm'));
  assert.ok(searchItems(idx, 'TLM').some((i) => i.href === '#/tlm'));
  const ar = searchItems(idx, 'ลูกหนี้');
  assert.equal(ar[0].href, '#/ar');
  assert.ok(ar.every((i) => i.href.startsWith('#/ar') || i.href.startsWith('#/help/ar-') || i.href === '#/import'), 'only AR entries, the import hub and AR manuals match the reserved word');
});
test('cmdk search finds a module by its submenu name', () => {
  const idx = searchIndex(PUBLIC);
  assert.ok(searchItems(idx, 'claim center').some((i) => i.href === '#/bill'));
  assert.ok(searchItems(idx, 'ชดเชยค่าบริการ').some((i) => i.href === '#/bill'));
});
test('cmdk search finds AR pages by the names of all three AR submenus', () => {
  const idx = searchIndex(PUBLIC);
  for (const [q, href] of [['ลูกหนี้ IPD', '#/ar'], ['ลูกหนี้ IPD', '#/ar/IPD/settings'], ['ลูกหนี้ OPD', '#/ar/OPD'], ['ลูกหนี้ OPD', '#/ar/OPD_UC/settings'],
    ['การตั้งค่าลูกหนี้', '#/ar/IPD/settings'], ['การตั้งค่าลูกหนี้', '#/ar/OPD_UC/settings'], ['ลูกหนี้ค่ารักษาพยาบาล', '#/ar'], ['ลูกหนี้ค่ารักษาพยาบาล', '#/ar/OPD']]) {
    const hits = searchItems(idx, q);
    assert.ok(hits.some((i) => i.href === href), q + ' ' + href);
    assert.ok(hits.every((i) => i.href.startsWith('#/ar') || i.href.startsWith('#/help/ar-') || i.href === '#/import'), q);
  }
});
test('searchItems empty query returns all', () => {
  const idx = searchIndex(PUBLIC);
  assert.equal(searchItems(idx, '').length, idx.length);
});
test('searchIndex admin entries and locked flags', () => {
  assert.ok(!searchIndex(PUBLIC).some((i) => i.href === '#/admin/users'));
  assert.ok(searchIndex(ADMIN).some((i) => i.href === '#/admin/users'));
  assert.equal(searchIndex(PUBLIC).find((i) => i.href === '#/tlm/patients').locked, true);
  assert.equal(searchIndex(PUBLIC).filter((i) => i.keywords.includes('TLM')).length >= 1, true);
});

test('makeTlmUpstream is deterministic and synthetic', () => {
  const a = makeTlmUpstream({ seed: 3, n: 50 });
  assert.deepEqual(a, makeTlmUpstream({ seed: 3, n: 50 }));
  assert.notDeepEqual(a, makeTlmUpstream({ seed: 4, n: 50 }));
  assert.equal(a.data.length, 50);
  assert.ok(a.data.every((r) => String(r.cid).startsWith('99') && String(r.cid).length === 13));
  assert.ok(Array.isArray(a.statement));
});

test('MODULES exact code/title/group/icon/live', () => {
  const want = [
    ['EXEC', 'ภาพรวมผู้บริหาร', 'ภาพรวม', 'layout-dashboard', true],
    ['BILL', 'รายงานการเรียกเก็บชดเชยค่าบริการทางการแพทย์', 'รายได้-การเงิน', 'receipt', true],
    ['DMIS', 'Seamless For DMIS', 'รายได้-การเงิน', 'file-check', true],
    ['PP', 'PP Claim', 'รายได้-การเงิน', 'heart-pulse', true],
    ['FIN', 'การเงินการคลัง', 'รายได้-การเงิน', 'wallet', true],
    ['FKPI', 'ตัวชี้วัดการเงิน', 'รายได้-การเงิน', 'gauge', true],
    ['STRAT', 'แผนยุทธศาสตร์', 'ยุทธศาสตร์', 'target', true],
    ['AR', 'ลูกหนี้ผู้ป่วยใน (IPD)', 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', 'landmark', true],
    ['AROPD', 'ลูกหนี้ผู้ป่วยนอก (OPD)', 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', 'stethoscope', true],
    ['CHART', 'ติดตามชาร์ต IP', 'ระบบติดตาม Chart IP', 'clipboard-list', true],
    ['CT', 'ติดตาม CT Scan', 'ระบบติดตาม CT Scan', 'activity', true],
    ['TLM', 'รักษาธาลัสซีเมีย', 'รายได้-การเงิน', 'stethoscope', true],
    ['INST', 'อุปกรณ์/อวัยวะเทียม', 'ระบบงานอุปกรณ์และอวัยวะเทียม', 'wrench', true],
  ];
  assert.deepEqual(MODULES.map((m) => [m.code, m.title, m.group, m.icon, m.live]), want);
  assert.ok(MODULES.every((m) => m.desc && (m.live || Object.keys(m.routes).length === 0) && (['DMIS', 'PP', 'AR', 'AROPD', 'CHART', 'CT', 'TLM', 'INST', 'BILL', 'FIN', 'FKPI', 'STRAT'].includes(m.code) || !m.extra)));
});

test('navFor and searchIndex cover dashboard, summary and individual routes', () => {
  const mods = [{ code: 'ZZ', title: 'ทดสอบ', desc: 'd', icon: 'x', group: 'ภาพรวม', live: true,
    routes: { dashboard: '#/zz', summary: '#/zz/sum', individual: '#/zz/ind' } }];
  const nav = allItems(navFor(['view.summary'], {}, mods)).filter((i) => i.href.startsWith('#/zz'));
  assert.deepEqual(nav.map((i) => [i.label, i.href, i.locked]), [
    ['ทดสอบ', '#/zz', false], ['ทดสอบ · สรุป', '#/zz/sum', true], ['ทดสอบ · รายชื่อผู้ป่วย', '#/zz/ind', true]]);
  const idx = searchIndex(['view.summary', 'view.reports'], {}, mods);
  assert.deepEqual(idx.filter((i) => i.href.startsWith('#/zz')).map((i) => [i.href, i.locked]), [['#/zz', false], ['#/zz/sum', false], ['#/zz/ind', true]]);
});

test('navFor: tail extras go to the bottom of their group, below later modules and outside any submenu', () => {
  const mods = [
    { code: 'AA', title: 'เอ', desc: 'd', icon: 'a', group: 'ภาพรวม', live: true, routes: { dashboard: '#/aa' }, sub: { label: 'กลุ่มเอ', icon: 'a' },
      extra: [{ label: 'ตั้งค่าเอ', href: '#/aa/settings', cap: 'admin', icon: 's', tail: true }, { label: 'งานเอ', href: '#/aa/work', cap: 'view.summary', icon: 'w' }] },
    { code: 'BB', title: 'บี', desc: 'd', icon: 'b', group: 'ภาพรวม', live: true, routes: { dashboard: '#/bb' } },
    { code: 'CC', title: 'ซี', desc: 'd', icon: 'c', group: 'ยุทธศาสตร์', live: true, routes: { dashboard: '#/cc' } },
  ];
  const g = navFor(['view.summary'], {}, mods);
  assert.deepEqual(g.find((x) => x.group === 'ภาพรวม').items.map((i) => [i.href, i.parent]), [
    ['#/aa', 'กลุ่มเอ'], ['#/aa/work', 'กลุ่มเอ'], ['#/bb', undefined], ['#/aa/settings', undefined]]);
  assert.deepEqual(g.find((x) => x.group === 'ยุทธศาสตร์').items.map((i) => i.href), ['#/cc']);
  assert.equal(find(g, '#/aa/settings').locked, true);
  assert.ok(searchIndex(['view.summary'], {}, mods).some((i) => i.href === '#/aa/settings'));
});

test('M5 non-http(s) legacy URLs become soon in nav and search, never external', async () => {
  const { isHttpUrl } = await import('../../web/js/nav.js');
  for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,x', '//evil.example/ar', ' https://x.example', 'ftp://x.example']) {
    const nav = allItems(navFor(PUBLIC, { ZZZ: bad }, WITH_ZZZ));
    assert.deepEqual(nav.find((i) => i.label === 'ทดสอบ'), { label: 'ทดสอบ', href: '', soon: true, locked: false, icon: 'layout-dashboard' }, bad);
    assert.ok(!nav.some((i) => i.external), bad);
    const idx = searchIndex(PUBLIC, { ZZZ: bad }, WITH_ZZZ);
    const ar = idx.find((i) => i.label === 'ทดสอบ');
    assert.equal(ar.external, undefined, bad); assert.equal(ar.soon, true, bad); assert.equal(ar.href, '#/?q=ZZZ', bad);
    assert.ok(!idx.some((i) => i.external), bad);
    assert.equal(isHttpUrl(bad), false, bad);
  }
  ['https://x.example/ar', 'http://x.example/ar', 'HTTPS://X.EXAMPLE'].forEach((u) => assert.equal(isHttpUrl(u), true, u));
  [undefined, null, 5, ''].forEach((u) => assert.equal(isHttpUrl(u), false, String(u)));
  const ext = searchIndex(PUBLIC, { ZZZ: 'http://x.example/ar' }, WITH_ZZZ).find((i) => i.label === 'ทดสอบ');
  assert.equal(ext.external, true); assert.equal(ext.href, 'http://x.example/ar');
});

test('navFor items carry icons', () => {
  const flat = navFor(['view.summary', 'admin']).flatMap((g) => g.items);
  assert.equal(flat.find((i) => i.href === '#/').icon, 'home');
  assert.equal(flat.find((i) => i.href === '#/tlm').icon, 'stethoscope');
  assert.equal(flat.find((i) => i.href === '#/admin/users').icon, 'users');
  assert.equal(flat.find((i) => i.href === '#/admin/audit').icon, 'history');
  assert.ok(flat.every((i) => typeof i.icon === 'string' && i.icon));
});
test('pageTitleFor', () => {
  const g = navFor(['view.summary', 'view.individual', 'admin']);
  assert.deepEqual(pageTitleFor('#/tlm/patients?month=2026-11', g), { group: 'รายได้-การเงิน', title: 'รักษาธาลัสซีเมีย · รายชื่อผู้ป่วย' });
  for (const h of ['', '#', '#/']) assert.deepEqual(pageTitleFor(h, g), { group: 'หน้าหลัก', title: 'หน้าแรก' });
  assert.deepEqual(pageTitleFor('#/login?returnTo=%23%2Ftlm', g), { group: '', title: 'เข้าสู่ระบบ' });
  assert.deepEqual(pageTitleFor('#/account', g), { group: '', title: 'บัญชีของฉัน' });
  assert.deepEqual(pageTitleFor('#/nope', g), { group: '', title: '' });
  assert.deepEqual(pageTitleFor(undefined, g), { group: 'หน้าหลัก', title: 'หน้าแรก' });
});
test('pageTitleFor never matches soon items (empty href) or external links', () => {
  const g = navFor(['view.summary'], { AR: 'https://x.example/ar' });
  assert.deepEqual(pageTitleFor('https://x.example/ar', g), { group: '', title: '' });
  assert.deepEqual(pageTitleFor('#/zzz', g), { group: '', title: '' });
});
test('collapsed state survives broken storage', () => {
  const mem = { v: {}, getItem(k) { return this.v[k] ?? null; }, setItem(k, x) { this.v[k] = x; }, removeItem(k) { delete this.v[k]; } };
  assert.equal(readCollapsed(mem), false);
  writeCollapsed(mem, true); assert.equal(mem.v['irc.sideCollapsed'], '1'); assert.equal(readCollapsed(mem), true);
  writeCollapsed(mem, false); assert.equal(readCollapsed(mem), false); assert.equal('irc.sideCollapsed' in mem.v, false);
  const bad = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } };
  assert.equal(readCollapsed(bad), false); assert.doesNotThrow(() => writeCollapsed(bad, true));
  assert.equal(readCollapsed(null), false); assert.doesNotThrow(() => writeCollapsed(null, true));
});

// ---- final-review fixes ----
test('shouldCollapse: only when remembered and icons are available', async () => {
  const { shouldCollapse } = await import('../../web/js/nav.js');
  assert.equal(shouldCollapse(true, true), true);
  assert.equal(shouldCollapse(true, false), false);
  assert.equal(shouldCollapse(false, true), false);
});
test('menu markup: locked, soon, external, active and empty states', async () => {
  globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const { menuHtmlFor } = await import('../../web/js/shell.js');
  const groups = navFor(PUBLIC, { ZZZ: 'https://x.example/ar' }, WITH_ZZZ);
  const s = menuHtmlFor(groups, '#/chart?scope=all', '').toString();
  assert.match(s, /<a class="tab active "[^>]*href="#\/chart"[^>]*aria-current="page"/);
  assert.match(s, /<a class="tab  locked"[^>]*href="#\/chart\/patients"[^>]*data-locked="1"/);
  assert.match(s, /<a class="tab  "[^>]*href="https:\/\/x\.example\/ar"[^>]*target="_blank" rel="noopener"/);
  const soonMenu = menuHtmlFor(navFor(PUBLIC, {}, WITH_ZZZ), '#/chart', '').toString();
  assert.match(soonMenu, /<span class="tab soon" title="ทดสอบ">/);
  assert.doesNotMatch(soonMenu, /<a [^>]*href=""/);
  assert.doesNotMatch(s, /<a [^>]*href=""/);
  assert.equal((s.match(/aria-current="page"/g) || []).length, 1);
  assert.match(s, /<i class="ic" data-lucide="clipboard-list"><\/i><span class="lbl">ติดตามชาร์ต IP<\/span>/);
  const empty = menuHtmlFor(groups, '#/', 'zzz-no-such').toString();
  assert.match(empty, /<div class="nav-empty">ไม่พบเมนู<\/div>/);
  assert.match(empty, /value="zzz-no-such"/);
  const evil = menuHtmlFor([{ group: '<g>', items: [{ label: '"><b>x', href: '#/x', locked: false, icon: '"x' }] }], '#/', '').toString();
  assert.doesNotMatch(evil, /<b>x|<g>/);
});

test('pageTitleFor: DMIS fund pages get a crumb from the path; menu entries still win', () => {
  const g = navFor(PUBLIC);
  const dmis = { group: 'รายได้-การเงิน' };
  assert.deepEqual(pageTitleFor('#/dmis/DMTB/dashboard', g), { ...dmis, title: 'แดชบอร์ด · DMTB' });
  assert.deepEqual(pageTitleFor('#/dmis/OVERVIEW/dashboard', g), { ...dmis, title: 'แดชบอร์ด · ภาพรวม' });
  assert.deepEqual(pageTitleFor('#/dmis/DMTB/summary?rep=DMTB69103100902', g), { ...dmis, title: 'Summary · DMTB' });
  assert.deepEqual(pageTitleFor('#/dmis/DNAP/items?page=2', g), { ...dmis, title: 'รายบุคคล · DNAP' });
  // exact menu entries (locked or not) keep their menu label and group
  assert.deepEqual(pageTitleFor('#/dmis/OVERVIEW/summary', g), { ...dmis, title: 'Seamless For DMIS · สรุป' });
  assert.deepEqual(pageTitleFor('#/dmis/OVERVIEW/items', g), { ...dmis, title: 'Seamless For DMIS · รายชื่อผู้ป่วย' });
  const menu = [['#/dmis', 'Seamless For DMIS'], ['#/dmis/compare', 'เปรียบเทียบปีงบ'], ['#/dmis/cases?page=3', 'ติดตามรายการไม่ชดเชย'],
    ['#/dmis/import', 'นำเข้าไฟล์ REP'], ['#/dmis/settings', 'ตั้งค่า DMIS'], ['#/dmis/guide?code=TB305', 'คู่มือ DMIS']];
  for (const [h, title] of menu) assert.deepEqual(pageTitleFor(h, g), { ...dmis, title }, h);
  // not a fund page the router would show: no crumb
  for (const h of ['#/dmis/dmtb/dashboard', '#/dmis/D/summary', '#/dmis/DMTB/other', '#/dmis/DMTB/dashboard/x', '#/dmis/<b>/items']) {
    assert.deepEqual(pageTitleFor(h, g), { group: '', title: '' }, h);
  }
  // exact-match extras are unchanged
  assert.deepEqual(pageTitleFor('#/account', g), { group: '', title: 'บัญชีของฉัน' });
});

// ---- submenus ----
test('navFor: submenu children carry parent, short label and keep the full label', () => {
  const g = navFor(EXEC);
  const pick = (href) => { const i = find(g, href); return [i.label, i.parent, i.short]; };
  assert.deepEqual(pick('#/ar'), ['ลูกหนี้ผู้ป่วยใน (IPD)', 'ลูกหนี้ IPD', 'แดชบอร์ด']);
  assert.deepEqual(pick('#/chart'), ['ติดตามชาร์ต IP', 'ติดตามชาร์ต IP', 'แดชบอร์ด']);
  assert.deepEqual(pick('#/chart/patients'), ['ติดตามชาร์ต IP · รายชื่อผู้ป่วย', 'ติดตามชาร์ต IP', 'รายชื่อผู้ป่วย']);
  assert.deepEqual(pick('#/chart/report'), ['รายงานส่งกลุ่ม LINE', 'ติดตามชาร์ต IP', 'รายงานส่งกลุ่ม LINE']);
  assert.ok(allItems(g).filter((i) => ['#/', '#/dmis/DTDT/dashboard'].includes(i.href)).every((i) => !i.parent));
  assert.deepEqual(pick('#/dmis'), ['Seamless For DMIS', 'Seamless For DMIS', 'แดชบอร์ด']);
  assert.deepEqual(pick('#/dmis/cases'), ['ติดตามรายการไม่ชดเชย', 'Seamless For DMIS', 'ติดตามรายการไม่ชดเชย']);
  assert.deepEqual(pick('#/dmis/guide'), ['คู่มือ DMIS', 'Seamless For DMIS', 'คู่มือ DMIS']);
  assert.deepEqual(pick('#/dmis/settings'), ['ตั้งค่า DMIS', 'Seamless For DMIS', 'ตั้งค่า DMIS']);
  // INST: dashboard and every work page sit under one parent row
  const inst = allItems(g).filter((i) => i.href.startsWith('#/inst'));
  assert.deepEqual(inst.map((i) => i.href), ['#/inst', '#/inst/calc', '#/inst/table', '#/inst/verify', '#/inst/audit', '#/inst/report', '#/inst/sync']);
  assert.ok(inst.every((i) => i.parent === 'อุปกรณ์/อวัยวะเทียม' && i.parentIcon === 'wrench'));
  assert.deepEqual(inst.slice(0, 2).map((i) => [i.label, i.short]), [['อุปกรณ์/อวัยวะเทียม', 'แดชบอร์ด'], ['ประมาณราคาตามสิทธิ', 'ประมาณราคาตามสิทธิ']]);
});
test('menu markup: submenus open around the current page, follow the user choice, flatten in search', async () => {
  globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const { menuHtmlFor } = await import('../../web/js/shell.js');
  const groups = navFor(EXEC);
  const headOf = (s, name) => new RegExp('<div class="sub (open)?"><button type="button" class="tab sub-head (has-active)?" data-sub="' + name + '" aria-expanded="(true|false)"').exec(s);
  const s = menuHtmlFor(groups, '#/chart/patients?page=2', '').toString();
  assert.deepEqual(headOf(s, 'ติดตามชาร์ต IP').slice(1), ['open', 'has-active', 'true']);
  for (const name of ['ลูกหนี้ IPD', 'ลูกหนี้ OPD', 'การตั้งค่าลูกหนี้']) assert.deepEqual(headOf(s, name).slice(1), [undefined, undefined, 'false'], name);
  assert.equal(headOf(s, 'รักษาธาลัสซีเมีย'), null);
  assert.deepEqual(headOf(s, 'อุปกรณ์/อวัยวะเทียม').slice(1), [undefined, undefined, 'false']);
  assert.deepEqual(headOf(s, 'Seamless For DMIS').slice(1), [undefined, undefined, 'false']);
  assert.deepEqual(headOf(s, 'Claim Center').slice(1), [undefined, undefined, 'false']);
  assert.equal((s.match(/class="tab sub-head/g) || []).length, 12);
  // children show the short label, keep the full one as tooltip; one page is current
  assert.match(s, /<a class="tab active "[^>]*href="#\/chart\/patients" title="ติดตามชาร์ต IP · รายชื่อผู้ป่วย"[^>]*aria-current="page"[^>]*>.*?<span class="lbl">รายชื่อผู้ป่วย<\/span>/);
  assert.equal((s.match(/aria-current="page"/g) || []).length, 1);
  assert.match(s, /<div class="sub-items" hidden>/);
  // the user's choice wins both ways
  const forced = menuHtmlFor(groups, '#/chart', '', { 'ติดตามชาร์ต IP': false, 'ลูกหนี้ OPD': true }).toString();
  assert.deepEqual(headOf(forced, 'ติดตามชาร์ต IP').slice(1), [undefined, 'has-active', 'false']);
  assert.deepEqual(headOf(forced, 'ลูกหนี้ OPD').slice(1), ['open', undefined, 'true']);
  // menu search: flat list, full labels, no submenu rows
  const found = menuHtmlFor(groups, '#/', 'รายชื่อ').toString();
  assert.doesNotMatch(found, /sub-head/);
  assert.match(found, /<span class="lbl">ติดตามชาร์ต IP · รายชื่อผู้ป่วย<\/span>/);
});
test('CT menu rows and caps', () => {
  const ct = navFor(ADMIN).find((x) => x.group === 'ระบบติดตาม CT Scan').items;
  assert.deepEqual([...new Set(ct.map((i) => i.parent))], ['ติดตาม CT Scan']);
  assert.deepEqual(ct.map((i) => i.short), ['แดชบอร์ด', 'รายการ CT', 'นำเข้าข้อมูล CT', 'ตั้งค่า CT']);
  assert.equal(capOf('#/ct'), 'view.reports');
  assert.equal(capOf('#/ct/items'), 'view.individual');
  assert.equal(capOf('#/ct/import'), 'ct.import');
  assert.equal(capOf('#/ct/settings'), 'admin');
  const pub = navFor(['view.summary']).find((x) => x.group === 'ระบบติดตาม CT Scan').items;
  assert.equal(pub.length, 4);
  assert.ok(pub.every((i) => i.locked));
});
test('navFor: AR, CHART and INST each have a group of their own; AR splits into IPD, OPD and settings rows', () => {
  const g = navFor(ADMIN);
  assert.deepEqual(g.map((x) => x.group), ['หน้าหลัก', 'ภาพรวม', 'รายได้-การเงิน', 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', 'ระบบติดตาม Chart IP', 'ระบบติดตาม CT Scan',
    'ระบบงานอุปกรณ์และอวัยวะเทียม', 'ยุทธศาสตร์', 'คู่มือการใช้งาน', 'ผู้ดูแลระบบ']);
  assert.ok(!NAV_GROUPS.includes('เรียกเก็บ/ลูกหนี้'));
  assert.ok(!NAV_GROUPS.includes('Seamless DMIS'));
  assert.ok(!NAV_GROUPS.includes('ตัวชี้วัดการเงิน'));
  const rows = (name) => {
    const out = [];
    for (const i of g.find((x) => x.group === name).items) {
      if (out.at(-1)?.[0] === i.parent) out.at(-1)[1].push(i.short);
      else out.push([i.parent, [i.short]]);
    }
    return out;
  };
  // every AR item sits in one of three rows, each row once, in this order
  assert.deepEqual(rows('ทะเบียนลูกหนี้ค่ารักษาพยาบาล'), [
    ['ลูกหนี้ IPD', ['แดชบอร์ด', 'ทะเบียนลูกหนี้', 'นำเข้าข้อมูลตั้งหนี้', 'นำเข้า REP/Statement', 'รับเงิน/ตัดลูกหนี้', 'รายงานลูกหนี้']],
    ['ลูกหนี้ OPD', ['แดชบอร์ด', 'ศูนย์นำเข้าไฟล์', 'ทะเบียนลูกหนี้', 'นำเข้าข้อมูลตั้งหนี้', 'นำเข้า REP', 'รับเงิน', 'รายงานลูกหนี้']],
    ['การตั้งค่าลูกหนี้', ['ผู้ป่วยใน (IPD)', 'ผู้ป่วยนอก (OPD)']],
  ]);
  const ar = g.find((x) => x.group === 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล').items;
  assert.deepEqual([...new Set(ar.map((i) => i.parentIcon))], ['bed', 'stethoscope', 'settings']);
  assert.ok(ar.every((i) => i.href.startsWith('#/ar') || i.href === '#/import'));
  assert.deepEqual(rows('ระบบติดตาม Chart IP'), [['ติดตามชาร์ต IP', ['แดชบอร์ด', 'รายชื่อผู้ป่วย', 'รายงานส่งกลุ่ม LINE']]]);
  assert.deepEqual(rows('ระบบงานอุปกรณ์และอวัยวะเทียม'), [['อุปกรณ์/อวัยวะเทียม',
    ['แดชบอร์ด', 'ประมาณราคาตามสิทธิ', 'ตารางอ้างอิงราคา', 'วิเคราะห์ Excel รายคน', 'ตรวจกลุ่มรายเดือน', 'รายงานการใช้อุปกรณ์', 'ซิงก์ราคาตามประกาศ']]]);
  // the crumb names the new group
  assert.deepEqual(pageTitleFor('#/chart/report', g), { group: 'ระบบติดตาม Chart IP', title: 'รายงานส่งกลุ่ม LINE' });
  assert.deepEqual(pageTitleFor('#/inst/calc', g), { group: 'ระบบงานอุปกรณ์และอวัยวะเทียม', title: 'ประมาณราคาตามสิทธิ' });
  assert.deepEqual(pageTitleFor('#/ar/OPD_UC/settings', g), { group: 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', title: 'ตั้งค่าลูกหนี้ OPD' });
  assert.deepEqual(pageTitleFor(menuHashFor('#/ar/settings'), g), { group: 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', title: 'ตั้งค่าลูกหนี้ IPD' });
});
test('menu markup: on an AR page only the AR row holding that page opens', async () => {
  globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const { menuHtmlFor } = await import('../../web/js/shell.js');
  const groups = navFor(ADMIN);
  const headOf = (s, name) => new RegExp('<div class="sub (open)?"><button type="button" class="tab sub-head (has-active)?" data-sub="' + name + '" aria-expanded="(true|false)"').exec(s);
  const ROWS = ['ลูกหนี้ IPD', 'ลูกหนี้ OPD', 'การตั้งค่าลูกหนี้'];
  const cases = [['#/ar', 'ลูกหนี้ IPD'], ['#/ar/OPD', 'ลูกหนี้ OPD'], ['#/ar/IPD/rep', 'ลูกหนี้ IPD'], ['#/ar/OPD_UC/cases', 'ลูกหนี้ OPD'],
    ['#/ar/OPD/setup', 'ลูกหนี้ OPD'], ['#/ar/OPD_SSS/setup', 'ลูกหนี้ OPD'], ['#/ar/OPD_UC/setup', 'ลูกหนี้ OPD'],
    ['#/ar/OPD_SSS/receipts', 'ลูกหนี้ OPD'], ['#/ar/IPD/settings', 'การตั้งค่าลูกหนี้'], ['#/ar/OPD_OTH/settings', 'การตั้งค่าลูกหนี้'],
    ['#/ar/settings', 'การตั้งค่าลูกหนี้']];
  for (const [h, open] of cases) {
    const s = menuHtmlFor(groups, menuHashFor(h), '').toString();
    for (const name of ROWS) assert.deepEqual(headOf(s, name).slice(1), name === open ? ['open', 'has-active', 'true'] : [undefined, undefined, 'false'], h + ' ' + name);
    assert.equal((s.match(/aria-current="page"/g) || []).length, 1, h);
  }
  // the group header is the new name, and the old one is gone
  const s = menuHtmlFor(groups, '#/', '').toString();
  for (const name of ['ทะเบียนลูกหนี้ค่ารักษาพยาบาล', 'ระบบติดตาม Chart IP', 'ระบบงานอุปกรณ์และอวัยวะเทียม']) assert.ok(groupsIn(s).includes(name), name);
  assert.doesNotMatch(s, /เรียกเก็บ\/ลูกหนี้/);
});
test('menu markup: a page without a menu entry keeps the submenu of its closest menu page open', async () => {
  globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const { menuHtmlFor } = await import('../../web/js/shell.js');
  const groups = navFor(EXEC);
  const headOf = (s, name) => new RegExp('<div class="sub (open)?"><button type="button" class="tab sub-head (has-active)?" data-sub="' + name + '" aria-expanded="(true|false)"').exec(s);
  // a fund page opened from the DMIS dashboard: the DMIS submenu stays open, no item claims to be the page
  for (const h of ['#/dmis/DMTB/dashboard', '#/dmis/OVERVIEW/dashboard?scope=all', '#/dmis/DNAP/items?page=2']) {
    const s = menuHtmlFor(groups, h, '').toString();
    assert.deepEqual(headOf(s, 'Seamless For DMIS').slice(1), ['open', 'has-active', 'true'], h);
    assert.doesNotMatch(s, /aria-current="page"/, h);
  }
  // an exact menu entry wins: the DMIS dashboard is current itself
  const dash = menuHtmlFor(groups, '#/dmis', '').toString();
  assert.match(dash, /<a class="tab active "[^>]*href="#\/dmis"[^>]*aria-current="page"/);
  // a closed choice still wins; home and unknown pages open nothing
  const shut = menuHtmlFor(groups, '#/dmis/DMTB/dashboard', '', { 'Seamless For DMIS': false }).toString();
  assert.deepEqual(headOf(shut, 'Seamless For DMIS').slice(1), [undefined, 'has-active', 'false']);
  for (const h of ['#/', '#/nope/x', '#/dmisx/y']) assert.doesNotMatch(menuHtmlFor(groups, h, '').toString(), /class="sub open"/, h);
});

// ---- thalassemia: cards on the DMIS dashboard instead of menu entries ----
test('navFor: thalassemia pages are hidden menu items reached from the DMIS dashboard', () => {
  const g = navFor(EXEC);
  const pages = [['#/tlm', 'รักษาธาลัสซีเมีย'], ['#/tlm/patients', 'รักษาธาลัสซีเมีย · รายชื่อผู้ป่วย'], ['#/dmis/DTDT/dashboard', 'คัดกรองธาลัสซีเมีย']];
  for (const [href, title] of pages) {
    const i = find(g, href);
    assert.deepEqual([i.hidden, i.cardOn, i.parent], [true, '#/dmis', undefined], href);
    // still listed, so the crumb names the page
    assert.deepEqual(pageTitleFor(href + '?x=1', g), { group: 'รายได้-การเงิน', title }, href);
  }
  assert.equal(find(g, '#/tlm/patients').locked, false);
  assert.equal(find(navFor(PUBLIC), '#/tlm/patients').locked, true);
  // Ctrl+K search still finds them
  const idx = searchIndex(EXEC);
  for (const [href] of pages) assert.ok(idx.some((i) => i.href === href), href);
});
test('menu markup: thalassemia pages never show in the sidebar; on them the DMIS submenu stays open', async () => {
  globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const { menuHtmlFor } = await import('../../web/js/shell.js');
  const groups = navFor(EXEC);
  const headOf = (s, name) => new RegExp('<div class="sub (open)?"><button type="button" class="tab sub-head (has-active)?" data-sub="' + name + '" aria-expanded="(true|false)"').exec(s);
  for (const h of ['#/', '#/tlm', '#/tlm/patients?month=2026-11', '#/dmis/DTDT/dashboard', '#/dmis/DMTB/dashboard']) {
    const s = menuHtmlFor(groups, h, '').toString();
    assert.doesNotMatch(s, /href="#\/tlm|href="#\/dmis\/DTDT|ธาลัสซีเมีย/, h);
  }
  for (const h of ['#/tlm', '#/tlm/patients?month=2026-11', '#/dmis/DTDT/dashboard']) {
    const s = menuHtmlFor(groups, h, '').toString();
    assert.deepEqual(headOf(s, 'Seamless For DMIS').slice(1), ['open', 'has-active', 'true'], h);
    assert.doesNotMatch(s, /aria-current="page"/, h);
  }
  // menu search leaves them out too
  assert.match(menuHtmlFor(groups, '#/', 'ธาลัส').toString(), /<div class="nav-empty">ไม่พบเมนู<\/div>/);
  // a group holding nothing but hidden items is not drawn
  const mods = [{ code: 'ZZ', title: 'ซีซี', desc: 'd', icon: 'z', group: 'ยุทธศาสตร์', live: true, routes: { dashboard: '#/zz' }, cardOn: '#/' }];
  assert.ok(!groupsIn(menuHtmlFor(navFor(EXEC, {}, mods), '#/', '').toString()).includes('ยุทธศาสตร์'));
});

test('STRAT menu entries: KPI and budget, open to a view.summary viewer', () => {
  const items = allItems(navFor(PUBLIC)).filter((i) => i.parent === 'KPI ยุทธศาสตร์');
  assert.deepEqual(items.map((i) => [i.short, i.href, i.icon, i.locked]), [['KPI', '#/strat', 'target', false], ['แผนงบ/โครงการ', '#/strat/budget', 'folder', false]]);
});

test('TPS, Risk Score and Unit Cost sit in the การเงินการคลัง submenu after PlanFin; no ตัวชี้วัดการเงิน group is left', () => {
  const g = navFor(PUBLIC);
  const fin = allItems(g).filter((i) => i.parent === 'การเงินการคลัง');
  assert.deepEqual(fin.map((i) => [i.short, i.href, i.parentIcon]), [
    ['แผนเงินบำรุง', '#/fin', 'coins-sprout'], ['PlanFin', '#/fin/planfin', 'coins-sprout'], ['TPS', '#/fkpi', 'coins-sprout'],
    ['Risk Score', '#/fkpi/risk', 'coins-sprout'], ['Unit Cost', '#/fkpi/unitcost', 'coins-sprout']]);
  assert.ok(!allItems(g).some((i) => i.parent === 'ตัวชี้วัดการเงิน'));
  assert.ok(!g.some((x) => x.group === 'ตัวชี้วัดการเงิน'));
  // the crumb names the group the pages now sit in
  assert.deepEqual(pageTitleFor('#/fkpi?tab=fin', g), { group: 'รายได้-การเงิน', title: 'ตัวชี้วัดการเงิน' });
  assert.deepEqual(pageTitleFor('#/fkpi/risk', g), { group: 'รายได้-การเงิน', title: 'Risk Score' });
  assert.deepEqual(pageTitleFor('#/fkpi/unitcost', g), { group: 'รายได้-การเงิน', title: 'Unit Cost' });
  // search finds the FKPI pages by their submenu name
  const hits = searchItems(searchIndex(PUBLIC), 'การเงินการคลัง').map((i) => i.href);
  assert.ok(['#/fin', '#/fin/planfin', '#/fkpi', '#/fkpi/risk', '#/fkpi/unitcost'].every((h) => hits.includes(h)), hits.join(', '));
});
test('menu markup: one การเงินการคลัง submenu holds TPS, Risk Score and Unit Cost and opens on them', async () => {
  globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const { menuHtmlFor } = await import('../../web/js/shell.js');
  const groups = navFor(PUBLIC);
  for (const h of ['#/fkpi', '#/fkpi/risk?tab=annual', '#/fkpi/unitcost']) {
    const s = menuHtmlFor(groups, h, '').toString();
    assert.equal((s.match(/data-sub="การเงินการคลัง"/g) || []).length, 1, h);
    assert.doesNotMatch(s, /data-sub="ตัวชี้วัดการเงิน"/, h);
    assert.ok(!groupsIn(s).includes('ตัวชี้วัดการเงิน'), h);
    const fin = s.slice(s.indexOf('data-sub="การเงินการคลัง"'));
    const kids = fin.slice(0, fin.indexOf('</div></div>'));
    assert.match(fin, /^data-sub="การเงินการคลัง" aria-expanded="true"/, h);
    assert.deepEqual([...kids.matchAll(/href="([^"]+)"/g)].map((m) => m[1]), ['#/fin', '#/fin/planfin', '#/fkpi', '#/fkpi/risk', '#/fkpi/unitcost'], h);
    assert.equal((s.match(/aria-current="page"/g) || []).length, 1, h);
  }
});

test('AR modules: IPD, then one OPD block with the settings items, with caps', () => {
  const ar = MODULES.find((m) => m.code === 'AR');
  assert.deepEqual(ar.routes, { dashboard: '#/ar' });
  assert.deepEqual(ar.extra.map((x) => [x.href, x.cap]), [
    ['#/ar/IPD/cases', 'view.individual'], ['#/ar/IPD/setup', 'ar.import'], ['#/ar/IPD/rep', 'ar.import'], ['#/ar/IPD/receipts', 'view.reports'], ['#/ar/IPD/reports', 'view.reports'],
  ]);
  const opd = MODULES.find((m) => m.code === 'AROPD');
  assert.deepEqual(opd.routes, { dashboard: '#/ar/OPD' });
  assert.deepEqual(opd.extra.map((x) => [x.href, x.cap]), [
    ['#/import', 'ar.import'], ['#/ar/OPD_UC/cases', 'view.individual'], ['#/ar/OPD/setup', 'ar.import'], ['#/ar/OPD_UC/rep', 'ar.import'], ['#/ar/OPD_UC/receipts', 'view.reports'], ['#/ar/OPD_UC/reports', 'view.reports'],
    ['#/ar/IPD/settings', 'admin'], ['#/ar/OPD_UC/settings', 'admin'],
  ]);
  assert.equal(ar.planned, undefined);
});

test('menuHashFor folds every OPD register onto the one OPD block', () => {
  for (const r of ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']) assert.equal(menuHashFor(`#/ar/${r}/setup`), '#/ar/OPD/setup');
  assert.equal(menuHashFor('#/ar/OPD_LGO/setup?x=1'), '#/ar/OPD/setup?x=1');
  assert.equal(menuHashFor('#/ar/OPD_SSS/cases'), '#/ar/OPD_UC/cases');
  assert.equal(menuHashFor('#/ar/OPD_LGO/reports?x=1'), '#/ar/OPD_UC/reports?x=1');
  assert.equal(menuHashFor('#/ar/OPD_OTH/settings'), '#/ar/OPD_UC/settings');
  assert.equal(menuHashFor('#/ar/OPD_OFC/rep'), '#/ar/OPD_UC/rep');
  assert.equal(menuHashFor('#/ar/settings'), '#/ar/IPD/settings');
  for (const h of ['#/ar/OPD', '#/ar/OPD_UC/cases', '#/ar/OPD/setup', '#/ar/IPD/setup', '#/ar/OPD_UC/setupx', '#/ar/settingsx', '#/dmis', '#/']) assert.equal(menuHashFor(h), h);
  assert.equal(menuHashFor(undefined), '');
});

test('every OPD register page and the all-groups setup page get a title and mark their menu item', async () => {
  const { menuHtmlFor } = await import('../../web/js/shell.js');
  const groups = navFor(ADMIN);
  assert.equal(pageTitleFor(menuHashFor('#/ar/OPD_OTH/settings'), groups).title, 'ตั้งค่าลูกหนี้ OPD');
  assert.equal(pageTitleFor('#/ar/OPD/setup', groups).title, 'นำเข้าตั้งหนี้ OPD');
  const marked = (hash, href) => {
    const m = String(menuHtmlFor(groups, menuHashFor(hash), ''));
    const e = href.replace(/\//g, '\\/');
    assert.match(m, new RegExp(`href="${e}"[^>]*aria-current="page"|aria-current="page"[^>]*href="${e}"`), hash);
  };
  marked('#/ar/OPD_SSS/rep', '#/ar/OPD_UC/rep');
  marked('#/ar/OPD_LGO/setup', '#/ar/OPD/setup');
});

test('web router: ar/:reg/settings gives the register; ar/settings still matches', () => {
  const routes = [{ pattern: 'ar/settings', view: 'old' }, { pattern: 'ar/:reg/settings', view: 'reg' }];
  assert.equal(matchRoute(routes, ['ar', 'OPD_UC', 'settings']).params.reg, 'OPD_UC');
  assert.equal(matchRoute(routes, ['ar', 'settings']).route.view, 'old');
});

// ---- AR submenu sections ----
test('AR items have no section', () => {
  const items = allItems(navFor(ADMIN)).filter((i) => i.href.startsWith('#/ar'));
  assert.ok(items.length > 0);
  assert.ok(items.every((i) => !('section' in i)));
  const pick = (href) => { const i = find(navFor(ADMIN), href); return [i.label, i.short]; };
  assert.deepEqual(pick('#/ar/OPD/setup'), ['นำเข้าตั้งหนี้ OPD', 'นำเข้าข้อมูลตั้งหนี้']);
  assert.deepEqual(pick('#/ar/OPD_UC/settings'), ['ตั้งค่าลูกหนี้ OPD', 'ผู้ป่วยนอก (OPD)']);
});
test('menu sections still draw for a module that uses them', async () => {
  globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const { menuHtmlFor } = await import('../../web/js/shell.js');
  const mod = { code: 'X', title: 'ทดสอบ', desc: '', icon: 'list-checks', group: 'ภาพรวม', live: true, routes: { dashboard: '#/x' },
    sub: { label: 'ทดสอบ', icon: 'list-checks' }, section: { dashboard: 'หัวข้อ ก' },
    extra: [{ label: 'ข้อ หนึ่ง', short: 'หนึ่ง', section: 'หัวข้อ ก', href: '#/x/1', cap: 'view.summary', icon: 'list-checks' },
      { label: 'ข้อ สอง', short: 'สอง', section: 'หัวข้อ ข', href: '#/x/2', cap: 'view.summary', icon: 'list-checks' }] };
  const groups = navFor(ADMIN, {}, [mod]);
  const s = menuHtmlFor(groups, '#/x/2', '').toString();
  const secs = [...s.matchAll(/<div class="sub-sec" role="group" aria-label="([^"]+)"><div class="sub-sec-h" aria-hidden="true">([^<]+)<\/div>/g)];
  assert.deepEqual(secs.map((m) => [m[1], m[2]]), [['หัวข้อ ก', 'หัวข้อ ก'], ['หัวข้อ ข', 'หัวข้อ ข']]);
  assert.equal((s.match(/aria-current="page"/g) || []).length, 1);
  assert.match(s, /href="#\/x\/2"[^>]*aria-current="page"|aria-current="page"[^>]*href="#\/x\/2"/);
  assert.doesNotMatch(menuHtmlFor(groups, '#/', 'ข้อ สอง').toString(), /sub-sec|sub-head/);
});

// ---- DMIS under the finance group ----
test('menu markup: the finance group reads Claim Center, Seamless For DMIS, PP Claim, การเงินการคลัง; DMIS guide and settings sit inside its submenu', async () => {
  globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  const { menuHtmlFor } = await import('../../web/js/shell.js');
  const s = menuHtmlFor(navFor(['view.summary', 'view.reports', 'view.individual', 'dmis.import', 'admin']), '#/dmis/guide', '').toString();
  assert.ok(!groupsIn(s).includes('Seamless DMIS'));
  const fin = groupBlock(s, 'รายได้-การเงิน');
  assert.deepEqual([...fin.matchAll(/data-sub="([^"]+)"/g)].map((m) => m[1]), ['Claim Center', 'Seamless For DMIS', 'PP Claim', 'การเงินการคลัง']);
  // each head has its own picture (owner's choice, 2026-12-24): coin + arrow, clipboard + shield, people + cross, coins + sprout
  assert.deepEqual([...fin.matchAll(/data-sub="[^"]+"[^>]*><i class="ic" data-lucide="([^"]+)"/g)].map((m) => m[1]),
    ['money-growth', 'insurance-clipboard', 'people-care', 'coins-sprout']);
  const dmis = fin.slice(fin.indexOf('data-sub="Seamless For DMIS"'), fin.indexOf('data-sub="PP Claim"'));
  assert.deepEqual([...dmis.matchAll(/href="(#\/[^"]*)"/g)].map((m) => m[1]), ['#/dmis', '#/dmis/OVERVIEW/summary', '#/dmis/OVERVIEW/items',
    '#/dmis/cases', '#/dmis/compare', '#/dmis/import', '#/dmis/guide', '#/dmis/settings']);
  // on the guide page the DMIS submenu is open and the guide is the current page
  assert.match(dmis, /^data-sub="Seamless For DMIS" aria-expanded="true"/);
  assert.match(dmis, /<a class="tab active "[^>]*href="#\/dmis\/guide"[^>]*aria-current="page"/);
});

test('PP module: extras, caps and routes', () => {
  const pp = MODULES.find((m) => m.code === 'PP');
  assert.deepEqual(pp.routes, { dashboard: '#/pp' });
  assert.deepEqual(pp.extra.map((x) => [x.href, x.cap]), [['#/pp/work', 'view.individual'], ['#/pp/audit', 'view.individual'], ['#/pp/settings', 'admin']]);
  assert.equal(capOf('#/pp'), 'view.summary');
  assert.equal(capOf('#/pp/settings'), 'admin');
});
