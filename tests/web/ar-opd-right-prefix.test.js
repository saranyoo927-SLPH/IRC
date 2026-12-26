import test from 'node:test';
import assert from 'node:assert/strict';
import { applySetupTemplate } from '../../web/js/ar/opd-map.js';
import { splitOpdSetup } from '../../web/js/ar/opd-split.js';
import { noOwnerHtml } from '../../web/js/ar/opd-setup-step.js';
import { skippedRightsHtml, typedTemplateFormHtml } from '../../web/js/ar/opd-forms.js';

const HEAD = ['HN', 'วันที่รับบริการ', 'เวลา', 'ปิดสิทธิ', 'สิทธิหลัก', 'สิทธิย่อย', 'รวมค่ารักษา'];
const spec = (right) => ({ type: 'SETUP', key: { hn: 'HN', date: 'วันที่รับบริการ', time: 'เวลา' }, right, amount: { cost: 'รวมค่ารักษา' } });
const file = (...subs) => [HEAD, ...subs.map((s, i) => [`99000${i + 1}`, '25691221', '0830', '', 'UCS', s, '500'])];
const rightsOf = (...subs) => applySetupTemplate(file(...subs), 0, spec('สิทธิย่อย')).rows.map((r) => r.right_name);

test('a HOSxP สิทธิย่อย cell loses its two leading codes', () => {
  assert.deepEqual(rightsOf('AG | 77 | 77 ผู้สูงอายุ', 'UC | 86 | 86 WEL นอกเขตในจังหวัด  ยกเว้น 30 บาท', 'A2 | PV | PV สิทธิครูเอกชน', 'A1 | 08 | ใบรับรองแพทย์(ฟรี)'),
    ['77 ผู้สูงอายุ', '86 WEL นอกเขตในจังหวัด ยกเว้น 30 บาท', 'PV สิทธิครูเอกชน', 'ใบรับรองแพทย์(ฟรี)']);
});

test('a right without both codes is kept as it is', () => {
  const kept = ['77 ผู้สูงอายุ', 'ก | ข | ค', '77 | ผู้สูงอายุ', 'AG | 77 |', ''];
  assert.deepEqual(rightsOf(...kept), kept);
});

test('a coded สิทธิย่อย reaches the register whose MAPPING has the plain name', () => {
  const rows = applySetupTemplate(file('AG | 77 | 77 ผู้สูงอายุ', 'A7 | 56 | 56 ประกันสังคม (ฟอกเลือด)', 'UA | P2 | PP fee schedule'), 0, spec('สิทธิย่อย')).rows;
  const out = splitOpdSetup({ setupFiles: [{ name: 'a.xls', lastModified: 1, rows }] }, { regs: { OPD_UC: ['77 ผู้สูงอายุ'], OPD_SSS: ['56 ประกันสังคม (ฟอกเลือด)'] } });
  assert.equal(out.byReg.OPD_UC.length, 1);
  assert.equal(out.byReg.OPD_SSS.length, 1);
  assert.deepEqual(out.noOwner, [{ right: 'PP fee schedule', n: 1 }]);
});

const FIX = 'บันทึกทับแม่แบบเดิม';
test('main-right codes among the skipped rights: both boxes say to map สิทธิย่อย, not to add them to MAPPING', () => {
  const list = [{ right: 'UCS', n: 43797 }, { right: 'OFC', n: 6081 }];
  for (const out of [noOwnerHtml(list), skippedRightsHtml(list), skippedRightsHtml(list, new Map())]) {
    assert.ok(out.includes('สิทธิย่อย') && out.includes(FIX), out);
    assert.ok(!out.includes('เพิ่มเข้า MAPPING'), out);
    assert.ok(out.includes('UCS'));
  }
});

test('named rights keep the MAPPING advice', () => {
  for (const out of [noOwnerHtml([{ right: 'PP fee schedule', n: 152 }]), skippedRightsHtml([{ right: '99 บุคคล', n: 2 }])]) {
    assert.ok(out.includes('MAPPING') && !out.includes(FIX), out);
  }
});

const picked = (out, id) => /<option value="([^"]+)" selected>/.exec(out.slice(out.indexOf(`<select id="${id}"`)).split('</select>')[0])?.[1];
test('a new setup form guesses the column of right names, not ปิดสิทธิ or สิทธิหลัก', () => {
  assert.equal(picked(String(typedTemplateFormHtml('SETUP', HEAD, null)), 't-right'), 'สิทธิย่อย');
  assert.equal(picked(String(typedTemplateFormHtml('SETUP', ['HN', 'ปิดสิทธิ', 'ชื่อสิทธิ'], null)), 't-right'), 'ชื่อสิทธิ');
  assert.equal(picked(String(typedTemplateFormHtml('SETUP', ['HN', 'สิทธิ'], null)), 't-right'), 'สิทธิ');
});
