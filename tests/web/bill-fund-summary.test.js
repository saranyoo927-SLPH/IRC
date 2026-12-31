import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { billBody as rawBody } from '../fixtures/bill.js';
import { loadGas, plain } from '../helpers/gas.js';

const { ctx: G } = loadGas();
const billBody = plain(G.billClean_(JSON.parse(JSON.stringify(rawBody)))); // hub-shaped, as erp.billing returns it

globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location ??= { hash: '#/bill', hostname: 'example.org' };

const { billFundSummary, billFundTableId, billFundTable, billFundIcon } = await import('../../web/js/bill/summary.js');
const V = await import('../../web/js/views/bill-dashboard.js');
const { hasIcon, iconSvg } = await import('../../web/js/icons.js');

const clone = (o) => JSON.parse(JSON.stringify(o));
const XSS = '<img src=x onerror=alert(1)>';
const noRaw = (s) => { assert.ok(!s.includes('<img'), 'raw <img'); assert.ok(s.includes('&lt;img'), 'escaped'); };
const S = billFundSummary(billBody);

test('one card per fund: SMT wins its pair, other tables stay', () => {
  assert.equal(S.length, 18);
  assert.deepEqual(S.slice(0, 4).map((c) => c.key), ['smt:IP', 'smt:OP', 'table:kidney', 'table:moph']);
  assert.ok(!S.some((c) => c.key === 'table:ip' || c.key === 'table:opFixed'));
  const ip = S.find((c) => c.key === 'smt:IP');
  assert.deepEqual([ip.amount, ip.source, ip.code, ip.tableId, ip.months, ip.name, ip.label], [2000, 'smt', 'IP', 'ip', null, null, 'IP']);
  assert.equal(S.find((c) => c.key === 'smt:OP').name, 'กองทุนผู้ป่วยนอก');
  assert.equal(S.find((c) => c.key === 'smt:OP').tableId, 'opFixed');
  assert.equal(S.find((c) => c.key === 'table:op').months, 3);
  assert.equal(new Set(S.map((c) => c.key)).size, S.length);
});

test('pct shares one base and sums to 100', () => {
  assert.ok(Math.abs(S.reduce((a, c) => a + c.pct, 0) - 100) < 0.01);
  assert.equal(S[0].pct.toFixed(2), (2000 / 3723 * 100).toFixed(2));
});

test('HD absorbs ไตวาย, LGO absorbs LGO, TTM never absorbs Telemedicine', () => {
  const d = clone(billBody);
  d.smt.byFund.push({ code: 'HD', remain: 900 }, { code: 'LGO', remain: 50 }, { code: 'TTM', remain: 500 }, { code: 'RH', remain: 70 });
  const c = billFundSummary(d);
  for (const k of ['table:kidney', 'table:lgo', 'table:rh']) assert.ok(!c.some((x) => x.key === k), k);
  assert.ok(c.some((x) => x.key === 'table:telemed'));
  assert.equal(c.find((x) => x.key === 'smt:TTM').tableId, null);
  assert.equal(c.find((x) => x.key === 'smt:HD').tableId, 'kidney');
});

test('an SMT figure of 0 or absent leaves the table card in place', () => {
  const d = clone(billBody);
  d.smt.byFund.find((f) => f.code === 'IP').remain = 0;
  const c = billFundSummary(d);
  assert.ok(!c.some((x) => x.key === 'smt:IP'));
  assert.equal(c.find((x) => x.key === 'table:ip').amount, 270);
});

test('negative SMT figure keeps its card and pair, no pct, sorted last', () => {
  const d = clone(billBody);
  d.smt.byFund.find((f) => f.code === 'OP').remain = -40;
  const c = billFundSummary(d);
  assert.equal(c.at(-1).key, 'smt:OP');
  assert.equal(c.at(-1).pct, null);
  assert.ok(!c.some((x) => x.key === 'table:opFixed'));
});

test('groups', () => {
  const g = Object.fromEntries(S.map((c) => [c.key, c.group]));
  assert.equal(g['smt:IP'], 'uc'); assert.equal(g['smt:OP'], 'uc'); assert.equal(g['table:op'], 'uc');
  assert.equal(g['table:ofc'], 'other'); assert.equal(g['table:lgo'], 'other'); assert.equal(g['table:other:ประกันสังคม'], 'other');
  assert.equal(g['table:kidney'], 'nhso'); assert.equal(g['table:moph'], 'nhso');
  const d = clone(billBody);
  d.smt.byFund.push({ code: 'LGO', remain: 5 }, { code: 'CR', remain: 5 }, { code: 'PP', remain: 5 });
  const g2 = Object.fromEntries(billFundSummary(d).map((c) => [c.key, c.group]));
  assert.deepEqual([g2['smt:LGO'], g2['smt:CR'], g2['smt:PP']], ['other', 'nhso', 'uc']);
});

test('billFundTableId: null when the pair table is absent; empty input', () => {
  const d = clone(billBody);
  delete d.ip;
  assert.equal(billFundTableId(d, 'IP'), null);
  assert.equal(billFundTableId(billBody, 'IP'), 'ip');
  assert.equal(billFundTableId(billBody, 'TTM'), null);
  assert.deepEqual(billFundSummary(null), []);
});

test('section: one heading replaces both old ones; buttons for SMT, links for tables', () => {
  const s = V.billFundSummaryHtml(S).toString();
  assert.match(s, /<h2>สรุปการชดเชยตามรายกองทุน<\/h2>/);
  assert.ok(!/ยอด SMT คงเหลือ\)|ยอดชดเชยตามตารางรายกองทุน/.test(s));
  assert.match(s, /<button type="button" class="card bill-fund g-uc" data-code="IP"/);
  assert.match(s, /<a class="card bill-fund g-nhso" href="#\/bill\/detail\?t=kidney"/);
  assert.equal((s.match(/href="#\/bill\/detail\?t=other"/g) || []).length, 6);
  assert.ok(!s.includes('t=ip"') && !s.includes('t=opFixed"'));
  assert.match(s, /ยอด SMT คงเหลือ/);
  assert.match(s, /ตามตาราง · 3 เดือน/);
  assert.match(s, /<ul class="bill-legend"[^>]*><li class="g-uc">กองทุนหลัก UC<\/li><li class="g-nhso">บริการเฉพาะ สปสช\.<\/li><li class="g-other">สิทธิอื่น<\/li><\/ul>/);
  assert.match(s, /%<span class="sr-only"> ของยอดรวมทุกกองทุน<\/span>/);
  assert.match(s, /<span class="sr-only">กลุ่ม สิทธิอื่น<\/span>/);
  assert.ok(!/onclick|onerror=|javascript:/i.test(s));
  assert.ok(!s.includes('· 0 เดือน'));
  // the % base differs from the OP/IP/PP tiles above (they use SMT remaining only): say so where a sighted reader sees it
  assert.match(s, /<p class="muted">[^<]*% คือสัดส่วนต่อยอดรวมของทุกการ์ดในหัวข้อนี้ จึงต่างจาก % ในไทล์ด้านบน<\/p>/);
});

test('section: no cards says so', () => {
  const s = V.billFundSummaryHtml([]).toString();
  assert.match(s, /สรุปการชดเชยตามรายกองทุน/);
  assert.match(s, /ยังไม่มีข้อมูล/);
  assert.ok(!s.includes('bill-funds'));
});

test('section escapes SMT and table text, code and link id', () => {
  const s = V.billFundSummaryHtml([
    { key: 'smt:x', label: XSS, name: XSS, amount: 5, source: 'smt', code: XSS, tableId: null, months: null, group: 'nhso', pct: 50 },
    { key: 'table:x', label: XSS, name: XSS, amount: 5, source: 'table', code: null, tableId: 'x"><b', months: null, group: 'other', pct: 50 },
  ]).toString();
  noRaw(s);
  assert.ok(!s.includes('data-code="<'));
  assert.match(s, /t=x%22%3E%3Cb"/);
});

test('css: group colours from the theme, reduced motion', () => {
  const css = readFileSync(new URL('../../web/css/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.g-uc\s*\{[^}]*--fc:\s*var\(--brand\)/);
  assert.match(css, /\.g-nhso\s*\{[^}]*--fc:\s*var\(--sky\)/);
  assert.match(css, /\.g-other\s*\{[^}]*--fc:\s*var\(--amber\)/);
  assert.match(css, /\.bill-fund \.bar i\s*\{[^}]*background:\s*var\(--fc/);
  assert.match(css, /prefers-reduced-motion:reduce\)\s*\{[^@]*\.bill-fund:hover\s*\{[^}]*transform:\s*none/);
});

test('dashboard draws the summary, not the two old sections', () => {
  const src = readFileSync(new URL('../../web/js/views/bill-dashboard.js', import.meta.url), 'utf8');
  assert.match(src, /billFundSummaryHtml\(billFundSummary\(d\)\)/);
  assert.ok(!src.includes('billTableSectionHtml') && !src.includes('billFundCardsHtml'));
});

test('modal actions: table link only when the fund has a table, naming that table', () => {
  const a = V.billModalActionsHtml({ id: 'opFixed', title: 'OP/PP เหมาจ่ายรายหัว' }).toString();
  assert.match(a, /<a class="btn" data-table href="#\/bill\/detail\?t=opFixed">เปิดตาราง OP\/PP เหมาจ่ายรายหัว<\/a>/);
  noRaw(V.billModalActionsHtml({ id: 'x', title: XSS }).toString());
  assert.deepEqual(billFundTable(billBody, 'OP'), { id: 'opFixed', title: 'OP/PP เหมาจ่ายรายหัว' });
  assert.equal(billFundTable(billBody, 'TTM'), null);
  assert.match(readFileSync(new URL('../../web/js/views/bill-dashboard.js', import.meta.url), 'utf8'), /billModalActionsHtml\(billFundTable\(d, code\)\)/);
  assert.match(a, /data-close>ปิด</);
  assert.ok(!V.billModalActionsHtml(null).toString().includes('data-table'));
  const src = readFileSync(new URL('../../web/js/views/bill-dashboard.js', import.meta.url), 'utf8');
  assert.match(src, /querySelector\('\[data-table\]'\)\?\.addEventListener\('click', billTableLinkClick\(close\)\)/);
});

test('เปิดตาราง: a plain click closes the window; Ctrl/Cmd/Shift-click opens a new tab or window and keeps it', () => {
  let n = 0;
  const h = V.billTableLinkClick(() => { n += 1; });
  h({ ctrlKey: true }); h({ metaKey: true }); h({ shiftKey: true });
  assert.equal(n, 0);
  h({});
  assert.equal(n, 1);
});

test('a table card without a month count says only "ตามตาราง"', () => {
  const s = V.billFundSummaryHtml([{ key: 'table:ktp', label: 'KTP-Claim', name: null, amount: 100, source: 'table', code: null, tableId: 'ktp', months: null, group: 'nhso', pct: 100 }]).toString();
  assert.match(s, /<span class="src">ตามตาราง<\/span>/);
  assert.ok(!/ตามตาราง ·/.test(s));
});

test('css: data marks use the darker ink of their group; stripe and pill outline set groups apart', () => {
  const css = readFileSync(new URL('../../web/css/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.bill-fund \.bar i\s*\{[^}]*background:\s*var\(--fc-ink/); // ≥4.5:1 on white and on its track, even as a 1% sliver
  assert.match(css, /\.bill-fund::before\s*\{[^}]*height:\s*5px/);
  assert.match(css, /\.bill-fund \.code\s*\{[^}]*box-shadow:\s*inset 0 0 0 1px color-mix\(in srgb, var\(--fc/);
});

test('fund icon: SMT cards by code, table cards by table, กองทุนอื่น by fund name, else the money icon', () => {
  const smt = (code) => billFundIcon({ source: 'smt', code, tableId: null, name: null });
  const table = (tableId, name = null) => billFundIcon({ source: 'table', code: null, tableId, name });
  assert.deepEqual(['IP', 'OP', 'CR', 'PP', 'HD', 'TTM', 'RH', 'DMHT', 'PH', 'HIV', 'LGO', 'มติบอร์ด'].map(smt),
    ['bed', 'stethoscope', 'refund', 'shield-check', 'kidneys', 'leaf', 'wheelchair', 'blood-pressure-cuff', 'public-health-clinic', 'test-tube', 'city-hall', 'meeting-table']);
  assert.deepEqual(['op', 'opFixed', 'ip', 'anc', 'ofc', 'lgo', 'telemed', 'kidney', 'rh', 'hcDrug', 'ktp', 'moph'].map((t) => table(t)),
    ['stethoscope', 'stethoscope', 'bed', 'pregnant-person', 'bank-building', 'city-hall', 'video-conference', 'kidneys', 'wheelchair', 'pill', 'syringe', 'hospital']);
  assert.deepEqual(['ประกันสังคม', 'พรบ.', 'กทม.', 'ขสมก.', 'ครูเอกชน', 'รฟท.'].map((n) => table('other', n)),
    ['health-insurance', 'car', 'city-hall', 'city-bus', 'teacher', 'passenger-train']);
  // a fund this map does not know, and names that are object keys, fall back to the money icon
  for (const c of [smt('DCMH'), smt('constructor'), smt(undefined), table('other', '__proto__'), table('x'), billFundIcon(null)]) assert.equal(c, 'banknote');
  // the same SMT code keeps its icon whichever table it is paired with
  assert.equal(billFundIcon({ source: 'smt', code: 'OP', tableId: 'opFixed', name: 'กองทุนผู้ป่วยนอก' }), 'stethoscope');
});

test('fund icon: every icon the cards can ask for is in the bundled set, outline and accent filled in', () => {
  const all = [...S, ...['IP', 'OP', 'CR', 'PP', 'HD', 'TTM', 'RH', 'DMHT', 'PH', 'HIV', 'LGO', 'มติบอร์ด', 'DCMH'].map((code) => ({ source: 'smt', code })),
    ...['op', 'opFixed', 'ip', 'anc', 'ofc', 'lgo', 'telemed', 'kidney', 'rh', 'hcDrug', 'ktp', 'moph'].map((tableId) => ({ source: 'table', tableId })),
    ...['ประกันสังคม', 'พรบ.', 'กทม.', 'ขสมก.', 'ครูเอกชน', 'รฟท.'].map((name) => ({ source: 'table', tableId: 'other', name }))];
  const names = new Set(all.map(billFundIcon));
  assert.deepEqual([...names].filter((n) => !hasIcon(n)), []);
  for (const n of names) {
    const s = iconSvg(n);
    assert.doesNotMatch(s, /%[anf]|fill="#/i, n); // accent via --icon-accent, never a colour fixed in the shape
    assert.match(s, /^<svg [^>]*viewBox="0 0 24 24"/, n);
  }
});

test('section: the fund icon follows the fund code, decorative, the code still escaped', () => {
  const s = V.billFundSummaryHtml(S).toString();
  assert.match(s, /data-code="IP"[^>]*><span class="head"><span class="code">IP<\/span><i data-lucide="bed" class="fund-ic"><\/i><\/span>/);
  assert.match(s, /<span class="code">กองทุนอื่น<\/span><i data-lucide="health-insurance" class="fund-ic"><\/i><\/span><span class="name">ประกันสังคม<\/span>/);
  const x = V.billFundSummaryHtml([{ key: 'smt:x', label: XSS, name: null, amount: 5, source: 'smt', code: XSS, tableId: null, months: null, group: 'nhso', pct: 100 }]).toString();
  noRaw(x);
  assert.match(x, /<i data-lucide="banknote" class="fund-ic"><\/i>/);
  const css = readFileSync(new URL('../../web/css/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.bill-fund \.head\s*\{[^}]*display:\s*inline-flex/);
  assert.match(css, /\.bill-fund \.fund-ic\s*\{[^}]*color:\s*var\(--fc-ink/);
});

test('OFC card carries the fund name under its code; the key and the other table cards stay as they were', () => {
  const ofc = S.find((c) => c.tableId === 'ofc');
  assert.equal(ofc.key, 'table:ofc');
  assert.equal(ofc.name, 'สิทธิสวัสดิการรักษาพยาบาลข้าราชการ');
  assert.equal(ofc.label, 'OFC');
  assert.equal(S.find((c) => c.key === 'table:lgo').name, null);
  const s = V.billFundSummaryHtml([ofc]).toString();
  assert.match(s, /<span class="code">OFC<\/span>.*<span class="name">สิทธิสวัสดิการรักษาพยาบาลข้าราชการ<\/span>/s);
});
