import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { caseRowsHtml, caseExportRows, CASE_EXPORT_HEADERS, CASE_EXPORT_HEADERS_OPD, opsFor, listParams, adjustPayload, opBlocked } = await import('../../web/js/views/ar-cases.js');
const { fileKindsHtml, conflictTableHtml, commitPayload } = await import('../../web/js/views/ar-setup.js');
const { templateFromForm, notFoundRows } = await import('../../web/js/views/ar-rep.js');
const { arRegOf, fmtSigned } = await import('../../web/js/ar/view-util.js');
const { navFor, MODULES } = await import('../../web/js/nav.js');

const row = (o = {}) => ({ id: 'abcdefabcdefabcd', part: '', kind: 'MAIN', an: '99000001', hn: '9900001', name: 'สมชาย ทดสอบ',
  admit_date: '2026-10-01', disch_date: '2026-10-05', right_name: 'UC', group: 'UC', ar_account: '1102', due: 1000, comp: 0,
  received: 0, outstanding: 1000, refs: [], status: 'ค้างชำระ', ageBucket: '30 วัน', note: '', ...o });

test('caseRowsHtml escapes name and note', () => {
  const out = caseRowsHtml([row({ name: '<img src=x onerror=alert(1)>', note: '<img onerror=alert(2)>' })], { canEdit: true });
  assert.ok(!out.includes('<img'));
  assert.ok(out.includes('&lt;img'));
  assert.ok(out.includes('case-adj'));
});
test('caseRowsHtml without edit has no adjust button', () => {
  assert.ok(!caseRowsHtml([row()], { canEdit: false }).includes('case-adj'));
});

test('adjustPayload', () => {
  assert.ok(adjustPayload('amount', { amount: '500', reason: '' }).error);
  assert.deepEqual(adjustPayload('splitPrb', { amount: '30000', reason: 'แยก' }), { op: 'splitPrb', amount: 30000, reason: 'แยก' });
  assert.ok(adjustPayload('amount', { amount: 'abc', reason: 'x' }).error);
  assert.ok(adjustPayload('amount', { amount: '', reason: 'x' }).error);
  assert.deepEqual(adjustPayload('amount', { amount: '-1,500.50', reason: ' ลด ' }), { op: 'amount', amount: -1500.5, reason: 'ลด' });
  assert.ok(adjustPayload('splitCr', { amount: '0', reason: 'x' }).error);
  assert.deepEqual(adjustPayload('note', { note: ' บันทึก ' }), { op: 'note', note: 'บันทึก' });
  assert.ok(adjustPayload('note', { note: ' ' }).error);
  assert.deepEqual(adjustPayload('result', { ref: '12/69', payer: 'UC', amount: '800', reason: 'r' }), { op: 'result', ref: '12/69', payer: 'UC', amount: 800, reason: 'r' });
  assert.ok(adjustPayload('result', { ref: '', payer: 'UC', amount: '800', reason: 'r' }).error);
  assert.deepEqual(adjustPayload('right', { right_name: 'ประกันสังคม', amount: '', reason: 'r' }), { op: 'right', right_name: 'ประกันสังคม', reason: 'r' });
  assert.deepEqual(adjustPayload('right', { right_name: 'ประกันสังคม', amount: '90', reason: 'r' }), { op: 'right', right_name: 'ประกันสังคม', amount: 90, reason: 'r' });
  assert.ok(adjustPayload('bogus', { reason: 'r' }).error);
});

test('listParams drops empties and numbers the page', () => {
  assert.deepEqual(listParams({ q: '', group: 'UC', right: '', status: 'unpaid', page: '2' }), { group: 'UC', status: 'unpaid', page: 2 });
  assert.deepEqual(listParams({ q: ' 99 ' }), { q: '99', page: 1 });
});

test('fileKindsHtml', () => {
  const out = fileKindsHtml([{ name: 'a<b>.xlsx', error: 'ไม่ใช่ไฟล์ตั้งหนี้ที่รู้จัก' }, { name: 'ok.xlsx', kind: 'MAIN', rows: [{}, {}], skipped: 1 }]);
  assert.ok(out.includes('ไม่ใช่ไฟล์ตั้งหนี้ที่รู้จัก'));
  assert.ok(out.includes('a&lt;b&gt;.xlsx'));
  assert.ok(out.includes('ok.xlsx'));
});

test('conflictTableHtml escapes and checks selected', () => {
  const c = [{ i: 3, an: '99*<b>', name: '<i>x</i>', old: { setup: 100, cr: 0, right: 'UC' }, new: { setup: 150, cr: 0, right: 'UC' } },
    { i: 4, an: '99', name: 'y', old: { setup: 1, cr: 0, right: 'UC' }, new: { setup: 2, cr: 0, right: 'UC' } }];
  const out = conflictTableHtml(c, new Set([3]));
  assert.ok(!out.includes('<b>') && !out.includes('<i>'));
  assert.match(out, /data-i="3"[^>]*checked/);
  assert.ok(!/data-i="4"[^>]*checked/.test(out));
});

test('conflictTableHtml: a CR split the file replaces shows the CR row as it is now and the hand-back, and only then', () => {
  const c = (i, crSplit) => ({ i, an: '99', name: 'y', old: { setup: 1000, cr: 0, right: 'UC' }, new: { setup: 750, cr: 250, right: 'UC' }, crSplit });
  const out = conflictTableHtml([c(1, 300)], new Set());
  assert.ok(out.includes('฿300 → ฿250'), out);
  assert.ok(out.includes('คืนยอดที่แยก CR ไว้ ฿300 ให้แถวหลัก'), out);
  const plain = conflictTableHtml([c(1, 0)], new Set());
  assert.ok(plain.includes('฿0 → ฿250') && !plain.includes('คืนยอด'), plain);
  assert.ok(!conflictTableHtml([{ ...c(1, 0), crSplit: undefined }], new Set()).includes('คืนยอด'));
});

test('commitPayload', () => {
  assert.deepEqual(commitPayload('IPD', 'imp1', new Set([3]), false), { reg: 'IPD', importId: 'imp1', applyRows: [3] });
  assert.deepEqual(commitPayload('IPD', 'imp1', new Set([3]), true), { reg: 'IPD', importId: 'imp1', applyAll: true });
});

test('templateFromForm', () => {
  assert.ok(templateFromForm({ an: '', comp: ['ชดเชย'], refMode: 'file' }).error);
  assert.ok(templateFromForm({ an: 'AN', comp: [], refMode: 'file' }).error);
  assert.ok(templateFromForm({ an: 'AN', comp: ['ชดเชย'], refMode: 'col', refCol: '' }).error);
  assert.deepEqual(templateFromForm({ an: 'AN', comp: ['ชดเชย'], cr: [], refMode: 'col', refCol: 'งวด' }),
    { an: 'AN', ref: { col: 'งวด' }, comp: ['ชดเชย'], cr: [] });
  assert.deepEqual(templateFromForm({ an: 'AN', comp: ['a', 'b'], cr: ['c'], refMode: 'fileName' }),
    { an: 'AN', ref: { fileName: true }, comp: ['a', 'b'], cr: ['c'] });
  assert.deepEqual(templateFromForm({ an: 'AN', comp: ['a'], refMode: 'fixed' }), { an: 'AN', ref: { fixed: true }, comp: ['a'], cr: [] });
});

test('notFoundRows returns full AN from browser rows by index', () => {
  const rows = [{ an: '99001', ref: '12/69', comp: 5 }, { an: '99002', ref: '12/69', comp: 7.5 }];
  assert.deepEqual(notFoundRows(rows, [{ i: 1, an: '99*' }]), [[2, '99002', '12/69', 7.5]]);
  assert.deepEqual(notFoundRows(rows, [{ i: 9, an: 'x' }]), []);
});

test('view-util', () => {
  assert.equal(arRegOf({ reg: 'IPD' }), 'IPD');
  assert.equal(arRegOf({ reg: 'OPD' }), null);
  assert.equal(arRegOf(undefined), null);
  assert.equal(fmtSigned(5), '+5');
  assert.equal(fmtSigned(-5), '-5');
  assert.equal(fmtSigned(0), '0');
});

test('nav: AR extras', () => {
  const ar = MODULES.find((m) => m.code === 'AR');
  const opd = MODULES.find((m) => m.code === 'AROPD');
  assert.equal(opd.extra.length, 8);
  assert.equal([...ar.extra, ...opd.extra].filter((x) => x.tail).length, 0); // settings sit in their own AR submenu, not below the group
  assert.deepEqual(ar.extra.map((x) => x.href), ['#/ar/IPD/cases', '#/ar/IPD/setup', '#/ar/IPD/rep', '#/ar/IPD/receipts', '#/ar/IPD/reports']);
  assert.deepEqual(opd.extra.slice(-2).map((x) => x.href), ['#/ar/IPD/settings', '#/ar/OPD_UC/settings']);
  const g = navFor(['view.summary']);
  const items = g.flatMap((x) => x.items);
  assert.equal(items.find((i) => i.href === '#/ar/IPD/cases').locked, true);
  assert.equal(items.find((i) => i.href === '#/ar/IPD/reports').locked, true);
  assert.equal(items.find((i) => i.href === '#/ar/IPD/settings').locked, true);
  for (const h of ['#/ar/IPD/settings', '#/ar/OPD_UC/settings']) assert.equal(items.find((i) => i.href === h).parent, 'การตั้งค่าลูกหนี้');
  assert.equal(items.find((i) => i.href === '#/ar/IPD/cases').parent, 'ลูกหนี้ IPD');
  assert.equal(items.find((i) => i.href === '#/ar/OPD_UC/cases').parent, 'ลูกหนี้ OPD');
});

test('opBlocked: loading, failed, loaded-empty and loaded-with-values are told apart', () => {
  const full = { status: 'ok', mapping: [{ right_name: 'UC' }], payers: ['UC'] };
  for (const op of ['right', 'result']) {
    assert.equal(opBlocked(op, { status: 'loading', mapping: [], payers: [] }), 'กำลังโหลดตัวเลือก…');
    assert.equal(opBlocked(op, { ...full, status: 'failed' }), 'โหลดตัวเลือกไม่สำเร็จ');
    assert.equal(opBlocked(op, full), '');
  }
  assert.equal(opBlocked('right', { status: 'ok', mapping: [], payers: ['UC'] }), 'ยังไม่มีรายการสิทธิ');
  assert.equal(opBlocked('result', { status: 'ok', mapping: [{ right_name: 'UC' }], payers: [] }), 'ยังไม่มีรายชื่อผู้จ่าย');
  for (const st of ['loading', 'failed', 'ok']) for (const op of ['amount', 'splitPrb', 'splitCr', 'note']) assert.equal(opBlocked(op, { status: st }), '');
  assert.equal(opBlocked('right', undefined), 'ยังไม่มีรายการสิทธิ');
});

test('case list and export label due / received / outstanding with the spec names (I3)', async () => {
  const { CASE_EXPORT_HEADERS } = await import('../../web/js/views/ar-cases.js');
  const out = caseRowsHtml([row()], { canEdit: false });
  for (const l of ['ภาระหนี้', 'รับชำระลูกหนี้', 'ลูกหนี้คงเหลือ']) {
    assert.ok(out.includes(l), l);
    assert.ok(CASE_EXPORT_HEADERS.includes(l), l);
  }
  assert.ok(!/ชดเชยแล้ว|ยอดลูกหนี้/.test(out + CASE_EXPORT_HEADERS.join('|')));
});

test('templateChoiceHtml: the ambiguous-template chooser starts with nothing picked and escapes names (I4)', async () => {
  const { templateChoiceHtml, MANY_TEMPLATES_MSG } = await import('../../web/js/views/ar-rep.js');
  assert.equal(MANY_TEMPLATES_MSG, 'ไฟล์นี้ตรงกับหลายแม่แบบ — เลือกแม่แบบ/ผู้จ่าย');
  const out = templateChoiceHtml([{ name: 'จ่ายตรง IP', payer: 'จ่ายตรง' }, { name: '<b>x</b>', payer: 'ประกันสังคม' }]);
  assert.ok(out.includes(MANY_TEMPLATES_MSG));
  assert.ok(out.includes('<option value="">เลือกแม่แบบ</option>'));
  assert.ok(!out.includes('selected'));
  assert.ok(out.includes('value="1"') && out.includes('&lt;b&gt;x&lt;/b&gt;') && !out.includes('<b>'));
});

test('setupWarnings names the winning file of each kind for duplicates (R19)', async () => {
  const { setupWarnings } = await import('../../web/js/views/ar-setup.js');
  const stats = { zero: 0, negative: 0, crOverGross: 0, crNoMain: 0, dupAcross: 2, dupFiles: 0, dupAcrossCr: 1 };
  const w = setupWarnings({}, stats, { MAIN: ['A.xlsx'], INST: [], REFER: ['r2.xlsx'] });
  assert.ok(w.some((x) => x.includes('AN ซ้ำข้ามไฟล์หลัก 2') && x.includes('A.xlsx')), w.join('\n'));
  assert.ok(w.some((x) => x.includes('REFER') && x.includes('r2.xlsx')), w.join('\n'));
  assert.deepEqual(setupWarnings({}, { ...stats, dupAcross: 0, dupAcrossCr: 0 }, {}), []);
});

test('importHistoryHtml: done, cancelled and still staging read differently (M3)', async () => {
  const { importHistoryHtml } = await import('../../web/js/ar/view-util.js');
  const r = (state) => ({ kind: 'REP', state, started_at: '', username: 'u', file_names: 'f.xlsx', row_count: 1 });
  const cell = (state) => importHistoryHtml([r(state)], 'REP').match(/<td>([^<]*)<\/td>\s*<\/tr>/)[1];
  assert.equal(cell('done'), 'สำเร็จ');
  assert.equal(cell('cancelled'), 'ยกเลิก');
  assert.equal(cell('staging'), 'ยังไม่เสร็จ');
});

// Taken from importHistoryHtml before its words and cells moved into shared helpers: the output must stay the same.
test('importHistoryHtml: the same markup, character for character', async () => {
  const { importHistoryHtml } = await import('../../web/js/ar/view-util.js');
  const list = [
    { kind: 'SETUP', started_at: '2026-12-20T03:05:00Z', username: 'u1', file_names: 'a.xlsx, <b>.xlsx', row_count: 1234, state: 'done' },
    { kind: 'SETUP', started_at: '', username: '', file_names: '', row_count: null, state: 'cancelled' },
    { kind: 'REP', started_at: '2026-12-01T00:00:00Z', username: 'u2', file_names: 'r.xlsx', row_count: 3, state: 'done' },
    { kind: 'SETUP', started_at: '2026-12-21T17:30:00Z', username: 'u3', file_names: 'c.xlsx', row_count: 0, state: 'staging' },
  ];
  const HEAD = '<div class="table-wrap"><table><thead><tr><th>เมื่อ</th><th>ผู้นำเข้า</th><th>ไฟล์</th><th class="num">แถว</th><th>ผล</th></tr></thead><tbody>';
  assert.equal(importHistoryHtml(list, 'SETUP'), `<h2>ประวัติการนำเข้า ตั้งหนี้</h2>${HEAD}`
    + '<tr><td>20/12/2569 10:05</td>\n    <td>u1</td><td>a.xlsx, &lt;b&gt;.xlsx</td><td class="num">1,234</td>\n    <td>สำเร็จ</td></tr>'
    + '<tr><td>-</td>\n    <td>-</td><td>-</td><td class="num">—</td>\n    <td>ยกเลิก</td></tr>'
    + '<tr><td>22/12/2569 00:30</td>\n    <td>u3</td><td>c.xlsx</td><td class="num">0</td>\n    <td>ยังไม่เสร็จ</td></tr></tbody></table></div>');
  assert.equal(importHistoryHtml(list, 'REP'), `<h2>ประวัติการนำเข้า REP/Statement</h2>${HEAD}`
    + '<tr><td>01/12/2569 07:00</td>\n    <td>u2</td><td>r.xlsx</td><td class="num">3</td>\n    <td>สำเร็จ</td></tr></tbody></table></div>');
  assert.equal(importHistoryHtml([], 'MIGRATE'), '<h2>ประวัติการนำเข้า ย้ายทะเบียนเดิม</h2><p class="muted">ยังไม่มีข้อมูล</p>');
  assert.equal(importHistoryHtml(list, 'OTHER'), '<h2>ประวัติการนำเข้า</h2><p class="muted">ยังไม่มีข้อมูล</p>');
});

test('fileKindsHtml lists unreadable amount rows of a file (R20)', () => {
  const errors = Array.from({ length: 7 }, (_, i) => `ยอดในคอลัมน์ "ภาระหนี้" อ่านไม่ได้ แถวที่ ${i + 2}`);
  const out = fileKindsHtml([{ name: 'm.xlsx', kind: 'MAIN', rows: [{}], skipped: 0, errors }]);
  assert.ok(out.includes('อ่านยอดไม่ได้ 7 แถว'));
  assert.ok(out.includes('แถวที่ 2') && out.includes('แถวที่ 6') && !out.includes('แถวที่ 7'));
  assert.ok(out.includes('และอีก 2 แถว'));
  assert.ok(!fileKindsHtml([{ name: 'm.xlsx', kind: 'MAIN', rows: [{}], skipped: 0, errors: [] }]).includes('อ่านยอดไม่ได้'));
});

test('adjustForm: splitCr starts blank, splitPrb starts at min(due, 30,000) (M6)', async () => {
  const { adjustForm } = await import('../../web/js/views/ar-cases.js');
  const val = (op, due) => adjustForm(op, row({ due }), {}).match(/id="a-amount"[^>]*value="([^"]*)"/)[1];
  assert.equal(val('splitCr', 45000), '');
  assert.equal(val('splitPrb', 45000), '30000');
  assert.equal(val('splitPrb', 1200), '1200');
});

test('unmappedBannerHtml: a count-only warning when cases have a right missing from MAPPING (M9)', async () => {
  const { unmappedBannerHtml } = await import('../../web/js/ar/view-util.js');
  const out = unmappedBannerHtml({ counts: { cases: 10, unmapped: 1234 } });
  assert.ok(out.includes('imp-warn') && out.includes('1,234 ราย') && out.includes('ยังไม่จับคู่สิทธิ'));
  for (const m of [{ counts: { unmapped: 0 } }, { counts: {} }, {}, null, undefined]) assert.equal(unmappedBannerHtml(m), '');
});

test('repPreviewHtml warns with counts when the file holds a ref already received (M10)', async () => {
  const { repPreviewHtml } = await import('../../web/js/views/ar-rep.js');
  const pv = { refs: [], matched: { n: 2 }, dup: {}, crMissing: {}, crDup: {}, notFoundTotal: 0 };
  assert.ok(!repPreviewHtml({ ...pv, received: { refs: 0, cases: 0 } }).includes('ลงรับเงินแล้ว'));
  const out = repPreviewHtml({ ...pv, received: { refs: 1, cases: 2 } });
  assert.ok(out.includes('1 งวดที่ลงรับเงินแล้ว') && out.includes('2 รายที่จับคู่ได้') && out.includes('ชำระแล้วทันที'));
});

test('repPreviewHtml takes the export button id', async () => {
  const { repPreviewHtml } = await import('../../web/js/views/ar-rep.js');
  const pv = { refs: [], matched: { n: 2 }, dup: {}, crMissing: {}, crDup: {}, notFoundTotal: 0 };
  assert.ok(repPreviewHtml({ ...pv, notFoundTotal: 1, notFound: [{ i: 0 }] }, { exportId: 'h2-export-0' }).includes('id="h2-export-0"'));
  assert.ok(!repPreviewHtml({ ...pv, notFoundTotal: 1, notFound: [{ i: 0 }] }, { exportId: 'h2-export-0' }).includes('id="r-export"'));
  assert.ok(repPreviewHtml({ ...pv, notFoundTotal: 1, notFound: [{ i: 0 }] }).includes('id="r-export"'));
  assert.ok(repPreviewHtml({ ...pv, notFoundTotal: 1, notFound: [{ i: 0 }] }, { exportId: 'a"b' }).includes('id="a&quot;b"'));
});

test('template form warns not to add CR columns when the comp column is already the total (M11)', async () => {
  const { mappingFormHtml, CR_HINT } = await import('../../web/js/views/ar-rep.js');
  assert.match(CR_HINT, /ยอดชดเชยทั้งสิ้น/);
  assert.match(CR_HINT, /1 ไฟล์ต่อผู้จ่าย/);
  const out = mappingFormHtml(['AN', 'ยอดชดเชยทั้งสิ้น', 'CR'], { an: 'AN', ref: { fixed: true }, comp: ['ยอดชดเชยทั้งสิ้น'], cr: [] }, [{ v: 'UC', sel: true }], 'UC IP Statement');
  assert.ok(out.includes(CR_HINT.replace(/"/g, '&quot;')) || out.includes(CR_HINT));
});

test('OPD register: VN column, service date with time, export columns', () => {
  const r = row({ an: '99000009', service_time: '08:30', disch_date: '2026-11-05', admit_date: '2026-11-05', high: 10, low: 5, net: 995 });
  const out = caseRowsHtml([r], { rule: 'OPD' });
  assert.ok(out.includes('<th>VN</th>') && !out.includes('<th>AN</th>'));
  assert.ok(out.includes('05/11/2569 08:30'));
  assert.equal(caseExportRows([r], 'OPD')[0].length, CASE_EXPORT_HEADERS_OPD.length);
  assert.equal(CASE_EXPORT_HEADERS_OPD[0], 'VN');
  assert.ok(CASE_EXPORT_HEADERS_OPD.includes('ปรับปรุงลดลูกหนี้') && CASE_EXPORT_HEADERS_OPD.includes('เลขที่ใบเสร็จ'));
  assert.equal(caseExportRows([row()])[0].length, CASE_EXPORT_HEADERS.length);
  assert.ok(caseRowsHtml([row()]).includes('<th>AN</th>'));
});

test('opsFor: IPD all six, OPD without splitPrb', () => {
  assert.deepEqual(opsFor('IPD'), ['right', 'amount', 'splitPrb', 'splitCr', 'result', 'note']);
  assert.deepEqual(opsFor(), opsFor('IPD'));
  assert.deepEqual(opsFor('OPD'), ['right', 'amount', 'splitCr', 'result', 'note']);
});

test('caseRowsHtml: a long right name breaks lines instead of pushing the last columns off screen', () => {
  const name = 'พนักงานและบุคคลในครอบครัว (บิดา มารดา คู่สมรส บุตร) การรถไฟแห่งประเทศไทย';
  for (const rule of ['IPD', 'OPD']) assert.ok(caseRowsHtml([{ id: 1, right_name: name }], { rule }).includes(`<td class="cell-wrap">${name}</td>`), rule);
});
