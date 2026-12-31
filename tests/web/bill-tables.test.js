import { test } from 'node:test';
import assert from 'node:assert/strict';
import { billBody as rawBody } from '../fixtures/bill.js';
import { loadGas, plain } from '../helpers/gas.js';

const { ctx: G } = loadGas();
const billBody = plain(G.billClean_(JSON.parse(JSON.stringify(rawBody))));

globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location ??= { hash: '#/bill/detail', hostname: 'example.org' };

const { billTables, billTableCards, billSelectTable, billHasData } = await import('../../web/js/bill/tables.js');
const { billFundMonthly } = await import('../../web/js/bill/model.js');
const V = await import('../../web/js/views/bill-detail.js');

const clone = (o) => JSON.parse(JSON.stringify(o));
const XSS = '<img src=x onerror=alert(1)>';
const byId = (ts, id) => ts.find((t) => t.id === id);

test('billTables: 16 sets in legacy order, empty ones omitted', () => {
  const ts = billTables(billBody);
  assert.deepEqual(ts.map((t) => t.id), ['op', 'opFixed', 'ip', 'ipSum', 'anc', 'ofc', 'lgo', 'telemed', 'kidney', 'rh', 'hcDrug', 'other', 'ktp', 'moph', 'smt', 'pivotMap']);
  const d = clone(billBody);
  d.op = null; d.telemed.months = []; d.pivotMap = null;
  assert.deepEqual(billTables(d).map((t) => t.id).slice(0, 2), ['opFixed', 'ip']);
  assert.ok(!billTables(d).some((t) => t.id === 'telemed' || t.id === 'pivotMap'));
  assert.deepEqual(billTables(null), []);
  assert.deepEqual(billTables({}), []);
});

test('OP/IP totals equal the sum of rows; ratios have no total', () => {
  const ts = billTables(billBody);
  const op = byId(ts, 'op');
  assert.equal(op.total.totalCases, 10 + 11 + 12);
  assert.equal(op.total.thalassemia, 27); // summed even though totalTlm is present: rows are the source
  const ip = byId(ts, 'ip');
  assert.equal(ip.total.compAfterCut, 270);
  assert.equal(ip.total.compBeforeCut, 300);
  assert.equal(ip.total.laborCut, 30);
  assert.equal(ip.total.pctNotPassed, undefined);
  assert.equal(ip.total.baseRate, undefined);
  assert.ok(ip.columns.some((c) => c.key === 'compBeforeCut') && ip.columns.some((c) => c.key === 'compAfterCut'));
  assert.ok(ip.columns.filter((c) => c.num).length > 5);
});

test('LGO: "รวม" row is dropped and not counted twice', () => {
  const lgo = byId(billTables(billBody), 'lgo');
  assert.equal(lgo.rows.length, 1);
  assert.ok(!lgo.rows.some((r) => r.month === 'รวม'));
  assert.equal(lgo.total.total, 6);
  assert.equal(lgo.total.opComp, 2);
});

test('other funds: total is the sum of the parts, not summary.totalAll', () => {
  const d = clone(billBody);
  d.otherFunds.summary.totalAll = 999999;
  const o = byId(billTables(d), 'other');
  assert.equal(o.total.total, 21);
  assert.equal(o.rows[0].total, 21);
  assert.equal(o.total.teacher, 5);
  // visible part totals add up to the grand total
  const parts = o.columns.filter((c) => !['month', 'total'].includes(c.key)).map((c) => o.total[c.key]);
  assert.equal(parts.reduce((x, y) => x + y, 0), o.total.total);
  // summary null AND every row 0: the column is dropped (hub made those 0s)
  d.otherFunds.summary.totalTeacher = null;
  d.otherFunds.summary.totalSrt = null;
  d.otherFunds.months.forEach((m) => { m.teacher = 0; m.srt = 0; m.total = 4; });
  const o2 = byId(billTables(d), 'other');
  assert.ok(!o2.columns.some((c) => c.key === 'teacher' || c.key === 'srt'));
  assert.equal(o2.total.total, 10);
  // summary null but rows carry values: kept as row sums, still adding up
  d.otherFunds.months[0].teacher = 5;
  const o3 = byId(billTables(d), 'other');
  assert.equal(o3.total.teacher, 5);
  assert.equal(o3.total.total, 15);
});

test('RH: trailing zero months are cut', () => {
  const d = clone(billBody);
  d.rh.months = ['ต.ค. 69', 'พ.ย. 69', 'ธ.ค. 69', 'ม.ค. 70', 'ก.พ. 70'].map((month, i) => ({ month, comp: [10, 0, 20, 0, 0][i] }));
  d.rh.summary.totalComp = 0;
  const rh = byId(billTables(d), 'rh');
  assert.deepEqual(rh.rows.map((r) => r.month), ['ต.ค. 69', 'พ.ย. 69', 'ธ.ค. 69']);
  assert.equal(rh.total.comp, 30);
  assert.match(rh.columns[1].label, /SMT/);
  d.rh.months = [];
  assert.ok(!byId(billTables(d), 'rh'));
});

test('kidney: months first (legacy), items only when there are no months', () => {
  const d = clone(billBody);
  assert.equal(byId(billTables(d), 'kidney').columns[0].key, 'code'); // fixture months are empty
  d.kidney.months = [{ month: 'ต.ค. 69', count: 2, comp: 20 }];
  const k = byId(billTables(d), 'kidney');
  assert.equal(k.columns[0].key, 'month');
  assert.equal(k.columns[1].label, 'จำนวนรายการ');
  assert.equal(k.total.comp, 300); // summary.totalComp wins (non-zero)
});

test('totals: a non-zero summary value wins, a zero summary falls back to the row sum', () => {
  const d = clone(billBody);
  d.ktpClaim.summary.totalComp = 5000; d.ktpClaim.summary.totalCount = 77;
  d.smt.summary.totalRecords = 321;
  d.telemed.summary.totalComp = 0;
  d.hcDrug.summary.totalAll = 1234;
  const ts = billTables(d);
  assert.equal(byId(ts, 'ktp').total.comp, 5000);
  assert.equal(byId(ts, 'ktp').total.count, 77);
  assert.equal(byId(ts, 'smt').total.count, 321);
  assert.equal(byId(ts, 'telemed').total.comp, 50); // summary 0 -> row sum
  assert.equal(byId(ts, 'hcDrug').total.total, 1234);
  assert.equal(byId(ts, 'op').total.totalCases, 33); // OP keeps row sums
  assert.equal(byId(ts, 'lgo').total.total, 6); // LGO keeps row sums
});

test('empty year built through billClean_ shows no data sets (ipSum zeros, RH zero row, pivotMap only)', () => {
  const raw = { success: true, fiscalYear: 2570, pivot: { funds: [] }, pivotMap: { mappings: [{ shortCode: 'OP', mainFund: 'x', subFund: 'y' }] },
    smt: { summary: {}, byFund: [], byMonth: [] }, op: { summary: {}, months: [] }, opFixed: { items: [] }, ip: { summary: {}, months: [] }, ipSum: {},
    anc: { months: [] }, ofc: { months: [] }, lgo: { months: [] }, telemed: { months: [] }, kidney: { months: [], items: [] },
    rh: { summary: {}, months: [{ month: 'ต.ค. 69' }] }, hcDrug: { months: [] }, otherFunds: { months: [] }, ktpClaim: { items: [] }, mophClaim: { items: [] } };
  const d = plain(G.billClean_(raw));
  assert.deepEqual(d.ipSum, { laborCut68: 0, laborCutCum: 0, laborCutRemain: 0 }); // the hub shape that fooled the null guards
  const ts = billTables(d);
  assert.deepEqual(ts.map((t) => t.id), ['pivotMap']);
  assert.ok(!billHasData(ts));
  const out = V.billDetailBodyHtml(ts, '', '').toString();
  assert.match(out, /ยังไม่มีข้อมูล/);
  assert.ok(!/<table/.test(out));
});

test('MOPH bar share is a clamped number; KTP/MOPH totals', () => {
  const d = clone(billBody);
  d.mophClaim.items = [{ code: 'A', name: 'a', count: 1, comp: 300 }, { code: 'B', name: 'b', count: 1, comp: 100 }, { code: 'C', name: 'c', count: 1, comp: -50 }];
  d.mophClaim.summary.totalComp = 0; // zero summary -> row sum
  const m = byId(billTables(d), 'moph');
  assert.equal(m.rows[0].share, 100);
  assert.ok(Math.abs(m.rows[1].share - 100 / 3) < 1e-9);
  assert.equal(m.rows[2].share, 0);
  assert.ok(m.rows.every((r) => typeof r.share === 'number' && r.share >= 0 && r.share <= 100));
  assert.equal(m.total.comp, 350);
  assert.equal(m.total.share, undefined);
  const s = V.billTableHtml(m).toString();
  assert.match(s.slice(s.indexOf('<tfoot>')), /<td><\/td><td class="num">100\.0%/);
  assert.match(s, /style="width:100\.0%"/);
  assert.ok(!/style="width:[^"]*[^0-9.%"][^"]*"/.test(s.replace(/width:\d+(\.\d+)?%/g, '')));
});

test('long text columns wrap so the table fits the card; codes and numbers stay on one line', () => {
  const d = clone(billBody);
  d.ktpClaim.items[0].name = 'ค่าเจาะเลือดหลอดเลือดดำภายหลังอดอาหาร 8 ชั่วโมงส่งตรวจ Total Cholesterol HDL ความดันโลหิต';
  const ts = billTables(d);
  const ktp = byId(ts, 'ktp');
  assert.deepEqual(ktp.columns.filter((c) => c.wrap).map((c) => c.key), ['name']);
  const s = V.billTableHtml(ktp).toString();
  const firstRow = s.slice(s.indexOf('<tbody>'), s.indexOf('</tr>', s.indexOf('<tbody>')));
  assert.match(firstRow, /<td class="cell-wrap">ค่าเจาะเลือด/);
  assert.match(firstRow, /^<tbody><tr><td>[^<]*<\/td><td class="cell-wrap">/); // code cell has no wrap class
  assert.ok(!/class="num cell-wrap"|class="cell-wrap num"/.test(s));
  const wraps = (id) => byId(ts, id).columns.filter((c) => c.wrap).map((c) => c.key);
  assert.deepEqual(wraps('moph'), ['name']);
  assert.deepEqual(wraps('opFixed'), ['item', 'note']);
  assert.deepEqual(wraps('pivotMap'), ['subFund', 'mainFund']);
  assert.deepEqual(wraps('op'), []); // month-by-month tables keep every cell on one line
});

test('number-only tables carry a width estimate so the font can shrink to fit the card; wrapping tables do not', () => {
  // 0.6em a character, headers at 0.93em, 0.5em padding each side of a column, 1em at the outer edges.
  const t = { columns: [{ key: 'month', label: 'เดือน', num: false, kind: 'text' }, { key: 'a', label: 'OPAE', num: true, kind: 'baht' }],
    rows: [{ month: 'ต.ค. 69', a: 1234567.5 }], total: { month: 'รวม', a: 1234567.5 } };
  // month: max(7, 5 * 0.93) = 7; a: max('1,234,567.50' = 12, 4 * 0.93) = 12 → 0.6 * 19 + 2 * (2 * 0.5) + 2 * 0.5 = 14.4
  assert.equal(V.billTableFit(t), 14.4);
  const s = V.billTableHtml(t).toString();
  assert.match(s, /<div class="table-wrap bill-fit" style="--fit:14\.4">/);
  // the widest cell of a column sets its width, wherever it is (header, row or total)
  assert.equal(V.billTableFit({ ...t, total: { month: 'รวม', a: 123456789012.5 } }), 18); // '123,456,789,012.50' = 18 → 0.6 * 25 + 3
  const ts = billTables(billBody);
  const op = byId(ts, 'op');
  assert.ok(V.billTableFit(op) > 0);
  assert.match(V.billTableHtml(op).toString(), /class="table-wrap bill-fit" style="--fit:\d+(\.\d)?"/);
  for (const id of ['ktp', 'moph', 'opFixed', 'pivotMap']) {
    assert.equal(V.billTableFit(byId(ts, id)), null, id);
    assert.ok(!V.billTableHtml(byId(ts, id)).toString().includes('bill-fit'), id);
  }
});

test('KTP name with <img onerror> is escaped in the rendered table', () => {
  const d = clone(billBody);
  d.ktpClaim.items[0].name = XSS;
  d.ktpClaim.items[0].code = XSS;
  d.mophClaim.items[0].name = XSS;
  d.pivotMap.mappings[0].mainFund = XSS;
  d.smt.byFund[0].code = XSS;
  const ts = billTables(d);
  const out = V.billDetailBodyHtml(ts, 'ktp', '').toString();
  assert.ok(!out.includes('<img'));
  assert.ok(out.includes('&lt;img'));
  for (const t of ts) { const s = V.billTableHtml(t).toString(); assert.ok(!s.includes('<img'), t.id); }
});

test('unknown / missing t selects the first table; numbers right-aligned, total bold row', () => {
  const ts = billTables(billBody);
  assert.equal(billSelectTable(ts, 'nope').id, 'op');
  assert.equal(billSelectTable(ts, undefined).id, 'op');
  assert.equal(billSelectTable(ts, 'ip').id, 'ip');
  assert.equal(billSelectTable([], 'ip'), null);
  const out = V.billDetailBodyHtml(ts, 'nope', '').toString();
  assert.match(out, /data-t="op" aria-pressed="true"/);
  assert.match(out, /data-t="ip" aria-pressed="false"/);
  assert.match(out, /<th class="num">ทั้งหมด<\/th>/);
  assert.match(out, /<tfoot><tr><td>รวม<\/td><td class="num">33<\/td>/);
});

test('nothing at all shows "ยังไม่มีข้อมูล" and fy note renders', () => {
  const out = V.billDetailBodyHtml(billTables({}), '', 'ข้อมูลที่ได้เป็นของปีงบ 2569').toString();
  assert.match(out, /ยังไม่มีข้อมูล/);
  assert.match(out, /ปีงบ 2569/);
  assert.ok(!/<table/.test(out));
});

test('hub-shaped absent numbers render as a dash: no teacher figure in summary', () => {
  const d = clone(billBody);
  d.otherFunds.summary.totalTeacher = null;
  d.op.summary.totalTlm = null;
  const ts = billTables(d);
  assert.equal(byId(ts, 'op').total.thalassemia, 27); // absent totalTlm falls back to the row sum as legacy
  const noPart = billTables({ ip: { summary: null, months: [{ month: 'ต.ค. 69', baseRate: 0 }] } });
  const s = V.billTableHtml(noPart[0]).toString();
  assert.match(s, /<td class="num">—<\/td>/); // % ไม่ผ่าน has no total
});

test('opFixed: Thai title, in/out figures, empty cells show a dash', () => {
  const d = clone(billBody);
  d.opFixed.items[0].note = '';
  const f = byId(billTables(d), 'opFixed');
  assert.equal(f.title, 'OP/PP เหมาจ่ายรายหัว');
  assert.deepEqual(f.figures.map((x) => [x.label, x.value]), [['รวมรับโอน', null], ['รวมหักคืน', -100]]); // from the listed rows
  assert.equal(f.rows[0].note, '—');
  assert.match(V.billTableHtml(f).toString(), /รวมรับโอน/);
});

test('opFixed: PP capitation rows join by month; totals cover both, the OP card and chart stay OP only', () => {
  const d = clone(billBody);
  d.opFixed = { totalIn: 900, totalOut: -100, net: 800, items: [
    { month: 'ต.ค. 69', item: 'OP จัดสรรพลางก่อนร้อยละ 25', amount: 900, note: 'รับโอน' }, { month: 'พ.ย. 69', item: 'OP REFER', amount: -100, note: 'หักคืน' }] };
  d.ppFixed = { totalIn: 70, totalOut: 0, net: 70, items: [
    { month: 'ต.ค. 69', item: 'PP 1', amount: 50, note: 'รับโอน' }, { month: 'ม.ค. 70', item: 'PP 2', amount: 20, note: 'รับโอน' }] };
  const ts = billTables(d);
  const f = byId(ts, 'opFixed');
  assert.deepEqual(f.rows.map((r) => r.item), ['OP จัดสรรพลางก่อนร้อยละ 25', 'PP 1', 'PP 2']);
  assert.equal(f.total.amount, 970);
  assert.deepEqual(f.figures.map((x) => [x.label, x.value]), [['รวมรับโอน', 970], ['สุทธิ OP', 900], ['สุทธิ PP', 70]]);
  const card = billTableCards(ts).find((c) => c.id === 'opFixed');
  assert.deepEqual([card.group, card.amount, card.months], ['OP เหมาจ่ายรายหัว', 800, 2]);
  assert.deepEqual(billFundMonthly(d, 'OP').values, [900, -100]);
  d.opFixed = null; // PP alone: the table stays, no OP card
  assert.equal(byId(billTables(d), 'opFixed').total.amount, 70);
  assert.ok(!billTableCards(billTables(d)).some((c) => c.id === 'opFixed'));
});

test('opFixed lists allocations and OP ANYWHERE only, in the wordings SMT used in FY2569 and FY2570', () => {
  const shown = ['OP จัดสรรพลางก่อนร้อยละ 25', 'จัดสรร OP ไปพลางก่อน', 'จำนวนเงิน OP พลางก่อนครั้งที่ 2', 'OP สป.สธ. ปี 69ครั้งที่ 3', 'OP สป.สธ. ปี 69ให้ครบร้อยละ 95',
    'OP ครบประมาณการรายรับปี 69', 'OP ANYWHERE ในจังหวัด ปี 69'];
  const hidden = ['OP REFER6909', 'OP Refer 6811', 'อุทธรณ์ OP REFER6909', 'จัดสรร D1_69_6810-D1_69_6909', 'จัดสรรเงิน D1 ก.ย.2567', 'งวด 6807 - 6909', 'DKTP695206-D52',
    'DDSA6824080024', '6710_OP_01(D1)', 'เงินกันระดับเขตปีงบประมาณ 2569', 'คืนเงิน VIRTUALaccount ปี 69'];
  const d = clone(billBody);
  d.opFixed.items = [...hidden, ...shown].map((item) => ({ month: 'ต.ค. 69', item, amount: 1, note: '' }));
  assert.deepEqual(byId(billTables(d), 'opFixed').rows.map((r) => r.item), shown);
});

test('RH with only zero months and ipSum with only zeros are omitted', () => {
  const d = clone(billBody);
  d.rh.months = [{ month: 'ต.ค. 69', comp: 0 }];
  d.ipSum = { laborCut68: 0, laborCutCum: 0, laborCutRemain: 0 };
  const ts = billTables(d);
  assert.ok(!byId(ts, 'rh') && !byId(ts, 'ipSum'));
});

test('smt set carries the legacy summary figures (total, net, deferred, deducted); none when the summary is absent', () => {
  const d = clone(billBody);
  assert.deepEqual(byId(billTables(d), 'smt').figures, [
    { label: 'ยอดรวม SMT', value: 4000 }, { label: 'ยอดโอนสุทธิ', value: 3000 }, { label: 'ชะลอการโอน', value: 200 }, { label: 'หักคืน', value: 100 },
  ]);
  d.smt.summary = null;
  assert.deepEqual(byId(billTables(d), 'smt').figures, []);
});
