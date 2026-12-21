import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mappingGroups, pickMappingRows, mappingGroupsHtml } from '../../web/js/ar/mapping-groups.js';

// A legacy register's MAPPING sheet holds every right of the hospital; each OPD register keeps only its own groups.
const ROWS = [
  { right_name: 'จ่ายตรง ก', group: 'ข้าราชการ', ar_account: '1', rev_account: '4' },
  { right_name: 'จ่ายตรง ข', group: 'ข้าราชการ', ar_account: '1', rev_account: '4' },
  { right_name: 'อปท. ก', group: 'อปท.', ar_account: '2', rev_account: '5' },
  { right_name: 'UC ก', group: 'UC', ar_account: '3', rev_account: '6' },
  { right_name: 'สิทธิ CR', group: 'UC', ar_account: '3', rev_account: '6' },
  { right_name: 'ไม่มีกลุ่ม', group: '', ar_account: '', rev_account: '' },
];
test('mappingGroups: one entry per group in file order, with counts and rights already in other registers', () => {
  const g = mappingGroups(ROWS, new Map([['UC ก', 'OPD_UC'], ['สิทธิ CR', 'OPD_UC'], ['จ่ายตรง ข', 'OPD_OFC']]), 'สิทธิ CR');
  assert.deepEqual(g, [
    { group: 'ข้าราชการ', count: 2, owned: { OPD_OFC: 1 } },
    { group: 'อปท.', count: 1, owned: {} },
    { group: 'UC', count: 2, owned: { OPD_UC: 1 } }, // the register's own CR right is not counted as taken
    { group: '', count: 1, owned: {} },
  ]);
  assert.deepEqual(mappingGroups(ROWS, null, '').map((x) => x.owned), [{}, {}, {}, {}]);
});

test('pickMappingRows: keeps only the ticked groups and drops rights another OPD register already has', () => {
  const owners = new Map([['UC ก', 'OPD_UC'], ['สิทธิ CR', 'OPD_UC'], ['จ่ายตรง ข', 'OPD_OFC']]);
  const out = pickMappingRows(ROWS, new Set(['UC', 'อปท.']), owners, 'สิทธิ CR');
  assert.deepEqual(out.rows.map((r) => r.right_name), ['อปท. ก', 'สิทธิ CR']);
  assert.deepEqual(out.dropped, [{ right_name: 'UC ก', reg: 'OPD_UC' }]);
  // whitespace differences still match the owner (same rule as the server)
  const ws = pickMappingRows([{ right_name: 'จ่ายตรง  ข', group: 'ข้าราชการ' }], new Set(['ข้าราชการ']), owners, '');
  assert.deepEqual(ws, { rows: [], dropped: [{ right_name: 'จ่ายตรง  ข', reg: 'OPD_OFC' }] });
  // no owner list (ar.mappings failed): nothing is dropped, the server check still applies on save
  assert.equal(pickMappingRows(ROWS, new Set(['UC']), null, '').rows.length, 2);
  assert.deepEqual(pickMappingRows(ROWS, new Set(), owners, '').rows, []);
});

test('mappingGroupsHtml: a checkbox per group, unticked, with counts, owner hints and escaped names', () => {
  const s = String(mappingGroupsHtml([
    { group: 'ข้าราชการ', count: 2, owned: { OPD_OFC: 1 } },
    { group: '<b>x</b>', count: 1, owned: {} },
    { group: '', count: 3, owned: {} },
  ]));
  assert.equal((s.match(/type="checkbox"/g) || []).length, 3);
  assert.doesNotMatch(s, /checked/);
  assert.match(s, /value="ข้าราชการ"/);
  assert.match(s, /\(2 สิทธิ · อยู่ในทะเบียน OPD จ่ายตรง แล้ว 1\)/);
  assert.match(s, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.match(s, /\(ไม่ระบุกลุ่ม\)/);
  assert.match(s, /id="mp-apply"/);
  assert.match(s, /id="mp-gcancel"/);
});

test('settings page: OPD registers pick groups after reading the legacy MAPPING; IPD keeps the whole table', () => {
  const src = readFileSync(new URL('../../web/js/views/ar-settings.js', import.meta.url), 'utf8');
  assert.match(src, /api\('ar\.mappings'\)/);
  assert.match(src, /mappingGroups\(/);
  assert.match(src, /pickMappingRows\(/);
  assert.match(src, /if \(!opd\) \{ showRows\(res\.rows/);
});
