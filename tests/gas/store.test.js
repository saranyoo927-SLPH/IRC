import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
const { ctx: G } = loadGas();

test('sheetCell_ guards formula injection and stringifies', () => {
  assert.equal(G.sheetCell_('=cmd()'), "'=cmd()");
  assert.equal(G.sheetCell_('+1'), "'+1");
  assert.equal(G.sheetCell_('@x'), "'@x");
  assert.equal(G.sheetCell_('-'), "'-");
  assert.equal(G.sheetCell_('abc'), 'abc');
  assert.equal(G.sheetCell_(5), '5');
  assert.equal(G.sheetCell_(null), '');
  assert.equal(G.sheetCell_(undefined), '');
});
