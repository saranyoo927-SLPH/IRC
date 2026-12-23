import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
globalThis.location = { hash: '#/inst/sync', hostname: 'example.org' };

const { instPdfPrices, instSheetPrices, instSyncDiff, INST_SYNC_GROUPS } = await import('../../web/js/inst/sync.js');
const { instSyncTableHtml } = await import('../../web/js/views/inst-sync.js');

const CODES = ['ofc', 'ucs', 'lgo', 'bkk', 'bmt', 'nhs', 'sss'];

test('instPdfPrices reads comma prices and unit-per prices, skips years and repeats', () => {
  const text = 'ประกาศ ปี 2568 ลำดับ 1 รหัส 3001 สายสวน ราคา 1,250.00 บาท 3002A ลูกโป่ง ชิ้นละ 85 4001 ชุดผ่าตัด 12,000 3001 ซ้ำ 9,999';
  const out = instPdfPrices(text);
  assert.deepEqual(out, [
    { code: '3001', price: 1250 },
    { code: '3002A', price: 85 },
    { code: '4001', price: 12000 },
  ]);
  assert.ok(!out.some((x) => x.code === '2568'));
});

test('instPdfPrices ignores thousand-round codes and zero prices', () => {
  assert.deepEqual(instPdfPrices('1000 ราคา 5,000 3003 ชิ้นละ 0'), []);
  assert.deepEqual(instPdfPrices(''), []);
});

test('instSheetPrices finds header within first 10 rows (row 3)', () => {
  const rows = [['ประกาศ'], [], ['ลำดับ', 'รหัส ADP', 'อัตราจ่าย'], [1, 'a100', '1,500'], [2, 'B200', 20], [3, '', 5], [4, 'C300', ''], [5, 'D400', 'x']];
  assert.deepEqual(instSheetPrices(rows), [
    { code: 'a100', price: 1500 },
    { code: 'B200', price: 20 },
    { code: 'D400', price: 0 },
  ]);
  assert.deepEqual(instSheetPrices([['a', 'b'], [1, 2]]), []);
});

test('instSyncDiff compares to first right, case-insensitive, only differing, no duplicates', () => {
  const table = [
    { code: 'A100', name: 'อุปกรณ์หนึ่ง', ofc: 100, lgo: 999 },
    { code: 'B200', name: 'อุปกรณ์สอง', ofc: 50, lgo: 1 },
    { code: 'C300', name: 'สาม', ofc: 70, lgo: 70 },
  ];
  const prices = [{ code: 'a100', price: 120 }, { code: 'A100', price: 130 }, { code: 'b200', price: 50 }, { code: 'ZZZ9', price: 5 }, { code: 'C300', price: 70 }];
  assert.deepEqual(instSyncDiff(prices, table, ['ofc', 'lgo']), [{ code: 'A100', name: 'อุปกรณ์หนึ่ง', oldPrice: 100, newPrice: 120 }]);
  assert.deepEqual(instSyncDiff(prices, table, ['lgo']).map((d) => d.code), ['A100', 'B200']);
});

test('instSyncDiff emits only hub-acceptable codes and prices', () => {
  const table = [{ code: 'A1', name: 'n', ofc: 1 }, { code: 'bad code!', name: 'n', ofc: 1 }, { code: 'X'.repeat(21), name: 'n', ofc: 1 }, { code: 'A2', name: 'n', ofc: 1 }, { code: 'A3', name: 'n', ofc: 1 }, { code: 'A4', name: 'n', ofc: 1 }, { code: 'A5', name: 'n', ofc: 1 }];
  const prices = [
    { code: 'A1', price: 2 }, { code: 'bad code!', price: 2 }, { code: 'X'.repeat(21), price: 2 },
    { code: 'A2', price: 0 }, { code: 'A3', price: -5 }, { code: 'A4', price: Infinity }, { code: 'A5', price: 10000001 },
  ];
  assert.deepEqual(instSyncDiff(prices, table, ['ofc']).map((d) => d.code), ['A1']);
  assert.deepEqual(instSyncDiff([{ code: 'A1', price: 10000000 }, { code: 'A2', price: NaN }], table, ['ofc']).map((d) => d.code), ['A1']);
});

test('INST_SYNC_GROUPS: each group is a non-empty duplicate-free subset of the 7 codes', () => {
  assert.equal(INST_SYNC_GROUPS.length, 4);
  for (const g of INST_SYNC_GROUPS) {
    assert.ok(Array.isArray(g.rights) && g.rights.length > 0);
    assert.equal(new Set(g.rights).size, g.rights.length);
    assert.ok(g.rights.every((r) => CODES.includes(r)));
    assert.equal(g.rights.join(','), g.value);
  }
  assert.equal(INST_SYNC_GROUPS[1].value, 'ofc,lgo,bkk,bmt');
});

test('instSyncTableHtml escapes names and states and never renders bare empties', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const out = instSyncTableHtml([{ code: 'A1', name: evil, oldPrice: 1, newPrice: 2 }], new Set(['A1'])).toString();
  assert.ok(!out.includes('<img'));
  assert.ok(out.includes('&lt;img'));
  assert.ok(out.includes('สำเร็จ'));
  assert.ok(instSyncTableHtml([], new Set()).toString().includes('ราคาในตารางตรงกับประกาศแล้ว'));
});

test('inst-sync.js pins pdf.js 4.10.38 and disables eval', () => {
  const src = readFileSync(new URL('../../web/js/views/inst-sync.js', import.meta.url), 'utf8');
  assert.ok(src.includes('pdfjs-dist@4.10.38/build/pdf.min.mjs'));
  assert.ok(src.includes('pdfjs-dist@4.10.38/build/pdf.worker.min.mjs'));
  assert.ok(src.includes('isEvalSupported: false'));
  assert.ok(!/^import .*pdf/m.test(src));
  assert.ok(src.includes('ไม่พบราคาในไฟล์'));
});

test('instSyncSkipped counts differing prices whose table code fails the code format; instSyncTableHtml says so', async () => {
  const { instSyncSkipped } = await import('../../web/js/inst/sync.js');
  const table = [{ code: 'A1', name: 'n', ofc: 1 }, { code: 'bad code!', name: 'n', ofc: 1 }, { code: 'same', name: 'n', ofc: 5 }];
  const prices = [{ code: 'A1', price: 2 }, { code: 'bad code!', price: 2 }, { code: 'same', price: 5 }];
  assert.equal(instSyncSkipped(prices, table, ['ofc']), 1);
  assert.deepEqual(instSyncDiff(prices, table, ['ofc']).map((d) => d.code), ['A1']);
  const onlyBad = instSyncTableHtml([], new Set(), 2).toString();
  assert.ok(onlyBad.includes('ข้าม 2 รายการที่รหัสไม่ตรงรูปแบบ'));
  assert.ok(!onlyBad.includes('ตรงกับประกาศแล้ว'));
  assert.ok(instSyncTableHtml([], new Set(), 0).toString().includes('ตรงกับประกาศแล้ว'));
});

test('the sync page title is the menu label "ซิงก์ราคาตามประกาศ"', async () => {
  const { MODULES } = await import('../../web/js/nav.js');
  const { mount } = await import('../../web/js/views/inst-sync.js');
  const label = MODULES.find((m) => m.code === 'INST').extra.find((x) => x.href === '#/inst/sync').label;
  store.set('irc.session', JSON.stringify({ token: 't', caps: ['inst.price.edit'] }));
  const root = { innerHTML: '', querySelector: () => ({ addEventListener() {} }) };
  try { await mount(root); } catch { /* only the first paint matters here */ } finally { store.delete('irc.session'); }
  assert.match(root.innerHTML, new RegExp('<h1>' + label + '</h1>'));
});
