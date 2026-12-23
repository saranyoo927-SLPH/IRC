import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { seedAr, assertNoPii, AR_PII } from '../helpers/ar.js';

// OPD_UC imports (R2 Task 3): SETUP, REP and MIGRATE rows key a visit as HN|YYYY-MM-DD|HHMM, and the register keeps
// typed column templates. Synthetic HNs, VNs and names only; none may show in an error message or an AUDIT row.
const { ctx: G, ev } = loadGas();

const REG = 'OPD_UC';
const T0 = '2026-12-15T10:00:00+07:00';
const AR_UNMAPPED = ev('AR_UNMAPPED');
const CR_RIGHT = 'กองทุนย่อยCENTRAL REIMBURSE';
const UC = 'UC ใน จังหวัด';
const K1 = '990001|2026-11-05|0830';
const K2 = '990001|2026-11-05|1400';
const K3 = '990002|2026-11-06|0915';
const HN20 = '99' + 'X'.repeat(18);
const PII = [...AR_PII, '990001', '990002', '990009', '9911050830', '9911051400', '9911060915', HN20];

const MAPPING = [{ right_name: UC, group: 'UC', ar_account: '1102', rev_account: '4101' }];
const SETUP = [
  { key: K1, vn: '9911050830', hn: '990001', name: 'สมชาย ทดสอบ', service_date: '2026-11-05', right_name: UC, gross: 300, cr: 0 },
  { key: K2, vn: '9911051400', hn: '990001', name: 'สมชาย ทดสอบ', service_date: '2026-11-05', right_name: UC, gross: 450, cr: 0 },
  { key: K3, vn: '9911060915', hn: '990002', name: 'สมหญิง ตัวอย่าง', service_date: '2026-11-06', right_name: UC, gross: 1500, cr: 500 },
];
const MB = { vn: '9911050830', hn: '990001', name: 'สมชาย ทดสอบ', service_date: '2026-11-05', origin_right: UC, gross_amount: '', adj_amount: 0, comp: 0, refs: '', received_date: '', receipt_no: '' };
const MIG = [
  { ...MB, key: K1, right_name: UC, kind: 'MAIN', setup_amount: 1000, gross_amount: 1500, comp: 1200, refs: 'R1', received_date: '2026-11-20', receipt_no: 'Q1' },
  { ...MB, key: K1 + ':CR', right_name: CR_RIGHT, kind: 'CR', setup_amount: 500 },
  { ...MB, key: K1 + ':2', right_name: UC, kind: 'EXTRA', setup_amount: 200 },
];
const REP_META = { payer: 'UC', template: '' };

function fake() {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  seedAr(f, { mapping: MAPPING }, REG);
  return f;
}
const db = (f) => f.sheets['ar:' + REG];
const caseOf = (f, key) => db(f).CASES.find((c) => c.case_key === key);
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r.error)); return r.data; };
const staged = (f) => db(f).STAGE.map((r) => JSON.parse(r.data));
const R = (id, ref, comp, cr = null) => ({ ...id, ref, comp, cr });
// A preview as a role without view.hn sees it.
const execPreview = (f, importId) => plain(G.arImportPreview_({ reg: REG, importId }, { role: 'EXECUTIVE', user: { username: 'claim1' }, unmasked: false }, f.svc));

function assertNoIds(rows) {
  assertNoPii(rows);
  const json = JSON.stringify(rows);
  PII.forEach((p) => assert.ok(!json.includes(p), 'test identifier found: ' + p.slice(0, 2) + '***'));
}

// Every action runs on register OPD_UC unless params say otherwise; a failed call's message must not carry an HN, VN or name.
function api(f, tok, action, params = {}) {
  const r = call(f, G, tok, action, { reg: REG, ...params });
  if (!r.ok) PII.forEach((p) => assert.ok(!r.error.message.includes(p), action + ' error message carries a test identifier'));
  return r;
}
const begin = (f, tok, kind, n, meta) => ok(api(f, tok, 'ar.import.begin', { kind, fileNames: ['opd.xlsx'], rowCount: n, meta })).importId;
function stage(f, tok, kind, rows, meta) {
  const importId = begin(f, tok, kind, rows.length, meta);
  ok(api(f, tok, 'ar.import.chunk', { importId, seq: 0, rows }));
  return { importId, preview: ok(api(f, tok, 'ar.import.preview', { importId })) };
}
function importAll(f, tok, kind, rows, { meta, commit = {} } = {}) {
  const s = stage(f, tok, kind, rows, meta);
  return { ...s, result: ok(api(f, tok, 'ar.import.commit', { importId: s.importId, ...commit })) };
}
// A chunk of one bad row into the open import: refused by row number only, nothing staged.
function refuses(f, tok, importId, row, why) {
  const r = api(f, tok, 'ar.import.chunk', { importId, seq: 0, rows: [row] });
  assert.equal(r.ok, false, JSON.stringify(row));
  assert.equal(r.error.code, 'INVALID_INPUT');
  if (why) assert.equal(r.error.message, why + ' แถวที่ 1');
  else assert.match(r.error.message, /แถวที่ 1$/);
}
function withVisits() {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  importAll(f, t, 'SETUP', SETUP);
  return { f, t };
}

// ---- SETUP ----

test('OPD SETUP: visits keyed HN|date|time; MAIN and :CR; an = VN; admit = disch = service date', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const s = stage(f, t, 'SETUP', SETUP);
  assert.deepEqual(staged(f)[0], {
    base: K1, an: '9911050830', hn: '990001', name: 'สมชาย ทดสอบ', admit_date: '2026-11-05', disch_date: '2026-11-05', right_name: UC, gross: 300, cr: 0,
  });
  assert.deepEqual(s.preview, {
    kind: 'SETUP', total: 3, counts: { new: 3, same: 0, conflict: 0 },
    byAccount: [{ ar_account: '1102', group: 'UC', n: 3, gross: 2250, main: 1750, cr: 500 }],
    unmapped: [], zero: 0, negative: 0, conflicts: [], conflictTotal: 0,
  });
  const r = ok(api(f, t, 'ar.import.commit', { importId: s.importId }));
  assert.deepEqual(r, { created: 3, crCreated: 1, same: 0, conflicts: 0, applied: 0, capacityWarn: false });
  assert.deepEqual(db(f).CASES.map((c) => [c.case_key, c.kind, c.an, c.hn, c.admit_date, c.disch_date, c.right_name, c.origin_right, c.setup_amount, c.gross_amount, c.source]), [
    [K1, 'MAIN', '9911050830', '990001', '2026-11-05', '2026-11-05', UC, UC, '300', '300', 'SETUP'],
    [K2, 'MAIN', '9911051400', '990001', '2026-11-05', '2026-11-05', UC, UC, '450', '450', 'SETUP'],
    [K3, 'MAIN', '9911060915', '990002', '2026-11-06', '2026-11-06', UC, UC, '1000', '1500', 'SETUP'],
    [K3 + ':CR', 'CR', '9911060915', '990002', '2026-11-06', '2026-11-06', CR_RIGHT, UC, '500', '', 'SETUP'],
  ]);
  assert.equal(f.svc.props.get('AR_OPD_UC_VER'), '1');
  assert.equal(f.sheets['ar:IPD'].CASES.length, 0);
  const audit = f.sheets.core.AUDIT.filter((a) => a.action === 'import');
  assert.deepEqual([audit.length, audit[0].target], [1, REG]);
  assert.deepEqual(JSON.parse(audit[0].detail), { kind: 'SETUP', rows: 3, files: 1, created: 3, crCreated: 1, same: 0, conflicts: 0, applied: 0, setupTotal: 2250 });
  assertNoIds(f.sheets.core.AUDIT);
});

test('OPD SETUP: the same file again is same; a changed gross is one conflict named by its visit, applied when chosen', () => {
  const { f, t } = withVisits();
  const again = importAll(f, t, 'SETUP', SETUP);
  assert.deepEqual(again.preview.counts, { new: 0, same: 3, conflict: 0 });
  assert.deepEqual(again.result, { created: 0, crCreated: 0, same: 3, conflicts: 0, applied: 0, capacityWarn: false });
  assert.equal(db(f).CASES.length, 4);

  const changed = [SETUP[0], { ...SETUP[1], gross: 500 }, SETUP[2]];
  const s = stage(f, t, 'SETUP', changed);
  assert.deepEqual(s.preview.counts, { new: 0, same: 2, conflict: 1 });
  assert.deepEqual(s.preview.conflicts, [{
    i: 1, an: '990001 2026-11-05 14:00', name: G.maskName_('สมชาย ทดสอบ'),
    old: { right: UC, setup: 450, cr: 0 }, new: { right: UC, setup: 500, cr: 0 }, crSplit: 0,
  }]);
  const exec = execPreview(f, s.importId);
  assert.equal(exec.conflicts[0].an, G.maskHn_('990001') + ' 2026-11-05 14:00');
  assertNoIds(exec.conflicts);

  const r = ok(api(f, t, 'ar.import.commit', { importId: s.importId, applyRows: [1] }));
  assert.deepEqual(r, { created: 0, crCreated: 0, same: 2, conflicts: 1, applied: 1, capacityWarn: false });
  assert.deepEqual([caseOf(f, K2).setup_amount, caseOf(f, K2).gross_amount], ['500', '500']);
  assert.deepEqual([caseOf(f, K1).setup_amount, caseOf(f, K3).setup_amount, caseOf(f, K3 + ':CR').setup_amount], ['300', '1000', '500']);
  assert.deepEqual(db(f).LOG.map((x) => [x.case_key, x.action, x.amount, x.before, x.after]), [[K2, 'resetup', '50', '450', '500']]);
  assert.deepEqual(importAll(f, t, 'SETUP', changed).preview.counts, { new: 0, same: 3, conflict: 0 });
  assert.equal(db(f).CASES.length, 4);
  assertNoIds(f.sheets.core.AUDIT);
});

const RESETUP = 'ตั้งหนี้ใหม่ยอดเปลี่ยน';
const CR_REPLACES = 'ใช้ยอด CR จากไฟล์แทนยอดที่แยกไว้';
const amounts = (f, key) => [caseOf(f, key).setup_amount, caseOf(f, key).gross_amount, caseOf(f, key).adj_amount];
const resetupLog = (f) => db(f).LOG.filter((x) => x.action === 'resetup').map((x) => [x.case_key, x.right, x.field, x.amount, x.before, x.after, x.reason]);

test('OPD SETUP: a CR from the file replaces a staff CR split — MAIN gets the split back, the CR row takes the file cr', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const visit = { ...SETUP[0], gross: 1000, cr: 0 };
  importAll(f, t, 'SETUP', [visit]);
  ok(api(f, t, 'ar.cases.adjust', { id: caseOf(f, K1).case_id, op: 'splitCr', amount: 300, reason: 'แยก CR' }));
  assert.deepEqual([amounts(f, K1), amounts(f, K1 + ':CR')], [['1000', '1000', '-300'], ['300', '', '0']]);

  // a file with no CR for the visit leaves the staff split alone
  assert.deepEqual(importAll(f, t, 'SETUP', [visit]).preview.counts, { new: 0, same: 1, conflict: 0 });

  const withCr = [{ ...visit, cr: 250 }];
  const s = importAll(f, t, 'SETUP', withCr, { commit: { applyAll: true } });
  assert.deepEqual(s.preview.conflicts.map((c) => [c.old, c.new, c.crSplit]), [[
    { right: UC, setup: 1000, cr: 0 }, { right: UC, setup: 750, cr: 250 }, 300,
  ]]);
  assert.deepEqual(s.result, { created: 0, crCreated: 0, same: 0, conflicts: 1, applied: 1, capacityWarn: false });
  assert.deepEqual([amounts(f, K1), amounts(f, K1 + ':CR')], [['750', '1000', '0'], ['250', '', '0']]);
  assert.deepEqual(resetupLog(f), [
    [K1, UC, 'setup_amount', '-250', '1000', '750', RESETUP],
    [K1, UC, 'adj_amount', '300', '-300', '0', CR_REPLACES],
    [K1 + ':CR', CR_RIGHT, 'setup_amount', '-50', '300', '250', RESETUP],
  ]);
  assert.deepEqual(importAll(f, t, 'SETUP', withCr).preview.counts, { new: 0, same: 1, conflict: 0 });
  assertNoIds(f.sheets.core.AUDIT);
});

test('OPD SETUP: a visit an earlier import counted twice shows as a conflict and is set right when applied', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const at = { an: '9911050830', hn: '990001', name: 'สมชาย ทดสอบ', admit_date: '2026-11-05', disch_date: '2026-11-05', origin_right: UC };
  // the old commit's result: MAIN setup 1000 − 250 with the split's −300 still in adj; CR 300 + 250
  seedAr(f, { cases: [
    { ...at, case_key: K1, case_id: 'a1', kind: 'MAIN', right_name: UC, setup_amount: '750', gross_amount: '1000', adj_amount: '-300', source: 'SETUP' },
    { ...at, case_key: K1 + ':CR', case_id: 'a2', kind: 'CR', right_name: CR_RIGHT, setup_amount: '550', gross_amount: '', adj_amount: '0', source: 'SPLIT' },
  ] }, REG);
  const file = [{ ...SETUP[0], gross: 1000, cr: 250 }];
  const s = importAll(f, t, 'SETUP', file, { commit: { applyRows: [0] } });
  assert.deepEqual(s.preview.conflicts.map((c) => [c.old, c.new, c.crSplit]), [[
    { right: UC, setup: 750, cr: 250 }, { right: UC, setup: 750, cr: 250 }, 300,
  ]]);
  assert.deepEqual([amounts(f, K1), amounts(f, K1 + ':CR')], [['750', '1000', '0'], ['250', '', '0']]);
  assert.deepEqual(resetupLog(f), [
    [K1, UC, 'adj_amount', '300', '-300', '0', CR_REPLACES],
    [K1 + ':CR', CR_RIGHT, 'setup_amount', '-300', '550', '250', RESETUP],
  ]);
  assert.deepEqual(importAll(f, t, 'SETUP', file).preview.counts, { new: 0, same: 1, conflict: 0 });
});

const AT1 = { an: '9911050830', hn: '990001', name: 'สมชาย ทดสอบ', admit_date: '2026-11-05', disch_date: '2026-11-05', origin_right: UC };

test('OPD SETUP: a migrated visit (MAIN without gross) with a staff CR split — a file without cr is same; a file cr replaces the split', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  seedAr(f, { cases: [
    { ...AT1, case_key: K1, case_id: 'a1', kind: 'MAIN', right_name: UC, setup_amount: '1000', gross_amount: '', adj_amount: '0', source: 'MIGRATE' },
  ] }, REG);
  ok(api(f, t, 'ar.cases.adjust', { id: 'a1', op: 'splitCr', amount: 300, reason: 'แยก CR' }));
  const visit = { ...SETUP[0], gross: 1000, cr: 0 };
  const same = importAll(f, t, 'SETUP', [visit]);
  assert.deepEqual(same.preview.counts, { new: 0, same: 1, conflict: 0 });
  assert.deepEqual([amounts(f, K1), amounts(f, K1 + ':CR')], [['1000', '', '-300'], ['300', '', '0']]);

  const s = importAll(f, t, 'SETUP', [{ ...visit, cr: 250 }], { commit: { applyAll: true } });
  assert.deepEqual(s.preview.conflicts.map((c) => [c.old, c.new, c.crSplit]), [[
    { right: UC, setup: 1000, cr: 0 }, { right: UC, setup: 750, cr: 250 }, 300,
  ]]);
  assert.deepEqual([amounts(f, K1), amounts(f, K1 + ':CR')], [['750', '1000', '0'], ['250', '', '0']]);
  assert.deepEqual(importAll(f, t, 'SETUP', [{ ...visit, cr: 250 }]).preview.counts, { new: 0, same: 1, conflict: 0 });
});

test('OPD SETUP: the hand-back counts a CR row lowered by hand, never one raised — hand-fixed, lowered and raised rows are same', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const K = (hhmm) => '990001|2026-11-05|' + hhmm;
  const at = (hhmm) => ({ ...AT1, case_key: K(hhmm) });
  const pair = (hhmm, id, main, cr) => [
    { ...at(hhmm), case_id: id + '1', kind: 'MAIN', right_name: UC, gross_amount: '1000', source: 'SETUP', ...main },
    { ...at(hhmm), case_key: K(hhmm) + ':CR', case_id: id + '2', kind: 'CR', right_name: CR_RIGHT, gross_amount: '', source: 'SPLIT', ...cr },
  ];
  seedAr(f, { cases: [
    // doubled by the old commit, then fixed by hand: MAIN +300, CR −300 → MAIN 750, CR 250
    ...pair('0830', 'a', { setup_amount: '750', adj_amount: '0' }, { setup_amount: '550', adj_amount: '-300' }),
    // set right by the file once (CR 250), then staff lowered the CR row by 50
    ...pair('1400', 'b', { setup_amount: '750', adj_amount: '0' }, { setup_amount: '250', adj_amount: '-50' }),
    // set right by the file once (CR 250), then staff raised the CR row by 20: the 20 stays on the CR row
    ...pair('1600', 'c', { setup_amount: '750', adj_amount: '0' }, { setup_amount: '250', adj_amount: '20' }),
    // split 300, then the CR row raised by 100: the file's 250 replaces the 300 split, the 100 stays on the CR row
    ...pair('1700', 'd', { setup_amount: '1000', adj_amount: '-300' }, { setup_amount: '300', adj_amount: '100' }),
  ] }, REG);
  const row = (hhmm) => ({ ...SETUP[0], key: K(hhmm), vn: '991105' + hhmm, gross: 1000, cr: 250 });
  const file = ['0830', '1400', '1600', '1700'].map(row);
  const s = importAll(f, t, 'SETUP', file, { commit: { applyAll: true } });
  assert.deepEqual(s.preview.counts, { new: 0, same: 3, conflict: 1 });
  assert.deepEqual(s.preview.conflicts.map((c) => [c.i, c.crSplit]), [[3, 300]]);
  assert.deepEqual([amounts(f, K('0830')), amounts(f, K('0830') + ':CR')], [['750', '1000', '0'], ['550', '', '-300']]);
  assert.deepEqual(amounts(f, K('1400') + ':CR'), ['250', '', '-50']);
  assert.deepEqual(amounts(f, K('1600') + ':CR'), ['250', '', '20']);
  assert.deepEqual([amounts(f, K('1700')), amounts(f, K('1700') + ':CR')], [['750', '1000', '0'], ['250', '', '100']]);
  assert.deepEqual(resetupLog(f), [
    [K('1700'), UC, 'setup_amount', '-250', '1000', '750', RESETUP],
    [K('1700'), UC, 'adj_amount', '300', '-300', '0', CR_REPLACES],
    [K('1700') + ':CR', CR_RIGHT, 'setup_amount', '-50', '300', '250', RESETUP],
  ]);
  assert.deepEqual(importAll(f, t, 'SETUP', file).preview.counts, { new: 0, same: 4, conflict: 0 });
});

test('OPD SETUP: a staff CR split the file would replace, left unticked, changes nothing', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const visit = { ...SETUP[0], gross: 1000, cr: 0 };
  importAll(f, t, 'SETUP', [visit]);
  ok(api(f, t, 'ar.cases.adjust', { id: caseOf(f, K1).case_id, op: 'splitCr', amount: 300, reason: 'แยก CR' }));
  const s = importAll(f, t, 'SETUP', [{ ...visit, cr: 250 }]);
  assert.deepEqual(s.preview.conflicts.map((c) => c.crSplit), [300]);
  assert.deepEqual(s.result, { created: 0, crCreated: 0, same: 0, conflicts: 1, applied: 0, capacityWarn: false });
  assert.deepEqual([amounts(f, K1), amounts(f, K1 + ':CR')], [['1000', '1000', '-300'], ['300', '', '0']]);
  assert.deepEqual(resetupLog(f), []);
});

test('OPD SETUP rows: the key and its HN and date are checked by row number; a visit repeated in the file is refused', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const id = begin(f, t, 'SETUP', 2, {});
  const bad = (p, why) => refuses(f, t, id, { ...SETUP[0], ...p }, why);
  bad({ hn: '990002' }, 'คีย์ไม่ตรงกับ HN หรือวันที่');
  bad({ service_date: '2026-11-06' }, 'คีย์ไม่ตรงกับ HN หรือวันที่');
  bad({ service_date: '' }, 'คีย์ไม่ตรงกับ HN หรือวันที่');
  bad({ key: '990001|2026-11-05|08:30' }, 'คีย์ไม่ถูกต้อง');
  bad({ key: '990001|2026-11-05|2400' }, 'คีย์ไม่ถูกต้อง');
  bad({ key: '990001|2026-11-05' }, 'คีย์ไม่ถูกต้อง');
  bad({ key: K1 + ':CR' }, 'คีย์ไม่ถูกต้อง');
  bad({ key: undefined, an: '9911050830' }, 'คีย์ไม่ถูกต้อง');
  bad({ key: 990001 }, 'คีย์ไม่ถูกต้อง');
  bad({ vn: 'x'.repeat(21) }, 'VN ไม่ถูกต้อง');
  bad({ key: '990001|2026-02-30|0830', service_date: '2026-02-30' }, 'วันที่รับบริการไม่ถูกต้อง');
  bad({ name: 'ก'.repeat(121) }, 'ชื่อยาวเกินไป');
  bad({ cr: 301 }, 'ยอด CR มากกว่าภาระหนี้');
  bad({ gross: '300' }, 'ภาระหนี้ไม่ถูกต้อง');
  assert.equal(db(f).STAGE.length, 0);

  ok(api(f, t, 'ar.import.chunk', { importId: id, seq: 0, rows: [SETUP[0], { ...SETUP[0], vn: '' }] }));
  assert.deepEqual(staged(f)[1].an, '');
  const dup = { code: 'INVALID_INPUT', message: 'ครั้งบริการซ้ำ แถวที่ 2' };
  assert.deepEqual(api(f, t, 'ar.import.preview', { importId: id }).error, dup);
  assert.deepEqual(api(f, t, 'ar.import.commit', { importId: id }).error, dup);
  assert.equal(db(f).CASES.length, 0);
  assertNoIds(f.sheets.core.AUDIT);
});

// ---- REP ----

test('OPD REP: a key row lands on its visit, an HN + date row on the one visit that day; two visits that day are ambiguous and untouched', () => {
  const { f, t } = withVisits();
  const rows = [
    R({ key: K3 }, 'R1', 900, 450),
    R({ hn: '990002', date: '2026-11-06' }, 'R2', 100),
    R({ hn: '990001', date: '2026-11-05' }, 'R1', 50),
    R({ hn: '990009', date: '2026-11-05' }, 'R1', 70),
    R({ key: '990009|2026-11-05|0800' }, 'R1', 10),
  ];
  const s = stage(f, t, 'REP', rows, REP_META);
  assert.deepEqual(staged(f).slice(0, 2), [{ base: K3, ref: 'R1', comp: 900, cr: 450 }, { base: '', hn: '990002', date: '2026-11-06', ref: 'R2', comp: 100, cr: null }]);
  assert.deepEqual(s.preview, {
    kind: 'REP', total: 5, merged: 0,
    refs: [{ ref: 'R1', rows: 4, comp: 1030 }, { ref: 'R2', rows: 1, comp: 100 }],
    matched: { n: 2, comp: 1000, cr: 450 },
    notFound: [{ i: 3, an: '990009 2026-11-05' }, { i: 4, an: '990009 2026-11-05 08:00' }], notFoundTotal: 2,
    dup: { n: 0, comp: 0 }, crMissing: { n: 0, amount: 0 }, crDup: { n: 0, amount: 0 }, received: { refs: 0, cases: 0 },
    ambiguous: { n: 1, rows: [3] },
  });

  const untouched = db(f).CASES.filter((c) => c.hn === '990001').map((c) => ({ ...c }));
  const r = ok(api(f, t, 'ar.import.commit', { importId: s.importId }));
  assert.deepEqual(r, { results: 3, cases: 2, notFound: 2, dup: 0, crMissing: 0, ambiguous: 1, capacityWarn: false });
  assert.deepEqual(db(f).RESULTS.map((x) => [x.case_key, x.ref, x.payer, x.comp]), [[K3, 'R1', 'UC', '900'], [K3 + ':CR', 'R1', 'UC', '450'], [K3, 'R2', 'UC', '100']]);
  assert.deepEqual([caseOf(f, K3).comp, caseOf(f, K3).refs], ['1000', 'R1|R2']);
  assert.deepEqual([caseOf(f, K3 + ':CR').comp, caseOf(f, K3 + ':CR').refs], ['450', 'R1']);
  assert.deepEqual(db(f).CASES.filter((c) => c.hn === '990001').map((c) => ({ ...c })), untouched);
  assert.deepEqual(db(f).REFS.map((x) => [x.ref, x.payer, x.n_cases, x.total_comp]), [['R1', 'UC', '2', '1350'], ['R2', 'UC', '1', '100']]);
  assert.deepEqual(JSON.parse(f.sheets.core.AUDIT.filter((a) => a.action === 'import').pop().detail), { kind: 'REP', rows: 5, files: 1, results: 3, comp: 1450 });

  const again = stage(f, t, 'REP', rows, REP_META);
  assert.deepEqual(again.preview.dup, { n: 2, comp: 1000 });
  assert.equal(again.preview.matched.n, 0);
  assert.deepEqual(again.preview.ambiguous, { n: 1, rows: [3] });
  const r2 = ok(api(f, t, 'ar.import.commit', { importId: again.importId }));
  assert.deepEqual(r2, { results: 0, cases: 0, notFound: 2, dup: 2, crMissing: 0, ambiguous: 1, capacityWarn: false });
  assert.equal(db(f).RESULTS.length, 3);
  assert.equal(db(f).LOG.filter((x) => x.action === 'result').length, 2);
  assertNoIds(f.sheets.core.AUDIT);
});

test('OPD REP: a key row and an HN + date row of one visit and ref fold together; notFound and ambiguous rows never merge', () => {
  const { f, t } = withVisits();
  const rows = [
    R({ key: K3 }, 'R1', 900, 300),
    R({ hn: '990002', date: '2026-11-06' }, 'R1', 100, 150),
    R({ hn: '990001', date: '2026-11-05' }, 'R1', 50),
    R({ hn: '990001', date: '2026-11-05' }, 'R1', 50),
    R({ key: '990009|2026-11-05|0800' }, 'R1', 10),
    R({ key: '990009|2026-11-05|0800' }, 'R1', 10),
    R({ key: K1 }, 'R1', 20),
  ];
  const s = stage(f, t, 'REP', rows, REP_META);
  const p = s.preview;
  assert.equal(p.merged, 1);
  assert.deepEqual(p.matched, { n: 2, comp: 1020, cr: 450 });
  assert.deepEqual(p.ambiguous, { n: 2, rows: [3, 4] });
  assert.deepEqual(p.notFound, [{ i: 4, an: '990009 2026-11-05 08:00' }, { i: 5, an: '990009 2026-11-05 08:00' }]);
  assert.equal(p.notFoundTotal, 2);
  const exec = execPreview(f, s.importId);
  assert.deepEqual(exec.notFound.map((x) => x.an), [G.maskHn_('990009') + ' 2026-11-05 08:00', G.maskHn_('990009') + ' 2026-11-05 08:00']);
  assertNoIds(exec.notFound);
  const r = ok(api(f, t, 'ar.import.commit', { importId: s.importId }));
  assert.deepEqual(db(f).RESULTS.map((x) => [x.case_key, x.ref, x.comp]), [[K3, 'R1', '1000'], [K3 + ':CR', 'R1', '450'], [K1, 'R1', '20']]);
  assert.deepEqual([r.results, r.notFound, r.ambiguous], [3, 2, 2]);
  assert.deepEqual([caseOf(f, K2).comp, caseOf(f, K2).refs], ['0', '']);
  assertNoIds(f.sheets.core.AUDIT);
});

test('OPD REP: ambiguous rows are listed by row number, 100 at most', () => {
  const { f, t } = withVisits();
  const rows = Array.from({ length: 101 }, () => R({ hn: '990001', date: '2026-11-05' }, 'R1', 1));
  const p = stage(f, t, 'REP', rows, REP_META).preview;
  assert.equal(p.ambiguous.n, 101);
  assert.deepEqual(p.ambiguous.rows, Array.from({ length: 100 }, (_, k) => k + 1));
  assert.equal(p.matched.n, 0);
  assertNoIds(f.sheets.core.AUDIT);
});

test('OPD REP rows: a visit key, or an HN and a date, checked by row number', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const id = begin(f, t, 'REP', 1, REP_META);
  [R({ key: '990001|2026-11-05|08:30' }, 'R1', 1), R({ key: K1 + ':CR' }, 'R1', 1), R({ key: '' }, 'R1', 1), R({ key: 990001 }, 'R1', 1),
    R({ hn: '990001' }, 'R1', 1), R({ hn: '990001', date: '05/11/2569' }, 'R1', 1), R({ hn: '99 01', date: '2026-11-05' }, 'R1', 1),
    R({ date: '2026-11-05' }, 'R1', 1), R({ an: '9900001' }, 'R1', 1), R({ key: K1 }, '', 1), R({ key: K1 }, 'a|b', 1),
    R({ key: K1 }, 'R1', NaN), R({ key: K1 }, 'R1', 1, 'x')].forEach((row) => refuses(f, t, id, row));
  assert.equal(db(f).STAGE.length, 0);
  assertNoIds(f.sheets.core.AUDIT);
});

// ---- MIGRATE ----

test('OPD MIGRATE: visit keys with :CR and :2 pass; preview under the OPD rule; commit writes VN to an and the service date', () => {
  const f = fake();
  const adm = loginAs(f, G, 'ADMIN');
  const s = stage(f, adm, 'MIGRATE', MIG);
  assert.deepEqual(staged(f)[1], {
    key: K1 + ':CR', base: K1, an: '9911050830', hn: '990001', name: 'สมชาย ทดสอบ', admit_date: '2026-11-05', disch_date: '2026-11-05',
    right_name: CR_RIGHT, origin_right: UC, kind: 'CR', setup_amount: 500, gross_amount: '', adj_amount: 0, comp: 0, refs: '', received_date: '', receipt_no: '',
  });
  // comp 1200 over due 1000 raises the receivable under the OPD rule: net 1200.
  assert.deepEqual(s.preview, {
    kind: 'MIGRATE', total: 3,
    byGroup: [
      { group: 'UC', n: 2, due: 1200, comp: 1200, net: 1400, received: 1200, outstanding: 200 },
      { group: AR_UNMAPPED, n: 1, due: 500, comp: 0, net: 500, received: 0, outstanding: 500 },
    ],
    unmapped: [{ right_name: CR_RIGHT, n: 1 }],
  });
  const r = ok(api(f, adm, 'ar.import.commit', { importId: s.importId }));
  assert.deepEqual(r, { cases: 3, results: 1, refs: 1, capacityWarn: false });
  assert.deepEqual(db(f).CASES.map((c) => [c.case_key, c.kind, c.an, c.hn, c.admit_date, c.disch_date, c.setup_amount, c.source]), [
    [K1, 'MAIN', '9911050830', '990001', '2026-11-05', '2026-11-05', '1000', 'MIGRATE'],
    [K1 + ':CR', 'CR', '9911050830', '990001', '2026-11-05', '2026-11-05', '500', 'MIGRATE'],
    [K1 + ':2', 'EXTRA', '9911050830', '990001', '2026-11-05', '2026-11-05', '200', 'MIGRATE'],
  ]);
  assert.ok(db(f).CASES.every((c) => !('base' in c)));
  assert.deepEqual(db(f).RESULTS.map((x) => [x.case_key, x.ref, x.comp]), [[K1, 'R1', '1200']]);
  assert.deepEqual(db(f).REFS.map((x) => [x.ref, x.n_cases, x.total_comp, x.receipt_no]), [['R1', '1', '1200', 'Q1']]);
  assertNoIds(f.sheets.core.AUDIT);
});

test('OPD MIGRATE rows: no :PRB, a key of at most 40, its HN and date the row\'s', () => {
  const f = fake();
  const adm = loginAs(f, G, 'ADMIN');
  const id = begin(f, adm, 'MIGRATE', 3);
  const long = { hn: HN20, key: HN20 + '|2026-11-05|0830:1234', kind: 'EXTRA' };
  assert.equal(long.key.length, 41);
  const bad = (p, why) => refuses(f, adm, id, { ...MIG[0], ...p }, why);
  bad({ key: K1 + ':PRB', kind: 'PRB' }, 'คีย์ไม่ถูกต้อง');
  bad({ key: K1 + ':2', kind: 'PRB' }, 'ชนิดรายการไม่ถูกต้อง');
  bad(long, 'คีย์ไม่ถูกต้อง');
  bad({ key: '990002|2026-11-05|0830' }, 'คีย์ไม่ตรงกับ HN หรือวันที่');
  bad({ service_date: '2026-11-06' }, 'คีย์ไม่ตรงกับ HN หรือวันที่');
  bad({ key: K1 + ':CR' }, 'คีย์ไม่ตรงกับชนิดรายการ');
  bad({ key: K1, kind: 'CR' }, 'คีย์ไม่ตรงกับชนิดรายการ');
  [{ key: K1 + ':X' }, { key: K1 + ':' }, { key: K1 + ':12345', kind: 'EXTRA' }, { key: '990001|2026-11-05|08:30' }, { key: '' },
    { kind: 'OTHER' }, { vn: 'x'.repeat(21) }, { an: '9900004', key: '9900004' }, { refs: 'R1|R2' }, { refs: '', comp: 100 },
    { setup_amount: '1' }, { received_date: '20/11/2026' }].forEach((p) => bad(p));
  assert.equal(db(f).STAGE.length, 0);

  const forty = { ...MIG[2], hn: HN20, key: HN20 + '|2026-11-05|0830:123' };
  assert.equal(forty.key.length, 40);
  ok(api(f, adm, 'ar.import.chunk', { importId: id, seq: 0, rows: [MIG[0], MIG[1], forty] }));
  assert.equal(staged(f)[2].base, HN20 + '|2026-11-05|0830');
  assert.equal(ok(api(f, adm, 'ar.import.preview', { importId: id })).total, 3);
  assertNoIds(f.sheets.core.AUDIT);
});

// ---- templates ----

test('OPD templates: SETUP, CR, REP and MIGRATE save and list with their type; signature = type and columns; payer only for REP', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const KEY = { hn: 'HN', date: 'วันที่', time: 'เวลา' };
  const specs = {
    'ตั้งหนี้ OPD': { type: 'SETUP', key: { hn: 'HN', vn: 'VN' }, vn: 'VN', name: 'ชื่อ', right: 'สิทธิ', amount: { cost: 'ค่าใช้จ่าย', discount: 'ส่วนลด', paid: 'ชำระแล้ว' } },
    'ตั้งหนี้ OPD ยอดเดียว': { type: 'SETUP', key: KEY, right: 'สิทธิ', amount: { col: 'ภาระหนี้' } },
    'CR CLOPIDOGREL': { type: 'CR', key: KEY, amount: { col: 'จำนวน', factor: 3 } },
    'CR Streptokinase': { type: 'CR', key: { col: 'คีย์' }, amount: { fixed: 10000 } },
    'REP UC OP': { type: 'REP', key: KEY, ref: { col: 'REP' }, comp: ['HC', 'AE', 'DRUG'], cr: ['CR'] },
    'ไตเทียม': { type: 'REP', key: { hn: 'HN', date: 'วันที่' }, ref: { fileName: true }, comp: ['ชดเชย'] },
    'ทะเบียนเดิม OPD': {
      type: 'MIGRATE', key: { col: 'คีย์' }, vn: 'VN', name: 'ชื่อ', right: 'สิทธิ', setup: 'ภาระหนี้', adj: 'ปรับปรุง', ref: 'งวด', comp: 'ชดเชย',
      received: 'วันที่รับเงิน', receipt: 'ใบเสร็จ', due: 'ลูกหนี้', net: 'รอชำระ', paidAmt: 'รับชำระ', outstanding: 'คงเหลือ',
    },
  };
  const sig = (type, cols) => type + ':' + [...new Set(cols)].sort().join('|');
  const want = {
    'ตั้งหนี้ OPD': sig('SETUP', ['HN', 'VN', 'ชื่อ', 'สิทธิ', 'ค่าใช้จ่าย', 'ส่วนลด', 'ชำระแล้ว']),
    'ตั้งหนี้ OPD ยอดเดียว': sig('SETUP', ['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ภาระหนี้']),
    'CR CLOPIDOGREL': sig('CR', ['HN', 'วันที่', 'เวลา', 'จำนวน']),
    'CR Streptokinase': 'CR:คีย์',
    'REP UC OP': sig('REP', ['HN', 'วันที่', 'เวลา', 'REP', 'HC', 'AE', 'DRUG', 'CR']),
    'ไตเทียม': sig('REP', ['HN', 'วันที่', 'ชดเชย']),
    'ทะเบียนเดิม OPD': sig('MIGRATE', ['คีย์', 'VN', 'ชื่อ', 'สิทธิ', 'ภาระหนี้', 'ปรับปรุง', 'งวด', 'ชดเชย', 'วันที่รับเงิน', 'ใบเสร็จ', 'ลูกหนี้', 'รอชำระ', 'รับชำระ', 'คงเหลือ']),
  };
  Object.entries(specs).forEach(([name, spec]) => {
    const saved = ok(api(f, t, 'ar.templates.save', { name, payer: spec.type === 'REP' ? 'UC' : undefined, spec }));
    assert.deepEqual(saved, { name, signature: want[name] }, name);
  });
  // A payer sent with a SETUP template is not kept.
  ok(api(f, t, 'ar.templates.save', { name: 'ตั้งหนี้ OPD', payer: 'UC', spec: specs['ตั้งหนี้ OPD'] }));
  const list = ok(api(f, t, 'ar.templates.list')).templates;
  assert.deepEqual(list.map((x) => [x.name, x.payer, x.spec]), Object.entries(specs).map(([name, spec]) => [
    name, spec.type === 'REP' ? 'UC' : '', name === 'ไตเทียม' ? { ...spec, cr: [] } : spec,
  ]));
  assert.deepEqual(db(f).TEMPLATES.map((x) => x.signature), Object.values(want));
  assert.equal(f.sheets['ar:IPD'].TEMPLATES.length, 0);
  assertNoIds(f.sheets.core.AUDIT);
});

test('OPD templates: a known type, a well-formed key and amount, nothing else; IPD refuses typed specs', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const CR = { type: 'CR', key: { hn: 'HN', date: 'วันที่' }, amount: { col: 'จำนวน', factor: 3 } };
  const SET = { type: 'SETUP', key: { col: 'คีย์' }, right: 'สิทธิ', amount: { col: 'ภาระหนี้' } };
  const MIGS = { type: 'MIGRATE', key: { col: 'คีย์' }, right: 'สิทธิ', setup: 'ภาระหนี้' };
  const REPS = { type: 'REP', key: { col: 'คีย์' }, ref: { fixed: true }, comp: ['ชดเชย'], cr: [] };
  ok(api(f, t, 'ar.templates.save', { name: 'ก', spec: CR }));
  ok(api(f, t, 'ar.templates.save', { name: 'ข', spec: SET }));
  ok(api(f, t, 'ar.templates.save', { name: 'ค', spec: MIGS }));
  ok(api(f, t, 'ar.templates.save', { name: 'ง', payer: 'จ่ายตรง', spec: REPS }));
  const bad = (spec, payer = 'UC') => {
    const r = api(f, t, 'ar.templates.save', { name: 'x', payer, spec });
    assert.deepEqual(r.error, { code: 'INVALID_INPUT', message: 'แม่แบบไม่ถูกต้อง' }, JSON.stringify(spec));
  };
  [
    { ...CR, amount: { col: 'จำนวน', factor: 0 } }, { ...CR, amount: { col: 'จำนวน', factor: -1 } },
    { ...CR, amount: { col: 'จำนวน', factor: 100001 } }, { ...CR, amount: { col: 'จำนวน', factor: '3' } },
    { ...CR, amount: { col: 'จำนวน' } }, { ...CR, amount: { fixed: 0 } }, { ...CR, amount: { fixed: -10 } },
    { ...CR, amount: { fixed: '10000' } }, { ...CR, amount: { fixed: 10000, col: 'x' } }, { ...CR, amount: undefined },
    { ...CR, right: 'สิทธิ' }, { ...CR, type: 'X' }, { ...CR, type: undefined }, { ...CR, type: 'rep' },
    { ...CR, key: { hn: 'HN' } }, { ...CR, key: { hn: 'HN', date: 'วันที่', vn: 'VN' } }, { ...CR, key: { col: '' } },
    { ...CR, key: { col: 'x'.repeat(81) } }, { ...CR, key: 'คีย์' }, { ...CR, key: undefined }, { ...CR, key: { time: 'เวลา', date: 'วันที่' } },
    { ...SET, amount: {} }, { ...SET, amount: { discount: 'ส่วนลด' } }, { ...SET, amount: { cost: 'ค่าใช้จ่าย', other: 'x' } },
    { ...SET, amount: { col: 'ภาระหนี้', cost: 'ค่าใช้จ่าย' } }, { ...SET, amount: { col: 'ภาระหนี้', factor: 1 } },
    { ...SET, right: undefined }, { ...SET, name: 'x'.repeat(81) }, { ...SET, vn: 5 }, { ...SET, comp: ['x'] },
    { ...MIGS, setup: undefined }, { ...MIGS, received: ['x'] }, { ...MIGS, amount: { col: 'x' } }, { ...MIGS, paidAmt: '' },
    { ...REPS, comp: [] }, { ...REPS, ref: { col: 'a', fixed: true } }, { ...REPS, an: 'AN' }, { ...REPS, key: undefined, an: 'AN' },
    { an: 'AN', ref: { col: 'REP' }, comp: ['ชดเชย'], cr: [] }, null, [], 'x',
  ].forEach((s) => bad(s));
  // A REP template still belongs to a payer.
  assert.deepEqual(api(f, t, 'ar.templates.save', { name: 'x', spec: REPS }).error, { code: 'INVALID_INPUT', message: 'ผู้จ่ายไม่ถูกต้อง' });
  assert.deepEqual(db(f).TEMPLATES.map((x) => [x.name, x.payer]), [['ก', ''], ['ข', ''], ['ค', ''], ['ง', 'จ่ายตรง']]);

  const ipd = (spec) => api(f, t, 'ar.templates.save', { reg: 'IPD', name: 'x', payer: 'UC', spec });
  [SET, CR, MIGS, REPS, { type: 'REP', an: 'AN', ref: { col: 'REP' }, comp: ['ชดเชย'], cr: [] }].forEach((s) => {
    assert.deepEqual(ipd(s).error, { code: 'INVALID_INPUT', message: 'แม่แบบไม่ถูกต้อง' }, JSON.stringify(s));
  });
  assert.equal(f.sheets['ar:IPD'].TEMPLATES.length, 0);
  assertNoIds(f.sheets.core.AUDIT);
});

// ---- OPD_SSS: a register other than UC runs the same SETUP and REP paths, with its own MAPPING accounts ----

const SSS = 'OPD_SSS';
const SSS_RIGHT = 'ประกันสังคม กรณีทั่วไป';
const SSS_SETUP = [
  { key: K1, vn: '9911050830', hn: '990001', name: 'สมชาย ทดสอบ', service_date: '2026-11-05', right_name: SSS_RIGHT, gross: 300, cr: 0 },
  { key: K3, vn: '9911060915', hn: '990002', name: 'สมหญิง ตัวอย่าง', service_date: '2026-11-06', right_name: SSS_RIGHT, gross: 1500, cr: 0 },
];
function sssFake() {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  seedAr(f, { mapping: [{ right_name: SSS_RIGHT, group: 'SSS', ar_account: '1103', rev_account: '4103' }] }, SSS);
  return f;
}
const sssApi = (f, tok, action, params = {}) => call(f, G, tok, action, { reg: SSS, ...params });
function sssStage(f, tok, kind, rows, meta) {
  const importId = ok(sssApi(f, tok, 'ar.import.begin', { kind, fileNames: ['sss.xlsx'], rowCount: rows.length, meta })).importId;
  ok(sssApi(f, tok, 'ar.import.chunk', { importId, seq: 0, rows }));
  return { importId, preview: ok(sssApi(f, tok, 'ar.import.preview', { importId })) };
}

test('SETUP on OPD_SSS: cases are created with the register\'s own accounts and no CR row', () => {
  const f = sssFake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const s = sssStage(f, t, 'SETUP', SSS_SETUP);
  assert.deepEqual(s.preview, {
    kind: 'SETUP', total: 2, counts: { new: 2, same: 0, conflict: 0 },
    byAccount: [{ ar_account: '1103', group: 'SSS', n: 2, gross: 1800, main: 1800, cr: 0 }],
    unmapped: [], zero: 0, negative: 0, conflicts: [], conflictTotal: 0,
  });
  const r = ok(sssApi(f, t, 'ar.import.commit', { importId: s.importId }));
  assert.deepEqual(r, { created: 2, crCreated: 0, same: 0, conflicts: 0, applied: 0, capacityWarn: false });
  const cases = f.sheets['ar:' + SSS].CASES;
  assert.deepEqual(cases.map((c) => [c.case_key, c.kind, c.right_name, c.setup_amount]), [[K1, 'MAIN', SSS_RIGHT, '300'], [K3, 'MAIN', SSS_RIGHT, '1500']]);
  assert.equal(f.sheets['ar:' + REG].CASES.length, 0);
  assert.equal(f.svc.props.get('AR_OPD_SSS_VER'), '1');
  assertNoIds(f.sheets.core.AUDIT);
});

test('REP on OPD_SSS cuts the cases it matches', () => {
  const f = sssFake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  ok(sssApi(f, t, 'ar.import.commit', { importId: sssStage(f, t, 'SETUP', SSS_SETUP).importId }));
  const s = sssStage(f, t, 'REP', [R({ key: K1 }, 'R1', 280), R({ hn: '990002', date: '2026-11-06' }, 'R1', 1500), R({ key: '990009|2026-11-05|0800' }, 'R1', 10)], { payer: 'ประกันสังคม', template: '' });
  assert.deepEqual(s.preview.matched, { n: 2, comp: 1780, cr: 0 });
  assert.equal(s.preview.notFoundTotal, 1);
  const r = ok(sssApi(f, t, 'ar.import.commit', { importId: s.importId }));
  assert.deepEqual(r, { results: 2, cases: 2, notFound: 1, dup: 0, crMissing: 0, ambiguous: 0, capacityWarn: false });
  const sheet = f.sheets['ar:' + SSS];
  assert.deepEqual(sheet.RESULTS.map((x) => [x.case_key, x.ref, x.payer, x.comp]), [[K1, 'R1', 'ประกันสังคม', '280'], [K3, 'R1', 'ประกันสังคม', '1500']]);
  assert.deepEqual(sheet.CASES.map((c) => [c.case_key, c.comp, c.refs]), [[K1, '280', 'R1'], [K3, '1500', 'R1']]);
  assert.equal(f.sheets['ar:' + REG].RESULTS.length, 0);
  assertNoIds(f.sheets.core.AUDIT);
});
