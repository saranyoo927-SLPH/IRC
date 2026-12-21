import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AR_REGS, arRegOf, figureLabels } from '../../web/js/ar/registers.js';
import { arRegOf as viewArRegOf } from '../../web/js/ar/view-util.js';

test('AR_REGS lists IPD and OPD_UC with their rule', () => {
  assert.deepEqual(AR_REGS, {
    IPD: { label: 'ผู้ป่วยใน', short: 'IPD', rule: 'IPD' },
    OPD_UC: { label: 'ผู้ป่วยนอก UC', short: 'OPD UC', rule: 'OPD' },
  });
});

test('arRegOf accepts only exact register keys', () => {
  assert.equal(arRegOf({ reg: 'OPD_UC' }), 'OPD_UC');
  assert.equal(arRegOf({ reg: 'IPD' }), 'IPD');
  assert.equal(arRegOf({ reg: 'opd_uc' }), null);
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
