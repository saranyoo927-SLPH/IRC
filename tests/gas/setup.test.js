import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
const { ctx: G } = loadGas();

test('ensureAdmin_ creates an ADMIN once, then reports exists', () => {
  const { svc } = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  assert.equal(G.ensureAdmin_(svc, 'admin', '123456'), 'created');
  const users = svc.store('core').read('USERS');
  assert.equal(users.length, 1); assert.equal(users[0].role, 'ADMIN');
  assert.equal(G.authLogin_({ username: 'admin', pin: '123456' }, G.publicCtx_(), svc).ok !== false, true);
  assert.equal(G.ensureAdmin_(svc, 'admin2', '654321'), 'exists');
  assert.equal(svc.store('core').read('USERS').length, 1);
});
test('ensureAdmin_ rejects a short PIN', () => {
  const { svc } = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  assert.throws(() => G.ensureAdmin_(svc, 'admin', '12345'), (e) => e.apiCode === 'INVALID_INPUT');
  assert.equal(svc.store('core').read('USERS').length, 0);
});
