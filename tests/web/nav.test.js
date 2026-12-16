import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { parseHash, matchRoute } = await import('../../web/js/router.js');
const { MODULES, NAV_GROUPS, navFor, searchIndex } = await import('../../web/js/nav.js');
const { searchItems } = await import('../../web/js/ui/cmdk.js');
const { makeTlmUpstream } = await import('../../scripts/dev-data.mjs');

const PUBLIC = ['view.summary'];
const EXEC = ['view.summary', 'account', 'view.reports', 'view.individual'];
const ADMIN = [...EXEC, 'unmask', 'view.hn', 'admin'];
const allItems = (groups) => groups.flatMap((g) => g.items);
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

test('modules', () => assert.deepEqual(MODULES.map(m => m.code), ['EXEC','BILL','FIN','FKPI','STRAT','DMIS','AR','CHART','TLM','INST']));
test('only DMIS and TLM are live', () => {
  assert.deepEqual(MODULES.filter((m) => m.live).map((m) => m.code), ['DMIS', 'TLM']);
  assert.deepEqual(MODULES.find((m) => m.code === 'TLM').routes, { dashboard: '#/tlm', individual: '#/tlm/patients' });
});
test('reserved words stay unique', () => {
  const hit = (re, fields) => MODULES.filter((m) => fields.some((f) => re.test(m[f]))).map((m) => m.code);
  assert.deepEqual(hit(/ลูกหนี้/, ['title', 'desc']), ['AR']);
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
  const soon = allItems(navFor(PUBLIC, { AR: '' })).find((i) => i.label === 'ลูกหนี้ IPD');
  assert.deepEqual(soon, { label: 'ลูกหนี้ IPD', href: '', soon: true, locked: false });
  const ext = allItems(navFor(PUBLIC, { AR: 'https://x.example/ar' })).find((i) => i.label === 'ลูกหนี้ IPD');
  assert.deepEqual(ext, { label: 'ลูกหนี้ IPD', href: 'https://x.example/ar', external: true, locked: false });
});

test('cmdk search Thai/English', () => {
  const idx = searchIndex(PUBLIC);
  assert.ok(searchItems(idx, 'tlm').some((i) => i.href === '#/tlm'));
  assert.ok(searchItems(idx, 'TLM').some((i) => i.href === '#/tlm'));
  const ar = searchItems(idx, 'ลูกหนี้');
  assert.equal(ar.length, 1);
  assert.equal(ar[0].href, '#/?q=AR');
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
    ['EXEC', 'ภาพรวมผู้บริหาร', 'ภาพรวม', 'layout-dashboard', false],
    ['BILL', 'การเรียกเก็บ สปสช.', 'รายได้-การเงิน', 'receipt', false],
    ['FIN', 'การเงินการคลัง', 'รายได้-การเงิน', 'wallet', false],
    ['FKPI', 'ตัวชี้วัดการเงิน', 'ตัวชี้วัดการเงิน', 'gauge', false],
    ['STRAT', 'แผนยุทธศาสตร์', 'ยุทธศาสตร์', 'target', false],
    ['DMIS', 'Seamless For DMIS', 'Seamless DMIS', 'file-check', true],
    ['AR', 'ลูกหนี้ IPD', 'เรียกเก็บ/ลูกหนี้', 'landmark', false],
    ['CHART', 'ติดตามชาร์ต IP', 'เรียกเก็บ/ลูกหนี้', 'clipboard-list', false],
    ['TLM', 'TLM Claim', 'เรียกเก็บ/ลูกหนี้', 'stethoscope', true],
    ['INST', 'อุปกรณ์/อวัยวะเทียม', 'เรียกเก็บ/ลูกหนี้', 'wrench', false],
  ];
  assert.deepEqual(MODULES.map((m) => [m.code, m.title, m.group, m.icon, m.live]), want);
  assert.ok(MODULES.every((m) => m.desc && (m.live || Object.keys(m.routes).length === 0) && (m.code === 'DMIS' || !m.extra)));
});

test('navFor and searchIndex cover dashboard, summary and individual routes', () => {
  const mods = [{ code: 'ZZ', title: 'ทดสอบ', desc: 'd', icon: 'x', group: 'ภาพรวม', live: true,
    routes: { dashboard: '#/zz', summary: '#/zz/sum', individual: '#/zz/ind' } }];
  const nav = allItems(navFor(['view.summary'], {}, mods)).filter((i) => i.href.startsWith('#/zz'));
  assert.deepEqual(nav.map((i) => [i.label, i.href, i.locked]), [
    ['ทดสอบ', '#/zz', false], ['ทดสอบ · สรุป', '#/zz/sum', true], ['ทดสอบ · รายชื่อผู้ป่วย', '#/zz/ind', true]]);
  const idx = searchIndex(['view.summary', 'view.reports'], {}, mods);
  assert.deepEqual(idx.map((i) => [i.href, i.locked]), [['#/zz', false], ['#/zz/sum', false], ['#/zz/ind', true]]);
});

test('M5 non-http(s) legacy URLs become soon in nav and search, never external', async () => {
  const { isHttpUrl } = await import('../../web/js/nav.js');
  for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,x', '//evil.example/ar', ' https://x.example', 'ftp://x.example']) {
    const nav = allItems(navFor(PUBLIC, { AR: bad }));
    assert.deepEqual(nav.find((i) => i.label === 'ลูกหนี้ IPD'), { label: 'ลูกหนี้ IPD', href: '', soon: true, locked: false }, bad);
    assert.ok(!nav.some((i) => i.external), bad);
    const idx = searchIndex(PUBLIC, { AR: bad });
    const ar = idx.find((i) => i.label === 'ลูกหนี้ IPD');
    assert.equal(ar.external, undefined, bad); assert.equal(ar.soon, true, bad); assert.equal(ar.href, '#/?q=AR', bad);
    assert.ok(!idx.some((i) => i.external), bad);
    assert.equal(isHttpUrl(bad), false, bad);
  }
  ['https://x.example/ar', 'http://x.example/ar', 'HTTPS://X.EXAMPLE'].forEach((u) => assert.equal(isHttpUrl(u), true, u));
  [undefined, null, 5, ''].forEach((u) => assert.equal(isHttpUrl(u), false, String(u)));
  const ext = searchIndex(PUBLIC, { AR: 'http://x.example/ar' }).find((i) => i.label === 'ลูกหนี้ IPD');
  assert.equal(ext.external, true); assert.equal(ext.href, 'http://x.example/ar');
});
