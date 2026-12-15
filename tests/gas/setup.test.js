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

test('dmisSeedRows_', () => {
  const { ev } = loadGas();
  const s = JSON.parse(JSON.stringify(G.dmisSeedRows_()));
  assert.deepEqual(s.FUNDS.map(f => f.code), ['DCKD', 'DDSA', 'DTTM', 'DMOR', 'DMTB', 'DTDT', 'DKTP', 'DNAP']);
  assert.equal(s.FUNDS.find(f => f.code === 'DMTB').deadline_days, '360');
  assert.equal(s.FUNDS.find(f => f.code === 'DKTP').deadline_days, '');
  assert.deepEqual(s.FUNDS[0], { code: 'DCKD', name_th: 'ไตวายเรื้อรัง', description: 'บริการผู้ป่วยไตวายเรื้อรัง', icon: 'droplet', deadline_days: '', assignee: '', sort: '10', active: 'Y' });
  const unfix = JSON.parse(JSON.stringify(ev('DMIS_UNFIXABLE_DEFAULT')));
  assert.deepEqual(s.DENY_CODES.map(c => [c.code, c.fixable]), unfix.map(c => [c, 'N']));
  const schema = JSON.parse(JSON.stringify(ev('SCHEMA.dmis')));
  assert.deepEqual(Object.keys(schema), ['REPS', 'CASES', 'CASE_LOG', 'DENY_CODES', 'FUNDS', 'AGG', 'IMPORTS']);
  s.FUNDS.forEach(f => assert.deepEqual(Object.keys(f), schema.FUNDS));
  s.DENY_CODES.forEach(c => assert.deepEqual(Object.keys(c), schema.DENY_CODES));
});
