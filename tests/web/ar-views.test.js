import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
globalThis.location = { hash: '#/ar', hostname: 'example.org' };

const { arFilterOptions, arApplyFilters, arTotals, arAgg, arFundTable, arFunnel, arOptionsHtml, arFundTableHtml, parseMonthYear, AGE_ORDER } =
  await import('../../web/js/views/ar-dashboard.js');
const { MODULES, navFor } = await import('../../web/js/nav.js');
const { gaugeChart } = await import('../../web/js/ui/charts.js');

const row = (o) => ({ fn: 'UC', db: 100, cp: 80, pd: 40, ou: 60, md: '1/2569', st: 'ค้างชำระ', ag: '30 วัน', cl: 'รอ REP', ...o });

test('parseMonthYear orders by year then month; unknown is 0', () => {
  assert.ok(parseMonthYear('2/2569') < parseMonthYear('11/2569'));
  assert.ok(parseMonthYear('12/2568') < parseMonthYear('1/2569'));
  assert.equal(parseMonthYear('ไม่ระบุ'), 0);
  assert.equal(parseMonthYear(''), 0);
});

test('arFilterOptions: unique, no ไม่ระบุ, age by AGE_ORDER, month by date', () => {
  assert.deepEqual(AGE_ORDER, ['30 วัน', '90 วัน', 'ไม่เกิน 1 ปี', 'เกิน 1 ปี']);
  const rows = [
    row({ ag: 'เกิน 1 ปี', md: '11/2569', fn: 'SSS' }), row({ ag: 'ต้องตรวจสอบสูตรอายุหนี้', md: '2/2569', fn: 'UC' }),
    row({ ag: '30 วัน', md: '2/2569', fn: 'UC', cl: 'ไม่ระบุ' }), row({ ag: '90 วัน', md: 'ไม่ระบุ', st: 'ไม่ระบุ' }),
  ];
  const o = arFilterOptions(rows);
  assert.deepEqual(o.ag, ['30 วัน', '90 วัน', 'เกิน 1 ปี', 'ต้องตรวจสอบสูตรอายุหนี้']);
  assert.deepEqual(o.md, ['2/2569', '11/2569']);
  assert.deepEqual(o.fn, ['SSS', 'UC']);
  assert.deepEqual(o.st, ['ค้างชำระ']);
  assert.deepEqual(o.cl, ['รอ REP']);
});

test('arApplyFilters: empty filter keeps, each key narrows', () => {
  const rows = [row({}), row({ fn: 'SSS', ag: '90 วัน' })];
  assert.equal(arApplyFilters(rows, {}).length, 2);
  assert.equal(arApplyFilters(rows, { fn: 'SSS' }).length, 1);
  assert.equal(arApplyFilters(rows, { fn: 'SSS', ag: '30 วัน' }).length, 0);
});

test('arTotals: sums, 1-decimal percents, zero divisor gives null', () => {
  const t = arTotals([row({ db: 300, cp: 200, pd: 50, ou: 100 }), row({ db: 0, cp: 0, pd: 0, ou: 0 })]);
  assert.deepEqual(t, { db: 300, cp: 200, pd: 50, ou: 100, count: 2, pComp: 66.7, pPaid: 25, pOut: 33.3 });
  const z = arTotals([row({ db: 0, cp: 0, pd: 0, ou: 0 })]);
  assert.equal(z.pComp, null); assert.equal(z.pPaid, null); assert.equal(z.pOut, null);
  assert.equal(arTotals([]).count, 0);
});

test('arAgg: sorted by outstanding desc, limit', () => {
  const rows = [row({ fn: 'A', ou: 5 }), row({ fn: 'B', ou: 50 }), row({ fn: 'A', ou: 30 }), row({ fn: 'C', ou: 1 })];
  const a = arAgg(rows, 'fn');
  assert.deepEqual(a.map((x) => [x.name, x.ou, x.count]), [['B', 50, 1], ['A', 35, 2], ['C', 1, 1]]);
  assert.equal(arAgg(rows, 'fn', 2).length, 2);
});

test('arFundTable: fund rows then total row, rate = pd/cp', () => {
  const t = arFundTable([row({ fn: 'A', cp: 200, pd: 50, ou: 10 }), row({ fn: 'B', cp: 0, pd: 0, ou: 90 })]);
  assert.equal(t.rows.length, 2);
  assert.equal(t.rows[0].name, 'B');
  assert.equal(t.rows[0].rate, null);
  assert.equal(t.rows[1].rate, 25);
  assert.equal(t.total.name, 'รวมทั้งหมด');
  assert.equal(t.total.count, 2);
  assert.equal(t.total.ou, 100);
  assert.equal(t.total.rate, 25);
});

test('arFunnel: min width 5%, widest 100%', () => {
  const f = arFunnel({ db: 1000, cp: 500, pd: 1, ou: 0 });
  assert.deepEqual(f.map((x) => x.width), [100, 50, 5, 5]);
  assert.deepEqual(f.map((x) => x.label), ['เรียกเก็บ', 'ประมาณการชดเชย', 'รับชดเชย', 'คงเหลือ']);
  assert.ok(arFunnel({ db: 0, cp: 0, pd: 0, ou: 0 }).every((x) => x.width === 5));
});

test('escaping: hostile fund name is escaped in options and table', () => {
  const evil = '<img src=x onerror=alert(1)>"\'';
  const o = arOptionsHtml([evil]).toString();
  assert.ok(!o.includes('<img'));
  assert.ok(o.includes('&lt;img'));
  assert.match(o, /value="&lt;img src=x onerror=alert\(1\)&gt;&quot;&#39;"/);
  const tb = arFundTableHtml(arFundTable([row({ fn: evil })])).toString();
  assert.ok(!tb.includes('<img'));
  assert.ok(tb.includes('&lt;img'));
});

test('gaugeChart without Chart.js returns null', () => {
  assert.equal(gaugeChart({}, 50), null);
});

test('nav: AR is live with dashboard route', () => {
  const ar = MODULES.find((m) => m.code === 'AR');
  assert.equal(ar.live, true);
  assert.deepEqual(ar.routes, { dashboard: '#/ar' });
  const item = navFor(['view.summary']).flatMap((g) => g.items).find((i) => i.href === '#/ar');
  assert.equal(item.locked, false);
});

test('fmtDateTimeBE: Bangkok time with Buddhist year', async () => {
  const { fmtDateTimeBE } = await import('../../web/js/format.js');
  assert.equal(fmtDateTimeBE('2026-12-17T18:30:00.000Z'), '18/12/2569 01:30');
  assert.equal(fmtDateTimeBE('garbage'), '—');
  assert.equal(fmtDateTimeBE(undefined), '—');
});

test('arAsOfBE: CE year in d/m/yyyy becomes BE, BE and other text stay', async () => {
  const { arAsOfBE } = await import('../../web/js/views/ar-dashboard.js');
  assert.equal(arAsOfBE('17/12/2026 12:08'), '17/12/2569 12:08');
  assert.equal(arAsOfBE('16/12/2569'), '16/12/2569');
  assert.equal(arAsOfBE('x'), 'x');
  assert.equal(arAsOfBE('15/12/2026'), '15/12/2569'); // the irc-mode asOf (M8)
});
