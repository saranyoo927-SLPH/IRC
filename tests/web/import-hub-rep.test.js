import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combineRepFiles, refsAt, refsText, hubNotFoundRows, HUB_NOT_FOUND_HEADER } from '../../web/js/import/hub-rep.js';

const row = (hn, ref = 'REP1', comp = 100) => ({ key: `${hn}|2026-10-05|0830`, ref, comp, cr: null });
const r1 = row('990001');
// sheets: [[sheetName, rows, rowNos?]]
const opt = (sheets, o = {}) => ({
  id: 'x', type: 'REP', reg: 'OPD_UC', name: 'STM UC', payer: 'UC', spec: {}, needsRef: false,
  sheets: sheets.map(([sheet, rows, rowNos]) => ({ sheet, headerRow: 12, read: { rows, rowNos: rowNos || rows.map((_, i) => 13 + i), skipped: 0, errors: [] } })),
  ...o,
});
const ref = (file, sheet, row) => ({ file, sheet, row });

test('rows of one sheet are all sent, with their file, sheet and row', () => {
  const { groups } = combineRepFiles([{ name: 'S1.xls', option: opt([['ข้อมูลปกติ', [r1, r1]]]) }]);
  assert.equal(groups[0].rows.length, 2);
  assert.deepEqual(groups[0].refs, [ref('S1.xls', 'ข้อมูลปกติ', 13), ref('S1.xls', 'ข้อมูลปกติ', 14)]);
  assert.deepEqual(groups[0].fileNames, ['S1.xls']);
});

test('the same visit and period in a later sheet or file is not sent and counts as a repeat of this round', () => {
  const { groups } = combineRepFiles([
    { name: 'S1.xls', option: opt([['ข้อมูลปกติ', [r1]], ['ข้อมูลอุทธรณ์', [r1]]]) },
    { name: 'S2.xls', option: opt([['ข้อมูลปกติ', [r1]]]) },
  ]);
  const g = groups[0];
  assert.equal(g.rows.length, 1);
  assert.deepEqual(g.dupInRound, { n: 2, refs: [ref('S1.xls', 'ข้อมูลอุทธรณ์', 13), ref('S2.xls', 'ข้อมูลปกติ', 13)] });
});

test('the same visit with another period is not a repeat', () => {
  const { groups } = combineRepFiles([{ name: 'S1.xls', option: opt([['ก', [r1]], ['ข', [row('990001', 'REP2')]]]) }]);
  assert.equal(groups[0].rows.length, 2);
  assert.deepEqual(groups[0].dupInRound, { n: 0, refs: [] });
});

test('rows without a time repeat on HN + date + period', () => {
  const a = { hn: '990001', date: '2026-10-05', ref: 'REP1', comp: 5, cr: null };
  const { groups } = combineRepFiles([{ name: 'S1.xls', option: opt([['ก', [a]], ['ข', [{ ...a }, { ...a, date: '2026-10-06' }]]]) }]);
  assert.equal(groups[0].rows.length, 2);
  assert.equal(groups[0].dupInRound.n, 1);
});

test('a repeat is found across payers of the same register, not across registers', () => {
  const { groups } = combineRepFiles([
    { name: 'a.xls', option: opt([['ก', [r1]]]) },
    { name: 'b.xls', option: opt([['ก', [r1]]], { payer: 'อื่น ๆ' }) },
    { name: 'c.xls', option: opt([['ก', [r1]]], { reg: 'OPD_OFC', payer: 'จ่ายตรง' }) },
  ]);
  assert.deepEqual(groups.map((g) => [g.id, g.rows.length, g.dupInRound.n]), [['OPD_UC|UC', 1, 0], ['OPD_OFC|จ่ายตรง', 1, 0]]);
});

test('a group whose every row repeats an earlier sheet is absent from groups; its repeats are kept in repeatsOnly', () => {
  const { groups, repeatsOnly } = combineRepFiles([
    { name: 'o.xls', option: opt([['ก', [row('990009')]]], { reg: 'OPD_OFC', payer: 'จ่ายตรง' }) },
    { name: 'a.xls', option: opt([['ก', [r1]]]) },
    { name: 'b.xls', option: opt([['ก', [r1]], ['ข', [r1]]], { payer: 'อื่น ๆ' }) },
  ]);
  assert.deepEqual(groups.map((g) => g.id), ['OPD_UC|UC', 'OPD_OFC|จ่ายตรง']);
  assert.deepEqual(repeatsOnly, [
    { id: 'OPD_UC|อื่น ๆ', reg: 'OPD_UC', payer: 'อื่น ๆ', dupInRound: { n: 2, refs: [ref('b.xls', 'ก', 13), ref('b.xls', 'ข', 13)] } },
  ]);
  assert.deepEqual(combineRepFiles([{ name: 'a.xls', option: opt([['ก', [r1]]]) }]).repeatsOnly, []);
});

test('one group per register and payer, in OPD_REGS order; template names joined within 60 characters', () => {
  const long = 'ก'.repeat(40);
  const { groups } = combineRepFiles([
    { name: 'a.xls', option: opt([['ก', [row('990003')]]], { reg: 'OPD_OFC', payer: 'จ่ายตรง', name: 'OFC' }) },
    { name: 'b.xls', option: opt([['ก', [row('990001')]]], { name: long }) },
    { name: 'c.xls', option: opt([['ก', [row('990002')]]], { payer: 'อื่น ๆ', name: 'T2' }) },
    { name: 'd.xls', option: opt([['ก', [row('990004')]]], { name: long + 'ข' }) },
    { name: 'e.xls', option: opt([['ก', [row('990005')]]], { name: long }) },
  ]);
  assert.deepEqual(groups.map((g) => g.id), ['OPD_UC|UC', 'OPD_UC|อื่น ๆ', 'OPD_OFC|จ่ายตรง']);
  assert.ok(groups[0].template.length <= 60);
  assert.equal(groups[0].template, (long + ', ' + long + 'ข').slice(0, 60));
  assert.equal(groups[1].template, 'T2');
  assert.deepEqual(groups[0].fileNames, ['b.xls', 'd.xls', 'e.xls']);
});

test('a fixed-period template takes the typed period, or is held back and named in missingRef', () => {
  const fixed = opt([['ก', [row('990001', 'ชั่วคราว')]]], { name: 'รายเดือน', needsRef: true });
  const ok = combineRepFiles([{ name: 'a.xls', option: fixed, ref: ' 2569-10 ' }]);
  assert.deepEqual(ok.groups[0].rows.map((r) => r.ref), ['2569-10']);
  assert.equal(fixed.sheets[0].read.rows[0].ref, 'ชั่วคราว'); // the option is not mutated
  const out = combineRepFiles([{ name: 'a.xls', option: fixed }, { name: 'b.xls', option: fixed, ref: '  ' }]);
  assert.deepEqual(out.missingRef, ['รายเดือน']);
  assert.deepEqual(out.groups, []);
});

test('the repeat check uses the typed period of a fixed-period template', () => {
  const fixed = opt([['ก', [row('990001', 'ชั่วคราว')]]], { name: 'รายเดือน', needsRef: true });
  const { groups } = combineRepFiles([{ name: 'a.xls', option: fixed, ref: 'M1' }, { name: 'b.xls', option: fixed, ref: 'M2' }, { name: 'c.xls', option: fixed, ref: 'M1' }]);
  assert.equal(groups[0].rows.length, 2);
  assert.equal(groups[0].dupInRound.n, 1);
});

test('refsAt, refsText and hubNotFoundRows name file, sheet and row, never the HN', () => {
  const refs = [ref('S1.xls', 'ข้อมูลปกติ', 14), ref('S1.xls', 'ข้อมูลปกติ', 20), ref('S2.xls', 'ผู้พิการ D1', 3)];
  assert.equal(refsText(refs), 'S1.xls ชีต ข้อมูลปกติ แถวที่ 14, 20 · S2.xls ชีต ผู้พิการ D1 แถวที่ 3');
  assert.deepEqual(refsAt([1, 3, 9, 0], refs), [refs[0], refs[2]]);
  const many = Array.from({ length: 5 }, (_, i) => ref('S.xls', 'ก', i + 1));
  assert.equal(refsText(many, 2), 'S.xls ชีต ก แถวที่ 1, 2 (แสดง 2 แถวแรก)');
  assert.equal(HUB_NOT_FOUND_HEADER.length, 6);
  const out = hubNotFoundRows({ rows: [r1], refs: [ref('S1.xls', 'ข้อมูลปกติ', 13)] }, [{ i: 0, an: '99xxx01 2026-10-05 08:30' }, { i: 5, an: 'x' }]);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].slice(0, 3), ['S1.xls', 'ข้อมูลปกติ', 13]);
  assert.equal(out[0][4], 'REP1');
  assert.equal(out[0][5], 100);
  assert.ok(!JSON.stringify(out).includes('990001'));
});

// M5: the backend resolves a row without a time to the visit of that HN and date, so a row with a time and a row
// without one of the same HN + date + period are the same visit when the day has one visit (importing sheet by sheet
// marks the second "ซ้ำ"), and the row without a time is ambiguous when it has two (not imported either way). The row
// with the time is kept, whichever sheet comes first; the row without one is a repeat of this round.
const noTime = (hn, ref = 'REP1', comp = 100) => ({ hn, date: '2026-10-05', ref, comp, cr: null });

test('a row without a time in a later sheet repeats a row with a time of the same HN, date and period', () => {
  const { groups } = combineRepFiles([{ name: 'S1.xls', option: opt([['ก', [r1]], ['ข', [noTime('990001')]]]) }]);
  assert.deepEqual(groups[0].rows, [r1]);
  assert.deepEqual(groups[0].dupInRound, { n: 1, refs: [ref('S1.xls', 'ข', 13)] });
});

test('a row with a time in a later sheet replaces an earlier row without one; the earlier row is the repeat', () => {
  const { groups } = combineRepFiles([
    { name: 'S1.xls', option: opt([['ก', [noTime('990001'), noTime('990002')]]]) },
    { name: 'S2.xls', option: opt([['ข', [r1]]]) },
  ]);
  assert.deepEqual(groups[0].rows, [noTime('990002'), r1]);
  assert.deepEqual(groups[0].refs, [ref('S1.xls', 'ก', 14), ref('S2.xls', 'ข', 13)]);
  assert.deepEqual(groups[0].dupInRound, { n: 1, refs: [ref('S1.xls', 'ก', 13)] });
  assert.deepEqual(groups[0].fileNames, ['S1.xls', 'S2.xls']);
});

test('the replaced row of another payer of the register is its repeat; a payer left with no row is in repeatsOnly', () => {
  const { groups, repeatsOnly } = combineRepFiles([
    { name: 'a.xls', option: opt([['ก', [noTime('990001')]]], { payer: 'อื่น ๆ' }) },
    { name: 'b.xls', option: opt([['ก', [r1]]]) },
  ]);
  assert.deepEqual(groups.map((g) => [g.id, g.rows.length]), [['OPD_UC|UC', 1]]);
  assert.deepEqual(repeatsOnly, [{ id: 'OPD_UC|อื่น ๆ', reg: 'OPD_UC', payer: 'อื่น ๆ', dupInRound: { n: 1, refs: [ref('a.xls', 'ก', 13)] } }]);
});

test('time or no time: another period, another day or another register is not a repeat; one sheet sends all its rows', () => {
  const sameSheet = combineRepFiles([{ name: 'S1.xls', option: opt([['ก', [r1, noTime('990001')]]]) }]);
  assert.equal(sameSheet.groups[0].rows.length, 2);
  const other = combineRepFiles([
    { name: 'a.xls', option: opt([['ก', [r1]]]) },
    { name: 'b.xls', option: opt([['ก', [noTime('990001', 'REP2'), { ...noTime('990001'), date: '2026-10-06' }]]]) },
    { name: 'c.xls', option: opt([['ก', [noTime('990001')]]], { reg: 'OPD_OFC', payer: 'จ่ายตรง' }) },
  ]);
  assert.deepEqual(other.groups.map((g) => [g.id, g.rows.length, g.dupInRound.n]), [['OPD_UC|UC', 3, 0], ['OPD_OFC|จ่ายตรง', 1, 0]]);
});

test('a row with neither a visit key nor HN and date is sent and never taken for a repeat', () => {
  const odd = { ref: 'REP1', comp: 1, cr: null };
  const { groups } = combineRepFiles([{ name: 'S1.xls', option: opt([['ก', [odd]], ['ข', [{ ...odd }]]]) }]);
  assert.equal(groups[0].rows.length, 2);
  assert.equal(groups[0].dupInRound.n, 0);
});

test('a row whose sheet row number is missing is named with "-", not "undefined"', () => {
  const o = opt([['ก', [r1, row('990002')]]]);
  o.sheets[0].read.rowNos = [13];
  const { groups } = combineRepFiles([{ name: 'S1.xls', option: o }]);
  assert.deepEqual(groups[0].refs, [ref('S1.xls', 'ก', 13), ref('S1.xls', 'ก', '-')]);
  assert.equal(refsText(groups[0].refs), 'S1.xls ชีต ก แถวที่ 13, -');
});
