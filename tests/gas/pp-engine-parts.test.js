import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGas, plain } from '../helpers/gas.js';
import { PP_FIXED_NOW_ISO } from '../helpers/pp.js';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../gas/src');
const { ev } = loadGas();
const G = Object.fromEntries(['ppEngineBuild_'].map((n) => [n, ev(n)]));
const PPFS = plain(ev('PP_PPFS_2569_'));
const NOW = Date.parse(PP_FIXED_NOW_ISO);

const seedWith = (rates) => PPFS.map((r) => ({ ...r, rate: rates[r.code] !== undefined ? rates[r.code] : r.rate }));
const build = (prices) => {
  const E = G.ppEngineBuild_({ fy: 2569, nowMs: NOW, prices });
  E.state.prices = prices;
  return E;
};

// Synthetic ServiceRow that legacy prices as ANC care (rule ANC_CARE_30011_360).
const ANC_CARE_ROW = {
  row: 2, date: '2025-10-01', time: '08:00', hn: '990000301', cid: '99003011', name: 'สมปอง ทดสอบ', fund_sub: 'ฝากครรภ์',
  right_main: 'UCS', right_sub: '', rep_ref: '', seq: '', ppfs: 'ฝากครรภ์', items: ['ฝากครรภ์'], service_type: 'ฝากครรภ์',
  source_sheet: 'ฝากครรภ์ 69', claim_expected: 0, claim_reference: '', item_detail: '30011 ค่าบริการดูแลการฝากครรภ์', aux_service_text: '', _fx: 'anc-1'
};

test('pp parts: every part exports the functions it declares', () => {
  const files = fs.readdirSync(SRC).filter((f) => /^PpEngine.*\.js$/.test(f));
  let checked = 0;
  files.forEach((f) => {
    const src = fs.readFileSync(path.join(SRC, f), 'utf8');
    const head = /^function (ppEng\w+_)\(X\)\s*\{/m.exec(src);
    if (!head) return;
    const rest = src.slice(head.index + head[0].length);
    const ret = [...rest.matchAll(/^\s*return \{/gm)].pop();
    assert.ok(ret, f + ' has no return object');
    const declared = [...rest.slice(0, ret.index).matchAll(/^function (\w+)\(/gm)].map((m) => m[1]);
    const exported = rest.slice(ret.index).match(/[A-Za-z_$][\w$]*/g);
    declared.forEach((n) => assert.ok(exported.includes(n), f + ' does not return ' + n));
    checked += declared.length;
  });
  assert.ok(checked > 25);
});

test('pp basket: deterministic price of an ANC care service comes from the bound rule', () => {
  const E = build(seedWith({ 'PPFS-001': 400 }));
  const p = E.deterministicOfficialPriceForService(ANC_CARE_ROW);
  assert.equal(p._deterministicRule, 'ANC_CARE_30011_360');
  assert.equal(p.rate, 400);
  assert.equal(E.aliasRuleOfficialPrice(E.aliasRuleById('ANC_CARE_30011_360')).rate, 400);
  assert.equal(build(seedWith({})).deterministicOfficialPriceForService(ANC_CARE_ROW).rate, 360);
});

test('pp basket: buildInferredPrices is empty', () => {
  assert.deepEqual(plain(build(seedWith({})).buildInferredPrices()), []);
});

// Synthetic StatementRow for the same patient and service date as ANC_CARE_ROW.
const STM_ROW = { file: 'f', sheet: 's', type: 'OP', rep: '690000001', tran: '1', hn: '990000301', cid: '99003011', name: 'สมปอง ทดสอบ', date: '2025-10-01', maininscl: 'UCS', pp_paid: 360, total_paid: 360, source: 'x', seq: '' };

test('pp refs: a service without REP gets the unique statement REP (backfill)', () => {
  const E = build(seedWith({}));
  E.state.services = [{ ...ANC_CARE_ROW }];
  E.state.stm = [{ ...STM_ROW, _fx: 't1' }];
  const stats = E.enrichAllClaimReferences();
  assert.equal(E.state.services[0].claim_rep_ref, '690000001');
  assert.equal(E.state.services[0].rep_ref, '');
  assert.equal(stats.recoveredRep, 1);
});

test('pp refs: two possible statements leave the REP empty', () => {
  const E = build(seedWith({}));
  E.state.services = [{ ...ANC_CARE_ROW }];
  E.state.stm = [{ ...STM_ROW, _fx: 't1' }, { ...STM_ROW, _fx: 't2', rep: '690000002', tran: '2' }];
  const stats = E.enrichAllClaimReferences();
  assert.equal(E.state.services[0].claim_rep_ref, '');
  assert.equal(E.state.services[0].claim_ref_ambiguous, true);
  assert.equal(stats.ambiguous, 1);
});

test('pp refs: a registry REP is never replaced by the statement', () => {
  const E = build(seedWith({}));
  E.state.services = [{ ...ANC_CARE_ROW, rep_ref: '690000009' }];
  E.state.stm = [{ ...STM_ROW, _fx: 't1' }];
  E.enrichAllClaimReferences();
  assert.equal(E.serviceMatchREP(E.state.services[0]), '690000009');
});

// Four synthetic services of one patient and day, each carrying one ANC item code.
const compositeServices = (codes) => codes.map(([code, label], i) => ({
  ...ANC_CARE_ROW, row: 10 + i, _id: 'c' + i, service_type: label, item_detail: code + ' ' + label, ppfs: code + ' ' + label, items: [code + ' ' + label], claims: [], paid: 0
}));
const ANC_FOUR = [['30014', 'ทดสอบการตั้งครรภ์'], ['30012', 'ค่าตรวจทางห้องปฏิบัติการ'], ['30010', 'อัลตราซาวน์'], ['30011', 'ค่าบริการดูแลการฝากครรภ์']];

test('pp alloc: known composite 1435 solves only with all four actual services', () => {
  const E = build(seedWith({}));
  const r = E.solveKnownCompositeClaim(compositeServices(ANC_FOUR), 1435);
  assert.equal(r.rule.id, 'ANC_CORE_1435');
  assert.equal(r.allocations.length, 4);
  assert.deepEqual(plain(r.allocations.map((a) => a.service._id).sort()), ['c0', 'c1', 'c2', 'c3']);
  assert.equal(r.virtual.length, 0);
  assert.equal(r.total, 1435);
  assert.equal(r.allocations.reduce((a, x) => a + x.amount, 0), 1435);
  const without = compositeServices(ANC_FOUR.filter(([c]) => c !== '30010'));
  assert.equal(E.solveKnownCompositeClaim(without, 1435), null);
  assert.equal(E.solveKnownCompositeClaim(compositeServices(ANC_FOUR), 1436), null);
});

test('pp alloc: officialPriceRows keeps only official priced rows', () => {
  const E = build([{ code: 'A', rate: 5, source: 'official' }, { code: 'B', rate: 0, source: 'official' }, { code: 'C', rate: 7, source: 'manual' }]);
  assert.deepEqual(E.officialPriceRows().map((p) => p.code), ['A']);
});
