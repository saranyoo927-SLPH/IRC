import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, flush, fire } from '../helpers/fake-dom.js';
import { arDashRow as rw } from '../helpers/ar.js';

const { mount, loadOpdRows } = await import('../../web/js/views/ar-opd-dashboard.js');
const { arIrisReport } = await import('../../web/js/iris/pages/ar-ipd.js');

const ROWS = {
  OPD_UC: [rw({ fn: 'CR', n: 1200, ou: 500, md: '4/2569' }), rw({ fn: 'UC-PP', n: 34, ou: 20, md: '5/2569' })],
  OPD_SSS: [rw({ fn: 'SSS', n: 7, ou: 90, md: '10/2569' })],
};
const answer = (fail = []) => async (action, p) => {
  if (action !== 'ar.opd.data') throw new Error('no answer for ' + action);
  if (fail.includes(p.reg)) throw new Error('ล้มเหลว');
  return { installed: true, asOf: '28/12/2026', rows: ROWS[p.reg] || [] };
};
let env;
afterEach(() => { env?.uninstall(); env = null; });
const pick = async (el, v) => { el.value = v; fire(el, 'change'); await flush(); };
const open = async (fail) => { env = installDom({ api: answer(fail) }); await mount(env.root); await flush(); };
const q = (s) => env.root.querySelector(s);

test('five registers in one page: counts are visits, the register filter keeps the menu order', async () => {
  await open();
  assert.deepEqual(env.calls.filter((c) => c[0] === 'ar.opd.data').map((c) => c[1].reg), ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']);
  await pick(q('#a-fy'), '');
  assert.equal(q('#ar-count').textContent, 'แสดง 1,241 จาก 1,241 รายการ');
  assert.ok(q('#ar-body').textContent.includes('ตารางสรุปรายทะเบียน'));
  assert.ok(q('#ar-body').textContent.includes('จำนวนครั้ง'));
  await pick(q('#a-reg'), 'ประกันสังคม');
  assert.equal(q('#ar-count').textContent, 'แสดง 7 จาก 1,241 รายการ');
  const reg = q('#a-reg').innerHTML;
  assert.ok(reg.indexOf('UC') < reg.indexOf('ประกันสังคม'));
  assert.equal(q('#ar-warn').textContent, '');
});

test('a register that fails is named, the rest still show, and IRIS stays off', async () => {
  await open(['OPD_LGO']);
  assert.ok(q('#ar-warn').textContent.includes('OPD อปท.'));
  await pick(q('#a-fy'), '');
  assert.equal(q('#ar-count').textContent, 'แสดง 1,241 จาก 1,241 รายการ');
  assert.ok(q('#iris-go').disabled);
});

test('every register failing is the page error', async () => {
  await assert.rejects(loadOpdRows(async () => { throw new Error('ล้มเหลว'); }), /ล้มเหลว/);
});

test('cachedAt is the oldest build of the registers', async () => {
  const at = { OPD_UC: '2026-12-28T10:05:00Z', OPD_OFC: '2026-12-28T10:01:00Z' };
  const r = await loadOpdRows(async (a, { reg }) => ({ data: { asOf: 'x', rows: [] }, meta: { cachedAt: at[reg] || '2026-12-28T10:09:00Z' } }));
  assert.equal(r.cachedAt, '2026-12-28T10:01:00Z'); assert.equal(r.warning, '');
});

test('the OPD report leads with the register table', () => {
  const R = arIrisReport(ROWS.OPD_UC.map((r) => ({ ...r, reg: 'UC' })), { title: 'T', shortName: 'S', moreHref: '#/ar/OPD', unit: 'จำนวนครั้ง', byReg: true });
  assert.deepEqual(R.tables.map((t) => [t.columns[0], t.columns[1], t.moreHref]), [['ทะเบียน', 'จำนวนครั้ง', '#/ar/OPD'], ['กลุ่มสิทธิการเงิน', 'จำนวนครั้ง', '#/ar/OPD']]);
  assert.equal(R.tables[0].rows[0][1], '1,234');
});
