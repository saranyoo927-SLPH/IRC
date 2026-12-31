import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { buildHomeModel, renderHome, currentFyBE, HOME_SECTIONS } = await import('../../web/js/views/home.js');
const { MODULES } = await import('../../web/js/nav.js');

const summary = { fy: 2570, cards: { CHART: { state: 'ok', badge: { label: 'ได้ชดเชย', value: 45.16, unit: '%' },
  metrics: [{ label: 'ติด C', value: 1, unit: 'รายการ' }, { label: 'รอรับชดเชย', value: 300, unit: 'บาท' }] } } };
const ZZZ = { code: 'ZZZ', title: 'ทดสอบ', desc: 'x', icon: 'layout-dashboard', group: 'ภาพรวม', live: false, routes: {} };
const codes = (m) => m.cards.map((c) => c.code);
const card = (m, code) => m.cards.find((c) => c.code === code);
const build = (s = summary, urls = { ZZZ: 'https://old/fin' }, caps = ['view.summary'], opts = {}, mods = [...MODULES, ZZZ]) =>
  buildHomeModel(mods, s, urls, caps, opts);

test('counts and legacy/soon states', () => {
  const m = build();
  assert.deepEqual(m.counts, { all: 12, has: 1, none: 0 });
  assert.equal(card(m, 'ZZZ').state, 'legacy');
  assert.deepEqual(card(m, 'ZZZ').actions, [{ label: 'ระบบเดิม ↗', href: 'https://old/fin', external: true, locked: false }]);
  const none = build(summary, {});
  assert.equal(card(none, 'ZZZ').state, 'soon');
  assert.deepEqual(card(none, 'ZZZ').actions, []);
});

test('filter and query', () => {
  assert.deepEqual(codes(build(summary, {}, [], { filter: 'has' })), ['CHART']);
  assert.deepEqual(codes(build(summary, {}, [], { filter: 'none' })), []);
  assert.deepEqual(codes(build(summary, {}, [], { q: 'chart' })), ['CHART']);
  assert.deepEqual(codes(build(summary, {}, [], { q: 'ลูกหนี้' })), ['AR', 'AROPD']);
  const q = build(summary, {}, [], { q: 'chart', filter: 'none' });
  assert.deepEqual(q.counts, { all: 1, has: 1, none: 0 });
  assert.deepEqual(q.cards, []);
});

const secs = (m) => m.sections.map((s) => [s.title, s.cards.map((c) => c.code)]);

test('home sections: groups in order, INST last', () => {
  const m = build(summary, {}, [], {}, MODULES);
  assert.deepEqual(secs(m), [
    ['ภาพรวม', ['EXEC']],
    ['การเรียกเก็บและเงินชดเชย', ['BILL', 'DMIS', 'PP']],
    ['การเงินการคลัง', ['FIN', 'FKPI']],
    ['ลูกหนี้และชาร์ตผู้ป่วยใน', ['AR', 'AROPD', 'CHART', 'CT']],
    ['อุปกรณ์และอวัยวะเทียม', ['INST']],
  ]);
  assert.deepEqual(codes(m), ['EXEC', 'BILL', 'DMIS', 'PP', 'FIN', 'FKPI', 'AR', 'AROPD', 'CHART', 'CT', 'INST']);
});

test('every module without a card on another page sits in exactly one home section', () => {
  const listed = HOME_SECTIONS.flatMap((s) => s.codes);
  assert.equal(new Set(listed).size, listed.length);
  assert.deepEqual([...listed].sort(), MODULES.filter((m) => !m.cardOn).map((m) => m.code).sort());
});

test('unlisted modules go to อื่น ๆ at the end', () => {
  const m = build();
  assert.deepEqual(secs(m).at(-1), ['อื่น ๆ', ['ZZZ']]);
  assert.equal(m.counts.all, 12);
  const only = buildHomeModel([ZZZ], null, {}, [], {});
  assert.deepEqual(secs(only), [['อื่น ๆ', ['ZZZ']]]);
});

test('home sections drop empty groups after filter and query', () => {
  assert.deepEqual(secs(build(summary, {}, [], { filter: 'has' })), [['ลูกหนี้และชาร์ตผู้ป่วยใน', ['CHART']]]);
  assert.deepEqual(secs(build(summary, {}, [], { q: 'ลูกหนี้' })), [['ลูกหนี้และชาร์ตผู้ป่วยใน', ['AR', 'AROPD']]]);
  assert.deepEqual(secs(build(summary, {}, [], { q: 'ติดตาม' })),
    [['การเรียกเก็บและเงินชดเชย', ['DMIS']], ['ลูกหนี้และชาร์ตผู้ป่วยใน', ['CHART', 'CT']]]);
  assert.deepEqual(build(summary, {}, [], { q: 'chart', filter: 'none' }).sections, []);
});

test('individual button locked for public', () => {
  const act = (m) => card(m, 'CHART').actions;
  const pub = act(build(summary, {}, ['view.summary']));
  assert.deepEqual(pub.map((a) => a.label), ['แดชบอร์ด →', 'รายบุคคล']);
  assert.equal(pub[0].locked, false);
  assert.equal(pub[0].href, '#/chart');
  assert.equal(pub[1].locked, true);
  assert.equal(act(build(summary, {}, ['view.summary', 'view.individual']))[1].locked, false);
});

test('summary action locked without view.reports', () => {
  const mods = [{ code: 'X', title: 'X', desc: 'x', icon: 'a', group: 'g', live: true, routes: { dashboard: '#/x', summary: '#/x/s' } }];
  const s = { cards: { X: { state: 'ok', badge: { value: 1, unit: '%' }, metrics: [] } } };
  const a = (caps) => buildHomeModel(mods, s, {}, caps, {}).cards[0].actions.find((x) => x.label === 'สรุป');
  assert.equal(a(['view.summary']).locked, true);
  assert.equal(a(['view.reports']).locked, false);
});

test('render texts and escaping', () => {
  const s = { cards: { CHART: { ...summary.cards.CHART, metrics: [{ label: '<b>', value: 1, unit: 'รายการ' }, summary.cards.CHART.metrics[1]] } } };
  const out = renderHome(build(s)).toString();
  assert.ok(out.includes('฿300'));
  assert.ok(out.includes('45.2%'));
  assert.ok(out.includes('&lt;b&gt;'));
  assert.ok(!out.includes('<b>'));
  assert.ok(renderHome(build(s, {})).toString().includes('เร็ว ๆ นี้'));
  assert.ok(out.includes('ระบบเดิม'));
});

test('card title shows the whole module name: its own class wraps, DMIS fund cards keep one line', async () => {
  const { readFileSync } = await import('node:fs');
  const out = renderHome(build()).toString();
  const bill = MODULES.find((m) => m.code === 'BILL').title;
  assert.ok(out.includes(`<h3 class="home-card-title">${bill}</h3>`));
  const css = readFileSync(new URL('../../web/css/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.home-card :is\(h2, h3\)\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(css, /\.home-card \.home-card-title\s*\{[^}]*white-space:\s*normal/);
  assert.doesNotMatch(css.match(/\.home-card \.home-card-title\s*\{[^}]*\}/)?.[0] ?? '', /ellipsis/);
});

test('render: one heading and grid per section, in order', () => {
  const out = renderHome(build(summary, {}, [], {}, MODULES)).toString();
  const titles = ['ภาพรวม', 'การเรียกเก็บและเงินชดเชย', 'การเงินการคลัง', 'ลูกหนี้และชาร์ตผู้ป่วยใน', 'อุปกรณ์และอวัยวะเทียม'];
  assert.equal(out.match(/<h2 class="sec-head"/g).length, 5);
  assert.equal(out.match(/class="home-grid"/g).length, 5);
  const at = titles.map((t) => out.indexOf(`>${t}</h2>`));
  assert.ok(at.every((i, n) => i > 0 && (n === 0 || i > at[n - 1])), String(at));
  assert.ok(out.includes('<section aria-labelledby="home-sec-inst"><h2 class="sec-head" id="home-sec-inst">'));
  assert.ok(!out.includes('<h2 class="home-card-title">'));
});

test('render: filtered home shows only sections with cards', () => {
  const has = renderHome(build(summary, {}, [], { filter: 'has' })).toString();
  assert.ok(has.includes('ลูกหนี้และชาร์ตผู้ป่วยใน'));
  assert.ok(!has.includes('home-sec-overview'));
  const none = renderHome(build(summary, {}, [], { q: 'chart', filter: 'none' })).toString();
  assert.ok(none.includes('ไม่พบระบบที่ค้นหา'));
  assert.ok(!none.includes('sec-head'));
});

test('CSS: home sections stack with a gap', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../../web/css/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.home-sections\s*\{[^}]*flex-direction:\s*column[^}]*gap:/);
});

test('one failing source does not blank the page', () => {
  const s = { cards: { CHART: { state: 'error', message: 'x' } } };
  const m = build(s);
  assert.equal(card(m, 'CHART').state, 'error');
  assert.equal(card(m, 'ZZZ').state, 'legacy');
  assert.equal(card(build(s, {}), 'ZZZ').state, 'soon');
  const out = renderHome(m).toString();
  assert.ok(out.includes('โหลดไม่สำเร็จ'));
  assert.ok(renderHome(build(s, {})).toString().includes('เร็ว ๆ นี้'));
});

test('null summary or missing card gives CHART error', () => {
  assert.equal(card(build(null), 'CHART').state, 'error');
  assert.equal(card(build({ cards: {} }), 'CHART').state, 'error');
  assert.equal(card(build(null, {}), 'ZZZ').state, 'soon');
});

test('non-http legacy url is soon and never rendered', () => {
  const m = build(summary, { ZZZ: 'javascript:alert(1)' });
  assert.equal(card(m, 'ZZZ').state, 'soon');
  assert.ok(!renderHome(m).toString().includes('javascript:'));
});

test('nodata card', () => {
  const m = build({ cards: { CHART: { state: 'nodata' } } });
  assert.equal(m.counts.none, 1);
  assert.equal(m.counts.has, 0);
  assert.ok(renderHome(m).toString().includes('ยังไม่มีข้อมูล'));
});

test('locked action rendering depends on session', () => {
  const m = build();
  const anon = renderHome(m, { loggedIn: false }).toString();
  assert.ok(anon.includes('#/login?returnTo=' + encodeURIComponent('#/chart/patients')));
  const user = renderHome(m, { loggedIn: true }).toString();
  assert.ok(user.includes('title="บัญชีนี้ไม่มีสิทธิ์"'));
  assert.ok(user.includes('disabled'));
});

test('currentFyBE uses Bangkok time', () => {
  assert.equal(currentFyBE(Date.parse('2026-12-15T05:00:00Z')), 2570);
  assert.equal(currentFyBE(Date.parse('2026-09-30T05:00:00Z')), 2569);
  assert.equal(currentFyBE(Date.parse('2026-09-30T17:30:00Z')), 2570);
});

test('badge with a string value shows the text then the unit; dp:2 forces two decimals', () => {
  const m = (metrics, badge) => renderHome(build({ cards: { CHART: { state: 'ok', badge, metrics } } })).toString();
  const a = m([{ label: 'คะแนน TPS', value: 9.5, unit: '/ 15' }, { label: 'x', value: 1, unit: 'รายการ' }], { label: 'เกรด TPS', value: 'C', unit: 'พอใช้' });
  assert.ok(a.includes('C พอใช้'));
  const b = m([{ label: 'ก', value: 120, unit: 'ล้านบาท', dp: 2 }, { label: 'ข', value: 1234.5, unit: 'ล้านบาท', dp: 2 }], null);
  assert.ok(b.includes('120.00 ล้านบาท'));
  assert.ok(b.includes('1,234.50 ล้านบาท'));
  const c = m([{ label: 'ก', value: 120, unit: 'ล้านบาท' }, { label: 'ข', value: 1, unit: 'รายการ' }], null);
  assert.ok(c.includes('120 ล้านบาท') && !c.includes('120.00'));
});

test('signed metrics print a plus for positive percentages; unsigned ones do not', () => {
  const m = (v, signed) => renderHome(build({ cards: { CHART: { state: 'ok', badge: null, metrics: [{ label: 'x', value: 1, unit: 'รายการ' }, { label: 'เทียบ', value: v, unit: '%', signed }] } } })).toString();
  assert.ok(m(4, true).includes('+4.0%'));
  const zero = m(0, true); assert.ok(zero.includes('0.0%') && !zero.includes('+0.0%'));
  assert.ok(m(-2.5, true).includes('-2.5%') && !m(-2.5, true).includes('+-'));
  assert.ok(m(null, true).includes('—'));
  const plain = m(4, undefined); assert.ok(plain.includes('4.0%') && !plain.includes('+4.0%'));
});

test('home: claim section is BILL, DMIS, PP', () => {
  assert.deepEqual(HOME_SECTIONS.find((s) => s.key === 'claim').codes, ['BILL', 'DMIS', 'PP']);
});

test('thalassemia has no home card, even when the hub still sends its numbers: its card is on the DMIS page', () => {
  const s = { cards: { TLM: { state: 'ok', badge: null, metrics: [] } } };
  assert.equal(MODULES.find((m) => m.code === 'TLM').cardOn, '#/dmis');
  const m = build(s);
  assert.equal(card(m, 'TLM'), undefined);
  assert.equal(m.counts.has, 0);
  assert.deepEqual(codes(build(s, {}, [], { q: 'ธาลัสซีเมีย' })), []);
});

test('the receivables cards say their figures cover every fiscal year; other cards and empty ones do not', () => {
  const ok = { state: 'ok', badge: null, metrics: [{ label: 'x', value: 1, unit: 'ราย' }] };
  const out = String(renderHome(build({ fy: 2570, cards: { AR: ok, AROPD: ok, CHART: ok } }), { loggedIn: true }));
  const has = (html, code) => html.split('data-code="').find((s) => s.startsWith(code + '"')).includes('สะสมทุกปีงบ');
  assert.deepEqual(['AR', 'AROPD', 'CHART'].map((c) => has(out, c)), [true, true, false]);
  const empty = String(renderHome(build({ fy: 2570, cards: { AR: { state: 'nodata' }, AROPD: { state: 'error' } } }), { loggedIn: true }));
  assert.ok(!empty.includes('สะสมทุกปีงบ'));
});
