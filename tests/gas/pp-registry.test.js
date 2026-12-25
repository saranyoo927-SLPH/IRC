import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { BH, BILL, cid13, visit } from '../helpers/pp-data.js';

const { ctx: G } = loadGas();
// FY 2569-2576 priced, so the 5-year windows can run across years
const PRICES = {};
for (let fy = 2569; fy <= 2576; fy++) PRICES[fy] = plain(G.ppSeedPriceRows_(fy));
const build = (visits, more = {}) => plain(G.ppBuildRegistry_({ visits, pricesByFy: PRICES, countedByFy: {}, ...more }));

const WOMAN = 'นางสาว ทดสอบ';
const MAN = 'นาย ทดสอบ';
const W = cid13('1', 1);
// A woman's visit; o overrides anything.
const w = (o = {}) => visit({ name: WOMAN, cid: W, ...o });
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const byCode = (r, code) => r.items.filter((i) => i.code === code);
const only = (r, code) => { const a = byCode(r, code); assert.equal(a.length, 1, code); return a[0]; };

test('BH labels map to price codes; unknown label counted, not an item', () => {
  const want = [['anc', 'PPFS-001'], ['lab1', 'PPFS-002'], ['lab2', 'PPFS-003'], ['us', 'PPFS-004'], ['ppExam', 'PPFS-027'], ['ppDrug', 'PPFS-028'],
    ['pregTest', 'PPFS-029'], ['implant', 'PPFS-034'], ['implantRemove', 'PPFS-035'], ['abortion', 'PPFS-038'], ['iron', 'PPFS-068']];
  for (const [k, code] of want) {
    const r = build([w({ bh: [BH[k]], age: '20-00-00' })]);
    const it = only(r, code);
    assert.equal(it.status, 'counted', k); assert.equal(it.qty, 1, k); assert.equal(it.src, 'BH', k); assert.equal(it.reason, '', k);
    assert.equal(it.label, BH[k]); assert.equal(it.fy, 2570); assert.equal(it.rate, Number(PRICES[2570].find((p) => p.code === code).rate), k);
  }
  const r = build([w({ bh: ['PPFS-99_อะไรก็ไม่รู้ (77777)', 'PPFS-99_อะไรก็ไม่รู้ (77777)', 'PPFS-98_อีกอัน (88888)'] })]);
  assert.deepEqual(r.items, []);
  assert.deepEqual(plain(r.unknownByFy), { 2570: [{ label: 'PPFS-99_อะไรก็ไม่รู้ (77777)', count: 2 }, { label: 'PPFS-98_อีกอัน (88888)', count: 1 }] });
  // each FY counts its own visits' labels
  const two = build([w({ bh: ['PPFS-99_อะไรก็ไม่รู้ (77777)'] }), w({ date: '2026-08-01', bh: ['PPFS-99_อะไรก็ไม่รู้ (77777)'] })]);
  assert.deepEqual(plain(two.unknownByFy), { 2569: [{ label: 'PPFS-99_อะไรก็ไม่รู้ (77777)', count: 1 }], 2570: [{ label: 'PPFS-99_อะไรก็ไม่รู้ (77777)', count: 1 }] });
});

test('BRCA, 90004 and cervical are excluded by default; BRCA counts when switched on and PPFS-064 is priced', () => {
  const v = w({ bh: [BH.brca, BH.risk90004, BH.cervical] });
  const r = build([v]);
  assert.equal(r.items.length, 3);
  for (const i of r.items) { assert.equal(i.status, 'excluded'); assert.equal(i.reason, 'ชนิดนี้ตั้งค่าไม่นับ'); assert.equal(i.qty, 0); }
  // switched on, but PPFS-064 has no price row
  const on = { 2570: { brca: true, risk90004: true, cervical: true } };
  const r2 = build([v], { countedByFy: on });
  for (const i of r2.items) { assert.equal(i.status, 'excluded'); assert.equal(i.reason, 'ไม่มีราคาในปีงบนี้'); }
  const priced = { 2569: PRICES[2569], 2570: [...PRICES[2570], plain(G.ppOfficialPriceRow_('PPFS-064', 2570))] };
  const r3 = build([v], { countedByFy: on, pricesByFy: priced });
  const b = only(r3, 'PPFS-064');
  assert.equal(b.status, 'counted'); assert.equal(b.qty, 1); assert.equal(b.rate, 500);
});

test('no price row in the FY → excluded "ไม่มีราคาในปีงบนี้"', () => {
  const r = build([w({ bh: [BH.anc] })], { pricesByFy: { 2569: PRICES[2569] } });
  const i = only(r, 'PPFS-001');
  assert.equal(i.status, 'excluded'); assert.equal(i.reason, 'ไม่มีราคาในปีงบนี้'); assert.equal(i.qty, 0);
  // a kind switched off wins over a missing price
  const r2 = build([w({ bh: [BH.anc] })], { pricesByFy: {}, countedByFy: { 2570: { anc: false } } });
  assert.equal(only(r2, 'PPFS-001').reason, 'ชนิดนี้ตั้งค่าไม่นับ');
});

test('Lab 1 twice in one pregnancy: second "เกิน 1 ครั้งต่อการตั้งครรภ์"; new gravida or LMP >14 days or >300 days starts a new pregnancy', () => {
  const d1 = '2026-10-05';
  const lab = (o) => w({ bh: [BH.lab1], ...o });
  let r = build([lab({ date: d1 }), lab({ date: addDays(d1, 30) })]);
  assert.deepEqual(byCode(r, 'PPFS-002').map((i) => [i.status, i.reason]), [['counted', ''], ['ineligible', 'เกิน 1 ครั้งต่อการตั้งครรภ์']]);
  assert.equal(byCode(r, 'PPFS-002')[1].qty, 0);
  // gravida differs
  r = build([lab({ date: d1, gravida: '1' }), lab({ date: addDays(d1, 30), gravida: '2' })]);
  assert.deepEqual(byCode(r, 'PPFS-002').map((i) => i.status), ['counted', 'counted']);
  // gravida empty on one side does not split
  r = build([lab({ date: d1, gravida: '1' }), lab({ date: addDays(d1, 30), gravida: '' })]);
  assert.deepEqual(byCode(r, 'PPFS-002').map((i) => i.status), ['counted', 'ineligible']);
  // the same number written another way is the same pregnancy: '01', 'G1', 1
  for (const g of ['01', 'G1', 1]) {
    r = build([lab({ date: d1, gravida: '1' }), lab({ date: addDays(d1, 30), gravida: g })]);
    assert.deepEqual(byCode(r, 'PPFS-002').map((i) => i.status), ['counted', 'ineligible'], String(g));
  }
  // LMP 14 days apart stays, 15 days apart splits
  r = build([lab({ date: d1, lmp: '2026-08-01' }), lab({ date: addDays(d1, 30), lmp: '2026-08-15' })]);
  assert.deepEqual(byCode(r, 'PPFS-002').map((i) => i.status), ['counted', 'ineligible']);
  r = build([lab({ date: d1, lmp: '2026-08-01' }), lab({ date: addDays(d1, 30), lmp: '2026-08-16' })]);
  assert.deepEqual(byCode(r, 'PPFS-002').map((i) => i.status), ['counted', 'counted']);
  // 300 days from the first item of the group stays, 301 splits
  r = build([lab({ date: d1 }), lab({ date: addDays(d1, 300) })]);
  assert.deepEqual(byCode(r, 'PPFS-002').map((i) => i.status), ['counted', 'ineligible']);
  r = build([lab({ date: d1 }), lab({ date: addDays(d1, 301) })]);
  assert.deepEqual(byCode(r, 'PPFS-002').map((i) => i.status), ['counted', 'counted']);
  // Lab 2 in the same pregnancy is a different code and counts
  r = build([lab({ date: d1 }), w({ bh: [BH.lab2], date: addDays(d1, 10) })]);
  assert.equal(only(r, 'PPFS-003').status, 'counted');
});

test('postpartum exam 4th within 180 days "เกิน 3 ครั้งต่อการคลอด"; drug 3rd "เกิน 2 ครั้งต่อการคลอด"', () => {
  const d1 = '2026-10-05';
  const ex = [0, 10, 20, 30].map((n) => w({ bh: [BH.ppExam], date: addDays(d1, n) }));
  let r = build(ex);
  assert.deepEqual(byCode(r, 'PPFS-027').map((i) => [i.status, i.reason]),
    [['counted', ''], ['counted', ''], ['counted', ''], ['ineligible', 'เกิน 3 ครั้งต่อการคลอด']]);
  const dr = [0, 10, 20].map((n) => w({ bh: [BH.ppDrug], date: addDays(d1, n) }));
  r = build(dr);
  assert.deepEqual(byCode(r, 'PPFS-028').map((i) => [i.status, i.reason]),
    [['counted', ''], ['counted', ''], ['ineligible', 'เกิน 2 ครั้งต่อการคลอด']]);
  // 181 days after the first starts a new delivery
  r = build([...ex.slice(0, 3), w({ bh: [BH.ppExam], date: addDays(d1, 181) })]);
  assert.equal(byCode(r, 'PPFS-027')[3].status, 'counted');
});

test('pregnancy test 5th in a FY "เกิน 4 ครั้งต่อปีงบ"; the count restarts on 1 Oct', () => {
  const vs = ['2026-10-05', '2026-11-05', '2026-12-05', '2027-01-05', '2027-02-05'].map((d) => w({ bh: [BH.pregTest], date: d }));
  let r = build(vs);
  const p = byCode(r, 'PPFS-029');
  assert.deepEqual(p.map((i) => i.status), ['counted', 'counted', 'counted', 'counted', 'ineligible']);
  assert.equal(p[4].reason, 'เกิน 4 ครั้งต่อปีงบ');
  r = build([...vs, w({ bh: [BH.pregTest], date: '2027-10-01' })]);
  const q = byCode(r, 'PPFS-029');
  assert.equal(q[5].fy, 2571); assert.equal(q[5].status, 'counted');
});

test('FPG age 34 and 60 out "อายุไม่อยู่ในเกณฑ์ (35–59 ปี)", 35 and 59 in; second FPG in FY "นับไปแล้วเมื่อ 5 ต.ค. 2569 (1 ครั้งต่อปีงบ)"', () => {
  const fpg = (age, o = {}) => visit({ name: MAN, cid: cid13('1', 2), bh: [BH.fpg], age: age + '-00-00', ...o });
  for (const [age, ok] of [[34, false], [35, true], [59, true], [60, false]]) {
    const i = only(build([fpg(age)]), 'PPFS-062');
    assert.equal(i.status, ok ? 'counted' : 'ineligible', String(age));
    assert.equal(i.reason, ok ? '' : 'อายุไม่อยู่ในเกณฑ์ (35–59 ปี)', String(age));
    assert.equal(i.qty, ok ? 1 : 0);
  }
  const r = build([fpg(40, { date: '2025-10-05' }), fpg(40, { date: '2026-01-10' }), fpg(40, { date: '2026-09-30' })]);
  const f = byCode(r, 'PPFS-062');
  assert.deepEqual(f.map((i) => i.fy), [2569, 2569, 2569]);
  assert.deepEqual(f.map((i) => i.status), ['counted', 'ineligible', 'ineligible']);
  assert.equal(f[1].reason, 'นับไปแล้วเมื่อ 5 ต.ค. 2568 (1 ครั้งต่อปีงบ)');
  const r2 = build([fpg(40, { date: '2025-10-05' }), fpg(40, { date: '2026-10-05' })]);
  assert.deepEqual(byCode(r2, 'PPFS-062').map((i) => i.status), ['counted', 'counted']);
  // the brief's example date: first FPG on 5 Oct 2026 (FY 2570)
  const r3 = build([fpg(40, { date: '2026-10-05' }), fpg(40, { date: '2026-10-20' })]);
  assert.equal(byCode(r3, 'PPFS-062')[1].reason, 'นับไปแล้วเมื่อ 5 ต.ค. 2569 (1 ครั้งต่อปีงบ)');
});

test('TC/HDL again after 1,825 days counts, within 1,825 days "(ทุก 5 ปี)"; FIT within 730 days "(ทุก 2 ปี)"; CBC once per person', () => {
  const tc = (date) => w({ bh: [BH.tchdl], age: '50-00-00', date });
  const d1 = '2026-10-05';
  let r = build([tc(d1), tc(addDays(d1, 1826))]);
  assert.deepEqual(byCode(r, 'PPFS-063').map((i) => i.status), ['counted', 'counted']);
  r = build([tc(d1), tc(addDays(d1, 1825))]);
  const t = byCode(r, 'PPFS-063');
  assert.equal(t[1].status, 'ineligible'); assert.equal(t[1].reason, 'นับไปแล้วเมื่อ 5 ต.ค. 2569 (ทุก 5 ปี)');
  // an over item does not move the window: counted at d1, over at +1000, counts at +1826
  r = build([tc(d1), tc(addDays(d1, 1000)), tc(addDays(d1, 1826))]);
  assert.deepEqual(byCode(r, 'PPFS-063').map((i) => i.status), ['counted', 'ineligible', 'counted']);
  const fit = (date) => w({ pdx: 'Z12.1', age: '55-00-00', date });
  r = build([fit(d1), fit(addDays(d1, 730)), fit(addDays(d1, 1461))]);
  const f = byCode(r, 'PPFS-070');
  assert.deepEqual(f.map((i) => i.status), ['counted', 'ineligible', 'counted']);
  assert.equal(f[1].reason, 'นับไปแล้วเมื่อ 5 ต.ค. 2569 (ทุก 2 ปี)');
  r = build([fit(d1), fit(addDays(d1, 731))]);
  assert.deepEqual(byCode(r, 'PPFS-070').map((i) => i.status), ['counted', 'counted']);
  const cbc = (date) => w({ bh: [BH.cbc], age: '20-00-00', date });
  r = build([cbc(d1), cbc('2028-03-01')]);
  const c = byCode(r, 'PPFS-067');
  assert.equal(c[0].status, 'counted');
  assert.equal(c[1].status, 'ineligible'); assert.equal(c[1].reason, 'นับไปแล้วเมื่อ 5 ต.ค. 2569 (คนละ 1 ครั้ง)');
});

test('woman-only codes on a male prefix "เพศไม่อยู่ในเกณฑ์"; unknown prefix passes; unknown age passes', () => {
  const r = build([visit({ name: MAN, bh: [BH.anc, BH.implant], cid: cid13('1', 3) })]);
  for (const i of r.items) { assert.equal(i.status, 'ineligible'); assert.equal(i.reason, 'เพศไม่อยู่ในเกณฑ์'); assert.equal(i.qty, 0); }
  const r2 = build([visit({ name: 'Mr. Test', bh: [BH.anc], cid: cid13('1', 4) })]);
  assert.equal(only(r2, 'PPFS-001').status, 'counted');
  const r3 = build([visit({ name: MAN, bh: [BH.fpg], age: '', cid: cid13('1', 5) })]);
  assert.equal(only(r3, 'PPFS-062').status, 'counted');
});

test('Thai ID prefixes 0/6/7 "ไม่ใช่คนไทย", 8 counts', () => {
  for (const [p, ok] of [['0', false], ['6', false], ['7', false], ['8', true], ['1', true]]) {
    const i = only(build([w({ bh: [BH.anc], cid: cid13(p, 77) })]), 'PPFS-001');
    assert.equal(i.status, ok ? 'counted' : 'ineligible', p);
    assert.equal(i.reason, ok ? '' : 'ไม่ใช่คนไทย', p);
  }
});

test('dental pair on two days counts once on the later date; one side only "ยังไม่ครบตรวจฟันและขัดฟัน"', () => {
  const d1 = '2026-10-05';
  const e = w({ bh: [BH.dentalExam], date: d1, time: '0900' });
  const c = w({ bh: [BH.dentalClean], date: addDays(d1, 20), time: '1000' });
  let r = build([e, c]);
  const p = byCode(r, 'PPFS-005');
  assert.equal(p.length, 1);
  assert.equal(p[0].status, 'counted'); assert.equal(p[0].qty, 1); assert.equal(p[0].date, addDays(d1, 20)); assert.equal(p[0].visit_key, c.visit_key);
  assert.equal(p[0].key, [c.hn, c.date, c.time, c.vn, 'PPFS-005'].join('|'));
  // the pair is not counted twice: a second pair in the same pregnancy is over
  const e2 = w({ bh: [BH.dentalExam], date: addDays(d1, 40) });
  const c2 = w({ bh: [BH.dentalClean], date: addDays(d1, 41) });
  r = build([e, c, e2, c2]);
  assert.deepEqual(byCode(r, 'PPFS-005').map((i) => [i.status, i.reason]), [['counted', ''], ['ineligible', 'เกิน 1 ครั้งต่อการตั้งครรภ์']]);
  // one side only
  r = build([e]);
  assert.deepEqual(byCode(r, 'PPFS-005').map((i) => [i.status, i.reason, i.qty]), [['ineligible', 'ยังไม่ครบตรวจฟันและขัดฟัน', 0]]);
  // a lone clean beyond the pair
  r = build([e, c, w({ bh: [BH.dentalClean], date: addDays(d1, 50) })]);
  assert.deepEqual(byCode(r, 'PPFS-005').map((i) => [i.status, i.reason]), [['counted', ''], ['ineligible', 'ยังไม่ครบตรวจฟันและขัดฟัน']]);
});

test('DMPA without BH → PPFS-032; ANNA with FP003_1 label is one item with qty from drug rows; label without drug row qty 1', () => {
  const dr = (arr) => JSON.stringify(arr);
  let r = build([w({ fp_drugs: dr([{ name: 'DMPA 150 mg/ml inj', qty: 1 }]) })]);
  const inj = only(r, 'PPFS-032');
  assert.equal(inj.src, 'DRUG'); assert.equal(inj.status, 'counted'); assert.equal(inj.qty, 1);
  r = build([w({ fp_charge: 'Y' })]);
  assert.equal(only(r, 'PPFS-032').status, 'counted');
  r = build([w({ fp_charge: 'Y', fp_drugs: dr([{ name: 'DMPA inj', qty: 1 }]) })]);
  assert.deepEqual(byCode(r, 'PPFS-032').map((i) => [i.src, i.status, i.qty]), [['DRUG', 'counted', 1]]); // one item, not two
  // 6th injection in a FY
  const six = ['2026-10-05', '2026-12-30', '2027-03-25', '2027-06-17', '2027-09-09', '2027-09-29'].map((d) => w({ fp_charge: 'Y', date: d }));
  const s = byCode(build(six), 'PPFS-032');
  assert.deepEqual(s.map((i) => [i.fy, i.status, i.reason, i.qty]), [
    ...Array(5).fill([2570, 'counted', '', 1]), [2570, 'ineligible', 'เกิน 5 ครั้งต่อปีงบ', 0],
  ]);
  const s2 = byCode(build(['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10'].map((d) => w({ fp_charge: 'Y', date: d }))), 'PPFS-032');
  assert.equal(s2[5].status, 'ineligible'); assert.equal(s2[5].reason, 'เกิน 5 ครั้งต่อปีงบ');
  // ANNA + the combined-pill label: one item, qty from the drug rows
  r = build([w({ bh: [BH.pillComb], fp_drugs: dr([{ name: 'ANNA tab', qty: 1 }, { name: 'ANNA tab', qty: 1 }]) })]);
  const p = only(r, 'PPFS-030');
  assert.equal(p.src, 'BH'); assert.equal(p.qtyIn, 2); assert.equal(p.qty, 2); assert.equal(p.status, 'counted');
  // label without a drug row: qty 1
  r = build([w({ bh: [BH.pillProg] })]);
  const q = only(r, 'PPFS-031');
  assert.equal(q.qtyIn, 1); assert.equal(q.qty, 1);
  // drug without a label
  r = build([w({ fp_drugs: dr([{ name: 'EXLUTON', qty: 2 }]) })]);
  const x = only(r, 'PPFS-031');
  assert.equal(x.src, 'DRUG'); assert.equal(x.qty, 2);
});

test('pills: 5 packs in one visit → qty 3 "นับ 3 จาก 5 แผง"; 14th pack in FY "เกิน 13 แผงต่อปีงบ"', () => {
  const pk = (n, o = {}) => w({ bh: [BH.pillComb], fp_drugs: JSON.stringify([{ name: 'ANNA', qty: n }]), ...o });
  let r = build([pk(5)]);
  let i = only(r, 'PPFS-030');
  assert.equal(i.status, 'counted'); assert.equal(i.qty, 3); assert.equal(i.qtyIn, 5); assert.equal(i.reason, 'นับ 3 จาก 5 แผง');
  // 3+3+3+3 = 12 packs, then 3 more → 1 left of 13
  const days = ['2026-10-05', '2026-11-05', '2026-12-05', '2027-01-05', '2027-02-05'];
  r = build(days.map((d) => pk(3, { date: d })));
  const p = byCode(r, 'PPFS-030');
  assert.deepEqual(p.map((x) => x.qty), [3, 3, 3, 3, 1]);
  assert.equal(p[4].status, 'counted'); assert.equal(p[4].reason, 'นับ 1 จาก 3 แผง');
  r = build([...days.map((d) => pk(3, { date: d })), pk(1, { date: '2027-03-05' })]);
  const q = byCode(r, 'PPFS-030')[5];
  assert.equal(q.status, 'ineligible'); assert.equal(q.qty, 0); assert.equal(q.reason, 'เกิน 13 แผงต่อปีงบ');
  // the two pill codes share the 13-pack ceiling
  r = build([...days.slice(0, 4).map((d) => pk(3, { date: d })), w({ bh: [BH.pillProg], date: '2027-03-05', fp_drugs: JSON.stringify([{ name: 'EXLUTON', qty: 2 }]) })]);
  const e = only(r, 'PPFS-031');
  assert.equal(e.qty, 1); assert.equal(e.reason, 'นับ 1 จาก 2 แผง');
});

test('FIT from Z12.1 in SDx without BH', () => {
  let r = build([w({ sdx: 'K29.7, Z12.1', age: '60-00-00' })]);
  const i = only(r, 'PPFS-070');
  assert.equal(i.src, 'DX'); assert.equal(i.status, 'counted'); assert.equal(i.qty, 1);
  r = build([w({ sdx: 'Z12.1', age: '45-00-00' })]);
  const o = only(r, 'PPFS-070');
  assert.equal(o.status, 'ineligible'); assert.equal(o.reason, 'อายุไม่อยู่ในเกณฑ์ (50–70 ปี)');
});

test('ineligible items use no quota: an age-out FPG does not block a later in-age FPG', () => {
  const f = (age, date) => visit({ name: MAN, cid: cid13('1', 6), bh: [BH.fpg], age: age + '-00-00', date });
  const r = build([f(34, '2026-10-05'), f(35, '2026-11-05')]);
  assert.deepEqual(byCode(r, 'PPFS-062').map((i) => i.status), ['ineligible', 'counted']);
  // a switched-off kind uses none either
  const r2 = build([w({ bh: [BH.lab1], date: '2026-10-05' }), w({ bh: [BH.lab1], date: '2026-11-05' })], { countedByFy: { 2570: { lab1: false } } });
  assert.deepEqual(byCode(r2, 'PPFS-002').map((i) => i.reason), ['ชนิดนี้ตั้งค่าไม่นับ', 'ชนิดนี้ตั้งค่าไม่นับ']);
});

test('same item gives the same result when the visits of FY N+1 are also given', () => {
  const v69 = [
    w({ bh: [BH.lab1, BH.anc], date: '2026-05-04', age: '30-00-00' }), w({ bh: [BH.lab1], date: '2026-06-04' }),
    visit({ name: MAN, cid: cid13('1', 7), bh: [BH.fpg], age: '40-00-00', date: '2026-02-03' }),
    visit({ name: MAN, cid: cid13('1', 7), bh: [BH.fpg], age: '40-00-00', date: '2026-08-03' })
  ];
  const v70 = [w({ bh: [BH.lab1], date: '2026-10-04' }), visit({ name: MAN, cid: cid13('1', 7), bh: [BH.fpg], age: '40-00-00', date: '2026-10-09' })];
  const a = build(v69).items.filter((i) => i.fy === 2569);
  const b = build([...v69, ...v70]).items.filter((i) => i.fy === 2569);
  assert.equal(a.length, 5);
  assert.deepEqual(b, a);
  // FY 2570's own items: Lab 1 is the pregnancy's second (the limits count across years), FPG a new FY's first
  assert.deepEqual(build([...v69, ...v70]).items.filter((i) => i.fy === 2570).map((i) => [i.code, i.status, i.reason]),
    [['PPFS-002', 'ineligible', 'เกิน 1 ครั้งต่อการตั้งครรภ์'], ['PPFS-062', 'counted', '']]);
});

test('input order does not change the result: dental pair, same-day FPG with KTB, FY N+1 first', () => {
  const man = (o) => visit({ name: MAN, cid: cid13('1', 8), bh: [BH.fpg], age: '40-00-00', ...o });
  const vs = [
    w({ bh: [BH.dentalExam], date: '2026-09-20' }), w({ bh: [BH.dentalClean], date: '2026-09-25' }), // FY 2569 pair
    w({ bh: [BH.dentalClean], date: '2026-10-10' }),                                                // FY 2570 lone clean
    w({ bh: [BH.dentalExam], date: '2026-11-10' }),
    man({ date: '2026-10-05', time: '0800' }), man({ date: '2026-10-05', time: '1400' })
  ];
  const groups = [ktb({ cid: cid13('1', 8), date: '2026-10-05' })];
  const want = build(vs, { ktbGroups: groups });
  const p = byCode(want, 'PPFS-005');
  assert.deepEqual(p.map((i) => [i.fy, i.date, i.status]), [[2569, '2026-09-25', 'counted'], [2570, '2026-11-10', 'ineligible']]);
  const f = byCode(want, 'PPFS-062');
  assert.deepEqual(f.map((i) => [i.time, i.status, i.ktb !== null]), [['0800', 'counted', true], ['1400', 'ineligible', false]]);
  const shuffles = [[...vs].reverse(), [vs[2], vs[5], vs[0], vs[4], vs[3], vs[1]], [...vs.slice(2), ...vs.slice(0, 2)]];
  for (const s of shuffles) assert.deepEqual(build(s, { ktbGroups: groups }).items, want.items);
});

test('candidates: Z39.2 (not Thai-traditional clinic), Pregnancy Test lab without 30014, Op 27.24', () => {
  const r = build([
    w({ pdx: 'Z39.2', clinic: 'ห้องตรวจ 3', hn: '990000401', date: '2026-10-05' }),
    w({ pdx: 'Z39.2', clinic: 'คลินิกแพทย์แผนไทย', hn: '990000402' }),
    w({ sdx: 'Z39.2', bh: [BH.ppExam], hn: '990000403' }),
    w({ labs: 'CBC, Urine Pregnancy Test', hn: '990000404' }),
    w({ labs: 'Pregnancy test', bh: [BH.pregTest], hn: '990000405' }),
    w({ op: '27.24', hn: '990000406' }),
    w({ op: '24.11, 89.7', labs: 'HCG pregnancy test', hn: '990000407' }),
    w({ pdx: 'Z39.2', hn: '990000408', cid: cid13('6', 8) }),
    w({ hn: '990000409' })
  ]);
  const m = Object.fromEntries(r.candidates.map((c) => [c.hn, c]));
  assert.deepEqual(m['990000401'].reasons, ['Z39.2 ไม่มีป้ายตรวจหลังคลอด']);
  assert.equal(m['990000402'], undefined); assert.equal(m['990000403'], undefined);
  assert.deepEqual(m['990000404'].reasons, ['มี lab Pregnancy Test ไม่มีป้าย 30014']);
  assert.equal(m['990000405'], undefined);
  assert.deepEqual(m['990000406'].reasons, ['ตัดชิ้นเนื้อช่องปาก (PPFS-048) ไม่สร้างอัตโนมัติ']);
  assert.deepEqual(m['990000407'].reasons, ['มี lab Pregnancy Test ไม่มีป้าย 30014', 'ตัดชิ้นเนื้อช่องปาก (PPFS-048) ไม่สร้างอัตโนมัติ']);
  assert.equal(m['990000408'], undefined); assert.equal(m['990000409'], undefined);
  assert.equal(r.candidates.length, 3 + 1);
  const c = m['990000401'];
  assert.deepEqual(Object.keys(c), ['visit_key', 'fy', 'date', 'time', 'hn', 'cid', 'name', 'right', 'reasons']);
  assert.equal(c.fy, 2570); assert.equal(c.visit_key, '990000401|2026-10-05|0900');
});

const ktb = (o = {}) => ({ cid: W, date: '2026-10-05', code: 'PPFS-062', result: 'paid', amount: 40, rep: 'REP1', denyCode: '', denyText: '', name: WOMAN, right: 'UCS', ...o });

test('KTB: group merges with the BH item of same CID+date+code; KTB-only group is an item that uses quota', () => {
  const f = (date, o = {}) => w({ bh: [BH.fpg], age: '40-00-00', date, ...o });
  // merge: no new item, ktb attached to the first matching BH item
  let r = build([f('2026-10-05')], { ktbGroups: [ktb()] });
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].src, 'BH'); assert.equal(r.items[0].ktb.result, 'paid'); assert.equal(r.items[0].ktb.rep, 'REP1');
  // KTB-only item: paid on 5 Oct with no BH; the BH FPG later in the FY is over
  r = build([f('2026-11-10')], { ktbGroups: [ktb({ name: 'ชื่อกลุ่ม', right: 'LGO' })] });
  const f62 = byCode(r, 'PPFS-062');
  assert.equal(f62.length, 2);
  const k = f62[0];
  assert.equal(k.src, 'KTB'); assert.equal(k.status, 'counted'); assert.equal(k.qty, 1); assert.equal(k.name, 'ชื่อกลุ่ม'); assert.equal(k.right, 'LGO');
  assert.equal(k.fy, 2570); assert.equal(k.key, 'C' + W + '|2026-10-05||KTB|PPFS-062'); assert.equal(k.hn, ''); assert.equal(k.ktb.result, 'paid');
  assert.equal(f62[1].status, 'ineligible'); assert.equal(f62[1].reason, 'นับไปแล้วเมื่อ 5 ต.ค. 2569 (1 ครั้งต่อปีงบ)');
  // a different cid does not merge: the BH item and a KTB item of its own
  r = build([f('2026-10-05')], { ktbGroups: [ktb({ cid: cid13('1', 99), date: '2026-10-05' })] });
  assert.deepEqual(byCode(r, 'PPFS-062').map((i) => [i.src, i.status]), [['KTB', 'counted'], ['BH', 'counted']]); // a KTB item has no time
  r = build([], { ktbGroups: [ktb({ code: 'PPFS-070' })] });
  assert.equal(only(r, 'PPFS-070').status, 'counted');
  // KTB items skip the checks of a visit: a man's name on an ANC group (women only) still counts
  r = build([], { ktbGroups: [ktb({ code: 'PPFS-001', name: MAN })] });
  assert.deepEqual([only(r, 'PPFS-001').src, only(r, 'PPFS-001').status], ['KTB', 'counted']);
  // one group per (ID number, date, code) matches one item: a repeated group is left out, the first one wins
  r = build([], { ktbGroups: [ktb(), ktb({ rep: 'REP2' })] });
  assert.deepEqual(byCode(r, 'PPFS-062').map((i) => [i.key, i.ktb.rep]), [['C' + W + '|2026-10-05||KTB|PPFS-062', 'REP1']]);
  r = build([f('2026-10-05')], { ktbGroups: [ktb(), ktb({ rep: 'REP2' })] });
  assert.deepEqual(byCode(r, 'PPFS-062').map((i) => [i.src, i.ktb.rep]), [['BH', 'REP1']]);
});

test('KTB: group in the previous FY makes TC/HDL this FY over "(ทุก 5 ปี)"; FPG switched off drops its KTB groups', () => {
  const tc = w({ bh: [BH.tchdl], age: '50-00-00', date: '2026-10-05' });
  let r = build([tc], { ktbGroups: [ktb({ code: 'PPFS-063', date: '2026-05-04' })] });
  const t = byCode(r, 'PPFS-063');
  assert.equal(t[0].src, 'KTB'); assert.equal(t[0].fy, 2569);
  assert.equal(t[1].status, 'ineligible'); assert.equal(t[1].reason, 'นับไปแล้วเมื่อ 4 พ.ค. 2569 (ทุก 5 ปี)');
  // switched off in the group's FY: dropped, no item, no quota
  r = build([w({ bh: [BH.fpg], age: '40-00-00', date: '2026-10-05' })], { ktbGroups: [ktb({ date: '2026-02-03' })], countedByFy: { 2569: { fpg: false } } });
  assert.deepEqual(byCode(r, 'PPFS-062').map((i) => [i.src, i.status]), [['BH', 'counted']]);
  // no price in the group's FY: dropped
  r = build([], { ktbGroups: [ktb({ date: '2020-02-03' })] });
  assert.deepEqual(r.items, []);
  // a code with no kind is dropped
  r = build([], { ktbGroups: [ktb({ code: 'PPFS-999' })] });
  assert.deepEqual(r.items, []);
});

test('105,000 visits build in under 10 s', () => {
  const vs = [];
  const labels = [BH.anc, BH.lab1, BH.fpg, BH.pregTest, BH.tchdl, BH.cbc, BH.ppExam, BH.pillComb];
  for (let n = 0; n < 105000; n++) {
    const p = n % 30000;
    const day = (n * 7) % 1800;
    vs.push(visit({
      hn: '99' + String(p).padStart(7, '0'), cid: cid13('1', p), name: p % 2 ? WOMAN : MAN, age: (20 + (p % 45)) + '-00-00',
      date: addDays('2022-10-01', day), time: String(800 + (n % 900)).padStart(4, '0'), bh: [labels[n % labels.length]],
      fp_drugs: n % 8 === 7 ? JSON.stringify([{ name: 'ANNA', qty: 2 }]) : '[]'
    }));
  }
  const t0 = Date.now();
  const r = G.ppBuildRegistry_({ visits: vs, pricesByFy: { 2565: plain(G.ppSeedPriceRows_(2565)), 2566: plain(G.ppSeedPriceRows_(2566)), 2567: plain(G.ppSeedPriceRows_(2567)), 2568: plain(G.ppSeedPriceRows_(2568)), 2569: PRICES[2569], 2570: PRICES[2570] }, countedByFy: {} });
  const ms = Date.now() - t0;
  console.log('registry of ' + vs.length + ' visits: ' + ms + ' ms, ' + r.items.length + ' items');
  assert.ok(r.items.length >= 105000);
  assert.ok(ms < 10000, ms + ' ms');
});

test('limit text for the settings page', () => {
  const t = (c) => G.ppLimitText_(c);
  assert.equal(t('PPFS-001'), 'หญิง · 1 ต่อครั้งบริการ');
  assert.equal(t('PPFS-002'), 'หญิง · 1 ต่อการตั้งครรภ์');
  assert.equal(t('PPFS-005'), 'หญิง · 1 ต่อการตั้งครรภ์ · ต้องมีทั้งตรวจฟันและขัดฟัน');
  assert.equal(t('PPFS-027'), 'หญิง · ไม่เกิน 3 ต่อการคลอด');
  assert.equal(t('PPFS-029'), 'หญิง · ไม่เกิน 4 ต่อปีงบ');
  assert.equal(t('PPFS-030'), 'หญิง · ไม่เกิน 3 แผงต่อครั้ง รวมสองชนิดไม่เกิน 13 แผงต่อปีงบ');
  assert.equal(t('PPFS-034'), 'หญิง · ต่อครั้ง'); assert.equal(t('PPFS-035'), 'หญิง · ต่อครั้ง');
  assert.equal(t('PPFS-062'), 'อายุ 35–59 ปี · 1 ต่อปีงบ');
  assert.equal(t('PPFS-063'), 'อายุ 45–70 ปี · 1 ทุก 5 ปี');
  assert.equal(t('PPFS-067'), 'หญิง · อายุ 13–24 ปี · 1 ต่อคน');
  assert.equal(t('PPFS-070'), 'อายุ 50–70 ปี · 1 ทุก 2 ปี');
  assert.equal(t('PPFS-080'), 'อายุ 6–12 เดือน หรือ 3–6 ปี · 1 ต่อช่วงอายุ');
  assert.equal(t('PPFS-081'), 'อายุ 2 เดือน–12 ปี · 1 ต่อปีงบ');
  assert.equal(t('PPFS-033'), '');
});

test('gravida reads as one number; pregnancy groups take lmp and gravida from the facts they are given', () => {
  assert.deepEqual(['1', '01', 'G1', 1, ' 2 ', '', null, 'ไม่ทราบ'].map((v) => G.ppRegGravida_(v)), ['1', '1', '1', '1', '2', '', '', '']);
  const it = (date) => ({ cid: W, hn: '', date, time: '0900', src: 'BH' });
  const a = it('2026-10-05'), b = it('2026-11-05'), c = it('2026-12-05');
  const facts = new Map([[a, { gravida: '1', lmp: '2026-08-01' }], [b, { gravida: '2' }], [c, { lmp: '2026-08-03' }]]);
  const g = G.ppPregnancyGroups_([a, b, c], (x) => facts.get(x) || {});
  assert.notEqual(g.get(a), g.get(b)); // another gravida
  assert.equal(g.get(c), g.get(b)); // c joins the open group (b's): no gravida, and b's group has no LMP yet
  // the items carry no hidden fields
  const r = build([w({ bh: [BH.lab1], lmp: '2026-08-01', gravida: '1' })]);
  assert.ok(!('_lmp' in r.items[0]) && !('_gravida' in r.items[0]) && !('_age' in r.items[0]));
  assert.equal(Object.getOwnPropertyNames(G.ppBuildRegistry_({ visits: [w({ bh: [BH.lab1] })], pricesByFy: PRICES, countedByFy: {} }).items[0]).some((k) => k.startsWith('_')), false);
});

test('a visit whose drug list is not JSON counts no contraceptive drug and is counted in badDrugs', () => {
  const r = build([w({ fp_drugs: '{bad' }), w({ time: '1000', fp_drugs: JSON.stringify({ name: 'DMPA' }) }), w({ time: '1100', fp_drugs: '[]' })]);
  assert.equal(r.badDrugs, 2);
  assert.deepEqual(byCode(r, 'PPFS-032'), []);
  assert.equal(build([w({ fp_drugs: '' })]).badDrugs, 0);
});

test('ANC, pregnancy test and iron: a BH label counts only with its charge; a charge alone is an item (owner 2026-12-24)', () => {
  const cases = [['anc', 'PPFS-001'], ['pregTest', 'PPFS-029'], ['iron', 'PPFS-068']];
  for (const [k, code] of cases) {
    // charges imported, none for the label: no item at all (hidden, not "not counted")
    let r = build([w({ bh: [BH[k]], pp_bill: '[]', age: '20-00-00' })]);
    assert.deepEqual(byCode(r, code), [], k);
    // label + charge: the BH item
    r = build([w({ bh: [BH[k]], pp_bill: JSON.stringify(['ค่าบริการผู้ป่วยนอก', BILL[k]]), age: '20-00-00' })]);
    let it = only(r, code);
    assert.deepEqual([it.src, it.status, it.qty, it.label], ['BH', 'counted', 1, BH[k]], k);
    // the charge without the label: an item of its own, named by its kind
    r = build([w({ pp_bill: JSON.stringify([BILL[k]]), age: '20-00-00' })]);
    it = only(r, code);
    assert.deepEqual([it.src, it.status, it.qty, it.label], ['BILL', 'counted', 1, G.ppKindOf_(G.ppBhKind_(BH[k])).label], k);
    assert.deepEqual(plain(r.billUnknownByFy), {}, k);
  }
  // other kinds do not need a charge
  const r = build([w({ bh: [BH.lab2, BH.ppExam, BH.ppDrug], pp_bill: '[]' })]);
  assert.deepEqual(r.items.map((i) => [i.code, i.status]).sort(), [['PPFS-003', 'counted'], ['PPFS-027', 'counted'], ['PPFS-028', 'counted']]);
});

test('Lab 1 and ultrasound count only on a visit with a CBC lab; Lab 2 does not need one', () => {
  assert.deepEqual(build([w({ bh: [BH.lab1, BH.us, BH.lab2], labs: '' })]).items.map((i) => i.code), ['PPFS-003']);
  assert.deepEqual(build([w({ bh: [BH.lab1, BH.us], labs: 'Pregnancy Test | HbA1C' })]).items, []);
  const r = build([w({ bh: [BH.lab1, BH.us], labs: 'Pregnancy Test | CBC.' })]);
  assert.deepEqual(r.items.map((i) => [i.code, i.status]).sort(), [['PPFS-002', 'counted'], ['PPFS-004', 'counted']]);
});

test('the reported visits: a label without its service makes no item', () => {
  // 14/10: BH ANC + Lab 1, the ANC charge, no CBC → ANC only (the Statement paid 360)
  const a = build([w({ date: '2026-10-14', bh: [BH.anc, BH.lab1], labs: '', pp_bill: JSON.stringify([BILL.anc]) })]);
  assert.deepEqual(a.items.map((i) => [i.code, i.status, i.rate]), [['PPFS-001', 'counted', 360]]);
  // 30/10 at the dental clinic: BH scaling + ANC + oral exam, only the scaling charge → the dental pair only (paid 500)
  const b = build([w({ date: '2026-10-30', clinic: 'ทันตกรรม', bh: [BH.dentalClean, BH.anc, BH.dentalExam], pp_bill: JSON.stringify(['ขูดและขัดฟัน หญิงตั้งครรภ์']) })]);
  assert.deepEqual(b.items.map((i) => [i.code, i.status, i.rate]), [['PPFS-005', 'counted', 500]]);
});

test('a visit imported before charges were read (pp_bill empty or not a JSON list) keeps its BH labels and is counted per FY', () => {
  const r = build([
    w({ bh: [BH.anc], pp_bill: '' }),
    w({ time: '1000', bh: [BH.pregTest, BH.iron], pp_bill: '{bad', age: '20-00-00' }),
    w({ time: '1100', date: '2026-08-03', bh: [BH.anc], pp_bill: undefined }),
    w({ time: '1200', bh: [BH.lab2], pp_bill: '' }), // no label that needs a charge
    w({ time: '1300', bh: [BH.anc] }) // charges read
  ]);
  assert.deepEqual(r.items.map((i) => [i.date, i.time, i.code, i.status]).sort(), [
    ['2026-08-03', '1100', 'PPFS-001', 'counted'], ['2026-10-05', '0900', 'PPFS-001', 'counted'], ['2026-10-05', '1000', 'PPFS-029', 'counted'],
    ['2026-10-05', '1000', 'PPFS-068', 'counted'], ['2026-10-05', '1200', 'PPFS-003', 'counted'], ['2026-10-05', '1300', 'PPFS-001', 'counted']]);
  assert.deepEqual(plain(r.billUnknownByFy), { 2569: 1, 2570: 2 });
});

test('a hidden label still names its kind for the staff list; a charge counts as the pregnancy test', () => {
  const r = build([
    w({ labs: 'Pregnancy Test', bh: [BH.pregTest], pp_bill: '[]', hn: '990000501' }),
    w({ labs: 'Pregnancy Test', pp_bill: JSON.stringify([BILL.pregTest]), hn: '990000502' }),
    w({ labs: 'Pregnancy Test', pp_bill: '[]', hn: '990000503' })
  ]);
  assert.deepEqual(r.candidates.map((c) => c.hn), ['990000503']);
  assert.deepEqual(r.items.map((i) => [i.hn, i.code, i.src]), [['990000502', 'PPFS-029', 'BILL']]);
});

// A child's visit with the 14001 label (HOSxP's anemia-screening label, Z13.0) and no charge; o overrides anything.
const KID = cid13('1', 7);
const kid = (o = {}) => visit({ name: 'ด.ญ. ทดสอบ', cid: KID, bh: [BH.iron], pp_bill: '[]', ...o });
const IRON = JSON.stringify([{ name: 'Fer in sol.(elemental iron 15mg/0.6ml)', qty: 1 }]);

test("a child's 14001 label: with CBC Hb/Hct (PPFS-080), with an iron drug iron syrup (PPFS-081), with neither nothing", () => {
  let r = build([kid({ labs: 'CBC.', age: '00-08-00' })]);
  const hb = only(r, 'PPFS-080');
  assert.deepEqual([hb.status, hb.rate, hb.src, hb.label, hb.kind, hb.qty, hb.reason], ['counted', 30, 'BH', BH.iron, 'child-hb', 1, '']);
  assert.equal(r.items.length, 1);
  r = build([kid({ fp_drugs: IRON, age: '02-00-00' })]);
  const fe = only(r, 'PPFS-081');
  assert.deepEqual([fe.status, fe.rate, fe.kind, fe.qty], ['counted', 50, 'child-iron', 1]);
  assert.equal(r.items.length, 1);
  r = build([kid({ labs: 'CBC.', fp_drugs: IRON, age: '00-10-00' })]);
  assert.deepEqual(r.items.map((i) => i.code).sort(), ['PPFS-080', 'PPFS-081']);
  assert.deepEqual(build([kid({ age: '00-10-00' })]).items, []);
  // CBC and an iron drug without the label make no item
  assert.deepEqual(build([kid({ bh: [], labs: 'CBC.', fp_drugs: IRON, age: '00-10-00' })]).items, []);
  // a child's label is not service 18, so a visit imported before charges were read is not counted as missing them
  assert.deepEqual(plain(build([kid({ labs: 'CBC.', age: '00-08-00', pp_bill: '' })]).billUnknownByFy), {});
});

test('child ages in months: the Hb/Hct bands, the iron-syrup range; 13 years or an unknown age is the adult rule', () => {
  const st = (code, age, o = {}) => byCode(build([kid({ labs: 'CBC.', fp_drugs: IRON, age, ...o })]), code).map((i) => [i.status, i.reason]);
  for (const a of ['00-06-00', '01-00-00', '03-00-00', '06-11-00']) assert.deepEqual(st('PPFS-080', a), [['counted', '']], a);
  for (const a of ['00-05-29', '01-01-00', '02-11-00', '07-00-00']) assert.deepEqual(st('PPFS-080', a), [['ineligible', 'อายุไม่อยู่ในเกณฑ์ (6–12 เดือน หรือ 3–6 ปี)']], a);
  assert.deepEqual(st('PPFS-081', '00-01-29'), [['ineligible', 'อายุไม่อยู่ในเกณฑ์ (2 เดือน–12 ปี)']]);
  for (const a of ['00-02-00', '12-11-00']) assert.deepEqual(st('PPFS-081', a), [['counted', '']], a);
  // 13 years: service 18, which needs its Ferrofolic charge
  assert.deepEqual(build([kid({ labs: 'CBC.', fp_drugs: IRON, age: '13-00-00' })]).items, []);
  const adult = build([kid({ labs: 'CBC.', age: '13-00-00', pp_bill: JSON.stringify([BILL.iron]) })]);
  assert.deepEqual(adult.items.map((i) => [i.code, i.status]), [['PPFS-068', 'counted']]);
  // an age that does not read as yy-mm-dd cannot say child: the adult rule too
  assert.deepEqual(build([kid({ labs: 'CBC.', fp_drugs: IRON, age: '' })]).items, []);
});

test('child quotas: Hb/Hct once per age band, iron syrup once per fiscal year', () => {
  const hb = (date, age) => kid({ date, age, labs: 'CBC.' });
  let r = build([hb('2026-10-05', '00-07-00'), hb('2026-12-05', '00-09-00')]);
  let a = byCode(r, 'PPFS-080');
  assert.deepEqual(a.map((i) => i.status), ['counted', 'ineligible']);
  assert.equal(a[1].reason, 'นับไปแล้วเมื่อ 5 ต.ค. 2569 (1 ครั้งต่อช่วงอายุ)');
  r = build([hb('2026-10-05', '00-07-00'), hb('2029-01-05', '03-02-00')]);
  assert.deepEqual(byCode(r, 'PPFS-080').map((i) => i.status), ['counted', 'counted']);
  const fe = (date) => kid({ date, age: '02-00-00', fp_drugs: IRON });
  r = build([fe('2026-10-05'), fe('2027-03-05'), fe('2027-10-05')]);
  a = byCode(r, 'PPFS-081');
  assert.deepEqual(a.map((i) => i.status), ['counted', 'ineligible', 'counted']);
  assert.equal(a[1].reason, 'นับไปแล้วเมื่อ 5 ต.ค. 2569 (1 ครั้งต่อปีงบ)');
});

test("an adult's iron tablet in the drug list changes nothing: service 18 and the pill packs stand", () => {
  const r = build([w({ bh: [BH.iron, BH.pillComb], pp_bill: JSON.stringify([BILL.iron]), age: '25-00-00',
    fp_drugs: JSON.stringify([{ name: 'Ferrofolic', qty: 30 }, { name: 'ANNA tab', qty: 2 }]) })]);
  assert.equal(only(r, 'PPFS-068').status, 'counted');
  assert.equal(only(r, 'PPFS-030').qty, 2);
  assert.equal(byCode(r, 'PPFS-081').length, 0);
});

test('registry: a child 14001 label with a non-iron drug whose name holds "iron" or "ferr" makes no iron syrup', () => {
  for (const name of ['Spironolactone 25 mg', 'Desferrioxamine 500 mg inj', 'Ferriprox 500 mg']) {
    const v = kid({ age: '05-00-00', fp_drugs: JSON.stringify([{ name, qty: 1 }]) });
    assert.deepEqual(build([v]).items.map((x) => [x.code, x.status]), [], name);
  }
});
