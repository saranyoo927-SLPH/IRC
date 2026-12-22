import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AR_CHART, accountWarnings, checkMapping, accountCheckHtml } from '../../web/js/ar/account-check.js';

// The MAPPING page warns (never blocks) when an account code is not the MOPH format or not the chart's AR/revenue pair.
const row = (ar_account, rev_account, o = {}) => ({ right_name: 'สิทธิ ก', group: 'กลุ่ม ก', ar_account, rev_account, ...o });

test('AR_CHART: every code is 10 digits dot 3 digits, kinds are OP/IP/*, revenue codes are 43… (no slide copy errors)', () => {
  const fmt = /^\d{10}\.\d{3}$/;
  assert.ok(Object.keys(AR_CHART).length >= 50);
  for (const [ar, ref] of Object.entries(AR_CHART)) {
    assert.match(ar, fmt);
    assert.ok(/^110205010[12]\./.test(ar), ar);
    assert.ok(['OP', 'IP', '*'].includes(ref.kind), ar);
    assert.ok(ref.name && ref.rev.length, ar);
    for (const rev of ref.rev) { assert.match(rev, fmt); assert.ok(rev.startsWith('43'), `${ar} -> ${rev}`); }
  }
  // the revenue codes the slides got wrong follow the 2561 manual
  assert.deepEqual(AR_CHART['1102050101.505'].rev, ['4301020106.509']);
  assert.deepEqual(AR_CHART['1102050101.703'].rev, ['4301020106.703']);
  assert.deepEqual(AR_CHART['1102050101.102'].rev, ['4301020102.103']);
  assert.deepEqual(AR_CHART['1102050101.103'].rev, ['4301020102.104']);
});

test('accountWarnings: chart pairs pass, OP pairs in OPD, IP pairs in IPD, either-kind pairs in both', () => {
  assert.deepEqual(accountWarnings(row('1102050101.201', '4301020105.201'), 'OPD'), []);
  assert.deepEqual(accountWarnings(row('1102050101.202', '4301020105.202'), 'IPD'), []);
  assert.deepEqual(accountWarnings(row('1102050102.602', '4301020104.602'), 'OPD'), []);
  assert.deepEqual(accountWarnings(row('1102050101.307', '4301020106.311'), 'IPD'), []);
  assert.deepEqual(accountWarnings(row('1102050101.307', '4301020106.311'), 'OPD'), []);
  // P&P takes either revenue code
  assert.deepEqual(accountWarnings(row('1102050101.209', '4301020105.223'), 'OPD'), []);
  assert.deepEqual(accountWarnings(row('1102050101.209', '4301020105.241'), 'OPD'), []);
  // spaces around a code are not a problem
  assert.deepEqual(accountWarnings(row(' 1102050101.216 ', '4301020105.244 '), 'OPD'), []);
});

test('accountWarnings: blank codes, with the matching code when the other one is known', () => {
  assert.deepEqual(accountWarnings(row('', ''), 'OPD'), ['ยังไม่ใส่รหัสบัญชีลูกหนี้และรายได้']);
  assert.deepEqual(accountWarnings(row(undefined, null), 'OPD'), ['ยังไม่ใส่รหัสบัญชีลูกหนี้และรายได้']);
  assert.deepEqual(accountWarnings(row('1102050101.216', ''), 'OPD'), ['ยังไม่ใส่รหัสบัญชีรายได้ (ลูกหนี้ 1102050101.216 คู่กับรายได้ 4301020105.244)']);
  assert.deepEqual(accountWarnings(row('', '4301020105.244'), 'OPD'), ['ยังไม่ใส่รหัสบัญชีลูกหนี้ (รายได้ 4301020105.244 คู่กับลูกหนี้ 1102050101.216)']);
  assert.deepEqual(accountWarnings(row('', '4301020199.999'), 'OPD'), ['ยังไม่ใส่รหัสบัญชีลูกหนี้']);
});

test('accountWarnings: a code that is not 10 digits dot 3 digits', () => {
  // a typo that lost the last digit: the revenue code still says which AR code it pairs with
  assert.deepEqual(accountWarnings(row('1102050101.31', '4301020106.314'), 'IPD'),
    ['รหัสบัญชีลูกหนี้ "1102050101.31" ไม่ใช่รูปแบบ 10 หลัก จุด 3 หลัก (รายได้ 4301020106.314 คู่กับลูกหนี้ 1102050101.310)']);
  assert.deepEqual(accountWarnings(row('1102050101.201', '43010201052O1'), 'OPD'),
    ['รหัสบัญชีรายได้ "43010201052O1" ไม่ใช่รูปแบบ 10 หลัก จุด 3 หลัก (ลูกหนี้ 1102050101.201 คู่กับรายได้ 4301020105.201)']);
  assert.deepEqual(accountWarnings(row('ลูกหนี้ UC', 'รายได้ UC'), 'OPD'),
    ['รหัสบัญชีลูกหนี้ "ลูกหนี้ UC" ไม่ใช่รูปแบบ 10 หลัก จุด 3 หลัก', 'รหัสบัญชีรายได้ "รายได้ UC" ไม่ใช่รูปแบบ 10 หลัก จุด 3 หลัก']);
});

test('accountWarnings: AR and revenue that are not a chart pair name whose revenue it is', () => {
  assert.deepEqual(accountWarnings(row('1102050101.304', '4301020106.310'), 'IPD'),
    ['ลูกหนี้ 1102050101.304 (ปกส. IP นอกเครือข่าย สังกัด สป.สธ.) ต้องคู่กับรายได้ 4301020106.308 แต่ใส่ 4301020106.310 ซึ่งเป็นรายได้ของลูกหนี้ 1102050102.302']);
  assert.deepEqual(accountWarnings(row('1102050101.201', '4301020199.999'), 'OPD'),
    ['ลูกหนี้ 1102050101.201 (UC-OP ใน CUP) ต้องคู่กับรายได้ 4301020105.201 แต่ใส่ 4301020199.999']);
  assert.deepEqual(accountWarnings(row('1102050101.209', '4301020105.201'), 'OPD'),
    ['ลูกหนี้ 1102050101.209 (UC P&P) ต้องคู่กับรายได้ 4301020105.223 หรือ 4301020105.241 แต่ใส่ 4301020105.201 ซึ่งเป็นรายได้ของลูกหนี้ 1102050101.201']);
});

test('accountWarnings: an inpatient account in an OPD register and the other way round', () => {
  assert.deepEqual(accountWarnings(row('1102050101.202', '4301020105.202'), 'OPD'),
    ['ทะเบียน OPD แต่ 1102050101.202 (UC-IP) เป็นบัญชีผู้ป่วยใน']);
  assert.deepEqual(accountWarnings(row('1102050101.401', '4301020104.401'), 'IPD'),
    ['ทะเบียน IPD แต่ 1102050101.401 (กรมบัญชีกลาง OP) เป็นบัญชีผู้ป่วยนอก']);
});

test('accountWarnings: an AR code outside the chart the page checks against', () => {
  assert.deepEqual(accountWarnings(row('1102050194.201', '4301020105.201'), 'OPD'),
    ['ไม่พบรหัสบัญชีลูกหนี้ 1102050194.201 ในผังที่ใช้ตรวจ (รายได้ 4301020105.201 คู่กับลูกหนี้ 1102050101.201)']);
  assert.deepEqual(accountWarnings(row('1102050101.999', '4301020199.999'), 'OPD'),
    ['ไม่พบรหัสบัญชีลูกหนี้ 1102050101.999 ในผังที่ใช้ตรวจ']);
});

test('checkMapping: numbers rows as given, skips rows that will not be saved, keeps only rows with warnings', () => {
  const rows = [
    row('1102050101.201', '4301020105.201', { right_name: 'UC ใน CUP' }),
    { right_name: '', group: '', ar_account: '', rev_account: '' }, // a blank row just added: not saved, not warned
    row('', '', { right_name: 'CR' }),
    row('1102050101.31', '4301020106.314', { right_name: '', group: 'ประกันสังคม' }),
  ];
  assert.deepEqual(checkMapping(rows, 'IPD'), [
    { row: 1, right_name: 'UC ใน CUP', warnings: ['ทะเบียน IPD แต่ 1102050101.201 (UC-OP ใน CUP) เป็นบัญชีผู้ป่วยนอก'] },
    { row: 3, right_name: 'CR', warnings: ['ยังไม่ใส่รหัสบัญชีลูกหนี้และรายได้'] },
    { row: 4, right_name: '', warnings: ['รหัสบัญชีลูกหนี้ "1102050101.31" ไม่ใช่รูปแบบ 10 หลัก จุด 3 หลัก (รายได้ 4301020106.314 คู่กับลูกหนี้ 1102050101.310)'] },
  ]);
  assert.deepEqual(checkMapping([], 'OPD'), []);
  assert.deepEqual(checkMapping(null, 'OPD'), []);
});

test('accountCheckHtml: nothing when all rows pass; a capped, escaped list otherwise', () => {
  assert.equal(String(accountCheckHtml([])), '');
  const one = String(accountCheckHtml([{ row: 4, right_name: '<b>x</b>', warnings: ['a', 'b'] }, { row: 7, right_name: '', warnings: ['c'] }]));
  assert.ok(one.includes('2 แถว'));
  assert.ok(one.includes('&lt;b&gt;x&lt;/b&gt;') && !one.includes('<b>x</b>'));
  assert.ok(one.includes('a · b'));
  assert.ok(one.includes('แถวที่ 7'));
  assert.ok(one.includes('บันทึกได้'));
  const many = Array.from({ length: 25 }, (_, i) => ({ row: i + 1, right_name: `สิทธิ ${i + 1}`, warnings: ['w'] }));
  const s = String(accountCheckHtml(many));
  assert.ok(s.includes('25 แถว'));
  assert.ok(s.includes('สิทธิ 20') && !s.includes('สิทธิ 21<'));
  assert.ok(s.includes('และอีก 5 แถว'));
});
