import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { parseSheetId, priceRowsValid, syncRowLabel, syncWarnings, syncSkippedTabs, ruleKindLabel } = await import('../../web/js/pp/settings-model.js');
const ID = 'A1b2C3d4E5f6G7h8I9j0K1l2';

test('pp settings model: parseSheetId takes a URL or an id and rejects junk', () => {
  assert.equal(parseSheetId(ID), ID);
  assert.equal(parseSheetId('  ' + ID + ' '), ID);
  assert.equal(parseSheetId('https://docs.google.com/spreadsheets/d/' + ID + '/edit#gid=0'), ID);
  ['', 'short', 'has space in it 1234567890', 'https://example.com/x', null, undefined, 42].forEach((j) => assert.equal(parseSheetId(j), null));
});

test('pp settings model: priceRowsValid flags empty names, negative or non-numeric rates, duplicate codes', () => {
  assert.deepEqual(priceRowsValid([{ code: 'K-1', name: 'ก', rate: 10 }, { name: 'ใหม่', rate: '0' }]), { ok: true, errors: [] });
  const r = priceRowsValid([
    { code: 'K-1', name: ' ', rate: 1 }, { code: 'K-2', name: 'ข', rate: -1 }, { code: 'K-3', name: 'ค', rate: 'abc' },
    { code: 'K-3', name: 'ง', rate: 2 }, { name: 'จ', rate: '' }, { name: 'ฉ', rate: 5 }, { name: 'ฉ', rate: 5 },
  ]);
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors.map((e) => [e.index, e.field]), [[0, 'name'], [1, 'rate'], [2, 'rate'], [3, 'code'], [4, 'rate']]);
  assert.ok(r.errors.every((e) => e.message));
});

test('pp settings model: syncRowLabel for ok, failed, timeout, busy', () => {
  assert.equal(syncRowLabel({ status: 'ok' }), 'สำเร็จ');
  assert.equal(syncRowLabel({ status: 'failed', warnings: JSON.stringify(['ไม่พบแท็บทะเบียน', 'อื่น']) }), 'ล้ม — ไม่พบแท็บทะเบียน');
  assert.equal(syncRowLabel({ status: 'failed', warnings: '[]' }), 'ล้ม');
  assert.equal(syncRowLabel({ status: 'timeout' }), 'เกินเวลา');
  assert.equal(syncRowLabel({ status: 'busy' }), 'ข้าม — มีการซิงก์อื่นทำงานอยู่');
  assert.deepEqual(syncWarnings({ warnings: 'not json' }), ['not json']);
  assert.deepEqual(syncSkippedTabs({ tabs_skipped: '["สรุป"]' }), ['สรุป']);
  assert.equal(ruleKindLabel('basket'), 'ตะกร้า');
});

test('pp settings page: admin gate, privacy and no secrets in the view source', () => {
  const src = readFileSync(new URL('../../web/js/views/pp-settings.js', import.meta.url), 'utf8');
  assert.match(src, /hasCap\('admin'\)/);
  assert.match(src, /บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้/);
  assert.ok(!/stm_key|alloc_json|svc_key|svcKey/.test(src));
  assert.ok(!new RegExp('[0-9]{1' + '3}|AI' + 'za').test(src));
  ['pp.settings.get', 'pp.settings.saveFiles', 'pp.sources.check', 'pp.prices.save', 'pp.prices.copyFrom', 'pp.sync.run', 'pp.patterns.promote', 'pp.patterns.setActive', 'pp.verify.revoke']
    .forEach((a) => assert.ok(src.includes("'" + a + "'"), a));
  assert.match(src, /ซิงก์ตอนนี้/);
  assert.match(src, /เพิ่มให้ปีงบนี้/);
});
