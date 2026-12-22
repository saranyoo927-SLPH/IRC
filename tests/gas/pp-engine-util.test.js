import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGas, plain } from '../helpers/gas.js';
import { PP_FIXED_NOW_ISO } from '../helpers/pp.js';
import { PP_HELPER_CASES } from '../fixtures/pp/helper-cases.js';

const HELPERS = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/pp/expected/helpers.json'), 'utf8'));
const { ev } = loadGas();
const G = Object.fromEntries(['ppEngineBuild_', 'ppFyRange_', 'ppInFy_', 'ppNewState_', 'ppServiceNameFromSheet_', 'ppExtractTime_'].map((n) => [n, ev(n)]));
const NOW = Date.parse(PP_FIXED_NOW_ISO);
const build = () => G.ppEngineBuild_({ fy: 2569, nowMs: NOW, prices: [] });
const ROW = { date: '2025-10-01', hn: '990000301', service_type: 'ฝากครรภ์', item_detail: 'ANC', claim_reference: 'V1', time: '08:00', source_sheet: 'ฝากครรภ์ 69' };
// Legacy serviceRegistryREP (a later engine part); serviceId calls it through X.
const withRep = (E) => { E.serviceRegistryREP = (s) => E.normREPList(s.registry_rep_ref !== undefined ? s.registry_rep_ref : s.rep_ref).join(','); return E; };

// These two legacy helpers sit in the source part (PpSource.js) and take the engine as their first argument.
const SOURCE_HELPERS = { serviceNameFromSheet: G.ppServiceNameFromSheet_, extractTime: G.ppExtractTime_ };

test('pp util: helpers match legacy outputs', () => {
  const E = build();
  PP_HELPER_CASES.forEach(([fn, args], i) => {
    const out = SOURCE_HELPERS[fn] ? SOURCE_HELPERS[fn](E, ...args) : E[fn](...args);
    assert.deepEqual(plain(out), HELPERS[i][2], fn + ' #' + i);
  });
  assert.equal(typeof E.serviceNameFromSheet, 'undefined');
  assert.equal(typeof E.extractTime, 'undefined');
});

test('pp util: normCID pads to 13 digits', () => {
  const E = build();
  const out = E.normCID('99003011');
  assert.equal(typeof out, 'string');
  assert.equal(out.length, 13);
  assert.ok(out.endsWith('99003011'));
  assert.equal(out, '0'.repeat(5) + '99003011');
  assert.equal(E.normCID(''), '');
});

test('pp util: serviceId ignores the sheet row and uses _key', () => {
  const E = withRep(build());
  const a = { ...ROW, row: 5 }, b = { ...ROW, row: 9 };
  assert.equal(E.serviceId(a, 5), E.serviceId(b, 9));
  assert.equal(E.serviceId({ ...ROW, _key: 'K1' }), 'K1');
  assert.equal(E.humanServiceKey({ ...ROW, _key: 'K1' }), 'SVC-' + E.stableHash53('K1'));
  assert.equal(E.humanServiceKey(a), 'SVC-' + E.stableHash53(E.serviceId(a)));
});

test('pp fy: ppFyRange_(2569) is 2025-10-01..2026-09-30; ppInFy_ on both edges and one day outside', () => {
  assert.deepEqual(plain(G.ppFyRange_(2569)), { start: '2025-10-01', end: '2026-09-30' });
  assert.equal(G.ppInFy_('2025-10-01', 2569), true);
  assert.equal(G.ppInFy_('2026-09-30', 2569), true);
  assert.equal(G.ppInFy_('2025-09-30', 2569), false);
  assert.equal(G.ppInFy_('2026-10-01', 2569), false);
  assert.equal(build().opts.fyStart, '2025-10-01');
});

test('pp util: two engines do not share state', () => {
  const a = build(), b = build();
  a.state.services.push(1);
  assert.equal(b.state.services.length, 0);
  assert.deepEqual(plain(G.ppNewState_().humanAllocationLedger), {});
});

test('pp util: duplicate guard merges the same event, keeps different times apart', () => {
  const E = build();
  const r = E.dedupeServiceRows([{ ...ROW, row: 2 }, { ...ROW, row: 3 }, { ...ROW, row: 4, time: '09:30' }]);
  assert.equal(r.rows.length, 2);
  assert.equal(r.stats.removed, 1);
  const s = E.dedupeStatementRows([{ rep: '690000001', tran: '1', hn: '990000301', date: '2025-10-01', pp_paid: 100 }, { rep: '690000001', tran: '1', hn: '990000301', date: '2025-10-01', pp_paid: 100 }]);
  assert.equal(s.rows.length, 1);
  assert.equal(s.rows[0]._duplicateCount, 2);
});
