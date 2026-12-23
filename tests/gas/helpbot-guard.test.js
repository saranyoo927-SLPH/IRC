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
