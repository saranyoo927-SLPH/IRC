import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
const { ctx: G, ev } = loadGas();

test('pp store: SCHEMA.pp and PP_RESULT_COLUMNS and CONFIG values', () => {
  assert.deepEqual(Object.keys(plain(ev('SCHEMA.pp'))), ['SETTINGS', 'PRICES', 'CASES', 'CASE_LOG', 'VERIFY', 'KTB_MAP', 'PATTERNS', 'SYNC_LOG', 'IMPORTS']);
  assert.equal(plain(ev('SCHEMA.pp.PRICES'))[0], 'fy');
  assert.deepEqual(Object.keys(plain(ev('PP_RESULT_COLUMNS'))), ['SVC', 'STM', 'EXC', 'AGG']);
  const c = plain(ev('CONFIG'));
  assert.deepEqual(
    [c.PP_SYNC_LEASE_MS, c.PP_SYNC_BUDGET_MS, c.PP_PAGE_SIZE, c.PP_NOTE_MAX, c.PP_BULK_MAX, c.PP_PATTERN_MIN_CASES, c.PP_PREV_FY_UNTIL_MMDD, c.PP_NIGHTLY_HOURS],
    [480000, 240000, 100, 500, 5000, 3, '03-31', [2, 3]],
  );
});

test('pp store: ppSetSettings_ updates existing keys, appends new ones, inside the lock', () => {
  const f = makeFakeSvc();
  G.ppSetSettings_(f.svc, { a: '1', b: 2 }, 'u1');
  G.ppSetSettings_(f.svc, { a: '9', c: '3' }, 'u2');
  assert.deepEqual(plain(G.ppSettings_(f.svc)), { a: '9', b: '2', c: '3' });
  assert.equal(f.sheets.pp.SETTINGS.length, 3);
  assert.equal(f.sheets.pp.SETTINGS.find((r) => r.key === 'a').updated_by, 'u2');
  assert.ok(f.appendLog.every((l) => l.held));
});

test('pp store: ppPricesOf_ filters by fy and returns rate as number', () => {
  const f = makeFakeSvc();
  f.svc.store('pp').append('PRICES', G.ppSeedPriceRows_(2569));
  f.svc.store('pp').append('PRICES', [{ fy: 2570, code: 'X-1', rate: '12.5' }]);
  const p = plain(G.ppPricesOf_(f.svc, 2569));
  assert.equal(p.length, 30);
  assert.equal(typeof p[0].rate, 'number');
  assert.deepEqual(Object.keys(p[0]), ['code', 'category', 'name', 'rate', 'unit', 'source', 'evidence']);
  assert.deepEqual(plain(G.ppPricesOf_(f.svc, 2570)).map((r) => [r.code, r.rate]), [['X-1', 12.5]]);
  assert.deepEqual(plain(G.ppPricesOf_(f.svc, 2571)), []);
});

test('pp store: ppActiveSlot_ reads the one fy.<fy>.active row; null when unset or unreadable', () => {
  const f = makeFakeSvc();
  assert.equal(G.ppActiveSlot_(f.svc, 2569), null);
  G.ppSetSettings_(f.svc, { 'fy.2569.active': '{bad' }, 'u');
  assert.equal(G.ppActiveSlot_(f.svc, 2569), null);
  G.ppSetSettings_(f.svc, { 'fy.2569.active': JSON.stringify({ slot: 'C', run_id: 'r1', synced_at: 'x' }) }, 'u');
  assert.equal(G.ppActiveSlot_(f.svc, 2569), null);
  G.ppSetSettings_(f.svc, { 'fy.2569.active': JSON.stringify({ slot: 'B', run_id: 'r7', synced_at: '2026-12-15T02:00:00+07:00' }) }, 'u');
  assert.deepEqual(plain(G.ppActiveSlot_(f.svc, 2569)), { slot: 'B', runId: 'r7', syncedAt: '2026-12-15T02:00:00+07:00' });
  assert.equal(G.ppActiveSlot_(f.svc, 2570), null);
});
