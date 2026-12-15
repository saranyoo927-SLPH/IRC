import { test } from 'node:test'; import assert from 'node:assert/strict';
import { makeFakeSvc } from '../helpers/fakes.js';

test('fake cache rejects value over 100 KB (UTF-8 bytes)', () => {
  const { svc } = makeFakeSvc();
  svc.cache.put('a', 'x'.repeat(102400), 60);
  assert.throws(() => svc.cache.put('a', 'x'.repeat(102401), 60));
  // 34000 Thai chars = 102000 bytes ok; 35000 = 105000 bytes too big though < 100000 chars
  svc.cache.put('b', 'ก'.repeat(34000), 60);
  assert.throws(() => svc.cache.put('b', 'ก'.repeat(35000), 60));
  assert.throws(() => svc.cache.putAll({ c: 'ก'.repeat(35000) }, 60));
});
test('fake cache rejects key over 250 chars', () => {
  const { svc } = makeFakeSvc();
  svc.cache.put('k'.repeat(250), 'v', 60);
  assert.throws(() => svc.cache.put('k'.repeat(251), 'v', 60));
  assert.throws(() => svc.cache.putAll({ ['k'.repeat(251)]: 'v' }, 60));
});
test('fake cache rejects ttl over 21600 s', () => {
  const { svc } = makeFakeSvc();
  svc.cache.put('a', 'v', 21600);
  assert.throws(() => svc.cache.put('a', 'v', 21601));
  assert.throws(() => svc.cache.putAll({ a: 'v' }, 21601));
});
test('fake cache rejects lone surrogates', () => {
  const { svc } = makeFakeSvc();
  svc.cache.put('a', '😀', 60);
  assert.throws(() => svc.cache.put('a', '😀'.slice(0, 1), 60));
  assert.throws(() => svc.cache.putAll({ a: 'x' + '😀'.slice(1) }, 60));
});
