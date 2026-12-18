import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
globalThis.location = { hash: '#/inst', hostname: 'example.org' };

const { instCartRows, instDashTiles, instShortLabel, instMonthLabel, INST_RIGHTS } = await import('../../web/js/inst/calc.js');
const { instTableRowsHtml } = await import('../../web/js/views/inst-table.js');
const { instSearchRowsHtml, instCartHtml } = await import('../../web/js/views/inst-calc.js');
const { MODULES, navFor } = await import('../../web/js/nav.js');

const BAD = '<img src=x onerror=alert(1)>';
const item = (o) => ({ code: 'A1', name: 'อุปกรณ์ทดสอบ', unitcost: 1000, ofc: 800, ucs: 1500, lgo: 0, bkk: 0, bmt: 0, nhs: 0, sss: 0, ...o });

test('instCartRows: covered capped by price, excess never negative, qty multiplies', () => {
  const r = instCartRows([{ ...item(), qty: 2 }], 'ofc');
  assert.deepEqual(r.rows, [{ code: 'A1', name: 'อุปกรณ์ทดสอบ', qty: 2, cost: 2000, covered: 1600, excess: 400 }]);
  assert.deepEqual(r.totals, { qty: 2, cost: 2000, covered: 1600, excess: 400 });
});

test('instCartRows: right price above cost gives excess 0, missing right price gives covered 0', () => {
  const hi = instCartRows([{ ...item(), qty: 3 }], 'ucs');
  assert.equal(hi.rows[0].excess, 0);
  assert.equal(hi.rows[0].covered, 4500);
  const none = instCartRows([{ ...item(), qty: 1 }], 'lgo');
  assert.equal(none.rows[0].covered, 0);
  assert.equal(none.rows[0].excess, 1000);
});

test('instCartRows: totals add up; empty cart gives zero totals and no rows', () => {
  const r = instCartRows([{ ...item(), qty: 1 }, { ...item({ code: 'B2', unitcost: 500, ofc: 500 }), qty: 4 }], 'ofc');
  assert.deepEqual(r.totals, { qty: 5, cost: 3000, covered: 2800, excess: 200 });
  assert.deepEqual(instCartRows([], 'ofc'), { rows: [], totals: { qty: 0, cost: 0, covered: 0, excess: 0 } });
  assert.deepEqual(INST_RIGHTS, ['ucs', 'ofc', 'lgo', 'bkk', 'bmt', 'nhs', 'sss']);
});

test('instDashTiles: four tiles, null gives none', () => {
  assert.deepEqual(instDashTiles(null), []);
  const t = instDashTiles({ opCount: 1200, opComp: 345678.5, ipCount: 30, ipComp: 99000 });
  assert.equal(t.length, 4);
  assert.deepEqual(t.map((x) => x.label), ['รวมจำนวนครั้ง OP', 'ยอดชดเชย OP (บาท)', 'รวมจำนวนครั้ง IP', 'ยอดชดเชย IP (บาท)']);
  assert.equal(t[0].value, '1,200');
  assert.ok(t.every((x) => x.icon && x.st && x.sub !== undefined));
});

test('instShortLabel cuts at 30 characters with an ellipsis', () => {
  assert.equal(instShortLabel('สั้น'), 'สั้น');
  assert.equal(instShortLabel('x'.repeat(30)), 'x'.repeat(30));
  assert.equal(instShortLabel('x'.repeat(31)), 'x'.repeat(30) + '…');
});

test('instMonthLabel: the legacy month cell (a date sent as ISO text) reads as a Thai month', () => {
  // The legacy sheet types B.E. years and its script runs on Pacific time: 1 Oct is 07:00Z, 1 Jan is 08:00Z.
  assert.equal(instMonthLabel('2568-10-01T07:00:00.000Z'), 'ต.ค. 2568');
  assert.equal(instMonthLabel('2569-01-01T08:00:00.000Z'), 'ม.ค. 2569');
  // Midnight in Bangkok is 17:00Z the day before; it is still the 1st's month.
  assert.equal(instMonthLabel('2568-09-30T17:00:00.000Z'), 'ต.ค. 2568');
  // A C.E. year gets 543 added.
  assert.equal(instMonthLabel('2025-10-01T07:00:00.000Z'), 'ต.ค. 2568');
  // Text labels and anything unreadable are shown as given.
  assert.equal(instMonthLabel('ต.ค.69'), 'ต.ค.69');
  assert.equal(instMonthLabel('9999-99-99T99:99:99.999Z'), '9999-99-99T99:99:99.999Z');
  assert.equal(instMonthLabel(''), '');
  assert.equal(instMonthLabel(null), '');
});

test('reference table escapes device name, code, category and unit', () => {
  const out = instTableRowsHtml([{ code: BAD, name: BAD, cat: BAD, unit: BAD, ofc: 1, ucs: 2, lgo: 3, bkk: 4, bmt: 5, nhs: 6, sss: 7 }]).toString();
  assert.ok(!out.includes('<img'));
  assert.ok(out.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.equal((out.match(/<td/g) || []).length, 11);
});

test('search results escape code and name; button carries an index only', () => {
  const out = instSearchRowsHtml([item({ code: BAD, name: BAD })]).toString();
  assert.ok(!out.includes('<img'));
  assert.ok(out.includes('data-add="0"'));
});

test('cart escapes code and name and shows totals', () => {
  const out = instCartHtml([{ ...item({ code: BAD, name: BAD }), qty: 2 }], 'ofc').toString();
  assert.ok(!out.includes('<img'));
  assert.ok(out.includes('&lt;img'));
  assert.ok(out.includes('data-rm="0"'));
  assert.ok(out.includes('<tfoot>'));
  assert.ok(instCartHtml([], 'ofc').toString().includes('ยังไม่มีรายการ'));
});

test('INST is live with the six extra pages', () => {
  const m = MODULES.find((x) => x.code === 'INST');
  assert.equal(m.live, true);
  assert.deepEqual(m.routes, { dashboard: '#/inst' });
  assert.deepEqual(m.extra.map((x) => [x.href, x.cap, x.icon]), [
    ['#/inst/calc', 'view.summary', 'calculator'],
    ['#/inst/table', 'view.summary', 'table'],
    ['#/inst/verify', 'view.individual', 'file-search'],
    ['#/inst/audit', 'view.individual', 'shield-check'],
    ['#/inst/report', 'view.reports', 'bar-chart-3'],
    ['#/inst/sync', 'inst.price.edit', 'refresh-cw'],
  ]);
  assert.deepEqual(m.extra.map((x) => x.label), ['ประมาณราคาตามสิทธิ', 'ตารางอ้างอิงราคา', 'วิเคราะห์ Excel รายคน', 'ตรวจกลุ่มรายเดือน', 'รายงานการใช้อุปกรณ์', 'ซิงก์ราคาตามประกาศ']);
  const items = navFor(['view.summary']).flatMap((g) => g.items).filter((i) => i.href.startsWith('#/inst'));
  assert.equal(items.length, 7);
  assert.equal(items.find((i) => i.href === '#/inst/sync').locked, true);
  assert.equal(items.find((i) => i.href === '#/inst/calc').locked, false);
});

test('instReportRowsHtml / instReportTotals: empty result is a message row and blank totals, not zeros', async () => {
  const { instReportRowsHtml, instReportTotals } = await import('../../web/js/views/inst-report.js');
  assert.ok(instReportRowsHtml([]).toString().includes('ไม่พบข้อมูลตามเงื่อนไขที่เลือก'));
  assert.deepEqual(instReportTotals([]), { qty: '', total: '' });
  assert.deepEqual(instReportTotals([{ qty: 2, total: 100 }, { qty: 1, total: 50 }]), { qty: '3', total: '150' });
});

test('instAuditView: empty hub result shows a message and hides the AI button; partial result shows x of y; BE date', async () => {
  const { instAuditView, instAuditRowsHtml } = await import('../../web/js/views/inst-audit.js');
  const empty = instAuditView(5, [], false);
  assert.equal(empty.aiHidden, true);
  assert.equal(empty.count, 'ตรวจได้ 0 จาก 5 ราย');
  assert.ok(empty.bodyHtml.toString().includes('ไม่มีผลการตรวจ'));
  const p = { an: '990001', hn: '990002', date: 45658, rightStr: 'UCS', mappedRight: 'ucs', totalClaim: 10, status: 'ปกติ', mismatchCount: 0 };
  const part = instAuditView(3, [p], true);
  assert.equal(part.aiHidden, false);
  assert.equal(part.count, 'ตรวจได้ 1 จาก 3 ราย');
  assert.ok(instAuditRowsHtml([p], true).toString().includes('01/01/2568'));
  assert.ok(!instAuditRowsHtml([p], true).toString().includes('45658'));
});
