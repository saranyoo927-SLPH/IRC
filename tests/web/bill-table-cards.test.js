import { test } from 'node:test';
import assert from 'node:assert/strict';
import { billBody as rawBody } from '../fixtures/bill.js';
import { loadGas, plain } from '../helpers/gas.js';

const { ctx: G } = loadGas();
const billBody = plain(G.billClean_(JSON.parse(JSON.stringify(rawBody)))); // hub-shaped, as erp.billing returns it

globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location ??= { hash: '#/bill', hostname: 'example.org' };

const { billTables, billTableCards } = await import('../../web/js/bill/tables.js');
const V = await import('../../web/js/views/bill-dashboard.js');

const clone = (o) => JSON.parse(JSON.stringify(o));
const XSS = '<img src=x onerror=alert(1)>';
const noRaw = (s) => { assert.ok(!s.includes('<img'), 'raw <img'); assert.ok(s.includes('&lt;img'), 'escaped'); };
const cards = billTableCards(billTables(billBody));
const by = (id, name = null) => cards.find((c) => c.id === id && c.name === name);

test('one card per fund table, amounts equal the table total rows', () => {
  assert.equal(cards.length, 18);
  assert.deepEqual(cards.slice(0, 6).map((c) => c.id), ['opFixed', 'kidney', 'ip', 'moph', 'op', 'ktp']);
  const amt = Object.fromEntries(cards.filter((c) => c.id !== 'other').map((c) => [c.id, c.amount]));
  assert.deepEqual(amt, { opFixed: 400, kidney: 300, ip: 270, moph: 200, op: 135, ktp: 100, hcDrug: 90, rh: 70, telemed: 50, anc: 45, ofc: 6, lgo: 6 });
  assert.equal(by('ip').group, 'IP รายเดือน');
  assert.equal(by('ip').name, null);
});

test('other funds split into one card per column, summing to the รวม column', () => {
  const other = cards.filter((c) => c.id === 'other');
  assert.deepEqual(other.map((c) => [c.name, c.amount]), [['รฟท.', 6], ['ครูเอกชน', 5], ['ขสมก.', 4], ['กทม.', 3], ['พรบ.', 2], ['ประกันสังคม', 1]]);
  assert.ok(other.every((c) => c.group === 'กองทุนอื่น'));
  assert.equal(other.reduce((a, c) => a + c.amount, 0), billTables(billBody).find((t) => t.id === 'other').total.total);
});

test('pct sums to 100 and months count only non-zero months', () => {
  assert.ok(Math.abs(cards.reduce((a, c) => a + c.pct, 0) - 100) < 0.01);
  assert.equal(by('op').months, 3);
  assert.equal(by('kidney').months, null); // items table, no month column
  assert.equal(by('ktp').months, null);
  const d = clone(billBody);
  d.otherFunds.months.push({ month: 'พ.ย. 69', sso: 0, prb: 5, bkk: 0, bmta: 0, teacher: 0, srt: 0, total: 5 });
  const c2 = billTableCards(billTables(d));
  assert.equal(c2.find((c) => c.name === 'ประกันสังคม').months, 1);
  assert.equal(c2.find((c) => c.name === 'พรบ.').months, 2);
});

test('zero or absent funds get no card; IP falls back to compBeforeCut', () => {
  const d = clone(billBody);
  d.telemed = { summary: { totalCount: 0, totalComp: 0 }, months: [{ month: 'ต.ค. 69', count: 0, comp: 0 }] };
  d.otherFunds.months[0].bmta = 0; d.otherFunds.summary.totalBmta = 0;
  d.ip.months.forEach((m) => { m.compAfterCut = 0; }); d.ip.summary.totalCompAfter = 0;
  const c = billTableCards(billTables(d));
  assert.ok(!c.some((x) => x.id === 'telemed'));
  assert.ok(!c.some((x) => x.name === 'ขสมก.'));
  assert.equal(c.find((x) => x.id === 'ip').amount, 300);
  assert.equal(c.find((x) => x.id === 'ip').months, 3);
});

test('OP sums money columns, null-safe', () => {
  const op = { id: 'op', title: 'OP รายเดือน', columns: [{ key: 'month', kind: 'text' }, { key: 'totalCases', kind: 'int' }, { key: 'a', kind: 'baht' }, { key: 'b', kind: 'baht' }],
    rows: [{ month: 'ต.ค. 69', totalCases: 9, a: 10, b: null }], total: { month: 'รวม', totalCases: 9, a: 10, b: null } };
  assert.equal(billTableCards([op])[0].amount, 10);
  assert.deepEqual(billTableCards([{ ...op, total: { month: 'รวม', a: null, b: null } }]), []);
});

test('negative amount has no pct', () => {
  const d = clone(billBody);
  d.opFixed.net = -50;
  const c = billTableCards(billTables(d));
  assert.equal(c.find((x) => x.id === 'opFixed').amount, -50);
  assert.equal(c.find((x) => x.id === 'opFixed').pct, null);
  assert.ok(Math.abs(c.reduce((a, x) => a + (x.pct ?? 0), 0) - 100) < 0.01);
  assert.equal(c.at(-1).id, 'opFixed');
});

test('unknown and non-fund tables are skipped; no cards without fund tables', () => {
  assert.ok(!cards.some((c) => ['ipSum', 'smt', 'pivotMap'].includes(c.id)));
  assert.deepEqual(billTableCards([{ id: 'future', title: 'x', columns: [{ key: 'comp', kind: 'baht' }], rows: [{ comp: 5 }], total: { comp: 5 } }]), []);
  assert.deepEqual(billTableCards(billTables({ smt: clone(billBody.smt), pivotMap: clone(billBody.pivotMap) })), []);
  assert.deepEqual(billTableCards(null), []);
});

test('section: links open the fund tab, figures shown', () => {
  const s = V.billTableSectionHtml(cards).toString();
  assert.match(s, /ยอดชดเชยตามตารางรายกองทุน/);
  assert.match(s, /href="#\/bill\/detail\?t=ip"/);
  assert.equal(s.match(/href="#\/bill\/detail\?t=other"/g).length, 6);
  assert.match(s, /ประกันสังคม/);
  assert.match(s, /฿400/);
  assert.match(s, /· 3 เดือน/);
  assert.ok(!s.includes('data-code'));
  assert.ok(!s.includes('onclick'));
});

test('section hidden when empty', () => { assert.equal(V.billTableSectionHtml([]).toString(), ''); });

test('section escapes text and the link id', () => {
  const s = V.billTableSectionHtml([{ id: 'x"><b', group: XSS, name: XSS, amount: 5, months: null, pct: 100 }]).toString();
  noRaw(s);
  assert.match(s, /t=x%22%3E%3Cb"/);
  assert.ok(!s.includes('เดือน')); // months null → no "· N เดือน"
});

test('an amount with no dated non-zero row shows no month count, never 0', () => {
  const d = clone(billBody);
  d.opFixed.items = [{ month: '', item: 'เหมาจ่ายทดสอบ', amount: -100, note: '' }]; // blank month becomes '—' in the table
  d.telemed.months = [{ month: 'ต.ค. 69', count: 0, comp: 0 }]; // summary 50, every row 0
  const c = billTableCards(billTables(d));
  assert.equal(c.find((x) => x.id === 'opFixed').amount, 400);
  assert.equal(c.find((x) => x.id === 'opFixed').months, null);
  assert.equal(c.find((x) => x.id === 'telemed').amount, 50);
  assert.equal(c.find((x) => x.id === 'telemed').months, null);
  assert.ok(!V.billTableSectionHtml(c).toString().includes('· 0 เดือน'));
});

test('screen readers hear "of the total" right after the %, before the month count', () => {
  const s = V.billTableSectionHtml([{ id: 'ip', group: 'IP รายเดือน', name: null, amount: 5, months: 3, pct: 52.08 }]).toString();
  assert.match(s, /52\.08%<span class="sr-only"> ของยอดรวมทุกกองทุนในตาราง<\/span> · 3 เดือน/);
});

test('OP เหมาจ่าย counts the months of its transfer rows', () => {
  assert.equal(by('opFixed').months, 1);
  const d = clone(billBody);
  d.opFixed.items = [{ month: 'ต.ค. 69', item: 'a', amount: 300, note: '' }, { month: 'ต.ค. 69', item: 'b', amount: 200, note: '' }, { month: 'พ.ย. 69', item: 'c', amount: -100, note: '' }];
  assert.equal(billTableCards(billTables(d)).find((x) => x.id === 'opFixed').months, 2);
});

test('IP with an after-cut total counts only months that have an after-cut figure', () => {
  const d = clone(billBody);
  d.ip.months[2].compAfterCut = 0; // third month not cut yet
  const ip = billTableCards(billTables(d)).find((x) => x.id === 'ip');
  assert.equal(ip.amount, 180); // the table's "ชดเชยหลังหัก" total, not a month-by-month mix with before-cut
  assert.equal(ip.months, 2);
});
