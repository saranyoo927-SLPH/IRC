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
  for (const s of ['ผู้ป่วยนายสมชาย', '100 บาทนายสมชาย', 'นายสมชาย ใจดี', 'นาย สมชาย']) {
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

// PR #53 follow-up: an ID cannot start right after "digit." nor end right before ".digit" (two full account codes
// joined by a space or dash), and a dash date (d-m-yyyy, BE 25xx or CE 20xx) is never the start of a phone number,
// so a date followed by a time or a second date passes.
test('two account codes and a dash date with a time or a second date pass', () => {
  for (const s of ['1102050101.103 1102050102.101', '1102050101.103-1102050101.201', 'รหัส 1102050101.103 และ 1102050102.101',
    '01-10-2568 08:30', 'บริการ 01-10-2568 08.30 น. เบิก UCEP ได้ไหม', '01-10-2568 30-09-2569', '01-10-2568-30-09-2569',
    '01-1-2568 08:30', '01-10-2025 08:30', 'วันที่ 05-11-2569 เวลา 08:30']) {
    assert.equal(G.helpbotHasPatientData_(s), false, s);
  }
});
test('IDs and phones next to a date or code are still caught', () => {
  for (const s of ['01-10-2568 0812345678', '01-10-2568 081-234-5678', 'โทร 02-123-4567', 'โทร 043-511-123', 'โทร 081 234 5678',
    'เลข.' + rep('9', 13), 'เลข ' + ID.join('-') + ' วันที่ 01-10-2568', '1102050101.103 ' + ID.join('-')]) {
    assert.equal(G.helpbotHasPatientData_(s), true, s);
  }
});
// Review of the follow-up: an ID right after a list number ("3.") or before ".digit" is still an ID,
// a time followed by a dash date passes, and นายก is allowed only as the title of an office.
test('an ID after a list number or before .digit is still caught', () => {
  for (const s of ['1.' + rep('9', 13), 'ข้อ 3.' + rep('9', 13), '1.' + ID.join('-'), thai('1.' + rep('9', 13)),
    '1.' + rep('9', 13) + ' 2.' + rep('9', 13), rep('9', 13) + '.5', ID.join('-') + '.5', rep('9', 13) + '.' + rep('9', 13)]) {
    assert.equal(G.helpbotHasPatientData_(s), true, s);
  }
});
test('a time followed by a dash date passes', () => {
  for (const s of ['01-10-2568 09:00 03-10-2568 08:00', 'เวลา 10:05 01-10-2568', '09.00 03-10-2568']) {
    assert.equal(G.helpbotHasPatientData_(s), false, s);
  }
});
test('นายก passes only as the title of an office', () => {
  for (const s of ['นายกเทศมนตรี', 'นายกรัฐมนตรีประกาศ', 'นายกสมาคม', 'นายกองค์การบริหารส่วนตำบล', 'นายก อบต. ถามยอด', 'นายกอบจ.', 'นายกฯ', 'ใครเป็นนายก']) {
    assert.equal(G.helpbotHasPatientData_(s), false, s);
  }
  for (const s of ['นายกิตติ ใจดี', 'ผู้ป่วยนายกมล', 'นายกองแก้ว', 'นาย กิตติ']) {
    assert.equal(G.helpbotHasPatientData_(s), true, s);
  }
});
// Re-review: the time exemption needs an hour before the minutes, so "โทร." in front of a phone is no time;
// อบต/อบจ after นายก must end the word; an ID after "digit." in 4-4-5 grouping is caught (pins the dropped lookbehind).
test('a phone after โทร. and a name after นายกอบ are caught; an ID after a list number in any grouping', () => {
  for (const s of ['โทร.08-12-34-2512', 'เบอร์:06-1-23-2012', 'นายกอบจิต', '1.' + [rep('9', 4), rep('9', 4), rep('9', 5)].join(' ')]) {
    assert.equal(G.helpbotHasPatientData_(s), true, s);
  }
  for (const s of ['นายกอบต.', 'นายกอบจ.', 'นายกอบต', 'เวลา 10:05 01-10-2568']) assert.equal(G.helpbotHasPatientData_(s), false, s);
});

// PR #53 deferred items. Over-refusals that are not patient data now pass; the leaks below are caught.
// Kept on purpose (the owner chose refusing over sending): space-separated numbers that add up to 13 digits
// (page lists), and a bare run of 6 or more digits that is not a date.
test('ISO dates and ranges pass; a phone after an ISO date is still caught', () => {
  for (const s of ['2568-10-01-2569-09-30', '2568-01-15-2569-09-30', 'ช่วง 2568-10-01 ถึง 2569-09-30', '2025-10-01', '2568-10-01 08:30']) {
    assert.equal(G.helpbotHasPatientData_(s), false, s);
  }
  for (const s of ['2568-0812345678', '2568-10-0812345678', '2568-10-01 0812345678', '2568-10-01-081-234-5678']) {
    assert.equal(G.helpbotHasPatientData_(s), true, s);
  }
});
test('office and job words after นาย/นาง pass; a name after them is still caught', () => {
  for (const s of ['นายกคนใหม่', 'นายกสภามหาวิทยาลัย', 'นายกเมืองพัทยา', 'ขอนายช่างมาดูเครื่อง', 'นายทหารเบิกได้ไหม', 'นายตำรวจ',
    'นางแบบในโปสเตอร์', 'ใช้คำนำหน้านางสาว', 'นางสาว/นาง', 'นายก.']) {
    assert.equal(G.helpbotHasPatientData_(s), false, s);
  }
  for (const s of ['นางสาว มาลี', 'นางสาวมาลี', 'นายกสิณ ใจดี', 'นายกมล', 'นางงามตา']) assert.equal(G.helpbotHasPatientData_(s), true, s);
});
test('AN or HN with one digit passes; with two or more, even spaced, it is caught', () => {
  for (const s of ['an 3', 'AN 5 ข้อ', 'HN 1']) assert.equal(G.helpbotHasPatientData_(s), false, s);
  for (const s of ['HN 12', 'AN 1 2345', 'hn:99123', 'H.N. 12345']) assert.equal(G.helpbotHasPatientData_(s), true, s);
});
test('a compact date (yyyymmdd) and a pair of years pass; other 8-digit runs are still caught', () => {
  for (const s of ['ข้อมูลวันที่ 25681001', '20251001', 'ปีงบ 25682569', '20252026', 'วันที่ 25681001 ถึง 25681031']) {
    assert.equal(G.helpbotHasPatientData_(s), false, s);
  }
  for (const s of ['25681301', '25681032', '25680001', '19681001', '256810011', 'เลข 12345678', '99' + rep('1', 6)]) {
    assert.equal(G.helpbotHasPatientData_(s), true, s);
  }
});
test('an ID with " - " or double spaces and a +66-less mobile number are caught', () => {
  for (const s of [ID.join(' - '), ID.join('  '), ID.join(' -'), ID.join('- '), '66 81 234 5678', '66812345678', 'โทร 66-81-234-5678']) {
    assert.equal(G.helpbotHasPatientData_(s), true, s);
  }
  for (const s of ['ปี 2566 812', '01-10-2568 - 30-09-2569', '1102050101.103 - 1102050102.101', '2568 - 2569']) {
    assert.equal(G.helpbotHasPatientData_(s), false, s);
  }
});
test('the guard takes null and Thai-digit money; the scrub is idempotent and per rule', () => {
  assert.equal(G.helpbotHasPatientData_(null), false);
  assert.equal(G.helpbotHasPatientData_(undefined), false);
  assert.equal(G.helpbotScrubBotText_(null), '');
  assert.equal(G.helpbotHasPatientData_('อัตรา ๑,๖๐๐ บาท'), false);
  assert.equal(G.helpbotScrubBotText_('นายสมชาย ใจดี'), '[ชื่อ] ใจดี');
  assert.equal(G.helpbotScrubBotText_('บัตร ' + ID.join('-')), 'บัตร [ตัวเลข]');
  assert.equal(G.helpbotScrubBotText_('โทร 081-234-5678'), 'โทร [ตัวเลข]');
  assert.equal(G.helpbotScrubBotText_('โทร +66 81 234 5678'), 'โทร [ตัวเลข]');
  assert.equal(G.helpbotScrubBotText_('HN 12345'), '[ตัวเลข]');
  for (const s of ['นายสมชาย ใจดี โทร 081-234-5678', 'บัตร ' + ID.join(' - '), 'HN 991234 และ ' + thai(rep('9', 13))]) {
    const once = G.helpbotScrubBotText_(s);
    assert.equal(G.helpbotScrubBotText_(once), once, s);
    assert.equal(G.helpbotHasPatientData_(once), false, s);
  }
});
