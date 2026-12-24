import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';

const { ctx: G, ev } = loadGas();

// The 81 rows exactly as the old seed wrote them: official table with the old texts restored, in the seed row shape.
function oldRows(fy) {
  const oldText = plain(ev('PP_PPFS_2569_OLD_TEXT_'));
  return plain(ev('PP_PPFS_2569_')).map((r) => ({
    code: r.code, category: r.category, name: r.name, rate: String(r.rate), unit: r.unit, source: r.source, evidence: r.evidence,
    fy, updated_by: 'setup', ...(oldText[r.code] || {}),
  }));
}

test('official table keeps 81 rows with the text fixes', () => {
  const t = plain(ev('PP_PPFS_2569_')), by = Object.fromEntries(t.map((r) => [r.code, r]));
  assert.equal(t.length, 81);
  assert.equal(by['PPFS-027'].unit, 'ไม่เกิน 3 ครั้งต่อการคลอด');
  assert.equal(by['PPFS-028'].unit, 'ไม่เกิน 2 ครั้งต่อการคลอด');
  assert.equal(by['PPFS-034'].unit, 'ต่อครั้ง');
  assert.equal(by['PPFS-062'].unit, 'ต่อครั้ง ปีละ 1 ครั้ง');
  assert.equal(by['PPFS-067'].unit, 'คนละ 1 ครั้ง');
  assert.match(by['PPFS-040'].name, /Lab Lens/); assert.doesNotMatch(by['PPFS-040'].name, /Leกs/);
  assert.equal(by['PPFS-065'].category.includes('BRCA1/BRCA2'), true);
  assert.equal(by['PPFS-066'].category.includes('BRCA1/BRCA2'), true);
  assert.doesNotMatch(by['PPFS-074'].name + by['PPFS-074'].unit, /wรือ/);
});
test('seed has the 30 kept codes only', () => {
  const rows = plain(G.ppSeedPriceRows_(2569)), removed = new Set(plain(ev('PP_PRICE_REMOVED_CODES_')));
  assert.equal(removed.size, 51); assert.equal(rows.length, 30);
  assert.ok(rows.every((r) => !removed.has(r.code)));
});
test('ppOfficialPriceRow_ gives a removed code in the seed row shape, null for unknown', () => {
  const r = plain(G.ppOfficialPriceRow_('PPFS-064', 2570)), seedRow = plain(G.ppSeedPriceRows_(2570))[0];
  assert.deepEqual(Object.keys(r), Object.keys(seedRow));
  assert.equal(r.code, 'PPFS-064'); assert.equal(r.fy, 2570); assert.equal(typeof r.rate, 'string');
  assert.equal(G.ppOfficialPriceRow_('PPFS-999', 2570), null);
});
test('migration deletes removed codes, fixes untouched seed text only, and is idempotent', () => {
  const old = oldRows(2569);
  assert.equal(old.length, 81);
  old.find((r) => r.code === 'PPFS-028').unit = 'แก้โดยผู้ดูแล';
  const a = plain(G.ppMigratePriceRows_(old));
  assert.equal(a.removed, 51);
  assert.equal(a.rows.length, 30);
  assert.equal(a.rows.find((r) => r.code === 'PPFS-028').unit, 'แก้โดยผู้ดูแล');
  assert.equal(a.rows.find((r) => r.code === 'PPFS-027').unit, 'ไม่เกิน 3 ครั้งต่อการคลอด');
  const b = plain(G.ppMigratePriceRows_(a.rows));
  assert.deepEqual([b.removed, b.fixed], [0, 0]); assert.deepEqual(b.rows, a.rows);
  // keepRemoved: the removed codes stay (setup() drops them only once); the text is still fixed.
  const c = plain(G.ppMigratePriceRows_(oldRows(2569), { keepRemoved: true }));
  assert.deepEqual([c.removed, c.rows.length], [0, 81]);
  assert.equal(c.rows.find((r) => r.code === 'PPFS-027').unit, 'ไม่เกิน 3 ครั้งต่อการคลอด');
});
