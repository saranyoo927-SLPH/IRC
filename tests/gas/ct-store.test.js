import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { ctFake, seedCt, ctOrder } from '../helpers/ct.js';
const { ctx: G, ev } = loadGas();

test('ctStore_ without CT_SPREADSHEET_ID throws the setup message', () => {
  const { svc } = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  assert.throws(() => G.ctStore_(svc), (e) => e.apiCode === 'INTERNAL' && /รัน setup อีกครั้ง/.test(e.apiMessage));
  assert.equal(G.ctInstalled_(svc), false);
});
test('ctStore_ with the property returns the ct store; version bumps', () => {
  const f = ctFake();
  assert.deepEqual(G.ctStore_(f.svc).read('ORDERS'), []);
  assert.equal(G.ctInstalled_(f.svc), true);
  assert.equal(G.ctVersion_(f.svc), '0');
  assert.equal(G.ctBumpVersion_(f.svc), '1');
  assert.equal(G.ctVersion_(f.svc), '1');
});
test('ctNorm_ / ctNormHn_', () => {
  assert.equal(G.ctNorm_('  UC   ในCUP '), 'UC ในCUP');
  assert.equal(G.ctNorm_(null), '');
  assert.equal(G.ctNorm_(undefined), '');
  assert.equal(G.ctNormHn_(' 000991 '), '991');
  assert.equal(G.ctNormHn_('0'), '0');
  assert.equal(G.ctNormHn_('000'), '0');
});
test('ctReadAll_ reads every data sheet once', () => {
  const f = ctFake();
  seedCt(f, { orders: [ctOrder({})], legacy: [{ ep_key: '990000002', comp: '10', total: '20' }], sync: [{ key: 'k', value: 'v' }] });
  const all = plain(G.ctReadAll_(f.svc));
  assert.deepEqual(Object.keys(all).sort(), ['costs', 'episodes', 'legacy', 'orders', 'rights', 'sync']);
  assert.equal(all.orders.length, 1);
  assert.equal(all.orders[0].ct_order, 'CT Brain');
  assert.equal(all.legacy[0].total, '20');
  assert.equal(all.sync[0].value, 'v');
  assert.deepEqual(all.rights, []);
});
test('CT constants', () => {
  assert.deepEqual(plain(ev('CT_STATUSES')), ['AR_PAID', 'LEGACY', 'CAPITATION', 'SELF_PAY', 'WAIT_REP', 'AMBIGUOUS', 'NOT_FOUND']);
  assert.deepEqual(plain(ev('CT_WAITING')), ['WAIT_REP', 'AMBIGUOUS', 'NOT_FOUND']);
  assert.equal(ev('CT_MAIN_RIGHTS').length, 6);
  assert.equal(ev('CT_BILLINGS').length, 3);
});
