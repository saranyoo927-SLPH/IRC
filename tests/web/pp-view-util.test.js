import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { hash: '#/', hostname: 'example.org' };
const { dash, monthName, setFacet } = await import('../../web/js/pp/view-util.js');

test('pp view-util: dash and monthName fall back to a dash or the raw key', () => {
  assert.equal(dash(null), '—');
  assert.equal(dash(''), '—');
  assert.equal(dash(0), 0);
  assert.equal(dash('x'), 'x');
  assert.equal(monthName(''), '—');
  assert.equal(monthName('bad'), 'bad');
  assert.notEqual(monthName('2025-11'), '2025-11');
});

test('pp view-util: setFacet keeps the current selection and escapes values', () => {
  const el = { value: 'gone', innerHTML: '' };
  setFacet(el, ['a', '<b>'], (v) => v);
  assert.ok(el.innerHTML.includes('value="gone"'));
  assert.ok(el.innerHTML.includes('&lt;b&gt;') && !el.innerHTML.includes('<b>'));
  assert.equal(el.value, 'gone');
});
