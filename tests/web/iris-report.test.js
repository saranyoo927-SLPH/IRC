import { test } from 'node:test';
import assert from 'node:assert/strict';

const { IRIS_TABLE_MAX, irisChart, buildIrisReport, reportDocxModel, reportPreviewHtml, reportPlainText } = await import('../../web/js/iris/report.js');

const rows = Array.from({ length: 45 }, (_, i) => [`CELL-ONLY-${i}`, String(i)]);
const chart = irisChart({ id: 'c1', title: 'กราฟทดสอบ', type: 'bar', labels: ['a'], datasets: [{ label: 'x', data: [1] }] });
const page = () => ({
  title: 'รายงาน Claim Center', shortName: 'ClaimCenter',
  tiles: [{ label: 'ยอดเรียกเก็บ', value: '1,000 บาท', sub: 'ปีงบ 2570' }, { label: 'อัตราจ่าย', value: '90%', sub: '' }],
  charts: [chart], tables: [{ title: 'ตารางหนึ่ง', columns: ['ชื่อ', 'จำนวน'], rows, moreHref: '#/bill' }],
});
const iris = () => ({ model: 'm', result: { summary: 'สรุปของ IRIS', status: 'red', statusText: '', findings: [{ level: 'high', title: 'หัวข้อ', detail: 'รายละเอียด', action: 'ทำสิ่งนี้' }], recommendations: ['ข้อแรก', 'ข้อสอง'] } });
const base = (o = {}) => buildIrisReport({ page: page(), scopeLabel: 'ปีงบ 2570', asOfText: 'ข้อมูล ณ 18/12/2569 10:00', nowIso: '2026-12-23T03:00:00.000Z', iris: iris(), ...o });

test('irisChart fills the chart defaults', () => {
  assert.deepEqual([chart.width, chart.height, chart.docWidth, chart.section, chart.caption], [1000, 500, 600, 2, 'กราฟทดสอบ']);
});

test('table is cut at 30 rows with a note', () => {
  const rm = base();
  assert.equal(IRIS_TABLE_MAX, 30);
  assert.equal(rm.tables[0].rows.length, 30);
  assert.equal(rm.tables[0].note, 'แสดง 30 จาก 45 แถว ดูทั้งหมดในหน้า รายงาน Claim Center');
  assert.ok(!rm.tables[0].note.includes('#/'));
  assert.equal(page().tables[0].rows.length, 45);
  const small = buildIrisReport({ page: { ...page(), tables: [{ title: 't', columns: ['a'], rows: [['1']], moreHref: '#/x' }] }, scopeLabel: 's', nowIso: '2026-12-23T03:00:00.000Z', iris: iris() });
  assert.equal(small.tables[0].note, '');
});

test('subtitle, file name and filterNote', () => {
  const rm = base({ filterNote: 'ตัวกรองบางอย่าง' });
  assert.equal(rm.subtitle[0], 'โรงพยาบาลเสลภูมิ');
  assert.match(rm.subtitle[1], /^ข้อมูล ณ 18\/12\/2569 10:00 · จัดทำเมื่อ 23\/12\/2569 10:00 น\. · บทวิเคราะห์โดย น้อง IRIS$/);
  assert.equal(rm.subtitle[2], 'ตัวกรองบางอย่าง');
  assert.equal(base().subtitle.length, 2);
  assert.equal(base().fileName, 'รายงาน_ClaimCenter_ปีงบ2570.docx');
  assert.equal(rm.title, 'รายงาน Claim Center · ปีงบ 2570');
  assert.equal(base({ scopeLabel: 'ปีงบ 2570 · เดือน พ.ย. 2568' }).title, 'รายงาน Claim Center · ปีงบ 2570 · เดือน พ.ย. 2568');
  assert.equal(base({ scopeLabel: '' }).title, 'รายงาน Claim Center');
  assert.ok(!/[/\\:*?"<>|]/.test(base({ scopeLabel: 'a/b\\c:d*e?f"g<h>i|j · k' }).fileName.replace('.docx', '')));
});

test('docx model has the five headings in order when IRIS answered', () => {
  const m = reportDocxModel(base(), [{ section: 2, caption: 'กราฟทดสอบ', dataUrl: 'data:image/png;base64,AAAA' }]);
  assert.deepEqual(m.sections.map((s) => s.heading), ['1. บทสรุป', '2. ตัวชี้วัดหลัก', '3. กราฟ', '4.1 ตารางหนึ่ง', '5. ข้อสังเกตและข้อเสนอแนะ']);
  assert.deepEqual(m.sections[1].table.columns, ['รายการ', 'ค่า', 'หมายเหตุ']);
  assert.deepEqual(m.sections[2].paragraphs, []);
  assert.equal(m.sections[3].table.rows.length, 30);
  assert.ok(m.sections[3].paragraphs[0].startsWith('แสดง 30 จาก 45'));
  assert.deepEqual(m.footer, [base().disclaimer]);
  assert.deepEqual(m.notes, []);
  const all = JSON.stringify(m);
  assert.ok(all.includes('[ความเสี่ยงสูง] หัวข้อ — รายละเอียด แนะนำ: ทำสิ่งนี้') && all.includes('ต้องแก้ไขด่วน'));
  assert.ok(!/\p{Extended_Pictographic}/u.test(all));
});

test('without IRIS: the missing line is in sections 1 and 5, sections 2-4 stay', () => {
  const rm = base({ iris: null, irisError: 'ไม่มีคีย์' });
  assert.equal(rm.irisMissing, 'ยังไม่มีคำบรรยายจาก IRIS: ไม่มีคีย์');
  assert.ok(!rm.subtitle[1].includes('บทวิเคราะห์โดย'));
  const m = reportDocxModel(rm);
  assert.deepEqual(m.sections[0].paragraphs, [rm.irisMissing]);
  assert.deepEqual(m.sections[4].paragraphs, [rm.irisMissing]);
  assert.equal(m.sections[1].table.rows.length, 2);
  assert.equal(m.sections.length, 5);
  assert.ok(reportPlainText(rm).includes(rm.irisMissing));
});

test('plain text: header, bullets, no tables, charts, markup or emoji', () => {
  const rm = base({ filterNote: 'หมายเหตุตัวกรอง' });
  const t = reportPlainText(rm);
  const lines = t.split('\n');
  assert.deepEqual(lines.slice(0, 4), [rm.title, ...rm.subtitle]);
  assert.equal(lines[0], 'รายงาน Claim Center · ปีงบ 2570');
  assert.equal(lines[4], '');
  assert.ok(t.includes('บทสรุป\n') && t.includes('ตัวชี้วัดหลัก\n') && t.includes('ข้อสังเกต\n') && t.includes('ข้อเสนอแนะ\n'));
  assert.ok(t.includes('• ยอดเรียกเก็บ: 1,000 บาท (ปีงบ 2570)') && t.includes('• อัตราจ่าย: 90%\n'));
  assert.ok(t.includes('• [ความเสี่ยงสูง] หัวข้อ — รายละเอียด แนะนำ: ทำสิ่งนี้') && t.includes('1. ข้อแรก\n2. ข้อสอง'));
  assert.ok(t.includes('หมายเหตุตัวกรอง') && t.endsWith(rm.disclaimer));
  assert.ok(!t.includes('CELL-ONLY-42') && !t.includes('กราฟทดสอบ'));
  assert.ok(!/[|#]|\*\*/.test(t));
  assert.ok(!/\p{Extended_Pictographic}/u.test(t));
});

test('preview escapes everything and shows images or the missing-chart note', () => {
  const X = '<img src=x onerror=alert(1)>';
  const p = page(); p.title = X; p.tiles[0].label = X; p.tables[0].rows = [[X, X]]; p.charts[0].caption = X;
  const rm = buildIrisReport({ page: p, scopeLabel: 's', nowIso: '2026-12-23T03:00:00.000Z', iris: { model: X, result: { summary: X, status: 'green', statusText: X, findings: [{ level: 'low', title: X, detail: X, action: X }], recommendations: [X] } } });
  const withImg = reportPreviewHtml(rm, [{ section: 2, caption: X, dataUrl: 'data:image/png;base64,AAAA' }]).toString();
  assert.ok(!withImg.includes('<img src=x'));
  assert.ok(withImg.includes('<img src="data:image/png;base64,AAAA" alt="&lt;img src=x onerror=alert(1)&gt;">'));
  assert.ok(!withImg.includes('ไม่มีกราฟ'));
  const none = reportPreviewHtml(rm, []).toString();
  assert.ok(none.includes('ไม่มีกราฟ (โหลดตัววาดกราฟไม่สำเร็จ)') && !none.includes('<img src=x'));
  for (const h of ['1. บทสรุป', '2. ตัวชี้วัดหลัก', '3. กราฟ', '5. ข้อสังเกตและข้อเสนอแนะ']) assert.ok(none.includes(h), h);
  assert.ok(reportPreviewHtml(base(), []).toString().includes('<h2>รายงาน Claim Center · ปีงบ 2570</h2>'));
  assert.equal(reportDocxModel(base()).title, 'รายงาน Claim Center · ปีงบ 2570');
  assert.ok(!reportPreviewHtml(base(), []).toString().includes('<img'));
});

test('Word model: charts that could not be drawn leave the no-chart note under "3. กราฟ"', () => {
  assert.deepEqual(reportDocxModel(base(), []).sections[2].paragraphs, ['ไม่มีกราฟ (โหลดตัววาดกราฟไม่สำเร็จ)']);
  assert.deepEqual(reportDocxModel(base()).sections[2].paragraphs, ['ไม่มีกราฟ (โหลดตัววาดกราฟไม่สำเร็จ)']);
  const noCharts = buildIrisReport({ page: { ...page(), charts: [] }, scopeLabel: 's', nowIso: '2026-12-23T03:00:00.000Z', iris: iris() });
  assert.deepEqual(reportDocxModel(noCharts, []).sections[2].paragraphs, []);
  const none = reportPreviewHtml(base(), []).toString();
  assert.equal(none.split('ไม่มีกราฟ').length - 1, 1, 'the preview shows the note once');
});

test('no charts and no images: no missing-chart note', () => {
  const rm = buildIrisReport({ page: { ...page(), charts: [] }, scopeLabel: 's', nowIso: '2026-12-23T03:00:00.000Z', iris: iris() });
  assert.ok(!reportPreviewHtml(rm, []).toString().includes('ไม่มีกราฟ'));
});

test('AI markdown and emoji never reach the copied text, the Word model or the preview', () => {
  const dirty = (t) => `🚨 **${t}** ก | ข ✅️`;
  const ai = { model: 'm', result: { summary: dirty('ตัวหนา'), status: 'green', statusText: '✅ **ดี**', reportText: ['# หัวข้อ', dirty('ย่อหน้า')],
    findings: [{ level: 'high', title: dirty('เรื่อง'), detail: '## รายละเอียด __หนา__', action: dirty('ทำ') }], recommendations: [dirty('ข้อเสนอ'), '# หัวข้อ'] } };
  const rm = base({ iris: ai });
  const t = reportPlainText(rm);
  assert.ok(!/[|#]|\*\*|__/.test(t) && !/\p{Extended_Pictographic}|\uFE0F/u.test(t));
  const t2 = reportPlainText(base({ iris: { ...ai, result: { ...ai.result, reportText: [] } } }));
  assert.ok(t2.includes('ตัวหนา') && !/[|#]|\*\*/.test(t2));
  for (const w of ['หัวข้อ', 'ก ข', 'รายละเอียด', 'ข้อเสนอ', 'ย่อหน้า']) assert.ok(t.includes(w), w);
  assert.ok(!t.includes('  '));
  const all = JSON.stringify(reportDocxModel(rm)) + reportPreviewHtml(rm, []).toString();
  assert.ok(!all.includes('**') && !/\p{Extended_Pictographic}/u.test(all));
});

test('flag, keycap and subdivision-flag emoji never reach the report either', () => {
  const ai = { model: 'm', result: { summary: 'ไทย 🇹🇭 ข้อ 1️⃣ ธง 🏴󠁧󠁢󠁳󠁣󠁴󠁿 จบ', status: 'green', statusText: '🇹🇭 ดี', reportText: [], findings: [], recommendations: ['#️⃣ ข้อเสนอ'] } };
  const rm = base({ iris: ai });
  const all = reportPlainText(rm) + JSON.stringify(reportDocxModel(rm));
  assert.ok(!/\p{Regional_Indicator}|\u20E3|[\u{E0020}-\u{E007F}]|\uFE0F|\p{Extended_Pictographic}/u.test(all));
  assert.ok(all.includes('ไทย ข้อ 1 ธง จบ') && all.includes('สถานะภาพรวม: ดี'));
});

test('a table row shorter or longer than the header is padded or cut', () => {
  const rm = base({ page: { ...page(), tables: [{ title: 't', columns: ['a', 'b'], rows: [['1'], ['1', '2', '3'], null, ['x', null]] }] } });
  assert.deepEqual(rm.tables[0].rows, [['1', ''], ['1', '2'], ['', ''], ['x', '']]);
});

test('section 1 reads reportText; summary only when reportText is empty', () => {
  const mk = (reportText) => base({ iris: { model: 'm', result: { summary: 'SUM-ONLY-7', status: 'green', reportText, findings: [], recommendations: [] } } });
  const a = mk(['RT-ONE', 'RT-TWO']);
  const p1 = reportDocxModel(a).sections[0].paragraphs.join('\n');
  assert.ok(p1.includes('RT-ONE') && p1.includes('RT-TWO') && !p1.includes('SUM-ONLY-7'));
  const ta = reportPlainText(a);
  assert.ok(ta.includes('RT-ONE') && ta.includes('RT-TWO') && !ta.includes('SUM-ONLY-7'));
  const b = mk([]);
  assert.ok(reportDocxModel(b).sections[0].paragraphs.join('\n').includes('SUM-ONLY-7'));
  assert.ok(reportPlainText(b).includes('SUM-ONLY-7'));
});
