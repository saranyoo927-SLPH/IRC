import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PP_SCENARIOS } from '../fixtures/pp/scenarios.js';
import { PP_HELPER_CASES } from '../fixtures/pp/helper-cases.js';
import { PP_PII, assertNoPpPii } from '../helpers/pp.js';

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

test('pp fixtures: each scenario hits its declared status and exception type', () => {
  for (const s of PP_SCENARIOS) {
    const snap = readExpected(s.id);
    for (const [fx, status] of Object.entries(s.expect.status || {})) {
      const row = snap.services.find((r) => r.fx === fx);
      assert.ok(row, `${s.id}: service ${fx} in snapshot`);
      assert.equal(row.status, status, `${s.id}: status of ${fx}`);
    }
    for (const [fx, type] of Object.entries(s.expect.exceptionTypes || {})) {
      assert.ok(snap.exceptions.some((e) => e.fx === fx && e.type === type), `${s.id}: ${type} on ${fx}`);
    }
  }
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
      for (const [, amount] of r.alloc) assert.ok(cents(amount), `${s.id}/${r.fx}: alloc to 2 places`);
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
