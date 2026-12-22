import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as R from '../../web/js/ar/registers.js';
import { loadGas, plain } from '../helpers/gas.js';
import { arRegOf as viewArRegOf } from '../../web/js/ar/view-util.js';

const { AR_REGS, OPD_REGS, arRegOf, figureLabels, regTabsHtml, rightOwners } = R;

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

test('OPD_REGS only', () => {
  assert.deepEqual(OPD_REGS, ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']);
  assert.equal(R.OPD_OTHER_REGS, undefined);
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

test('regTabsHtml: five register links on every OPD page, the current one marked', () => {
  const s = String(regTabsHtml('OPD_SSS', 'rep'));
  const at = ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH'].map((r) => s.indexOf(`href="#/ar/${r}/rep"`));
  assert.ok(at.every((n) => n >= 0) && at.every((n, i) => i === 0 || n > at[i - 1]));
  assert.equal(s.split('aria-current="page"').length - 1, 1);
  assert.match(s, /href="#\/ar\/OPD_SSS\/rep" aria-current="page"/);
  assert.ok(!s.includes('#/ar/OPD/setup'));
  assert.match(s, /aria-label="เลือกทะเบียน OPD"/);
  assert.match(String(regTabsHtml('OPD_UC', 'cases')), /href="#\/ar\/OPD_UC\/cases" aria-current="page">UC</);
});

test('regTabsHtml: setup pages lead with the all-registers link', () => {
  const one = String(regTabsHtml('OPD_LGO', 'setup'));
  assert.ok(one.indexOf('href="#/ar/OPD/setup"') < one.indexOf('href="#/ar/OPD_UC/setup"'));
  assert.match(one, /href="#\/ar\/OPD\/setup">ทุกกลุ่ม</);
  assert.match(one, /href="#\/ar\/OPD_LGO\/setup" aria-current="page"/);
  const all = String(regTabsHtml('OPD', 'setup'));
  assert.match(all, /href="#\/ar\/OPD\/setup" aria-current="page">ทุกกลุ่ม</);
  assert.equal(all.split('aria-current="page"').length - 1, 1);
  for (const r of ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']) assert.ok(all.includes(`href="#/ar/${r}/setup"`), r);
});

test('regTabsHtml: the all-groups link is on setup pages only', () => {
  for (const r of OPD_REGS) {
    for (const p of ['cases', 'rep', 'receipts', 'reports', 'settings']) {
      const s = String(regTabsHtml(r, p));
      assert.ok(s.includes(`href="#/ar/${r}/${p}"`), `${r} ${p} has tabs`);
      assert.ok(!s.includes('ทุกกลุ่ม') && !s.includes('#/ar/OPD/setup'), `${r} ${p}`);
    }
  }
});

test('regTabsHtml is empty elsewhere', () => {
  for (const [r, p] of [['IPD', 'cases'], ['OPD', 'cases'], ['OPD_OFC', 'bogus'], [undefined, 'cases'], ['__proto__', 'setup']]) assert.equal(String(regTabsHtml(r, p)), '', `${r} ${p}`);
});

test('every AR page shows the register tabs', () => {
  const pages = { 'ar-cases.js': 'cases', 'ar-opd-setup.js': 'setup', 'ar-opd-rep.js': 'rep', 'ar-receipts.js': 'receipts', 'ar-reports.js': 'reports', 'ar-settings.js': 'settings' };
  for (const [f, p] of Object.entries(pages)) {
    assert.ok(readFileSync(new URL(`../../web/js/views/${f}`, import.meta.url), 'utf8').includes(`regTabsHtml(reg, '${p}')`), f);
  }
});

test('rightOwners maps each right to its register, skipping this one', () => {
  const o = rightOwners({ regs: { OPD_UC: ['ก', 'ข  ค'], OPD_OFC: ['ง'], NOPE: ['จ'] } }, 'OPD_OFC');
  assert.deepEqual([...o], [['ก', 'OPD_UC'], ['ข ค', 'OPD_UC']]);
  assert.equal(rightOwners(null, 'OPD_OFC'), null);
  assert.equal(rightOwners({}, 'OPD_OFC'), null);
});
