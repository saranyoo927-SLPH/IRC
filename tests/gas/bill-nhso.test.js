import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { smtPull, smtOf, smtRow, misPull } from '../fixtures/bill-nhso.js';
const { ctx: G } = loadGas();
const map = G.billCodeMap_([]);
const refuses = (fn, re) => assert.throws(fn, (e) => e.apiCode === 'INVALID_INPUT' && re.test(e.apiMessage));

test('SMT rows: a good pull gets its codes and the sums of its rows', () => {
  const r = plain(G.billNhsoSmt_(smtPull(), 2570, map));
  assert.deepEqual(r.rows.map((x) => x.code), ['OP', 'OP', 'OP', 'IP', 'RH']);
  assert.deepEqual(r.sums, { amount: 2770, wait: 1200, debt: 50, total: 1520 });
  assert.equal(r.unmapped.length, 0); assert.equal(r.duplicates, 0);
});

test('SMT rows: refused when the sums, hospital, year, fields or figures are wrong', () => {
  const bad = (f, re) => { const p = smtPull(); f(p); refuses(() => G.billNhsoSmt_(p, 2570, map), re); };
  bad((p) => { p.sums.total += 1; }, /ไม่ตรงกับยอดรวม/);
  bad((p) => { p.rows.pop(); }, /ไม่ตรงกับยอดรวม/);
  bad((p) => { p.hcode = '10001'; }, /ไม่ใช่ของโรงพยาบาลนี้/);
  bad((p) => { p.rows[0].postingDate = '25690930'; }, /นอกปีงบ/);
  bad((p) => { p.rows[0].postingDate = '25691332'; }, /วันที่ไม่ถูกต้อง/);
  bad((p) => { p.rows[0].cid = 'x'; }, /ช่องที่ระบบไม่รับ/);
  bad((p) => { p.rows[0].total = '0'; }, /ตัวเลขไม่ถูกต้อง/);
  bad((p) => { p.rows = []; }, /ไม่พบรายการโอน/);
});

test('SMT rows: a fund pair nobody has coded is listed, and matching ignores spaces and case', () => {
  const r = plain(G.billNhsoSmt_(smtOf([smtRow({ fundDescr: 'กองทุนทดสอบใหม่', efundDesc: 'ก' }), smtRow({ fundDescr: ' กองทุนผู้ป่วยใน ', efundDesc: 'กองทุนผู้ป่วยใน  cap' })]), 2570, map));
  assert.deepEqual(r.unmapped.map((x) => [x.fund, x.n, x.total]), [['กองทุนทดสอบใหม่', 1, 100]]);
  assert.equal(r.rows[1].code, 'IP');
});

test('SMT rows: rows equal in every field are all counted and reported', () => {
  const r = plain(G.billNhsoSmt_(smtOf([smtRow(), smtRow()]), 2570, map));
  assert.equal(r.duplicates, 1); assert.equal(r.sums.total, 200);
  assert.equal(G.billNhsoSmtBuild_(r.rows).smt.summary.totalRecords, 2);
});

test('SMT sections: held then paid, still held, by fund, by month, OP items and RH', () => {
  const b = plain(G.billNhsoSmtBuild_(G.billNhsoSmt_(smtPull(), 2570, map).rows));
  const s = b.smt.summary;
  assert.deepEqual([s.totalAmount, s.totalNet, s.totalDeferred, s.totalDeducted, s.totalRecords], [2770, 1520, 1200, 50, 5]);
  assert.deepEqual([s.heldReleased, s.heldPending, s.heldPendingCount], [1000, 200, 1]);
  assert.deepEqual(b.smt.byFund.map((f) => [f.code, f.count, f.remain]), [['OP', 3, 1000], ['IP', 1, 450], ['RH', 1, 70]]);
  assert.deepEqual(b.smt.byMonth.map((m) => [m.month, m.remain, m.byFund]), [['ต.ค. 69', 1000, { OP: 1000 }], ['พ.ย. 69', 520, { IP: 450, RH: 70 }]]);
  assert.equal(b.opFixed.net, 1000); assert.equal(b.rh.summary.totalComp, 70);
});

test('MIS figures: refused when a month is missing, doubled, unknown, not a number, or OP + IP differ from the total', () => {
  assert.equal(G.billNhsoFigs_(misPull()).length, misPull().length);
  const bad = (f, re) => { const p = misPull(); const q = f(p) || p; refuses(() => G.billNhsoFigs_(q), re); };
  bad((p) => p.filter((x) => !(x.s === 'telemed' && x.m === '09')), /ไม่ครบ/);
  bad((p) => p.concat([p[0]]), /ซ้ำ/);
  bad((p) => { p[0].s = 'constructor'; }, /ไม่รู้จักหมวด/);
  bad((p) => { p[0].k = 'other'; }, /รหัสหรือเดือน/);
  bad((p) => { p[0].v = '5'; }, /ตัวเลข/);
  bad((p) => { p[0].hn = '1'; }, /ช่องที่ระบบไม่รับ/);
  bad(() => misPull({ 'ofc.total.10': [6, 601] }), /OFC เดือน ต\.ค\./);
});

test('MIS sections: months stop at the last with a figure, LAB stays 0, items leave zeros out', () => {
  const d = plain(G.billNhsoSections_(G.billNhsoFigs_(misPull({ 'op.opae.12': [1, 10] })), 2570));
  assert.deepEqual(d.op.months.map((m) => m.month), ['ต.ค. 69', 'พ.ย. 69', 'ธ.ค. 69']);
  assert.deepEqual([d.op.months[0].totalCases, d.op.months[0].passed, d.op.months[0].notPassed, d.op.summary.totalOpae], [100, 96, 4, 910]);
  assert.equal(d.ip.months.length, 1); assert.equal(d.ip.months[0].pctNotPassed, 5);
  assert.equal(d.anc.summary.totalAll, 300); assert.equal(d.anc.summary.totalLab, 0);
  assert.equal(d.ofc.summary.totalAll, 600); assert.equal(d.lgo.months.length, 0);
  assert.equal(d.kidney.summary.totalComp, 4500);
});

test('a month from January on belongs to the later calendar year', () => {
  assert.equal(G.billFyMonth_(2570, '09'), 'ก.ย. 70'); assert.equal(G.billFyMonth_(2570, '12'), 'ธ.ค. 69');
});

test('SMT sections: more than 300 OP transfers all stay in the OP list', () => {
  const rows = Array.from({ length: 400 }, (_, i) => smtRow({ refDocNo: 'L' + i, postingDate: i < 200 ? '25691005' : '25700110' }));
  const b = plain(G.billNhsoSmtBuild_(G.billNhsoSmt_(smtOf(rows), 2570, map).rows));
  assert.equal(b.opFixed.items.reduce((a, r) => a + r.amount, 0), b.opFixed.net);
  assert.equal(b.opFixed.items.at(-1).month, 'ม.ค. 70');
});
