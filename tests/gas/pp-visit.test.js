import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { BH, BILL, cid13, visit } from '../helpers/pp-data.js';

const { ctx: G, ev } = loadGas();

test('every real BH label gets its kind', () => {
  const want = { anc:'anc', lab1:'lab1', lab2:'lab2', us:'us', dentalExam:'dental-exam', dentalClean:'dental-clean', ppExam:'pp-exam',
    ppDrug:'pp-drug', pregTest:'preg-test', pillComb:'pill-comb', pillProg:'pill-prog', implant:'implant', implantRemove:'implant-remove',
    abortion:'abortion', fpg:'fpg', tchdl:'tchdl', cbc:'cbc', iron:'iron', brca:'brca', risk90004:'risk90004', cervical:'cervical' };
  for (const [k, kind] of Object.entries(want)) assert.equal(G.ppBhKind_(BH[k]), kind, k);
  assert.equal(G.ppBhKind_('PPFS-99_อะไรก็ไม่รู้ (77777)'), null);
});
test('split keeps commas inside parentheses', () => {
  assert.deepEqual(plain(G.ppSplitBh_(BH.anc + ', ' + BH.fpg + ',')), [BH.anc, BH.fpg]);
  assert.deepEqual(plain(G.ppSplitBh_(BH.abortion)), [BH.abortion]); // double space before "(AB001-3"
});
test('FP002 label is the implant, not an IUD', () => assert.equal(G.ppKindOf_('implant').code, 'PPFS-034'));
test('default on/off', () => {
  const off = plain(ev('PP_BH_KINDS_')).filter((k) => !k.defaultOn).map((k) => k.kind).sort();
  assert.deepEqual(off, ['brca', 'cervical', 'risk90004']);
});
test('age, sex, Thai ID, codes, Thai date', () => {
  assert.equal(G.ppAgeYears_('45-03-12'), 45); assert.equal(G.ppAgeYears_(''), null);
  assert.equal(G.ppSexOf_('นางสาว ทดสอบ'), 'F'); assert.equal(G.ppSexOf_('ด.ช.ทดสอบ'), 'M'); assert.equal(G.ppSexOf_('Mr. Test'), '');
  for (const p of ['0', '6', '7']) assert.equal(G.ppNonThaiCid_(cid13(p, 990001)), true, p);
  for (const p of ['1', '3', '8']) assert.equal(G.ppNonThaiCid_(cid13(p, 990001)), false, p);
  assert.equal(G.ppNonThaiCid_('99003011'), false); assert.equal(G.ppCid13_('99003011'), '');
  assert.deepEqual(plain(G.ppCodes_('Z12.1, z39.2')), ['Z121', 'Z392']);
  assert.deepEqual(plain(G.ppCodes_('27.24')), ['2724']);
  assert.equal(G.ppThaiDate_('2026-11-03'), '3 พ.ย. 2569');
});
test('kinds: codes exist in the price table, code lookup takes the first match', () => {
  const prices = new Set(plain(ev('PP_PPFS_2569_')).map((r) => r.code));
  for (const k of plain(ev('PP_BH_KINDS_'))) if (k.code) assert.ok(prices.has(k.code), k.kind);
  assert.equal(G.ppKindOfCode_('PPFS-005'), 'dental-exam');
  assert.equal(G.ppKindOfCode_('PPFS-999'), '');
});
test('visit() helper keys and fiscal year', () => {
  const v = visit({ bh: [BH.anc, BH.fpg], date: '2026-10-05' });
  assert.equal(v.visit_key, '990000301|2026-10-05|0900');
  assert.equal(v.fy, 2570); assert.equal(visit({ date: '2026-09-30' }).fy, 2569);
  assert.deepEqual(Object.keys(visit({})), ['visit_key','fy','vn','hn','cid','name','age','date','time','right_main','rep','seq','clinic','lmp','gravida','bh','pdx','sdx','op','labs','fp_drugs','fp_charge','pp_bill','import_id']);
  assert.equal(v.bh, BH.anc + ',' + BH.fpg); assert.notEqual(v.vn, visit().vn);
  // a real service's row: the ANC label's charge, CBC with a Lab 1 label; o wins
  assert.deepEqual(JSON.parse(v.pp_bill), [BILL.anc]); assert.equal(v.labs, '');
  assert.equal(visit({ bh: [BH.lab1] }).labs, 'CBC.'); assert.equal(visit({ bh: [BH.us], labs: 'x' }).labs, 'x');
  assert.equal(visit({ bh: [BH.anc], pp_bill: '' }).pp_bill, ''); assert.equal(visit({}).pp_bill, '[]');
});
test('FY of a date', () => {
  assert.equal(G.ppFyOfDate_('2026-09-30'), 2569);
  assert.equal(G.ppFyOfDate_('2026-10-01'), 2570);
  assert.equal(G.ppFyOfDate_('05/10/2026'), 0);
  assert.equal(G.ppFyOfDate_(''), 0);
});
test('charge names → the kinds they confirm (PP_BILL_ITEMS_)', () => {
  assert.deepEqual(plain(G.ppBillKinds_([BILL.anc, BILL.pregTest, BILL.iron, 'ค่าบริการผู้ป่วยนอก', '66 ค่ายา Triferdine (PNC: Postnatal care)'])),
    { anc: true, 'preg-test': true, iron: true });
  assert.deepEqual(plain(G.ppBillKinds_(['ค่าบริการดูแลการฝากครรภ์'])), { anc: true }); // one เ or two
  assert.deepEqual(plain(G.ppBillKinds_([])), {});
  assert.deepEqual(plain(ev('PP_BILL_ITEMS_')).map((b) => b.kind), ['anc', 'preg-test', 'iron']);
  assert.equal(G.ppBillKind_('anc'), true); assert.equal(G.ppBillKind_('lab1'), false);
  assert.equal(G.ppHasCbc_('Pregnancy Test | CBC.'), true); assert.equal(G.ppHasCbc_('cbc'), true);
  assert.equal(G.ppHasCbc_('HbA1C | CBCX'), false); assert.equal(G.ppHasCbc_(''), false);
});
test('child age in months, iron-drug names, the two child kinds', () => {
  assert.equal(G.ppAgeMonths_('01-02-10'), 14); assert.equal(G.ppAgeMonths_('00-06-00'), 6); assert.equal(G.ppAgeMonths_(' 12-11-00'), 155);
  assert.equal(G.ppAgeMonths_(''), null); assert.equal(G.ppAgeMonths_('1 ปี'), null); assert.equal(G.ppAgeMonths_(null), null);
  assert.equal(ev('PP_CHILD_MONTHS_'), 156);
  const re = ev('PP_IRON_DRUG_RE_');
  for (const n of ['EUROFER-IRON 60 ML  (ferric hydroxide polymaltose', 'Fer in sol.(elemental iron 15mg/0.6ml) 15 mg/0.6ml', 'Ferrofolic', 'ยาน้ำเสริมธาตุเหล็ก', 'Ferrous sulfate 200 mg', 'Iron-folic tab']) assert.ok(re.test(n), n);
  // Not iron supplements: 'iron' inside a word, and the iron chelators.
  for (const n of ['DMPA 150 mg/ml inj', 'Paracetamol syrup', 'ANNA tab', 'Spironolactone 25 mg', 'Desferrioxamine 500 mg inj', 'Ferriprox 500 mg']) assert.ok(!re.test(n), n);
  assert.deepEqual(plain(ev('PP_BH_KINDS_')).slice(-2), [
    { kind: 'child-hb', label: 'ตรวจ Hb/Hct เด็ก', code: 'PPFS-080', defaultOn: true },
    { kind: 'child-iron', label: 'ยาน้ำเสริมธาตุเหล็กเด็ก', code: 'PPFS-081', defaultOn: true }]);
});
