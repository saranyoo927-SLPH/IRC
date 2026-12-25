import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PP_VISIT_HEADERS, PP_FP_DRUG_PATTERNS, PP_IRON_DRUG_PATTERN, PP_BILL_PATTERNS, PP_PREG_LAB_PATTERN, PP_HN_PATTERN, MAX_FP_DRUGS, ppBracketEntries, ppVisitsFromModel, ppMergeVisitFiles, ppStatementFromModel,
} from '../../web/js/import/pp-extract.js';
import { BH, BILL, cid13 } from '../helpers/pp-data.js';
import { loadGas, plain } from '../helpers/gas.js';

const model = (sheets) => ({ sheetNames: Object.keys(sheets), sheets: Object.fromEntries(Object.entries(sheets).map(([k, v]) => [k, { rows: v }])) });
// Column positions of the 73-column HOSxP sheet (spec 2.3), 0-based: K N R S U V W X Y AA AP AQ AW AX AY BD BH BQ BR BT.
const POS = { rep: 10, seq: 13, date: 17, time: 18, vn: 20, hn: 21, name: 22, age: 23, cid: 24, clinic: 26, lmp: 41, gravida: 42, pdx: 48, sdx: 49, op: 50, right: 55, bh: 59, labs: 68, drugs: 69, charges: 71 };
const WIDTH = 73;
const header73 = () => { const h = Array(WIDTH).fill(''); for (const [k, i] of Object.entries(POS)) h[i] = PP_VISIT_HEADERS[k]; return h; };
let seq = 0;
const visitRow = (o = {}) => {
  const r = Array(WIDTH).fill('');
  const v = { vn: `99${String(++seq).padStart(6, '0')}`, hn: '990001', date: '25691105', time: '0830', ...o };
  for (const [k, val] of Object.entries(v)) if (k in POS) r[POS[k]] = val;
  return r;
};
const hosxp = (...rows) => model({ Sheet1: [['รายงานบริการผู้ป่วยนอก'], header73(), ...rows] });

test('73-column HOSxP sheet: PP visits read by header name; range from all rows', () => {
  const m = hosxp(
    visitRow({ bh: BH.anc, hn: '990001', date: '25691105' }),
    visitRow({ hn: '990002', date: '25691120' }),   // not a PP visit, but its date counts for the range
    visitRow({ bh: BH.lab1, hn: '990003', date: '25691101' }),
    Array(WIDTH).fill(''),
  );
  const r = ppVisitsFromModel(m);
  assert.equal(r.ok, true);
  assert.equal(r.sheet, 'Sheet1');
  assert.equal(r.rows.length, 2);
  assert.equal(r.total, 3);
  assert.equal(r.skipped, 0);
  assert.deepEqual(r.range, { from: '2026-11-01', to: '2026-11-20' });
  assert.deepEqual(Object.keys(r.rows[0]), ['vn', 'hn', 'cid', 'name', 'age', 'date', 'time', 'right_main', 'rep', 'seq', 'clinic', 'lmp', 'gravida', 'bh', 'pdx', 'sdx', 'op', 'labs', 'fp_drugs', 'fp_charge', 'pp_bill']);
});

test('55-column sheet without PP Fee shedule → ok false, missing ["PP Fee shedule"]', () => {
  const h = header73().slice(0, 55);
  const r = ppVisitsFromModel(model({ S: [h, visitRow({ bh: BH.anc }).slice(0, 55)] }));
  assert.deepEqual(r, { ok: false, missing: ['PP Fee shedule'] });
  assert.deepEqual(ppVisitsFromModel(model({ S: [['x']] })).missing, ['Visit No.', 'HN', 'วันที่รับบริการ', 'เวลา', 'PP Fee shedule']);
});

test('keep filter: BH, DMPA drug, ค่าฉีดคุมกำเนิด, Z12.1 in SDx, Z39.2, Pregnancy Test lab, Op 27.24 kept; plain visit dropped', () => {
  const rows = [
    visitRow({ hn: '990001', bh: BH.anc }),
    visitRow({ hn: '990002', drugs: '[ 2569-11-05 | x | D1 | DMPA 150 mg | 1 | 50 | 50 ]' }),
    visitRow({ hn: '990003', charges: '[ ค่าฉีดคุมกำเนิด | 1 ]' }),
    visitRow({ hn: '990004', sdx: 'K30, Z12.1' }),
    visitRow({ hn: '990005', pdx: 'z39.2' }),
    visitRow({ hn: '990006', labs: '[ 1 | 2569-11-05 | Pregnancy Test ]' }),
    visitRow({ hn: '990007', op: '27.24' }),
    visitRow({ hn: '990008', op: '24.11' }),
    visitRow({ hn: '990009', drugs: '[ t | x | D2 | Paracetamol | 10 | 1 | 10 ]', labs: '[ 1 | t | CBC ]', pdx: 'J00', op: '99.99' }),
  ];
  const r = ppVisitsFromModel(hosxp(...rows));
  assert.deepEqual(r.rows.map((x) => x.hn), ['990001', '990002', '990003', '990004', '990005', '990006', '990007', '990008']);
  assert.equal(r.rows[2].fp_charge, true);
  assert.equal(r.rows[0].fp_charge, false);
  assert.equal(r.total, 9);
});

test('REP after the bar, B.E. yyyymmdd date, time HHMM, unique lab names, FP drug rows with qty', () => {
  const cid = cid13('3', 7);
  const r = ppVisitsFromModel(hosxp(visitRow({
    hn: '990001', vn: 'V99-1', cid, name: 'ทดสอบ สังเคราะห์', age: '28-03-10', rep: 'ส่งแล้ว | 690100123', seq: 55,
    date: '25691105', time: 830, lmp: '25690801', gravida: '2', right: 'UCS', clinic: 'ANC | ห้องตรวจ 1', bh: BH.pillComb, pdx: 'Z30.4',
    labs: '[ 1 | 2569-11-05 08:31 | Pregnancy Test ], [ 2 | 2569-11-05 | HIV ], [ 3 | 2569-11-05 | Pregnancy Test ]',
    drugs: '[ t | x | C1 | ANNA 21 | 3 | 10 | 30 ], [ t | x | C2 | Paracetamol | 10 | 1 | 10 ], [ t | x | C3 | EXLUTON | n/a | 1 | 1 ]',
  })));
  const [v] = r.rows;
  assert.equal(v.rep, '690100123');
  assert.equal(v.date, '2026-11-05');   // 2569 B.E. → 2026
  assert.equal(v.lmp, '2026-08-01');
  assert.equal(v.time, '0830');
  assert.equal(v.cid, cid);
  assert.equal(v.seq, '55');
  assert.equal(v.labs, 'Pregnancy Test | HIV');
  assert.deepEqual(v.fp_drugs, [{ name: 'ANNA 21', qty: 3 }, { name: 'EXLUTON', qty: 0 }]); // unreadable qty → 0
});

test('visit rows the backend would refuse are skipped, not kept; range still spans them', () => {
  const m = hosxp(
    visitRow({ hn: '990001', bh: BH.anc, date: '25691105' }),
    visitRow({ hn: 'bad hn!', bh: BH.anc, date: '25691130' }),   // HN
    visitRow({ hn: '990002', bh: BH.anc, time: 'zz', date: '25691001' }),   // time
    visitRow({ hn: '990003', bh: BH.anc, vn: 'V'.repeat(31) }),   // VN
    visitRow({ hn: '990004', bh: BH.anc, vn: '' }),               // VN
    visitRow({ hn: '990005', bh: BH.anc, date: 'xx' }),           // date
    visitRow({ hn: '', date: '25691201' }),                        // not PP: only its date counts
  );
  const r = ppVisitsFromModel(m);
  assert.deepEqual(r.rows.map((x) => x.hn), ['990001']);
  assert.equal(r.skipped, 5);
  assert.deepEqual(r.range, { from: '2026-10-01', to: '2026-12-01' });
});

test('no row with a readable date → range null and rows []; no PP visits but readable dates → range kept', () => {
  const none = ppVisitsFromModel(hosxp(visitRow({ bh: BH.anc, date: '' })));
  assert.equal(none.range, null);
  assert.deepEqual(none.rows, []);
  assert.equal(none.skipped, 1);
  const plain = ppVisitsFromModel(hosxp(visitRow({ date: '25691105' })));
  assert.deepEqual(plain.rows, []);
  assert.deepEqual(plain.range, { from: '2026-11-05', to: '2026-11-05' });
});

test('ppBracketEntries splits entries on | and trims', () => {
  assert.deepEqual(ppBracketEntries('[ a | b |c ], [ d ]'), [['a', 'b', 'c'], ['d']]);
  assert.deepEqual(ppBracketEntries(''), []);
  assert.deepEqual(ppBracketEntries(null), []);
});

test('later file wins for the same HN+date+time; ranges per file', () => {
  const mk = (bh) => ppVisitsFromModel(hosxp(visitRow({ hn: '990001', bh }), visitRow({ hn: '990002', bh: BH.anc, time: '0900' })));
  const a = mk(BH.anc), b = mk(BH.lab1);
  const r = ppMergeVisitFiles([{ name: 'a.xlsx', rows: a.rows, range: a.range }, { name: 'b.xlsx', rows: b.rows, range: b.range }]);
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows.find((x) => x.hn === '990001').bh, BH.lab1);
  assert.deepEqual(r.ranges, [{ name: 'a.xlsx', from: '2026-11-05', to: '2026-11-05' }, { name: 'b.xlsx', from: '2026-11-05', to: '2026-11-05' }]);
});

// Statement
const stmHeader = (width, ppAt) => {
  const h = Array(width).fill('');
  Object.assign(h, { 0: 'REP', 2: 'TRAN_ID', 3: 'HN', 5: 'PID', 6: 'ชื่อ-สกุล', 7: 'วันเข้ารักษา', 9: 'MAININSCL', 37: 'ยอดชดเชยทั้งสิ้น', 38: 'SEQ' });
  if (ppAt != null) h[ppAt] = 'PP';
  return h;
};
const stmRow = (width, o) => { const r = Array(width).fill(''); Object.assign(r, o); return r; };

test('statement detail sheet: header row 12, PP at AI; a 30-column sheet uses the PP header; a summary sheet skipped', () => {
  const pad = Array.from({ length: 11 }, () => ['รายงาน']);
  const detail = [...pad, stmHeader(40, null),
    stmRow(40, { 0: 'R1', 2: 'T1', 3: '990001', 5: cid13('3', 1), 6: 'ทดสอบ', 7: '25691105', 9: 'UCS', 34: 120.5, 37: 300, 38: 'S1' }),
    stmRow(40, { 0: 'R1' })];   // no HN and no PID → dropped
  const narrow = [stmHeader(30, 20).slice(0, 30), stmRow(30, { 0: 'R2', 3: '990002', 20: 80 })];
  const summary = [['สรุป', 'ยอด'], ['a', 1]];
  const r = ppStatementFromModel(model({ Detail: detail, Narrow: narrow, Sum: summary }), { name: 'stm.xlsx' });
  assert.deepEqual(r.skipped, ['Sum']);
  assert.deepEqual(r.sheets.map((s) => s.sheet), ['Detail', 'Narrow']);
  assert.equal(r.sheets[0].rows.length, 1);
  assert.deepEqual(r.sheets[0].rows[0], { rep: 'R1', tran: 'T1', hn: '990001', pid: cid13('3', 1), name: 'ทดสอบ', date: '25691105', maininscl: 'UCS', pp: 120.5, total: 300, source: '', seq: 'S1', file: 'stm.xlsx', sheet: 'Detail', ppCol: 'AI' });
  assert.equal(r.sheets[1].rows[0].pp, 80);
  assert.equal(r.sheets[1].rows[0].ppCol, 'U(PP)');
});

test('a narrow sheet finds PP on the header row or the row below it; of two PP columns the later one wins', () => {
  // PP only on the row below the header: that row has no HN and no PID, so it is not a data row.
  const sub = Array(30).fill('');
  sub[12] = 'PP';
  const below = [stmHeader(30, null).slice(0, 30), sub, stmRow(30, { 0: 'R3', 3: '990003', 12: 45 })];
  const two = [stmHeader(30, 10).slice(0, 30).map((c, i) => (i === 20 ? 'PP' : c)), stmRow(30, { 0: 'R4', 3: '990004', 10: 1, 20: 60 })];
  const r = ppStatementFromModel(model({ Below: below, Two: two }), { name: 'n.xlsx' });
  assert.deepEqual(r.skipped, []);
  assert.deepEqual(r.sheets.map((s) => s.rows.map((x) => [x.hn, x.pp, x.ppCol])), [[['990003', 45, 'M(PP)']], [['990004', 60, 'U(PP)']]]);
});

test('statement raw values kept (serial date stays a number)', () => {
  const rows = [stmHeader(40, null), stmRow(40, { 0: 'R1', 3: '990001', 7: 46000, 34: '12.50', 37: 7 })];
  const [row] = ppStatementFromModel(model({ D: rows }), { name: 'f' }).sheets[0].rows;
  assert.equal(row.date, 46000);
  assert.equal(row.pp, '12.50');
  assert.equal(row.total, 7);
});

test('patterns mirror the backend', () => {
  const g = loadGas();
  assert.deepEqual(PP_FP_DRUG_PATTERNS, plain(g.ev('PP_FP_DRUGS_.map(d => d.re.source)')));
  assert.equal(PP_IRON_DRUG_PATTERN, g.ev('PP_IRON_DRUG_RE_.source'));
  assert.equal(g.ev('PP_IRON_DRUG_RE_.flags'), 'i');
  assert.equal(PP_PREG_LAB_PATTERN, g.ev('PP_PREG_LAB_RE_.source'));
  assert.deepEqual(PP_BILL_PATTERNS, plain(g.ev('PP_BILL_ITEMS_.map(b => b.re.source)')));
  assert.deepEqual(plain(g.ev('PP_BILL_ITEMS_.map(b => b.re.flags)')), ['', '', '']);
  assert.deepEqual(plain(g.ev('PP_FP_DRUGS_.map(d => d.re.flags)')), ['i', 'i', 'i']);
  assert.equal(g.ev('PP_PREG_LAB_RE_.flags'), 'i');
  // the drug cap: the backend refuses a row with more entries than the page sends
  assert.equal(MAX_FP_DRUGS, g.ev('PP_IMPORT_FP_MAX'));
  // the HN pattern of ppVisitIn_: the same strings pass and fail
  const re = new RegExp(PP_HN_PATTERN);
  const fn = g.ev('(function (hn) { try { return !!ppVisitIn_({ vn: "1", hn: hn, date: "2026-01-02", time: "0830" }, 1); } catch (e) { return false; } })');
  for (const hn of ['990001', 'A-1', 'x'.repeat(20), 'x'.repeat(21), '', 'a b', 'ก1', '99_1']) assert.equal(re.test(hn), fn(hn), JSON.stringify(hn));
});

test('PP charge names: part 4 of each charges entry that names ANC, pregnancy test or iron, once each; none → []; no charges column → null', () => {
  const charges = [
    '[ 2569-10-14 08:30:00 | 18 | 3001 | ' + BILL.anc + ' | 1 | 360.000 | 360.000 ]',
    '[ 2569-10-14 08:31:00 | 18 | 3002 | ค่าบริการผู้ป่วยนอก นอกเวลาราชการ | 1 | 50.000 | 50.000 ]',
    '[ 2569-10-14 08:32:00 | 18 | 3003 | ' + BILL.pregTest + ' | 1 | 75.000 | 75.000 ]',
    '[ 2569-10-14 08:33:00 | 18 | 3001 | ' + BILL.anc + ' | 1 | 360.000 | 360.000 ]',
  ].join(', ');
  const r = ppVisitsFromModel(hosxp(
    visitRow({ hn: '990001', bh: BH.anc, charges }),
    visitRow({ hn: '990002', bh: BH.lab2, charges: '[ t | 18 | 1 | ค่าบริการผู้ป่วยนอก | 1 | 50 | 50 ]' }),
    visitRow({ hn: '990003', charges: '[ t | 18 | 1 | ' + BILL.iron + ' | 1 | 80 | 80 ]' }), // a charge alone keeps the visit
    visitRow({ hn: '990004', charges: '[ t | 18 | 1 | ค่าบริการผู้ป่วยนอก | 1 | 50 | 50 ]' }),
  ));
  assert.deepEqual(r.rows.map((x) => [x.hn, x.pp_bill]), [['990001', [BILL.anc, BILL.pregTest]], ['990002', []], ['990003', [BILL.iron]]]);
  // a file without the charges column: null, so the backend lets the labels stand alone
  const h = header73(); h[POS.charges] = '';
  const [row] = ppVisitsFromModel(model({ S: [h, visitRow({ bh: BH.anc, charges: '[ t | 1 | 1 | ' + BILL.anc + ' | 1 | 1 | 1 ]' })] })).rows;
  assert.equal(row.pp_bill, null);
});

test('a visit keeps its first MAX_FP_DRUGS (30) contraceptive entries', () => {
  const drugs = Array.from({ length: 31 }, (_, i) => `[ t | x | D${i} | DMPA | ${i + 1} | 1 | 1 ]`).join(', ');
  const [row] = ppVisitsFromModel(hosxp(visitRow({ drugs }))).rows;
  assert.equal(row.fp_drugs.length, 30);
  assert.deepEqual([row.fp_drugs[0].qty, row.fp_drugs[29].qty], [1, 30]);
});

test('every kept visit row passes the backend ppVisitIn_ unchanged', () => {
  const g = loadGas();
  const r = ppVisitsFromModel(hosxp(
    visitRow({ bh: BH.anc, lmp: '25690801', cid: cid13('3', 9) }),
    visitRow({ drugs: '[ t | x | D1 | DMPA | 2 | 1 | 2 ]', time: 0.3541666667, age: '30-1-2' }),
    visitRow({ bh: BH.anc, time: '1000', charges: '[ t | 18 | 1 | ' + BILL.anc + ' | 1 | 360 | 360 ]' }),
  ));
  assert.equal(r.rows.length, 3);
  const conv = g.ev('(function (raw, i) { return ppVisitIn_(raw, i); })');
  r.rows.forEach((row, i) => {
    const out = conv(row, i + 1);
    assert.equal(out.visit_key, `${row.hn}|${row.date}|${row.time}`);
  });
});

test('statement header row needs two of REP/HN/PID: an ID header worded เลขประจำตัวประชาชน is read; one header alone is skipped', () => {
  const h = stmHeader(40, null); h[5] = 'เลขประจำตัวประชาชน';
  const detail = [h, stmRow(40, { 0: 'R1', 3: '990001', 5: cid13('3', 2), 34: 5 })];
  const one = [['REP', 'x', 'y', 'z', 'w', 'v'], stmRow(6, { 0: 'R1' })];
  const r = ppStatementFromModel(model({ Detail: detail, One: one, Sum: [['สรุป', 'ยอด'], ['a', 1]] }), { name: 'f' });
  assert.deepEqual(r.skipped, ['One', 'Sum']);
  assert.equal(r.sheets.length, 1);
  assert.equal(r.sheets[0].rows[0].pid, cid13('3', 2));
  assert.equal(r.sheets[0].rows[0].pp, 5);
});

test('iron-drug entries are kept in fp_drugs with the FP ones, in file order; an iron drug alone does not keep a visit', () => {
  const r = ppVisitsFromModel(hosxp(
    visitRow({
      hn: '990001', age: '02-01-00', bh: BH.iron,
      drugs: '[ t | x | C1 | EUROFER-IRON 60 ML | 1 | 60 | 60 ], [ t | x | C2 | Paracetamol | 10 | 1 | 10 ], [ t | x | C3 | DMPA | 1 | 40 | 40 ]',
    }),
    visitRow({ hn: '990002', age: '01-00-00', drugs: '[ t | x | C1 | Fer in sol.(elemental iron 15mg/0.6ml) | 1 | 50 | 50 ]' }),
  ));
  assert.deepEqual(r.rows.map((x) => x.hn), ['990001']);
  assert.deepEqual(r.rows[0].fp_drugs, [{ name: 'EUROFER-IRON 60 ML', qty: 1 }, { name: 'DMPA', qty: 1 }]);
  assert.equal(r.total, 2);
});
