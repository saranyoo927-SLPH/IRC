import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const C = await import('../../web/js/strat/csv.js');

const HEAD = 'ลำดับ,โครงการ,ยุทธศาสตร์,ผู้รับผิดชอบ,งบประมาณ,ประเภทโครงการ,ประเภทแผน,สถานะ,อนุมัติ,เบิกจ่าย,คงเหลือ,ต.ค.,พ.ย.,ธ.ค.,ม.ค.,ก.พ.,มี.ค.,เม.ย.,พ.ค.,มิ.ย.,ก.ค.,ส.ค.,ก.ย.';

test('parseCsv: BOM, quotes, newlines and CRLF', () => {
  assert.deepEqual(C.parseCsv('\uFEFFa,"b,1","c ""q"""\r\n"x\ny",2'), [['a', 'b,1', 'c "q"'], ['x\ny', '2']]);
});

test('csvNum: cleaning rules', () => {
  assert.equal(C.csvNum('1,234.50'), 1234.5);
  assert.equal(C.csvNum(' ฿ 200 '), 200);
  assert.equal(C.csvNum('(500)'), -500);
  assert.equal(C.csvNum('๑๒๓'), 123);
  assert.equal(C.csvNum('-'), null);
  assert.equal(C.csvNum(''), null);
  assert.equal(C.csvNum('12a'), null);
  assert.equal(C.csvNum('5 บาท'), 5);
});

test('projectsFromCsv: header search, columns and skipped rows', () => {
  const text = ['แผนปฏิบัติการทดสอบ ปี 2570', '', HEAD,
    '1,โครงการทดสอบ 1,1 PP&P ทดสอบ,ผู้รับผิดชอบ ทดสอบ 1,"10,000",ในแผน,เงินบำรุง,ดำเนินโครงการ,9000,"4,000",,100,200,,,,,,,,,,',
    '2,โครงการทดสอบ 2,ยุทธศาสตร์อื่น,,500',
    '3,,x,y,1'].join('\r\n');
  const r = C.projectsFromCsv(text);
  assert.equal(r.truncated, false);
  assert.equal(r.projects.length, 2);
  const p = r.projects[0];
  assert.equal(p.id, 1);
  assert.equal(p.name, 'โครงการทดสอบ 1');
  assert.equal(p.strategy, '1 PP&P ทดสอบ');
  assert.equal(p.strategyNo, 1);
  assert.equal(p.responsible, 'ผู้รับผิดชอบ ทดสอบ 1');
  assert.equal(p.budget, 10000);
  assert.equal(p.approved, 9000);
  assert.equal(p.spent, 4000);
  assert.equal(p.remaining, 6000);
  assert.equal(p.monthly[0], 100);
  assert.equal(p.monthly[1], 200);
  assert.equal(p.monthly.length, 12);
  const q = r.projects[1];
  assert.equal(q.id, 2);
  assert.equal(q.strategyNo, null);
  assert.equal(q.responsible, null);
  assert.equal(q.budget, 500);
  assert.equal(q.remaining, null);
  assert.deepEqual(q.monthly, Array(12).fill(null));
});

test('projectsFromCsv: no header, garbage and cap', () => {
  assert.deepEqual(C.projectsFromCsv('a,b,c\n1,2,3'), { projects: [], truncated: false });
  assert.deepEqual(C.projectsFromCsv('%%%\u0000 สุ่ม ,,"'), { projects: [], truncated: false });
  assert.deepEqual(C.projectsFromCsv(''), { projects: [], truncated: false });
  const rows = Array.from({ length: 600 }, (_, i) => `${i + 1},โครงการทดสอบ ${i + 1},,,1`);
  const r = C.projectsFromCsv([HEAD, ...rows].join('\n'));
  assert.equal(r.projects.length, 500);
  assert.equal(r.truncated, true);
  assert.equal(C.CSV_MAX_ROWS, 500);
});

test('projectsFromCsv: cuts text at 200 characters', () => {
  const r = C.projectsFromCsv(`${HEAD}\n1, ${'ก'.repeat(300)} ,,,1`);
  assert.equal(r.projects[0].name.length, 200);
});

test('csvFileProblem', () => {
  assert.equal(C.csvFileProblem({ name: 'a.CSV', size: 10 }), null);
  assert.equal(C.csvFileProblem({ name: 'a.xlsx', size: 10 }), 'รองรับเฉพาะไฟล์ .csv');
  assert.equal(C.csvFileProblem({ name: 'a.csv', size: 3 * 1024 * 1024 }), 'ไฟล์ใหญ่เกิน 2 MB');
});

test('csv.js never touches the network', () => {
  const src = readFileSync(new URL('../../web/js/strat/csv.js', import.meta.url), 'utf8');
  assert.ok(!/fetch\(/.test(src));
  assert.ok(!/\bapi\(/.test(src));
  assert.ok(!/import .*api\.js/.test(src));
  for (const w of ['XMLHttpRequest', 'sendBeacon', 'localStorage', 'sessionStorage', 'indexedDB', 'console.']) assert.ok(!src.includes(w), w);
});

test('projectsFromCsv: rows with a blank ลำดับ (total and group rows) are skipped', () => {
  const text = [HEAD,
    ',ยุทธศาสตร์ที่ 1 ทดสอบ,,,"20,000"',
    '1,โครงการทดสอบ 1,,,"10,000"',
    '2,โครงการทดสอบ 2,,,"20,000"',
    ',รวมทั้งสิ้น,,,"30,000"'].join('\n');
  const r = C.projectsFromCsv(text);
  assert.equal(r.projects.length, 2);
  assert.deepEqual(r.projects.map((p) => p.id), [1, 2]);
  assert.equal(r.projects.reduce((a, p) => a + p.budget, 0), 30000);
});

test('parseCsv: a quote inside an unquoted cell is a literal character', () => {
  const r = C.projectsFromCsv([HEAD, '1,ท่อ 5" นิ้ว,x', '2,โครงการทดสอบ 2,y', '3,โครงการทดสอบ 3,z'].join('\n'));
  assert.equal(r.projects.length, 3);
  assert.equal(r.projects[0].name, 'ท่อ 5" นิ้ว');
  assert.deepEqual(C.parseCsv('a,"b,c",d"e,f'), [['a', 'b,c', 'd"e', 'f']]);
});

test('projectsFromCsv: remaining from the sheet is kept even when it is not budget minus spent', () => {
  const r = C.projectsFromCsv([HEAD, '1,โครงการทดสอบ 1,,,100,,,,,30,50'].join('\n'));
  assert.equal(r.projects[0].remaining, 50);
});
