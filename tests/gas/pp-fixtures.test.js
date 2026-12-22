import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PP_SCENARIOS } from '../fixtures/pp/scenarios.js';
import { PP_HELPER_CASES } from '../fixtures/pp/helper-cases.js';
import { PP_PII, assertNoPpPii } from '../helpers/pp.js';
import { ppExpectMisses } from '../helpers/pp-snapshot.js';

const FIX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/pp');
const EXPECTED = path.join(FIX, 'expected');
const KEY_PREFIX = 'AI' + 'za'; // built at runtime so this file never holds the prefix
const readExpected = (id) => JSON.parse(fs.readFileSync(path.join(EXPECTED, id + '.json'), 'utf8'));
const NAMES = PP_PII.filter((p) => !/^[0-9]+$/.test(p));

test('pp fixtures: unique ids, HN 99…, no 13-digit numbers, one expected file per scenario', () => {
  const ids = PP_SCENARIOS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, 'scenario ids must be unique');
  assert.equal(ids.length, 15);
  for (const s of PP_SCENARIOS) {
    const fx = [...s.services, ...s.stm].map((r) => r._fx);
    assert.ok(fx.every(Boolean), `${s.id}: every row has _fx`);
    assert.equal(new Set(fx).size, fx.length, `${s.id}: _fx unique`);
    for (const r of [...s.services, ...s.stm]) {
      assert.match(String(r.hn), /^99/, `${s.id}/${r._fx}: HN starts with 99`);
      assert.ok(String(r.cid || '').length <= 9, `${s.id}/${r._fx}: CID at most 9 digits`);
      assert.ok(!r.name || NAMES.includes(r.name), `${s.id}/${r._fx}: name from PP_PII`);
    }
  }
  const files = [path.join(FIX, 'scenarios.js'), path.join(FIX, 'helper-cases.js'),
    ...fs.readdirSync(EXPECTED).map((f) => path.join(EXPECTED, f))];
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    assert.ok(!/[0-9]{13}/.test(text), `13-digit run in ${path.basename(f)}`);
    assert.ok(!text.includes(KEY_PREFIX), `key prefix in ${path.basename(f)}`);
  }
  assert.deepEqual(fs.readdirSync(EXPECTED).sort(), [...ids.map((id) => id + '.json'), 'helpers.json'].sort());
});

test('pp fixtures: each scenario hits its declared status, path and exception type', () => {
  for (const s of PP_SCENARIOS) assert.deepEqual(ppExpectMisses(s, readExpected(s.id)), [], s.id);
});

test('pp fixtures: scenarios named for a rule family pin its path', () => {
  const families = ['composite-anc-1435', 'basket-implant-2500', 'basket-crossdate-375', 'repeatable-pills', 'rep-first', 'claimref-backfill', 'human-verified'];
  for (const id of families) {
    const s = PP_SCENARIOS.find((x) => x.id === id);
    const paid = Object.keys(s.expect.status).filter((fx) => s.expect.status[fx] === 'paid');
    assert.deepEqual(Object.keys(s.expect.path || {}).sort(), paid.sort(), id + ': a path for every paid service');
  }
});

test('pp fixtures: a payout through another allocator misses the declared path', () => {
  const s = PP_SCENARIOS.find((x) => x.id === 'composite-anc-1435');
  const snap = readExpected(s.id);
  const viaBasket = { ...snap, services: snap.services.map((r) => ({ ...r, alloc: r.alloc.map(([fx, amount]) => [fx, amount, 'validated-basket', 'BASKET_ANC_CORE_1435']) })) };
  assert.equal(ppExpectMisses(s, viaBasket).length, 4);
  assert.match(ppExpectMisses(s, viaBasket)[0], /path validated-basket\/BASKET_ANC_CORE_1435, expected bundle-split\/ANC_CORE_1435/);
  const unpaid = { ...snap, services: snap.services.map((r) => ({ ...r, alloc: [] })) };
  assert.equal(ppExpectMisses(s, unpaid).filter((m) => m.includes('path (none)')).length, 4);
});

test('pp fixtures: snapshots are sorted and rounded', () => {
  const cents = (n) => n === null || Math.round(n * 100) / 100 === n;
  for (const s of PP_SCENARIOS) {
    const { services, exceptions } = readExpected(s.id);
    assert.deepEqual(services.map((r) => r.fx), services.map((r) => r.fx).sort(), `${s.id}: services by fx`);
    const keys = exceptions.map((e) => e.fx + '\u0000' + e.type);
    assert.deepEqual(keys, [...keys].sort(), `${s.id}: exceptions by fx, type`);
    for (const r of services) {
      assert.ok(cents(r.expected) && cents(r.paid), `${s.id}/${r.fx}: money to 2 places`);
      for (const a of r.alloc) {
        assert.equal(a.length, 4, `${s.id}/${r.fx}: alloc is [stmFx, amount, method, rule]`);
        const [stmFx, amount, method, rule] = a;
        assert.ok(typeof stmFx === 'string' && method && typeof method === 'string' && typeof rule === 'string', `${s.id}/${r.fx}: alloc fields`);
        assert.ok(cents(amount), `${s.id}/${r.fx}: alloc to 2 places`);
      }
    }
    for (const e of exceptions) {
      assert.deepEqual(Object.keys(e), ['fx', 'type', 'score', 'level', 'risk', 'review'], `${s.id}/${e.fx}: exception fields`);
      assert.ok(cents(e.risk) && cents(e.review), `${s.id}/${e.fx}: risk and review to 2 places`);
    }
  }
});

test('pp fixtures: snapshots carry no patient data', () => {
  for (const s of PP_SCENARIOS) assertNoPpPii(readExpected(s.id));
  assertNoPpPii(readExpected('helpers'));
  assert.throws(() => assertNoPpPii({ hn: PP_PII[0] }), (e) => e.message.endsWith('99***') && !e.message.includes(PP_PII[0]));
});

test('pp fixtures: helper cases have one golden result each', () => {
  const helpers = JSON.parse(fs.readFileSync(path.join(EXPECTED, 'helpers.json'), 'utf8'));
  assert.equal(helpers.length, PP_HELPER_CASES.length);
  helpers.forEach(([fn, args], i) => assert.deepEqual([fn, args], PP_HELPER_CASES[i]));
});
