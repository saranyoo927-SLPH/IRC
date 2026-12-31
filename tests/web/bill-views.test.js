import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { billBody as rawBody } from '../fixtures/bill.js';
import { loadGas, plain } from '../helpers/gas.js';

const { ctx: G } = loadGas();
const billBody = plain(G.billClean_(JSON.parse(JSON.stringify(rawBody)))); // hub-shaped, as erp.billing returns it

globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location ??= { hash: '#/bill', hostname: 'example.org' };

const M = await import('../../web/js/bill/model.js');
const { billFundSummary } = await import('../../web/js/bill/summary.js');
const V = await import('../../web/js/views/bill-dashboard.js');
const { MODULES, navFor } = await import('../../web/js/nav.js');

const clone = (o) => JSON.parse(JSON.stringify(o));
const XSS = '<img src=x onerror=alert(1)>';
const noRaw = (s) => { assert.ok(!s.includes('<img'), 'raw <img'); assert.ok(s.includes('&lt;img'), 'escaped'); };

test('billHeroTiles: 7 tiles from codes', () => {
  const d = clone(billBody);
  d.smt.byFund.push({ code: 'PP', name: 'x', remain: 300 }); // total remain 3000
  d.smt.byFund.forEach((f) => { f.remain *= 1000; });
  d.pivot.totalAmount = 4500000;
  const t = M.billHeroTiles(d);
  assert.equal(t.length, 7);
  assert.match(t[0].label, /SMT/);
  assert.equal(t[0].value, '฿3,000');
  assert.equal(t[1].value, '2');
  assert.equal(t[2].value, '30');
  assert.match(t[3].value, /ล้านบาท/);
  assert.equal(t[3].value, '4.50 ล้านบาท');
  assert.equal(t[4].value, '0.70 ล้านบาท');
  assert.match(t[4].sub, /23\.33%/);
  assert.match(t[5].sub, /66\.67%/);
  assert.match(t[6].sub, /10\.00%/);
});

test('billHeroTiles: OP/IP/PP fall back to pivot fund names when no code', () => {
  const d = clone(billBody);
  d.smt.byFund = [{ code: 'ZZ', name: 'z', remain: 1000 }];
  d.pivot.funds.push({ name: 'กองทุนสร้างเสริมสุขภาพ', amount: 500000, count: 1 });
  d.pivot.funds[0].amount = 1000000; d.pivot.funds[1].amount = 3000000;
  const t = M.billHeroTiles(d);
  assert.equal(t[4].value, '1.00 ล้านบาท'); // OP from pivot name
  assert.equal(t[5].value, '3.00 ล้านบาท');
  assert.equal(t[6].value, '0.50 ล้านบาท');
});

test('billHeroTiles: absent sections show dash, never 0', () => {
  const t = M.billHeroTiles({ pivot: null, pivotMap: null, smt: { summary: null, byFund: [], byMonth: [] } });
  assert.equal(t.length, 7);
  for (const x of t) { assert.ok(!/^0$|^฿0$/.test(x.value), x.label); }
  assert.equal(t[0].value, '—');
});

test('billFundCards: names from pivotMap, pct sums to 100', () => {
  const d = clone(billBody);
  const c = M.billFundCards(d);
  assert.deepEqual(c.map((x) => x.code), ['OP', 'IP']);
  assert.equal(c[0].name, 'กองทุนผู้ป่วยนอก');
  assert.equal(c[1].name, 'IP');
  assert.ok(Math.abs(c.reduce((a, x) => a + x.pct, 0) - 100) <= 0.1);
  assert.deepEqual(M.billFundCards({ smt: null }), []);
});

test('billFundMonthly: per-code sources', () => {
  const d = clone(billBody);
  assert.deepEqual(M.billFundMonthly(d, 'OP'), { labels: ['ต.ค. 69'], values: [-100], source: 'fund' }); // OP เหมาจ่ายรายหัว items
  assert.deepEqual(M.billFundMonthly(d, 'IP'), { labels: ['ต.ค. 69', 'พ.ย. 69', 'ธ.ค. 69'], values: [90, 90, 90], source: 'fund' });
  assert.equal(M.billFundMonthly(d, 'TTM'), null); // TTM = แพทย์แผนไทย, never the Telemedicine table; fixture has no SMT TTM
  assert.deepEqual(M.billFundMonthly(d, 'RH'), { labels: ['ต.ค. 69'], values: [70], source: 'fund' });
  assert.deepEqual(M.billFundMonthly(d, 'LGO'), { labels: ['ต.ค. 69'], values: [6], source: 'fund' });
  assert.equal(M.billFundMonthly(d, 'HD'), null); // kidney.months empty, no byFund.HD
  assert.deepEqual(M.billFundMonthly(d, 'ZZ'), null);
  d.smt.byMonth.forEach((m) => { m.byFund.PP = 5; });
  assert.deepEqual(M.billFundMonthly(d, 'PP'), { labels: ['ต.ค. 69', 'พ.ย. 69'], values: [5, 5], source: 'smt' });
  d.smt.byMonth[0].byFund.TTM = 12;
  assert.deepEqual(M.billFundMonthly(d, 'TTM'), { labels: ['ต.ค. 69', 'พ.ย. 69'], values: [12, 0], source: 'smt' });
});

test('billFundMonthly: IP falls back to compBeforeCut; all-zero SMT series is null', () => {
  const d = clone(billBody);
  d.ip.months[0].compAfterCut = 0; d.ip.months[0].compBeforeCut = 500;
  assert.equal(M.billFundMonthly(d, 'IP').values[0], 500);
  d.smt.byMonth.forEach((m) => { m.byFund.PP = 0; });
  assert.equal(M.billFundMonthly(d, 'PP'), null);
});

test('modal subtitle names SMT transfers when the series comes from SMT', () => {
  const smt = V.billFundModalHtml({ code: 'PP', monthly: { labels: ['a'], values: [1], source: 'smt' } }).toString();
  assert.match(smt, /ยอดโอน SMT/);
  const own = V.billFundModalHtml({ code: 'IP', monthly: { labels: ['a'], values: [1], source: 'fund' } }).toString();
  assert.ok(!own.includes('ยอดโอน SMT'));
});

test('billFundMonthly: never estimates by proportion', () => {
  const d = clone(billBody);
  d.smt.byMonth.forEach((m) => { delete m.byFund; });
  assert.equal(M.billFundMonthly(d, 'PP'), null);
  assert.equal(M.billFundMonthly(d, 'OP').values.length, 1); // OP เหมาจ่ายรายหัว: one dated row in the fixture
  d.opFixed = null;
  assert.equal(M.billFundMonthly(d, 'OP'), null);
  assert.equal(M.billFundMonthly({}, 'IP'), null);
});

test('billFundStats and billSmtSeries', () => {
  assert.deepEqual(M.billFundStats([10, 30, 20]), { total: 60, max: 30, min: 10, avg: 20 });
  assert.equal(M.billFundStats([]), null);
  assert.deepEqual(M.billSmtSeries(clone(billBody)), {
    labels: ['ต.ค. 69', 'พ.ย. 69'], amount: [1000, 3000], deferred: [100, 100], deducted: [50, 50], remain: [850, 2150],
  });
  assert.deepEqual(M.billSmtSeries({}).labels, []);
});

test('billDqNote and billFyNote', () => {
  const d = clone(billBody);
  d.smt.quality = { duplicateCount: 2, duplicateNet: 123.45, codeFixedCount: 3 };
  const n = M.billDqNote(d);
  assert.match(n, /แถวซ้ำ 2 แถว/);
  assert.match(n, /123\.45 บาท/);
  assert.match(n, /แก้รหัส 3 รายการ/);
  assert.match(n, /รอดำเนินการ 2 รายการ/);
  assert.equal(M.billDqNote({ smt: { quality: { duplicateCount: 0, duplicateNet: 0, codeFixedCount: 0 }, summary: { heldPendingCount: 0 } } }), '');
  assert.equal(M.billDqNote({}), '');
  assert.equal(M.billFyNote(2570, 2570), '');
  assert.equal(M.billFyNote(2570, null), '');
  assert.equal(M.billFyNote(2570, 2569), 'ข้อมูลที่ได้เป็นของปีงบ 2569');
});

test('html: hostile fund names are escaped in tiles, cards and modal', () => {
  const d = clone(billBody);
  d.pivotMap.mappings[0].mainFund = XSS;
  d.pivot.funds[0].name = XSS;
  d.smt.byFund[0].name = XSS;
  d.smt.byFund[0].code = XSS;
  noRaw(V.billFundSummaryHtml(billFundSummary(d)).toString());
  assert.ok(!V.billTilesHtml(M.billHeroTiles(d)).toString().includes('<img')); // tiles carry no upstream text
  noRaw(V.billFundModalHtml({ code: 'OP', name: XSS, monthly: { labels: [XSS], values: [1] } }).toString());
});

test('hero tiles: the figure scales with its tile and stays on one line (฿39,493,244.97 overflowed a 272px tile)', () => {
  const out = V.billTilesHtml(M.billHeroTiles(clone(billBody))).toString();
  assert.ok(out.startsWith('<div class="kpi-grid bill-kpi">'));
  // the fund modal's ยอดรวม/สูงสุด/ต่ำสุด tiles overflowed the same way on a 560–760px screen
  assert.match(V.billFundModalHtml({ code: 'OP', monthly: { labels: ['ต.ค.'], values: [11000000] } }).toString(), /<div class="kpi-grid bill-kpi">/);
  const css = readFileSync(new URL('../../web/css/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.bill-kpi\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(min\(100%,\s*300px\)/);
  assert.match(css, /\.bill-kpi \.kpi-tile\s*\{[^}]*container-type:\s*inline-size/);
  assert.match(css, /\.bill-kpi \.kpi-tile \.v\s*\{[^}]*font-size:\s*clamp\(16px,[^;]*cqi[^;]*,\s*30px\)/);
  assert.match(css, /\.bill-kpi \.kpi-tile \.v\s*\{[^}]*white-space:\s*nowrap/);
});

test('modal without data says so', () => {
  const s = V.billFundModalHtml({ code: 'OP', name: 'x', monthly: null }).toString();
  assert.match(s, /ยังไม่มีข้อมูลรายเดือนของกองทุนนี้/);
  assert.ok(!s.includes('<canvas'));
});

test('fund cards: data-code, no inline handlers', () => {
  const s = V.billFundSummaryHtml(billFundSummary(clone(billBody))).toString();
  assert.match(s, /data-code="OP"/);
  assert.ok(!/onclick|onerror=|javascript:/i.test(s));
  const src = readFileSync(new URL('../../web/js/views/bill-dashboard.js', import.meta.url), 'utf8');
  assert.ok(!/onclick\s*=/.test(src));
  assert.match(src, /addEventListener\('click'/);
  assert.match(src, /closest\('\[data-code\]'\)/);
});

test('nav: BILL live with three extras under one submenu', () => {
  const b = MODULES.find((m) => m.code === 'BILL');
  assert.equal(b.live, true);
  assert.deepEqual(b.sub, { label: 'Claim Center', icon: 'money-growth' });
  assert.deepEqual(b.routes, { dashboard: '#/bill' });
  assert.deepEqual(b.extra, [
    { label: 'ตารางรายกองทุน', href: '#/bill/detail', cap: 'view.summary', icon: 'list-checks' },
    { label: 'รายงานผู้บริหาร (AI/Word)', href: '#/bill/report', cap: 'view.reports', icon: 'file-text' },
    { label: 'อัปเดตจาก สปสช.', href: '#/bill/nhso', cap: 'admin', icon: 'upload' },
  ]);
  const items = navFor(['view.summary']).flatMap((g) => g.items);
  assert.equal(items.find((i) => i.href === '#/bill').locked, false);
  assert.equal(items.find((i) => i.href === '#/bill/report').locked, true);
  items.filter((i) => i.href.startsWith('#/bill')).forEach((i) => assert.equal(i.parent, 'Claim Center', i.href));
});

test('BILL dashboard head: group chip stays, title is the module title', () => {
  const b = MODULES.find((m) => m.code === 'BILL');
  assert.equal(b.title, 'รายงานการเรียกเก็บชดเชยค่าบริการทางการแพทย์');
  const dash = readFileSync(new URL('../../web/js/views/bill-dashboard.js', import.meta.url), 'utf8');
  assert.ok(dash.includes(`pageHead({ eyebrow: '${b.group}', title: '${b.title}',`));
});

test('billHeroTiles: fund total tile carries the unit, no developer jargon', () => {
  const t = M.billHeroTiles(clone(billBody));
  assert.equal(t[3].label, 'ยอดรวมกองทุน');
  assert.ok(!t.some((x) => /node/i.test(x.label)));
});

test('billDqNote: released held amount shown only when non-zero', () => {
  const d = clone(billBody);
  assert.match(M.billDqNote(d), /ชะลอแล้วโอนภายหลัง 70 บาท/);
  d.smt.summary.heldReleased = 0;
  assert.ok(!M.billDqNote(d).includes('ชะลอแล้วโอนภายหลัง'));
});

test('views: no back link to the dashboard on the report page; fund modal has a data-close button; detail error path clears aria-busy', () => {
  const rep = readFileSync(new URL('../../web/js/views/bill-report.js', import.meta.url), 'utf8');
  assert.ok(!/actions\s*:/.test(rep) && !rep.includes('แดชบอร์ด'));
  const dash = readFileSync(new URL('../../web/js/views/bill-dashboard.js', import.meta.url), 'utf8');
  assert.match(dash, /data-close/);
  assert.match(dash, /querySelector\('\[data-close\]'\)\.addEventListener\('click', close\)/);
  // The close button sits below the chart and stats: focusing it would open the modal scrolled to the bottom.
  assert.match(dash, /focus: 'title'/);
  const det = readFileSync(new URL('../../web/js/views/bill-detail.js', import.meta.url), 'utf8');
  const catchPart = det.slice(det.indexOf('} catch (err) {'));
  assert.match(catchPart, /removeAttribute\('aria-busy'\)/);
});

test('billFundMonthly: OP sums OP เหมาจ่ายรายหัว by month, so the chart adds up to the card and its linked table', () => {
  const d = clone(billBody);
  d.opFixed.items = [
    { month: 'ต.ค. 69', item: 'รับโอน', amount: 500, note: '' },
    { month: '', item: 'ไม่มีเดือน', amount: 7, note: '' },
    { month: 'ต.ค. 69', item: 'หักคืน', amount: -100, note: '' },
    { month: 'พ.ย. 69', item: 'รับโอน', amount: 300, note: '' },
  ];
  // undated rows are kept in their own bar, last, so the bars still add up to the table's net
  assert.deepEqual(M.billFundMonthly(d, 'OP'), { labels: ['ต.ค. 69', 'พ.ย. 69', 'ไม่ระบุเดือน'], values: [400, 300, 7], source: 'fund' });
  d.opFixed.items = [];
  assert.deepEqual(M.billFundMonthly(d, 'OP'), { labels: ['ต.ค. 69', 'พ.ย. 69'], values: [300, 400], source: 'smt' }); // no rows: SMT byFund.OP
  d.opFixed = null;
  assert.equal(M.billFundMonthly(d, 'OP').source, 'smt');
});
