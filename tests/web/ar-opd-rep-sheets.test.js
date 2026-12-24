import { test } from 'node:test';
import assert from 'node:assert/strict';

const { repSourceOf, repHeaderRowOf, readOpdRepSheets, rowsWhere, onePerTemplate } = await import('../../web/js/ar/opd-rep-sheets.js');

// Synthetic visits only: HN starts with 99, no 13-digit numbers. Shaped like an NHSO OP STM: a summary sheet first,
// then detail sheets whose header is not on the first row.
const HEAD = ['REP', 'HN', 'วันเข้ารักษา', 'ยอดชดเชยทั้งสิ้น'];
const SUMMARY = [['ข้อมูลปกติ'], [], ['ประเภท', 'จำนวน REP ที่ส่ง', 'จ่ายชดเชย'], ['ผู้ป่วยนอก', 2, 150]];
const NORMAL = [['ข้อมูลปกติ'], [], HEAD, ['R1', '990001', '05/11/2026 08:30:00', 100], ['R1', '990002', '06/11/2026 09:00:00', 50]];
const APPEAL = [['ข้อมูลอุทธรณ์'], [], HEAD, ['R1', '990001', '05/11/2026 08:30:00', 30], ['R2', '990003', '07/11/2026 10:00:00', 20]];
const D1 = [['ข้อมูลปกติ (ผู้พิการ D1)'], [], HEAD, ['R1', '990004', '08/11/2026 11:00:00', 198]];
const stm = () => ({
  sheetNames: [' รายงานพึงรับ ', 'รายละเอียด(ข้อมูลปกติ) 1 OP', 'รายละเอียด(ข้อมูลอุทธรณ์) OP', 'รายละเอียด (ผู้พิการ D1) OP'],
  sheets: {
    ' รายงานพึงรับ ': { rows: SUMMARY }, 'รายละเอียด(ข้อมูลปกติ) 1 OP': { rows: NORMAL },
    'รายละเอียด(ข้อมูลอุทธรณ์) OP': { rows: APPEAL }, 'รายละเอียด (ผู้พิการ D1) OP': { rows: D1 },
  },
});
const SPEC = { type: 'REP', key: { hn: 'HN', date: 'วันเข้ารักษา', time: 'วันเข้ารักษา' }, ref: { col: 'REP' }, comp: ['ยอดชดเชยทั้งสิ้น'], cr: [] };
const read = (model, over = {}) => readOpdRepSheets(model, SPEC, { sheet: 'รายละเอียด(ข้อมูลปกติ) 1 OP', headerRow: 2, fileName: 'STM.xls', reg: 'OPD_UC', payer: 'UC', ...over });

test('repSourceOf opens the first sheet with an HN column at that header row, not the summary sheet before it', () => {
  assert.deepEqual(repSourceOf(stm()), { sheet: 'รายละเอียด(ข้อมูลปกติ) 1 OP', headerRow: 2 });
});

test('repSourceOf falls back to the first sheet with rows at the guessed header row when no sheet has an HN column', () => {
  const model = { sheetNames: ['ว่าง', 'ข้อมูล'], sheets: { ว่าง: { rows: [] }, ข้อมูล: { rows: [['รายงาน'], ['เลขที่', 'วันที่', 'ยอด'], ['1', '2', 3]] } } };
  assert.deepEqual(repSourceOf(model), { sheet: 'ข้อมูล', headerRow: 1 });
  assert.deepEqual(repSourceOf({ sheetNames: ['A'], sheets: { A: { rows: [] } } }), { sheet: 'A', headerRow: 0 });
});

test('repHeaderRowOf finds the HN header row (any case) before guessing', () => {
  assert.equal(repHeaderRowOf(NORMAL), 2);
  assert.equal(repHeaderRowOf([['รายงานยาว', 'มีหลาย', 'คำ', 'มาก'], ['hn', 'วันที่']]), 1, 'the HN row wins over a row with more text');
  assert.equal(repHeaderRowOf([['ก'], ['เลขที่', 'วันที่', 'ยอด']]), 1, 'no HN column: the guessed row');
});

test('readOpdRepSheets reads every sheet whose header holds the mapped columns, in workbook order, and skips the rest', () => {
  const r = read(stm());
  assert.deepEqual(r.sheets, [
    { sheet: 'รายละเอียด(ข้อมูลปกติ) 1 OP', rows: 2 }, { sheet: 'รายละเอียด(ข้อมูลอุทธรณ์) OP', rows: 2 }, { sheet: 'รายละเอียด (ผู้พิการ D1) OP', rows: 1 },
  ]);
  assert.equal(r.rows.length, 4, 'the appeal row of a visit + period the normal sheet holds is not sent');
  assert.deepEqual(r.rows.map((x) => x.key), ['990001|2026-11-05|0830', '990002|2026-11-06|0900', '990003|2026-11-07|1000', '990004|2026-11-08|1100']);
  assert.deepEqual(r.refs.map((x) => `${x.sheet}#${x.row}`), [
    'รายละเอียด(ข้อมูลปกติ) 1 OP#4', 'รายละเอียด(ข้อมูลปกติ) 1 OP#5', 'รายละเอียด(ข้อมูลอุทธรณ์) OP#5', 'รายละเอียด (ผู้พิการ D1) OP#4',
  ]);
  assert.deepEqual(r.dupInRound, { n: 1, refs: [{ file: 'STM.xls', sheet: 'รายละเอียด(ข้อมูลอุทธรณ์) OP', row: 4 }] });
});

test('readOpdRepSheets keeps every row of one sheet: the backend sums a visit repeated inside a sheet', () => {
  const one = { sheetNames: ['S'], sheets: { S: { rows: [HEAD, ['R1', '990001', '05/11/2026 08:30:00', 10], ['R1', '990001', '05/11/2026 08:30:00', 5]] } } };
  const r = read(one, { sheet: 'S', headerRow: 0 });
  assert.equal(r.rows.length, 2);
  assert.equal(r.dupInRound.n, 0);
});

test('readOpdRepSheets reads the shown sheet at the header row the user set', () => {
  // the shown sheet's typed header row is used even though a search would find the same columns on another row
  const rows = [HEAD, ['R1', '990001', '05/11/2026 08:30:00', 10], HEAD, ['R1', '990002', '06/11/2026 09:00:00', 5]];
  const r = read({ sheetNames: ['S'], sheets: { S: { rows } } }, { sheet: 'S', headerRow: 2 });
  assert.deepEqual(r.refs.map((x) => x.row), [4]);
});

test('readOpdRepSheets names the sheet in row errors when it read more than one, and sums the skipped rows', () => {
  const model = stm();
  model.sheets['รายละเอียด(ข้อมูลอุทธรณ์) OP'] = { rows: [...APPEAL, ['R3', '990005', '', 1], ['R3', 'HN ผิด!', '07/11/2026 10:00:00', 1]] };
  const r = read(model);
  assert.deepEqual(r.errors, ['ชีต รายละเอียด(ข้อมูลอุทธรณ์) OP: วันที่อ่านไม่ได้ แถวที่ 6']);
  assert.equal(r.skipped, 1);
  const single = read({ sheetNames: ['S'], sheets: { S: { rows: [HEAD, ['', '990001', '05/11/2026 08:30:00', 1]] } } }, { sheet: 'S', headerRow: 0 });
  assert.deepEqual(single.errors, ['ไม่มีงวด แถวที่ 2'], 'one sheet: the errors read as before');
});

test('readOpdRepSheets with a typed period gives it to every row', () => {
  const r = read(stm(), { fixedRef: 'งวด 1' });
  assert.deepEqual(r.rows.map((x) => x.ref), ['R1', 'R1', 'R2', 'R1'], 'a spec with a period column ignores the typed one');
  const typed = readOpdRepSheets(stm(), { ...SPEC, ref: { fixed: true } }, { sheet: 'รายละเอียด(ข้อมูลปกติ) 1 OP', headerRow: 2, fileName: 'STM.xls', fixedRef: 'งวด 1', reg: 'OPD_UC', payer: 'UC' });
  assert.ok(typed.rows.every((x) => x.ref === 'งวด 1'));
  assert.equal(typed.dupInRound.n, 1);
});

test('rowsWhere names rows by row number for one sheet and by sheet and row for several', () => {
  const refs = [{ sheet: 'A', row: 4 }, { sheet: 'A', row: 8 }, { sheet: 'B', row: 3 }];
  assert.equal(rowsWhere(refs.slice(0, 2), false), 'แถวที่ 4, 8');
  assert.equal(rowsWhere(refs, true), 'ชีต A แถวที่ 4, 8 · ชีต B แถวที่ 3');
  assert.equal(rowsWhere([], true), '');
});

test('onePerTemplate keeps the first sheet of each template, in order', () => {
  const c = [{ name: 'ก', sheet: 'S1' }, { name: 'ข', sheet: 'S1' }, { name: 'ก', sheet: 'S2' }, { name: 'ข', sheet: 'S3' }];
  assert.deepEqual(onePerTemplate(c).map((x) => `${x.name}@${x.sheet}`), ['ก@S1', 'ข@S1']);
  const borrowed = [{ name: 'ก', from: 'OPD_OFC', sheet: 'S1' }, { name: 'ก', from: 'OPD_SSS', sheet: 'S1' }, { name: 'ก', from: 'OPD_OFC', sheet: 'S2' }];
  assert.equal(onePerTemplate(borrowed).length, 2, 'templates of the same name from two registers stay apart');
});
