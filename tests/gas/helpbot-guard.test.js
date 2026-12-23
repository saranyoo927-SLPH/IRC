import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
const { ctx: G } = loadGas();

const BLOCK = ['HN 991234', 'hn:99123', 'AN99001', 'เคส 9912345 ทำไง', 'บัตร 1-2345-67890-12-3',
  'โทร 081-234-5678', 'โทร 0812345678', 'เบอร์ 0-2345-6789', 'นายสมชาย ใจดี', 'น.ส.สมหญิง', 'ด.ช. ทดสอบ', 'นางสาวมาลี', '๙๙๑๒๓๔๕'];
const PASS = ['นายจ้างต้องส่งเงินสมทบไหม', 'นายทะเบียนอนุมัติ', 'นายแพทย์ตรวจ', 'นายกเทศมนตรี', 'นางพยาบาลบันทึก',
  'บริการวันที่ 1/10/2568', 'ปี 2568-2569', 'อัตรา 1,600 บาท', 'ยอด 100000.00 บาท', '1,250,000 บาท', 'REP OPD นำเข้ายังไง', 'ตรวจ FPG ปีละกี่ครั้ง'];
test('patient data is caught', () => { for (const s of BLOCK) assert.equal(G.helpbotHasPatientData_(s), true, s); });
test('ordinary questions pass', () => { for (const s of PASS) assert.equal(G.helpbotHasPatientData_(s), false, s); });
test('bot text is scrubbed, not refused', () => {
  assert.equal(G.helpbotScrubBotText_('รหัส 1234567 และ 1,600 บาท'), 'รหัส [ตัวเลข] และ 1,600 บาท');
  assert.equal(G.helpbotScrubBotText_('นายทะเบียนอนุมัติ'), 'นายทะเบียนอนุมัติ');
  assert.equal(G.helpbotHasPatientData_(G.helpbotScrubBotText_('โทร 081-234-5678 นายสมชาย')), false);
});

// Ruling 17: นาย inside an ordinary word is not a title. Long digit vectors are built at runtime (repo-hygiene).
const rep = (c, n) => c.repeat(n);
const thai = (s) => s.replace(/\d/g, (d) => String.fromCharCode(0x0E50 + Number(d)));
const ID = [rep('9', 1), rep('9', 4), rep('9', 5), rep('9', 2), rep('9', 1)];
test('นาย inside ordinary words passes, real titles still block', () => {
  for (const s of ['บริการเดือนมิถุนายน 2569', 'มิถุนายน', 'ค่าทนายความเบิกได้ไหม', 'ทำนายยอดเบิกปีหน้า', 'เจ้านายถามยอดลูกหนี้']) {
    assert.equal(G.helpbotHasPatientData_(s), false, s);
  }
  for (const s of ['ผู้ป่วยนายสมชาย', '100 บาทนายสมชาย', 'นายสมชาย ใจดี', 'นาย สมชาย', 'นายช่าง', 'นางแบบ']) {
    assert.equal(G.helpbotHasPatientData_(s), true, s);
  }
});
test('the scrub leaves มิถุนายน alone', () => {
  assert.equal(G.helpbotScrubBotText_('มิถุนายน'), 'มิถุนายน');
});
test('13-digit ID and phone numbers in any grouping are caught', () => {
  const BLOCK2 = [
    ID.join('-'), ID.join('.'), [rep('9', 4), rep('9', 4), rep('9', 5)].join(' '),
    [rep('9', 3), rep('9', 3), rep('9', 3), rep('9', 4)].join('-'), rep('9', 13).split('').join(' '),
    thai(rep('9', 13)), thai(ID.join('-')), thai(rep('9', 13).split('').join(' ')),
    '08-1234-5678', '+66 81 234 5678', '+66-81-234-5678', '+6681 234 5678', 'H.N. 12345', 'H.N.12345',
  ];
  for (const s of BLOCK2) assert.equal(G.helpbotHasPatientData_(s), true, s);
});
test('years, dates, amounts and codes still pass', () => {
  for (const s of ['2566 2567 2568 2569', '2568-2569', '2568-2569-2570', '1/10/2568', '01-10-2568', '1,250,000', '100000.00',
    'ICD-10 E11.9', '1102050101.103', 'งวด 01 2569']) {
    assert.equal(G.helpbotHasPatientData_(s), false, s);
  }
});
