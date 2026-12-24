import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { PP_FIXED_NOW_ISO } from '../helpers/pp.js';

const { ev } = loadGas();
const G = Object.fromEntries(['ppBindRules_', 'ppSeedPriceRows_', 'ppEngineBuild_'].map((n) => [n, ev(n)]));
const PPFS = plain(ev('PP_PPFS_2569_'));
const seed = () => PPFS.map((r) => ({ ...r }));
const idTotal = (id) => Number(String(id).match(/_(\d+)$/)?.[1]);

test('pp rules: 2569 prices reproduce every legacy rate and total encoded in rule ids', () => {
  const b = plain(G.ppBindRules_(seed()));
  assert.deepEqual(b.disabled, []);
  b.alias.forEach((r) => assert.equal(r.rate, idTotal(r.id), r.id));
  b.basket.forEach((r) => assert.equal(r.total, idTotal(r.id), r.id));
  b.composite.forEach((r) => assert.equal(r.total, idTotal(r.id), r.id));
  b.composite.forEach((r) => r.components.forEach((c) => assert.ok(c.rate > 0, r.id)));
  b.aux.forEach((r) => assert.equal(r.rate, idTotal(r.id), r.id));
  assert.equal(b.alias.length, 21);
  assert.equal(b.basket.length, 16);
  assert.equal(b.composite.length, 6);
  assert.equal(b.aux.length, 8);
});

test('pp rules: the two name-mismatched rules bind by code', () => {
  const b = plain(G.ppBindRules_(seed()));
  assert.equal(b.alias.find((r) => r.id === 'ANC_LAB_TERM_30013_190').priceCode, 'PPFS-003');
  assert.deepEqual(plain(G.ppBindRules_(plain(G.ppSeedPriceRows_(2569)))).disabled, []);
});

test('pp rules: a price change flows into rules and basket totals', () => {
  const p = seed();
  p.find((r) => r.code === 'PPFS-001').rate = 400;
  const b = plain(G.ppBindRules_(p));
  assert.equal(b.alias.find((r) => r.id === 'ANC_CARE_30011_360').rate, 400);
  assert.equal(b.basket.find((r) => r.id === 'BASKET_ANC_CARE_US_760').total, 800);
  assert.equal(b.composite.find((r) => r.id === 'ANC_LAB1_CARE_960').total, 1000);
  assert.equal(b.aux.length, 8);
});

test('pp rules: a deleted price row disables the rule and everything built on it', () => {
  const p = seed().filter((r) => r.code !== 'PPFS-035');
  const b = plain(G.ppBindRules_(p));
  const d = (id) => b.disabled.find((x) => x.id === id);
  assert.deepEqual(d('FP_IMPLANT_REMOVE_350'), { id: 'FP_IMPLANT_REMOVE_350', kind: 'alias', reason: 'missing-price' });
  ['BASKET_FP_IMPLANT_REMOVE_2500', 'BASKET_FP_DMPA_REMOVE_410', 'BASKET_FP_COC3_REMOVE_470'].forEach((id) => {
    assert.deepEqual(d(id), { id, kind: 'basket', reason: 'component-disabled' });
  });
  assert.equal(d('FP_IMPLANT_INSERT_REMOVE_2500').kind, 'composite');
  assert.equal(b.disabled.length, 6);
  assert.equal(b.alias.length, 20);
  assert.equal(b.basket.length, 13);
  assert.equal(b.composite.length, 5);
  assert.ok(!b.aux.some((r) => r.id === 'FP_IMPLANT_REMOVE_350'));
  assert.ok(!b.alias.some((r) => r.id === 'FP_IMPLANT_REMOVE_350'));
});

test('pp rules: an aux rule left out with its alias is reported, not dropped silently', () => {
  const b = plain(G.ppBindRules_(seed().filter((r) => r.code !== 'PPFS-035')));
  assert.ok(!b.aux.some((r) => r.id === 'FP_IMPLANT_REMOVE_350'));
  assert.deepEqual(b.disabled.filter((x) => x.kind === 'aux'), [{ id: 'FP_IMPLANT_REMOVE_350', kind: 'aux', reason: 'missing-price' }]);
  const z = seed();
  z.find((r) => r.code === 'PPFS-035').rate = 0;
  assert.equal(plain(G.ppBindRules_(z)).disabled.find((x) => x.kind === 'aux').reason, 'zero-rate');
});

test('pp rules: renaming a price row keeps the binding; a zero rate disables it', () => {
  const p = seed();
  p.find((r) => r.code === 'PPFS-001').name = 'ชื่อใหม่';
  assert.deepEqual(plain(G.ppBindRules_(p)).disabled, []);
  p.find((r) => r.code === 'PPFS-002').rate = 0;
  const b = plain(G.ppBindRules_(p));
  assert.deepEqual(b.disabled.find((x) => x.id === 'ANC_LAB1_30012_600'), { id: 'ANC_LAB1_30012_600', kind: 'alias', reason: 'zero-rate' });
  assert.equal(b.disabled.find((x) => x.id === 'ANC_LAB1_CARE_960').reason, 'zero-rate');
  assert.equal(b.disabled.find((x) => x.id === 'BASKET_ANC_CORE_1435').reason, 'component-disabled');
});

test('pp rules: rates from sheet strings are accepted', () => {
  const b = plain(G.ppBindRules_(plain(G.ppSeedPriceRows_(2569))));
  assert.deepEqual(b.disabled, []);
});

test('pp seed: 81 rows, codes PPFS-001..PPFS-081, no 13-digit numbers', () => {
  assert.equal(PPFS.length, 81);
  PPFS.forEach((r, i) => {
    assert.equal(r.code, 'PPFS-' + String(i + 1).padStart(3, '0'));
    assert.equal(r.source, 'official');
    assert.equal(typeof r.rate, 'number');
  });
  assert.equal(PPFS[2].name, 'แล็บ2');
  assert.equal(PPFS[2].rate, 190);
  assert.equal(PPFS[68].name, 'ค่าบริการเคลือบฟลออไรด์ชนิดเข้มข้นสูง');
  assert.equal(PPFS[68].rate, 100);
  assert.ok(!/\d{13}/.test(JSON.stringify(PPFS)));
  const rows = plain(G.ppSeedPriceRows_(2569));
  assert.equal(rows.length, 30);
  assert.equal(rows[0].rate, '360');
  assert.equal(rows[0].updated_by, 'setup');
  assert.equal(rows[0].fy, 2569);
});

test('pp rules: the engine exposes the bound tables under the legacy names', () => {
  const X = plain(G.ppEngineBuild_({ fy: 2569, nowMs: Date.parse(PP_FIXED_NOW_ISO), prices: seed() }));
  assert.equal(X.OFFICIAL_SERVICE_ALIAS_RULES.length, 21);
  assert.equal(X.VALIDATED_STATEMENT_BASKET_RULES.length, 16);
  assert.equal(X.AUXILIARY_SERVICE_EVIDENCE_RULES.length, 8);
  assert.equal(X.COMPOSITE_CLAIM_RULES.length, 6);
  assert.deepEqual(X.RULE_HEALTH.disabled, []);
  const none = plain(G.ppEngineBuild_({ fy: 2569, nowMs: 0, prices: [] }));
  assert.equal(none.OFFICIAL_SERVICE_ALIAS_RULES.length, 0);
  assert.equal(none.RULE_HEALTH.disabled.length, 51);
});

test('pp rules: the three code-only aliases bind by code, match no text, and name their official row exactly', () => {
  const b = plain(G.ppBindRules_(seed()));
  // PPFS-005 has no code-only alias: DENTAL_CLEANING_500 already names it, and a second rule on the same name and rate
  // would leave a dental Statement label with two rules (uniqueAliasRuleForVirtual then finds none).
  assert.equal(ev('PP_ALIAS_RULE_DEFS_').filter((d) => d.priceCode === 'PPFS-005').map((d) => d.id).join(), 'DENTAL_CLEANING_500');
  const want = { FPG_40: 'PPFS-062', TC_HDL_160: 'PPFS-063', CBC_ANEMIA_65: 'PPFS-067' };
  Object.entries(want).forEach(([id, code]) => {
    const a = ev('PP_ALIAS_RULE_DEFS_').find((d) => d.id === id);
    const row = PPFS.find((p) => p.code === code);
    assert.equal(a.priceCode, code, id);
    assert.ok(a.officialName.test(row.name), id);
    assert.equal(a.officialName.source, '^' + row.name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '$', id);
    assert.equal(a.canonicalService, row.name, id);
    assert.deepEqual([a.fundPatterns.length, a.itemPatterns.length], [0, 0], id);
    assert.equal(b.alias.find((r) => r.id === id).rate, row.rate, id);
  });
});
