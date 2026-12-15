import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';

const { ev } = loadGas();
const G = Object.fromEntries(['maskName_', 'maskCid_', 'maskHn_', 'maskId_', 'maskIdsInText_', 'maskPerson_'].map((n) => [n, ev(n)]));

test('maskName_', () => {
  assert.equal(G.maskName_('นาย ยอดชาย แสนดี'), 'นาย ยอด*** แสน***');
  assert.equal(G.maskName_('นางสาว สมหญิง ใจดี'), 'นางสาว สมห*** ใจ***');
  assert.equal(G.maskName_('นาย  ยอดชาย   แสนดี'), 'นาย ยอด*** แสน***');
  assert.equal(G.maskName_('นาย ชื่อ ทดสอบ'), 'นาย ชื่*** ทดส***');           // สระ/วรรณยุกต์ติดตัวอักษร
  assert.equal(G.maskName_('นาย ยอด*** แสน***'), 'นาย ยอด*** แสน***');
  assert.equal(G.maskName_('#N/A'), '-'); assert.equal(G.maskName_(''), '-');
});
test('maskCid_/maskHn_/maskId_', () => {
  assert.equal(G.maskCid_('1103700012345'), '110******2345');
  assert.equal(G.maskCid_('1-1037-00012-34-5'), '110******2345');
  assert.equal(G.maskCid_('123'), '***'); assert.equal(G.maskCid_(''), '-');
  assert.equal(G.maskHn_('0012345'), '00***45'); assert.equal(G.maskHn_('1234'), '****');
  assert.equal(G.maskId_('1103700012345'), '110******2345');
});
test('maskPerson_ by role and unmask', () => {
  const rec = { name: 'นาย ยอดชาย แสนดี', cid: '1103700012345', hn: '0012345' };
  const f = { name: 'name', cid: 'cid', hn: 'hn' };
  const ex = G.maskPerson_(rec, f, { role: 'EXECUTIVE', unmasked: false });
  assert.deepEqual(plain(ex), { name: 'นาย ยอด*** แสน***', cid: '110******2345', hn: '00***45' });
  const au = G.maskPerson_(rec, f, { role: 'AUDITOR', unmasked: false });
  assert.equal(au.hn, '0012345'); assert.equal(au.cid, '110******2345');
  assert.deepEqual(plain(G.maskPerson_(rec, f, { role: 'CLAIM_STAFF', unmasked: true })), rec);
  assert.equal(rec.cid, '1103700012345');                                   // ไม่แก้ต้นฉบับ
});
test('no pass-through of raw values with a stray asterisk', () => {
  assert.equal(G.maskHn_('00***45'), '00***45');
  assert.equal(G.maskHn_('0012345*'), '00****5*');
  const mid = G.maskId_('ANTIHIV-11069-5601-2010765');
  assert.ok(!/\d/.test(G.maskId_(mid)));                                    // masking masked output reveals nothing
  assert.ok(!G.maskId_('ANTIHIV-1103700012345*').includes('1103700012345'));
  assert.equal(G.maskCid_('110******2345'), '110******2345');
  assert.equal(G.maskCid_('1103700012345*'), '110******2345');
});
test('maskId_ separators, Thai digits, project ids', () => {
  assert.equal(G.maskId_('1-1037-00012-34-5'), '110******2345');
  assert.equal(G.maskId_('๑๑๐๓๗๐๐๐๑๒๓๔๕'), '110******2345');
  assert.equal(G.maskId_('1103700012345'), '110******2345');
  assert.equal(G.maskId_('ANTIHIV-11069-5601-2010765'), 'ANTIHIV-*****-****-****765');
  assert.equal(G.maskId_('V99-12345'), 'V**-**345');
  assert.equal(G.maskId_('AB-12'), 'AB-**');
  assert.equal(G.maskId_(''), '-');
});
test('maskIdsInText_ catches every separator form', () => {
  for (const s of ['1103700012345', '1 1037 00012 34 5', '1  1037  00012  34  5', '1.1037.00012.34.5',
                   '1–1037–00012–34–5', '๑๑๐๓๗๐๐๐๑๒๓๔๕', '1/1037/00012/34/5']) {
    const out = G.maskIdsInText_('ตรวจ ' + s + ' ด่วน');
    assert.ok(!/1037000?12/.test(out.replace(/\D/g, '')), s);
    assert.ok(out.includes('110******2345'), s);
  }
  assert.equal(G.maskIdsInText_('ขอดูข้อมูลเคส 12'), 'ขอดูข้อมูลเคส 12');
});
