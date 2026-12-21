import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeArIpdDev, arIpdDevModel } from '../../scripts/dev-data.mjs';
import { parseMapping, parseRegister } from '../../web/js/ar/migrate-parse.js';
import { parseSetupFile } from '../../web/js/ar/setup-parse.js';
import { verifyRegister, verifySetup } from '../../scripts/ar-verify-core.mjs';

const { ev } = loadGas();
const DEF = JSON.parse(JSON.stringify(ev('AR_SETTING_DEFAULTS')));
const model = arIpdDevModel(makeArIpdDev({ today: '2026-12-15' }));
const mapping = parseMapping(model);
const parsed = parseRegister(model, { crRight: DEF.cr_right, prbRight: DEF.prb_right });
const groupLines = (lines) => lines.filter((l) => l.startsWith('กลุ่ม '));

test('verifyRegister on dev data: every group differs by 0.00 and the 6 groups all appear', () => {
  const lines = verifyRegister({ mapping, parsed });
  const gl = groupLines(lines);
  assert.equal(gl.length, 6);
  gl.forEach((l) => assert.match(l, /ส่วนต่าง 0\.00$/, l));
  assert.ok(lines.some((l) => /ส่วนต่างรวม 0\.00/.test(l)));
  assert.ok(!lines.some((l) => /ผิดพลาด/.test(l)));
});

test('verifyRegister labels the measures with the spec 6.8.2 names (I3)', () => {
  const gl = groupLines(verifyRegister({ mapping, parsed }));
  for (const l of ['ภาระหนี้ ชีต', 'ประมาณการชดเชย ชีต', 'ลูกหนี้รอชำระ ชีต', 'รับชำระลูกหนี้ ชีต', 'ลูกหนี้คงเหลือ ชีต']) assert.ok(gl[0].includes(l), l);
  assert.ok(!/ชดเชยสุทธิ|รับแล้ว/.test(gl.join('\n')));
});

test('verifyRegister shows a difference when the sheet totals are off', () => {
  const bad = JSON.parse(JSON.stringify(parsed));
  const g = Object.keys(bad.sheetTotals)[0];
  bad.sheetTotals[g].outstanding += 12.5;
  const gl = groupLines(verifyRegister({ mapping, parsed: bad }));
  assert.equal(gl.filter((l) => /ส่วนต่าง 12\.50$/.test(l)).length, 1);
});

test('verifyRegister output never carries an AN, HN or name', () => {
  const out = verifyRegister({ mapping, parsed }).join('\n');
  const secrets = new Set();
  parsed.rows.forEach((r) => { [r.an, r.hn, r.name].forEach((v) => { if (v) secrets.add(v); }); });
  assert.ok(secrets.size > 300);
  secrets.forEach((s) => assert.ok(!out.includes(s), 'leaked an identifier'));
});

test('verifyRegister reports a backend refusal as a line with the error code and message', () => {
  const lines = verifyRegister({ mapping: { rows: [] }, parsed });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^ผิดพลาด INVALID_INPUT: .+ ที่ขั้นนำเข้าจำลอง$/);
});

const MAIN = (rows) => ({ kind: 'MAIN', rows, skipped: 0 });
const M = { rows: [
  { right_name: 'สิทธิ ก', group: 'ก', ar_account: '1101', rev_account: '4101' },
  { right_name: 'สิทธิ ข', group: 'ข', ar_account: '1102', rev_account: '4102' },
] };
const row = (an, right, gross, disch) => ({ an, hn: '990001', name: 'ผู้ป่วย ทดสอบ', admit_date: disch, disch_date: disch, right_name: right, gross });

test('verifySetup: per-account gross / main / cr in the discharge window, counts by kind, errors skipped', () => {
  const files = [
    MAIN([row('9900001', 'สิทธิ ก', 1000, '2026-11-02'), row('9900002', 'สิทธิ ข', 500, '2026-11-20'), row('9900003', 'สิทธิ ก', 700, '2026-10-02'), row('9900004', 'สิทธิ  ลึกลับ', 300, '2026-11-05')]),
    { kind: 'INST', rows: [{ an: '9900001', amount: 200 }], skipped: 0 },
    { kind: 'REFER', rows: [{ an: '9900002', amount: 100 }], skipped: 0 },
    { error: 'ไม่ใช่ไฟล์ตั้งหนี้ที่รู้จัก' },
  ];
  const lines = verifySetup({ mapping: M, files, from: '2026-11-01', to: '2026-11-30' });
  const text = lines.join('\n');
  assert.match(text, /MAIN 1/);
  assert.match(text, /INST 1/);
  assert.match(text, /REFER 1/);
  assert.match(text, /ข้าม 1/);
  const acc = (a) => lines.find((l) => l.startsWith(`บัญชี ${a} `));
  assert.match(acc('1101'), /ราย 1 \| gross 1000\.00 \| main 800\.00 \| cr 200\.00/);
  assert.match(acc('1102'), /ราย 1 \| gross 500\.00 \| main 400\.00 \| cr 100\.00/);
  assert.match(text, /ยังไม่จับคู่สิทธิ \| ราย 1 \| gross 300\.00/);
  assert.match(lines.find((l) => l.startsWith('รวม ')), /ราย 3 \| gross 1800\.00 \| main 1500\.00 \| cr 300\.00/);
  ['9900001', '990001', 'ผู้ป่วย'].forEach((s) => assert.ok(!text.includes(s)));
});

test('verifySetup accepts real parseSetupFile results', () => {
  const sheet = (rows) => ({ sheetNames: ['S'], sheets: { S: { rows, merges: [] } } });
  const f = parseSetupFile(sheet([['ที่', 'AN', 'HN', 'ชื่อผู้ป่วย', 'วันรับรักษา', 'วันจำหน่าย', 'ชื่อสิทธิ', 'ภาระหนี้'],
    [1, '9900001', '990001', 'ผู้ป่วย ทดสอบ', '01/11/2569', '05/11/2569', 'สิทธิ ก', '1,000.00']]));
  const lines = verifySetup({ mapping: M, files: [f], from: '2026-11-01', to: '2026-11-30' });
  assert.match(lines.join('\n'), /บัญชี 1101 \| ราย 1 \| gross 1000\.00 \| main 1000\.00 \| cr 0\.00/);
});

test('verifySetup: INST / REFER totals in range (skipping identical copies) and dupFiles on the notes line', () => {
  const inst = { kind: 'INST', rows: [{ an: '9900001', amount: 200 }, { an: '9900003', amount: 50 }], skipped: 0 };
  const files = [
    MAIN([row('9900001', 'สิทธิ ก', 1000, '2026-11-02'), row('9900003', 'สิทธิ ก', 700, '2026-10-02')]),
    inst, { ...inst },
    { kind: 'REFER', rows: [{ an: '9900001', amount: 30 }], skipped: 0 },
  ];
  const lines = verifySetup({ mapping: M, files, from: '2026-11-01', to: '2026-11-30' });
  assert.ok(lines.some((l) => /INSTRUMENT 200\.00 \| REFER 30\.00/.test(l)), lines.join('\n'));
  assert.match(lines.find((l) => l.startsWith('ข้อสังเกต')), /ไฟล์ซ้ำ 1/);
});

test('verifySetup R16: a re-exported INST file replaces the earlier one in totals and notes', () => {
  const files = [
    MAIN([row('9900001', 'สิทธิ ก', 5000, '2026-11-02')]),
    { kind: 'INST', rows: [{ an: '9900001', amount: 300 }], skipped: 0 },
    { kind: 'INST', rows: [{ an: '9900001', amount: 250 }], skipped: 0 },
  ];
  const lines = verifySetup({ mapping: M, files, from: '2026-11-01', to: '2026-11-30' });
  assert.ok(lines.some((l) => /INSTRUMENT 250\.00/.test(l)));
  assert.match(lines.find((l) => l.startsWith('ข้อสังเกต')), /INSTRUMENT\/REFER 1/);
});

test('verifySetup R19: files apply by lastModified then name and the winner of each kind is printed', () => {
  const files = [
    { name: 'A.xlsx', lastModified: 2000, ...MAIN([row('9900001', 'สิทธิ ก', 500, '2026-11-02')]) },
    { name: 'B.xlsx', lastModified: 1000, ...MAIN([row('9900001', 'สิทธิ ก', 300, '2026-11-02')]) },
    { name: 'i-new.xlsx', lastModified: 30, kind: 'INST', rows: [{ an: '9900001', amount: 40 }], skipped: 0 },
    { name: 'j-old.xlsx', lastModified: 20, kind: 'INST', rows: [{ an: '9900001', amount: 90 }], skipped: 0 },
  ];
  const lines = verifySetup({ mapping: M, files, from: '2026-11-01', to: '2026-11-30' });
  assert.match(lines.find((l) => l.startsWith('บัญชี 1101 ')), /gross 500\.00 \| main 460\.00 \| cr 40\.00/);
  assert.ok(lines.some((l) => /INSTRUMENT 40\.00/.test(l)), lines.join('\n'));
  assert.equal(lines.find((l) => l.startsWith('ไฟล์ที่ใช้เมื่อ AN ซ้ำ')), 'ไฟล์ที่ใช้เมื่อ AN ซ้ำ (ใหม่สุด) | MAIN A.xlsx | INST i-new.xlsx | REFER -');
});

test('verifySetup counts rows whose amount could not be read (R20)', () => {
  const files = [{ ...MAIN([row('9900001', 'สิทธิ ก', 500, '2026-11-02')]), errors: ['ยอดในคอลัมน์ "ภาระหนี้" อ่านไม่ได้ แถวที่ 3', 'ยอดในคอลัมน์ "ภาระหนี้" อ่านไม่ได้ แถวที่ 4'] }];
  const lines = verifySetup({ mapping: M, files, from: '2026-11-01', to: '2026-11-30' });
  assert.match(lines[0], /\| แถวที่อ่านยอดไม่ได้ 2$/);
});
