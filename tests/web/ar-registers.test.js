import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { AR_REGS, OPD_REGS, OPD_OTHER_REGS, arRegOf, figureLabels } from '../../web/js/ar/registers.js';
import { arRegOf as viewArRegOf } from '../../web/js/ar/view-util.js';

test('AR_REGS lists the six registers with their rule', () => {
  assert.deepEqual(AR_REGS, {
    IPD: { label: 'ผู้ป่วยใน', short: 'IPD', rule: 'IPD' },
    OPD_UC: { label: 'ผู้ป่วยนอก UC', short: 'OPD UC', rule: 'OPD' },
    OPD_OFC: { label: 'ผู้ป่วยนอก จ่ายตรง', short: 'OPD จ่ายตรง', rule: 'OPD' },
    OPD_LGO: { label: 'ผู้ป่วยนอก อปท./กทม./ขสมก.', short: 'OPD อปท.', rule: 'OPD' },
    OPD_SSS: { label: 'ผู้ป่วยนอก ประกันสังคม', short: 'OPD ประกันสังคม', rule: 'OPD' },
    OPD_OTH: { label: 'ผู้ป่วยนอก สิทธิอื่น', short: 'OPD อื่น ๆ', rule: 'OPD' },
  });
});

test('OPD_REGS and OPD_OTHER_REGS', () => {
  assert.deepEqual(OPD_REGS, ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']);
  assert.deepEqual(OPD_OTHER_REGS, ['OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']);
});

test('web AR_REGS and gas AR_REGISTERS have the same keys, labels and rules', () => {
  const g = plain(loadGas().ev('AR_REGISTERS'));
  assert.deepEqual(Object.keys(AR_REGS), Object.keys(g));
  for (const k of Object.keys(g)) {
    assert.equal(AR_REGS[k].label, g[k].label, k);
    assert.equal(AR_REGS[k].rule, g[k].rule, k);
  }
});

test('arRegOf accepts only exact register keys', () => {
  assert.equal(arRegOf({ reg: 'OPD_UC' }), 'OPD_UC');
  assert.equal(arRegOf({ reg: 'IPD' }), 'IPD');
  assert.equal(arRegOf({ reg: 'opd_uc' }), null);
  assert.equal(arRegOf({ reg: 'OPD_SSS' }), 'OPD_SSS');
  assert.equal(arRegOf({ reg: 'opd_sss' }), null);
  assert.equal(arRegOf({ reg: '__proto__' }), null);
  assert.equal(arRegOf({ reg: 'toString' }), null);
  assert.equal(arRegOf({}), null);
  assert.equal(arRegOf(null), null);
  assert.equal(viewArRegOf, arRegOf);
});

test('figureLabels differ by rule; OPD has no accrued columns', () => {
  assert.deepEqual(figureLabels('IPD'), { high: 'ส่วนสูง', low: 'ส่วนต่ำ', accrued: 'รายได้ค้างรับ', accruedReceived: 'รับรายได้ค้างรับ', accruedLeft: 'รายได้ค้างรับคงเหลือ' });
  const o = figureLabels('OPD');
  assert.equal(o.high, 'ปรับปรุงลดลูกหนี้');
  assert.equal(o.low, 'ปรับปรุงเพิ่มรายได้และลูกหนี้');
  assert.equal(o.accrued, null);
  assert.equal(o.accruedReceived, null);
  assert.equal(o.accruedLeft, null);
});
