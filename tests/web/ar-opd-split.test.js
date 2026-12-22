import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rightOwnership, splitOpdSetup } from '../../web/js/ar/opd-split.js';
import { combineOpdSetup } from '../../web/js/ar/opd-map.js';

const S = (hn, time, right, gross) => ({ key: `${hn}|2026-11-05|${time}`, vn: '', hn, name: 'n', service_date: '2026-11-05', right_name: right, gross });
const C = (hn, hhmm, amount, row) => ({ hn, ymd: '2026-11-05', hhmm, amount, row });
const file = (name, lastModified, rows) => ({ name, lastModified, rows });

const data = {
  regs: {
    OPD_UC: ['UC ใน จังหวัด', 'กองทุนย่อยCENTRAL REIMBURSE'],
    OPD_OFC: ['จ่ายตรง', 'กองทุนย่อยCENTRAL REIMBURSE'],
    OPD_SSS: ['ประกันสังคม'],
    OPD_LGO: [],
    IPD: ['UC ใน จังหวัด'],
    __proto__x: ['จ่ายตรง'],
    OPD_OTH: 'x',
  },
};

test('rightOwnership skips non-OPD keys and non-arrays; a name in two registers is multi', () => {
  const o = rightOwnership(data);
  assert.deepEqual(o.regs, ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS']);
  assert.equal(o.owner.get('จ่ายตรง'), 'OPD_OFC');
  assert.equal(o.owner.get('UC ใน จังหวัด'), 'OPD_UC');
  assert.equal(o.owner.has('กองทุนย่อยCENTRAL REIMBURSE'), false);
  assert.deepEqual(o.multi.get('กองทุนย่อยCENTRAL REIMBURSE'), ['OPD_UC', 'OPD_OFC']);
  assert.equal(o.multi.size, 1);
});

test('rightOwnership: unusable answers give an empty result', () => {
  for (const d of [null, undefined, {}, { regs: null }, { regs: 'x' }]) {
    const o = rightOwnership(d);
    assert.deepEqual(o.regs, []);
    assert.equal(o.owner.size, 0);
    assert.equal(o.multi.size, 0);
  }
  assert.deepEqual(rightOwnership({ regs: Object.create({ OPD_UC: ['a'] }) }).regs, []);
});

test('each register gets exactly what combineOpdSetup gives it with its own rights', () => {
  const setupFiles = [file('a', 1, [S('990001', '0830', 'UC ใน จังหวัด', 1000), S('990002', '0900', 'จ่ายตรง', 300), S('990003', '1000', 'ประกันสังคม', 50)])];
  const crFiles = [{ name: 'c', lastModified: 1, template: 'A', rows: [C('990001', '0830', 100, 2)] }];
  const out = splitOpdSetup({ setupFiles, crFiles }, data);
  assert.deepEqual(out.byReg.OPD_OFC, combineOpdSetup({ setupFiles, crFiles: [] }, [{ right_name: 'จ่ายตรง' }]).rows);
  assert.deepEqual(out.byReg.OPD_UC, combineOpdSetup({ setupFiles, crFiles }, [{ right_name: 'UC ใน จังหวัด' }]).rows);
  assert.deepEqual(out.byReg.OPD_LGO, []);
  assert.equal(out.byReg.OPD_UC[0].cr, 100);
  assert.deepEqual(Object.keys(out.byReg), ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS']);
  assert.equal('OPD_OTH' in out.byReg, false);
  assert.equal('IPD' in out.byReg, false);
});

test('a right whose spacing differs from MAPPING still goes to its register', () => {
  const out = splitOpdSetup({ setupFiles: [file('a', 1, [S('990001', '0830', 'UC  ใน   จังหวัด', 10)])], crFiles: [] }, data);
  assert.equal(out.byReg.OPD_UC.length, 1);
  assert.deepEqual(out.noOwner, []);
});

test('rights no register has, and rights several have, are not imported', () => {
  const rows = [S('990001', '0830', 'ชำระเงินเอง', 10), S('990002', '0830', 'ชำระเงินเอง', 10), S('990003', '0830', 'กองทุนย่อยCENTRAL REIMBURSE', 10)];
  const out = splitOpdSetup({ setupFiles: [file('a', 1, rows)], crFiles: [] }, data);
  assert.deepEqual(out.noOwner, [{ right: 'ชำระเงินเอง', n: 2 }]);
  assert.deepEqual(out.multiOwner, [{ right: 'กองทุนย่อยCENTRAL REIMBURSE', regs: ['OPD_UC', 'OPD_OFC'], n: 1 }]);
  for (const reg of Object.keys(out.byReg)) assert.deepEqual(out.byReg[reg], []);
});

test('CR goes to OPD_UC only; a visit with two rights is counted once', () => {
  const setupFiles = [file('a', 1, [S('990001', '0830', 'UC ใน จังหวัด', 1000), S('990001', '0830', 'จ่ายตรง', 300)])];
  const crFiles = [{ name: 'c', lastModified: 1, template: 'A', rows: [C('990001', '0830', 100, 2)] }];
  const out = splitOpdSetup({ setupFiles, crFiles }, data);
  assert.equal(out.byReg.OPD_UC[0].cr, 100);
  assert.equal(out.byReg.OPD_OFC[0].cr, 0);
  assert.equal(out.multiRightVisits, 1);
  assert.equal(out.stats.dupWithin, 0);
});

test('file-level counts once, row counts summed, CR counts from the UC run', () => {
  const f1 = file('a', 1, [S('990001', '0830', 'จ่ายตรง', 10), S('990002', '0830', 'UC ใน จังหวัด', 0), S('990003', '0830', 'ประกันสังคม', 0)]);
  const f2 = file('b', 2, [S('990001', '0830', 'จ่ายตรง', 20)]);
  const crFiles = [{ name: 'cr.xlsx', lastModified: 1, template: 'A', rows: [C('990001', '0830', 5, 2)] }];
  const out = splitOpdSetup({ setupFiles: [f1, f2], crFiles }, data);
  assert.equal(out.stats.dupAcross, 1);
  assert.deepEqual(out.winners, [{ name: 'b', n: 1 }]);
  assert.equal(out.stats.zero, 2);
  assert.equal(out.stats.crNotFound, 1);
  assert.equal(out.crNotFoundRows.length, 1);
  assert.equal(out.crNotFoundRows[0].name, 'cr.xlsx');
});

test('no OPD_UC: CR counts are zero', () => {
  const noUc = { regs: { OPD_OFC: ['จ่ายตรง'] } };
  const crFiles = [{ name: 'cr', lastModified: 1, template: 'A', rows: [C('990001', '0830', 5, 2)] }];
  const out = splitOpdSetup({ setupFiles: [file('a', 1, [S('990001', '0830', 'จ่ายตรง', 10)])], crFiles }, noUc);
  for (const k of ['dupCrFiles', 'crDupAcross', 'crOverGross', 'crNegative', 'crAmbiguous', 'crNotFound']) assert.equal(out.stats[k], 0, k);
  assert.deepEqual(out.crAmbiguousRows, []);
  assert.deepEqual(out.crNotFoundRows, []);
});

const data2 = { regs: { OPD_UC: ['UC ใน จังหวัด', 'UC นอก จังหวัด'], OPD_OFC: ['จ่ายตรง', 'จ่ายตรง บำนาญ'] } };

test('zero, dupWithin and negative are summed per register (a visit with two rights counts in each)', () => {
  const rows = [
    S('990001', '0830', 'UC ใน จังหวัด', 0), S('990001', '0830', 'จ่ายตรง', 0), // zero in both registers
    S('990002', '0830', 'UC ใน จังหวัด', 10), S('990002', '0830', 'UC นอก จังหวัด', 5), // dupWithin in UC
    S('990003', '0830', 'จ่ายตรง', 10), S('990003', '0830', 'จ่ายตรง บำนาญ', 5), // dupWithin in OFC
    S('990004', '0830', 'UC ใน จังหวัด', -5), S('990004', '0830', 'จ่ายตรง', -5), // negative in both
  ];
  const out = splitOpdSetup({ setupFiles: [file('a', 1, rows)], crFiles: [] }, data2);
  assert.equal(out.stats.zero, 2);
  assert.equal(out.stats.dupWithin, 2);
  assert.equal(out.stats.negative, 2);
  const union = combineOpdSetup({ setupFiles: [file('a', 1, rows)], crFiles: [] }, data2.regs.OPD_UC.concat(data2.regs.OPD_OFC).map((right_name) => ({ right_name })));
  assert.equal(union.stats.zero, 1); // the combined run would have said 1: the page sums per register
});

test('names that differ only in spacing across two registers are multi-register and not imported', () => {
  const d = { regs: { OPD_UC: ['UC  ใน   จังหวัด'], OPD_OFC: ['UC ใน จังหวัด'] } };
  const o = rightOwnership(d);
  assert.equal(o.owner.size, 0);
  assert.deepEqual([...o.multi.values()], [['OPD_UC', 'OPD_OFC']]);
  const out = splitOpdSetup({ setupFiles: [file('a', 1, [S('990001', '0830', 'UC ใน จังหวัด', 10)])], crFiles: [] }, d);
  assert.deepEqual(out.multiOwner.map((m) => [m.regs, m.n]), [[['OPD_UC', 'OPD_OFC'], 1]]);
  for (const reg of Object.keys(out.byReg)) assert.deepEqual(out.byReg[reg], []);
});

test('with a CR file, no row of a register other than OPD_UC has a CR amount', () => {
  const setupFiles = [file('a', 1, [S('990001', '0830', 'UC ใน จังหวัด', 1000), S('990002', '0830', 'จ่ายตรง', 300), S('990003', '0830', 'ประกันสังคม', 50)])];
  const crFiles = [{ name: 'c', lastModified: 1, template: 'A', rows: [C('990001', '0830', 100, 2), C('990002', '0830', 100, 3), C('990003', '0830', 20, 4)] }];
  const out = splitOpdSetup({ setupFiles, crFiles }, data);
  assert.equal(out.byReg.OPD_UC[0].cr, 100);
  for (const reg of ['OPD_OFC', 'OPD_LGO', 'OPD_SSS']) for (const r of out.byReg[reg]) assert.equal(r.cr, 0, reg);
  assert.ok(out.byReg.OPD_OFC.length && out.byReg.OPD_SSS.length);
});
