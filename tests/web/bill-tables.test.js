import { test } from 'node:test';
import assert from 'node:assert/strict';
import { billBody as rawBody } from '../fixtures/bill.js';
import { loadGas, plain } from '../helpers/gas.js';

const { ctx: G } = loadGas();
const billBody = plain(G.billClean_(JSON.parse(JSON.stringify(rawBody))));

globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location ??= { hash: '#/bill/detail', hostname: 'example.org' };

const { billTables, billSelectTable } = await import('../../web/js/bill/tables.js');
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
  d.otherFunds.summary.totalTeacher = null;
  d.otherFunds.summary.totalSrt = null;
  const o2 = byId(billTables(d), 'other');
  assert.equal(o2.total.teacher, null);
  assert.equal(o2.total.srt, null);
  assert.equal(o2.total.sso, 1);
});

test('RH: trailing zero months are cut', () => {
  const d = clone(billBody);
  d.rh.months = ['ต.ค. 69', 'พ.ย. 69', 'ธ.ค. 69', 'ม.ค. 70', 'ก.พ. 70'].map((month, i) => ({ month, comp: [10, 0, 20, 0, 0][i] }));
  const rh = byId(billTables(d), 'rh');
  assert.deepEqual(rh.rows.map((r) => r.month), ['ต.ค. 69', 'พ.ย. 69', 'ธ.ค. 69']);
  assert.equal(rh.total.comp, 30);
  assert.match(rh.columns[1].label, /SMT/);
  d.rh.months = [];
  assert.ok(!byId(billTables(d), 'rh'));
});

test('kidney: items when present, else months', () => {
  assert.equal(byId(billTables(billBody), 'kidney').columns[0].key, 'code');
  const d = clone(billBody);
  d.kidney.items = []; d.kidney.months = [{ month: 'ต.ค. 69', count: 2, comp: 20 }];
  const k = byId(billTables(d), 'kidney');
  assert.equal(k.columns[0].key, 'month');
  assert.equal(k.total.comp, 20);
});

test('MOPH bar share is a clamped number; KTP/MOPH totals', () => {
  const d = clone(billBody);
  d.mophClaim.items = [{ code: 'A', name: 'a', count: 1, comp: 300 }, { code: 'B', name: 'b', count: 1, comp: 100 }, { code: 'C', name: 'c', count: 1, comp: -50 }];
  const m = byId(billTables(d), 'moph');
  assert.equal(m.rows[0].share, 100);
  assert.ok(Math.abs(m.rows[1].share - 100 / 3) < 1e-9);
  assert.equal(m.rows[2].share, 0);
  assert.ok(m.rows.every((r) => typeof r.share === 'number' && r.share >= 0 && r.share <= 100));
  assert.equal(m.total.comp, 350);
  const s = V.billTableHtml(m).toString();
  assert.match(s, /style="width:100\.0%"/);
  assert.ok(!/style="width:[^"]*[^0-9.%"][^"]*"/.test(s.replace(/width:\d+(\.\d+)?%/g, '')));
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

test('absent numbers render as a dash, not 0', () => {
  const ts = billTables({ ipSum: { laborCut68: 1, laborCutCum: null, laborCutRemain: 3 } });
  const s = V.billTableHtml(ts[0]).toString();
  assert.match(s, /—/);
});
