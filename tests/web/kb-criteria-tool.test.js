import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanCriteriaText, buildCriteriaDoc, checkCriteriaDoc } from '../../scripts/kb/criteria.mjs';

test('cleanCriteriaText rebuilds sara am split by the PDF font', () => {
  assert.equal(cleanCriteriaText('ประจ าที่'), 'ประจำที่');
  assert.equal(cleanCriteriaText('ส านักงาน บ าบัด'), 'สำนักงาน บำบัด');
  assert.equal(cleanCriteriaText('น้ า'), 'น้ำ');
  assert.equal(cleanCriteriaText('ก ่า'), 'ก่ำ');
  assert.equal(cleanCriteriaText('ค่า ราคา 1,600 บาท'), 'ค่า ราคา 1,600 บาท');
});
test('cleanCriteriaText drops the slide footer, emails and blank lines', () => {
  const raw = 'หัวข้อ\n\nNational Health Security Office – NHSO – www.nhso.go.th\nNationalHealthSecurityOffice–NHSO–www.nhso.go.th\nติดต่อ someone.x@example.go.th\n  อัตราจ่าย   360  บาท  ';
  assert.equal(cleanCriteriaText(raw), 'หัวข้อ\nติดต่อ [อีเมล]\nอัตราจ่าย 360 บาท');
});
test('cleanCriteriaText masks digit runs of 13 or more', () => {
  const digits = (n) => '9'.repeat(n);
  assert.equal(cleanCriteriaText('files/' + digits(18) + '.pdf'), 'files/[ตัวเลขยาว].pdf');
  assert.equal(cleanCriteriaText('เลข ' + digits(13) + ' ท้าย'), 'เลข [ตัวเลขยาว] ท้าย');
  assert.equal(cleanCriteriaText('รหัส ' + digits(12) + ' ราคา 1,600'), 'รหัส ' + digits(12) + ' ราคา 1,600');
});
test('buildCriteriaDoc marks empty pages and checkCriteriaDoc reports problems', () => {
  const meta = { id: 'nhso-t', label: 'ทดสอบ', fy: 2569, source: 'x.pdf', skipped: [2],
    sections: [{ id: 'nhso-t:a', title: 'เรื่อง ก', pages: [1, 1], keywords: ['ก'] }] };
  const doc = buildCriteriaDoc({ meta, rawPages: [{ n: 1, text: 'ข้อความหน้าหนึ่งที่ยาวพอสำหรับการทดสอบ' }, { n: 2, text: ' ' }, { n: 3, text: 'หน้าที่สามยาวพอและไม่อยู่ในเรื่องใดเลยนะ' }] });
  assert.equal(doc.pages[1].note, 'ไม่มีข้อความ (ภาพหรือหน้าคั่น)');
  assert.deepEqual(checkCriteriaDoc(doc).length, 1); // หน้า 3 ไม่อยู่ในเรื่องใดและไม่อยู่ใน skipped
  const bad = { ...doc, sections: [{ id: 'other:a', title: '', pages: [1, 12], keywords: [] }] };
  assert.ok(checkCriteriaDoc(bad).length >= 3);
});
test('checkCriteriaDoc flags duplicate ids, a leftover 13-digit number and a leftover split sara am', () => {
  const sec = (id) => ({ id, title: 't', pages: [1, 1], keywords: ['k'] });
  const doc = { id: 'd', pages: [{ n: 1, text: 'เลข ' + '99' + '12345678901' + ' และ ประจ าที่' }], skipped: [], sections: [sec('d:a'), sec('d:a')] };
  const problems = checkCriteriaDoc(doc);
  assert.ok(problems.some((p) => p.includes('d:a')));
  assert.ok(problems.length >= 3);
});
