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

test('sheetValue_ strips the escape apostrophe only before = + - @', () => {
  assert.equal(G.sheetValue_("'=cmd()"), '=cmd()');
  assert.equal(G.sheetValue_("'-"), '-');
  assert.equal(G.sheetValue_("'-5"), '-5');
  assert.equal(G.sheetValue_("'abc"), "'abc");
  assert.equal(G.sheetValue_('abc'), 'abc');
});
test('sheetValue_(sheetCell_(v)) round-trips', () => {
  ['=x', '+1', '-', '-5', '@a', 'abc', ''].forEach((v) => assert.equal(G.sheetValue_(G.sheetCell_(v)), v));
});

test('I3 findRowIndex_ applies sheetValue_ to the key cell', () => {
  const keys = [['admin1'], ["'-xy"], ["'=a"], ['b']];
  assert.equal(G.findRowIndex_(keys, 0, '-xy'), 1);
  assert.equal(G.findRowIndex_(keys, 0, '=a'), 2);
  assert.equal(G.findRowIndex_(keys, 0, 'b'), 3);
  assert.equal(G.findRowIndex_(keys, 0, "'-xy"), -1);
  assert.equal(G.findRowIndex_(keys, 0, 'nope'), -1);
  assert.equal(G.findRowIndex_([['x', 'k1'], ['y', 'k2']], 1, 'k2'), 1);
  assert.equal(G.findRowIndex_([], 0, 'a'), -1);
});

test('rowsToValues_ keeps text in header order', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(G.rowsToValues_(['a', 'b', 'c'], [{ b: '=1+1', a: 0 }, { c: 'x' }]))), [['0', "'=1+1", ''], ['', '', 'x']]);
});
