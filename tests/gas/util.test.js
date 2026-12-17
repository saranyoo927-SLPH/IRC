import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
const { ctx: G, ev } = loadGas();

test('CONFIG constants', () => {
  assert.equal(ev('CONFIG.HOSPITAL_NAME'), 'รพ.เสลภูมิ');
  assert.equal(ev('CONFIG.TIMEZONE'), 'Asia/Bangkok');
});
test('fyOfYmd_ boundary', () => {
  assert.equal(G.fyOfYmd_('2026-09-30'), 2569);
  assert.equal(G.fyOfYmd_('2026-10-01'), 2570);
  assert.equal(G.fyOfYmd_('2026-12-15'), 2570);
});
test('fyOptions_: newest first, back to FIRST_FY', () => {
  assert.deepEqual(Array.from(G.fyOptions_(2570)), [2570, 2569]);
  assert.deepEqual(Array.from(G.fyOptions_(2572)), [2572, 2571, 2570, 2569]);
  assert.deepEqual(Array.from(G.fyOptions_(2568)), [2569]);
});
test('parseDateLoose_ formats', () => {
  assert.equal(G.parseDateLoose_('31/10/2026').ymd, '2026-10-31');
  assert.equal(G.parseDateLoose_('31/10/2569').ymd, '2026-10-31');        // พ.ศ. > 2500 ลบ 543
  assert.equal(G.parseDateLoose_('2026-10-31T00:00:00.000Z').ymd, '2026-10-31');   // 07:00 Bangkok, same day
  assert.equal(G.parseDateLoose_('2026-09-30T17:00:00.000Z').ymd, '2026-10-01');   // Bangkok date rolls over
  assert.equal(G.fyOfYmd_(G.parseDateLoose_('2026-09-30T17:00:00.000Z').ymd), 2570);
  assert.equal(G.parseDateLoose_('2026-09-30T17:00:00+00:00').ymd, '2026-10-01');
  assert.equal(G.parseDateLoose_('2026-10-01T00:30:00+07:00').ymd, '2026-10-01');
  assert.equal(G.parseDateLoose_('2026-10-01T00:30:00').ymd, '2026-10-01');        // no zone: date part as is
  assert.equal(G.parseDateLoose_('2026/10/31').monthKey, '2026-10');
  assert.equal(G.parseDateLoose_(45940).ymd, '2025-10-10');              // Excel serial
  assert.equal(G.parseDateLoose_('32/01/2026'), null);
  assert.equal(G.parseDateLoose_(''), null);
  assert.equal(G.parseDateLoose_('abc'), null);
});
test('toNumeric_', () => {
  assert.equal(G.toNumeric_('1,234.50'), 1234.5);
  assert.equal(G.toNumeric_('#N/A'), null);
  assert.equal(G.toNumeric_(''), null);
  assert.equal(G.toNumeric_(0), 0);
});
test('normalizeLongNumber_ scientific', () => {
  assert.equal(G.normalizeLongNumber_('1.10012345678E+12'), '1100123456780');
  assert.equal(G.normalizeLongNumber_('1103700000011'), '1103700000011');
});
test('pickFirst_', () => {
  assert.equal(G.pickFirst_({ a: '', b: ' x ', c: 'y' }, ['a', 'b', 'c']), ' x ');
  assert.equal(G.pickFirst_({ a: 0 }, ['a']), 0);
  assert.equal(G.pickFirst_({}, ['a']), '');
  assert.equal(G.pickFirst_(null, ['a']), '');
});
test('toBangkokIso_ formats UTC+7', () => {
  assert.equal(G.toBangkokIso_(Date.parse('2026-12-15T10:15:00+07:00')), '2026-12-15T10:15:00+07:00');
  assert.equal(G.toBangkokIso_(Date.parse('2026-12-15T20:00:00Z')), '2026-12-16T03:00:00+07:00');
});
test('I5 an Excel serial with a time of day keeps its calendar date (floor, not round)', () => {
  assert.equal(G.parseDateLoose_(45930.75).ymd, '2025-09-30');   // 2025-09-30 18:00
  assert.equal(G.parseDateLoose_('45930.75').ymd, '2025-09-30');
  assert.equal(G.fyOfYmd_(G.parseDateLoose_(45930.75).ymd), 2568);
  assert.equal(G.parseDateLoose_(45930.25).ymd, '2025-09-30');
  assert.equal(G.parseDateLoose_(45931).ymd, '2025-10-01');
});
