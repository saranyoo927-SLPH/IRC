import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { receivePayload, refsRowsHtml } = await import('../../web/js/views/ar-receipts.js');
const { reportTable, receiptCaseTable, receiptTitles, receiptOptions, reportExportSheets, tableHtml, REPORT_KINDS } = await import('../../web/js/views/ar-reports.js');
const { exportXlsxSheets } = await import('../../web/js/ui/export.js');
const { compareTotals, migrateDoneMsg } = await import('../../web/js/views/ar-settings.js');

test('receivePayload needs a date and a receipt number', () => {
  assert.ok(receivePayload({ ref: '12/69', received_date: '', receipt_no: 'R1' }).error);
  assert.ok(receivePayload({ ref: '12/69', received_date: '2026-12-01', receipt_no: '  ' }).error);
  assert.deepEqual(
    receivePayload({ ref: '12/69', received_date: '2026-12-01', receipt_no: ' R1 ', voucher_no: ' V9 ', note: ' ok ' }),
    { ref: '12/69', received_date: '2026-12-01', receipt_no: 'R1', voucher_no: 'V9', note: 'ok' },
  );
});

const ref = (o = {}) => ({ ref: '12/69', payer: 'UC', n_cases: 3, total_comp: 3000, net: 2900, accrued: 2800,
  received_date: '', receipt_no: '', voucher_no: '', note: '', status: 'รอรับเงิน', ...o });

test('refsRowsHtml has no buttons without rights and escapes the ref', () => {
  const out = refsRowsHtml([ref({ ref: '<img src=x onerror=alert(1)>' })], { canEdit: false, isAdmin: false });
  assert.ok(!out.includes('<img'));
  assert.ok(out.includes('&lt;img'));
  assert.ok(!out.includes('<button'));
});
test('refsRowsHtml buttons follow rights and status', () => {
  const open = refsRowsHtml([ref()], { canEdit: true, isAdmin: true });
  assert.ok(open.includes('ref-receive') && open.includes('ref-void') && !open.includes('ref-unreceive'));
  const done = refsRowsHtml([ref({ status: 'ลงรับแล้ว', receipt_no: 'R1' })], { canEdit: true, isAdmin: true });
  assert.ok(done.includes('ref-unreceive') && !done.includes('ref-receive"'));
  assert.ok(!refsRowsHtml([ref()], { canEdit: true, isAdmin: false }).includes('ref-void'));
});

test('reportTable: Thai headers, numbers as numbers', () => {
  assert.deepEqual(REPORT_KINDS.map((k) => k.kind), ['setup', 'outstanding', 'aging', 'receipt', 'adjust']);
  const setup = reportTable('setup', { rows: [{ ar_account: '1102', group: 'UC', right: 'UC', n: 2, gross: 100, main: 70, cr: 20, prb: 10 }],
    totals: { n: 2, gross: 100, main: 70, cr: 20, prb: 10 } });
  assert.ok(setup.headers.every((h) => /[\u0E00-\u0E7F]/.test(h)));
  assert.equal(setup.rows[0].length, setup.headers.length);
  assert.equal(setup.rows[0][4], 100);
  assert.equal(setup.rows.length, 2); // data + total
  const out = reportTable('outstanding', { rows: [{ group: 'UC', month: '2026-10', n: 1, due: 5, comp: 1, high: 1, low: 1, net: 1, accrued: 1, received: 0, accruedReceived: 0, outstanding: 5, accruedLeft: 1 }] });
  assert.equal(out.rows[0].length, out.headers.length);
  assert.ok(out.rows[0].filter((v) => typeof v === 'number').length >= 10);
  const buckets = {};
  for (const l of ['30 วัน', '90 วัน', 'ไม่เกิน 1 ปี', 'เกิน 1 ปี', 'ไม่ระบุ']) buckets[l] = { n: 1, amount: 10 };
  const aging = reportTable('aging', { rows: [{ ar_account: '1102', group: 'UC', buckets }] });
  assert.equal(aging.rows[0].length, aging.headers.length);
  assert.equal(aging.headers.length, 2 + 5 * 2);
  const rc = reportTable('receipt', { totals: [{ ar_account: '1102', group: 'UC', n: 3, net: 9, accrued: 8, received: 9, accruedReceived: 8 }] });
  assert.equal(rc.rows[0].length, rc.headers.length);
  const adj = reportTable('adjust', { rows: [{ ar_account: '1102', group: 'UC', increase: 5, decrease: 2, net: 3 }] });
  assert.deepEqual(adj.rows[0], ['1102', 'UC', 5, 2, 3]);
});
test('reportTable tolerates no data', () => {
  for (const k of ['setup', 'outstanding', 'aging', 'receipt', 'adjust']) {
    const t = reportTable(k, {});
    assert.ok(t.headers.length > 0);
    assert.ok(Array.isArray(t.rows));
  }
});

const tot = (o = {}) => ({ n: 1, due: 100, comp: 10, net: 90, received: 0, outstanding: 100, ...o });
test('compareTotals lines up groups, one-sided groups included', () => {
  const rows = compareTotals({ UC: tot(), A: tot() }, [{ group: 'UC', ...tot() }, { group: 'ยังไม่จับคู่สิทธิ', ...tot({ n: 2 }) }]);
  assert.deepEqual(rows.map((r) => r.group).sort(), ['A', 'UC', 'ยังไม่จับคู่สิทธิ'].sort());
  const uc = rows.find((r) => r.group === 'UC');
  assert.equal(uc.mismatch, false);
  assert.equal(uc.diff.due, 0);
  const a = rows.find((r) => r.group === 'A');
  assert.equal(a.mismatch, true);
  assert.equal(a.diff.n, -1);
  const un = rows.find((r) => r.group === 'ยังไม่จับคู่สิทธิ');
  assert.equal(un.diff.n, 2);
  assert.equal(un.mismatch, true);
});
test('compareTotals tolerance is 0.01', () => {
  const ok = compareTotals({ UC: tot() }, [{ group: 'UC', ...tot({ due: 100.01 }) }]);
  assert.equal(ok[0].mismatch, false);
  const bad = compareTotals({ UC: tot() }, [{ group: 'UC', ...tot({ net: 90.02 }) }]);
  assert.equal(bad[0].mismatch, true);
  assert.deepEqual(compareTotals(null, null), []);
});

test('migrateDoneMsg reads cases and refs from the commit result', () => {
  assert.equal(migrateDoneMsg({ cases: 1200, results: 5, refs: 14 }), 'นำเข้าแล้ว 1,200 ราย, 14 งวด');
  assert.equal(migrateDoneMsg({}), 'นำเข้าแล้ว');
});
test('receiptCaseTable: Thai headers, numbers stay numbers, escaped when rendered', () => {
  const rows = [{ an: '99000001', hn: '9900001', name: '<b>x</b>', right_name: 'UC', group: 'UC', kind: 'CR', due: 100, comp: 120, net: 100, accrued: 20, received: 100, outstanding: 0, status: 'ชำระแล้ว', refs: ['R1', 'R2'] }];
  const t = receiptCaseTable({ pending: false, rows });
  assert.ok(t.headers.every((h) => /[\u0E00-\u0E7F]|^[AH]N$/.test(h)));
  assert.deepEqual(t.headers.slice(6), ['ภาระหนี้', 'ประมาณการชดเชย', 'รับชำระลูกหนี้', 'รับรายได้ค้างรับ', 'งวด']);
  assert.equal(t.rows[0].length, t.headers.length);
  assert.deepEqual(t.rows[0].slice(6), [100, 120, 100, 20, 'R1, R2']);
  assert.equal(t.rows[0][5], 'CR');
  const out = tableHtml(t);
  assert.ok(!out.includes('<b>') && out.includes('&lt;b&gt;'));
  assert.deepEqual(receiptCaseTable({}).rows, []);
  const p = receiptCaseTable({ pending: true, rows: [{ ...rows[0], received: 0, status: 'ค้างชำระ' }] });
  assert.deepEqual(p.headers.slice(8, 10), ['ลูกหนี้รอชำระ', 'รายได้ค้างรับ']);
  assert.deepEqual(p.rows[0].slice(8, 10), [100, 20]);
});

test('receipt report table: cut amounts, or what is pending when the ref is not received (R18)', () => {
  const tot = [{ ar_account: '1102', group: 'UC', n: 3, net: 9, accrued: 8, received: 9, accruedReceived: 8 }];
  const cut = reportTable('receipt', { pending: false, totals: tot });
  assert.deepEqual(cut.headers, ['บัญชี', 'กลุ่ม', 'ราย', 'รับชำระลูกหนี้', 'รับรายได้ค้างรับ']);
  assert.deepEqual(cut.rows[0], ['1102', 'UC', 3, 9, 8]);
  const pend = reportTable('receipt', { pending: true, totals: [{ ...tot[0], received: 0, accruedReceived: 0 }] });
  assert.deepEqual(pend.headers, ['บัญชี', 'กลุ่ม', 'ราย', 'ลูกหนี้รอชำระ', 'รายได้ค้างรับ']);
  assert.deepEqual(pend.rows[0], ['1102', 'UC', 3, 9, 8]);
});

test('receiptTitles: pending ref says not yet received; cut by ref or by receipt', () => {
  const p = receiptTitles({ pending: true, ref: 'R2' });
  assert.match(p.summary, /R2/);
  assert.match(p.summary, /ยังไม่ลงรับเงิน/);
  assert.notEqual(p.cases, 'รายตัวที่ตัดลูกหนี้');
  assert.match(p.cases, /ยังไม่ลงรับเงิน/);
  const r = receiptTitles({ pending: false, ref: 'R1', receipt_no: 'X', received_date: '2026-12-01' });
  assert.match(r.summary, /R1/); assert.match(r.summary, /X/); assert.match(r.summary, /2569/);
  assert.equal(r.cases, 'รายตัวที่ตัดลูกหนี้');
  const q = receiptTitles({ pending: false, receipt_no: 'X', refs: ['R1', 'R3'] });
  assert.match(q.summary, /X/); assert.match(q.summary, /R1, R3/);
});

test('receiptOptions: distinct receipt numbers of received refs, sorted', () => {
  assert.deepEqual(receiptOptions([{ receipt_no: 'B' }, { receipt_no: '' }, { receipt_no: 'A' }, { receipt_no: 'B' }, {}]), ['A', 'B']);
  assert.deepEqual(receiptOptions(null), []);
});

test('reportExportSheets: totals and cases on two sheets when cases are present', () => {
  const table = { headers: ['h'], rows: [[1]] };
  const cases = { headers: ['c'], rows: [[2], [3]] };
  assert.deepEqual(reportExportSheets(table, cases), [{ name: 'สรุป', ...table }, { name: 'รายตัว', ...cases }]);
  assert.deepEqual(reportExportSheets(table, null), [{ name: 'data', ...table }]);
  assert.deepEqual(reportExportSheets(table, { headers: ['c'], rows: [] }), [{ name: 'data', ...table }]);
});

test('exportXlsxSheets writes one sheet per entry', () => {
  const calls = [];
  globalThis.XLSX = { utils: { aoa_to_sheet: (a) => { calls.push(['aoa', a]); return 'ws' + calls.length; }, book_new: () => 'wb', book_append_sheet: (...a) => calls.push(['app', ...a]) }, writeFile: (...a) => calls.push(['write', ...a]) };
  try {
    exportXlsxSheets('f.xlsx', [{ name: 'สรุป', headers: ['h'], rows: [[1]] }, { name: 'รายตัว', headers: ['c'], rows: [[2]] }]);
  } finally { delete globalThis.XLSX; }
  assert.deepEqual(calls, [['aoa', [['h'], [1]]], ['app', 'wb', 'ws1', 'สรุป'], ['aoa', [['c'], [2]]], ['app', 'wb', 'ws3', 'รายตัว'], ['write', 'wb', 'f.xlsx']]);
});

// Spec 6.8.2 names (I3): the old labels must not name these fields anywhere on the pages or in exports.
const SPEC_NAMES = ['ภาระหนี้', 'ประมาณการชดเชย', 'ส่วนสูง', 'ส่วนต่ำ', 'ลูกหนี้รอชำระ', 'รายได้ค้างรับ', 'รับชำระลูกหนี้', 'รับรายได้ค้างรับ', 'ลูกหนี้คงเหลือ', 'รายได้ค้างรับคงเหลือ'];
const OLD_LABELS = /ชดเชยสูง|ชดเชยต่ำ|ชดเชยสุทธิ|รับรู้/;
test('outstanding report shows the setup month in BE (M8)', () => {
  const t = reportTable('outstanding', { rows: [{ group: 'UC', month: '2026-11', n: 1 }, { group: 'UC', month: '', n: 1 }] });
  assert.equal(t.rows[0][1], 'พ.ย. 2569');
  assert.equal(t.rows[1][1], 'ไม่ระบุ');
});
test('outstanding report columns use the spec 6.8.2 names in order', () => {
  const t = reportTable('outstanding', { rows: [] });
  assert.deepEqual(t.headers, ['กลุ่ม', 'เดือนตั้งหนี้', 'ราย', ...SPEC_NAMES]);
});
test('receipts list, migration compare and receipt report carry the spec names only', async () => {
  const { compareHtml } = await import('../../web/js/views/ar-settings.js');
  const refsHtml = refsRowsHtml([ref()], {});
  assert.ok(refsHtml.includes('ลูกหนี้รอชำระ') && refsHtml.includes('รายได้ค้างรับ'));
  const cmp = compareHtml(compareTotals({ UC: tot() }, [{ group: 'UC', ...tot() }]));
  for (const l of ['ภาระหนี้', 'ประมาณการชดเชย', 'ลูกหนี้รอชำระ', 'รับชำระลูกหนี้', 'ลูกหนี้คงเหลือ']) assert.ok(cmp.includes(l), l);
  const all = [refsHtml, cmp, ...['setup', 'outstanding', 'aging', 'receipt', 'adjust'].flatMap((k) => reportTable(k, {}).headers),
    ...receiptCaseTable({ rows: [] }).headers, ...receiptCaseTable({ pending: true, rows: [] }).headers].join('|');
  assert.ok(!OLD_LABELS.test(all), all.match(OLD_LABELS)?.[0]);
});

test('refsRowsHtml: no receive button on a voided ref with no cases (M1)', () => {
  assert.ok(!refsRowsHtml([ref({ n_cases: 0, note: 'ยกเลิกผล' })], { canEdit: true, isAdmin: false }).includes('ref-receive'));
  assert.ok(refsRowsHtml([ref()], { canEdit: true, isAdmin: false }).includes('ref-receive'));
});

test('refsRowsHtml: no void button on a ref with no cases', () => {
  assert.ok(!refsRowsHtml([ref({ n_cases: 0 })], { canEdit: true, isAdmin: true }).includes('ref-void'));
  assert.ok(refsRowsHtml([ref()], { canEdit: true, isAdmin: true }).includes('ref-void'));
});

test('tableHtml formats money columns by column, counts by header', () => {
  const out = tableHtml({ headers: ['บัญชี', 'ราย', 'ภาระหนี้'], rows: [['1102.01', 2, 18000], ['1102.02', 1, 8300.5]] });
  assert.ok(out.includes('฿18,000') || /฿\s?18,000/.test(out));
  assert.ok(/฿\s?8,300\.50/.test(out));
  assert.ok(!out.includes('฿2<') && !out.includes('฿1<'));
  assert.ok(out.includes('>2</td>') && out.includes('>1</td>'));
});

// ---- Task 6: per-register settings, OPD migration ----
const { settingsSections, rightFields } = await import('../../web/js/views/ar-settings.js');
const { foldSheetTotals, migrateFields } = await import('../../web/js/views/ar-opd-migrate.js');
const { typedTemplateFromForm, typedTemplateFormHtml } = await import('../../web/js/ar/opd-forms.js');

test('compareTotals compares only the fields it is given; default is the IPD set', () => {
  const rows = compareTotals({ UC: tot() }, [{ group: 'UC', ...tot({ comp: 99, received: 5 }) }], ['n', 'due', 'net']);
  assert.equal(rows[0].mismatch, false);
  assert.deepEqual(Object.keys(rows[0].sheet), ['n', 'due', 'net']);
  assert.equal(compareTotals({ UC: tot() }, [{ group: 'UC', ...tot({ comp: 99 }) }])[0].mismatch, true);
  assert.equal(compareHtmlOf(rows, ['n', 'due', 'net']).includes('ลูกหนี้คงเหลือ'), false);
});
function compareHtmlOf(rows, fields) { return compareHtmlFn(rows, fields); }
const { compareHtml: compareHtmlFn } = await import('../../web/js/views/ar-settings.js');

test('settingsSections / rightFields per rule', () => {
  assert.deepEqual(settingsSections('IPD'), ['mapping', 'migrate', 'rights', 'source']);
  assert.deepEqual(settingsSections('OPD'), ['mapping', 'migrate', 'rights']);
  assert.deepEqual(rightFields('IPD'), ['cr_right', 'prb_right']);
  assert.deepEqual(rightFields('OPD'), ['cr_right']);
});

test('foldSheetTotals folds rights into MAPPING groups; unmapped rights go to the unmapped group', () => {
  const map = [{ right_name: 'UCS  OP', group: 'UC' }, { right_name: 'UCS2', group: 'UC' }];
  const f = foldSheetTotals({ ' UCS OP ': { n: 2, due: 10 }, UCS2: { n: 1, due: 5.5 }, XX: { n: 3, due: 1 } }, map);
  assert.deepEqual(f.UC, { n: 3, due: 15.5 });
  assert.deepEqual(f['ยังไม่จับคู่สิทธิ'], { n: 3, due: 1 });
});

test('migrateFields: n plus the totals the template mapped', () => {
  assert.deepEqual(migrateFields({ UC: { n: 1, due: 1, outstanding: 2 }, B: { n: 1, net: 3 } }), ['n', 'due', 'net', 'outstanding']);
  assert.deepEqual(migrateFields({}), ['n']);
  // FR4: ชดเชย is compared when the template maps it (spec 6.7.3), in the IPD field order
  assert.deepEqual(migrateFields({ UC: { n: 1, due: 1, comp: 0, net: 2 } }), ['n', 'due', 'comp', 'net']);
});

const { migrateReadWarnHtml, migrateCheckState } = await import('../../web/js/views/ar-opd-migrate.js');

test('C1 migrateCheckState: a row the import leaves out needs the "import anyway" tick even when every group matches', () => {
  const same = [{ group: 'UC', mismatch: false }];
  const clean = { rows: [{}], dropped: { n: 0, setup: 0, rows: [] }, checkGaps: { n: 0, rows: [] }, skipped: 0 };
  assert.deepEqual(migrateCheckState(same, clean), { mismatch: false, msg: 'ยอดทุกกลุ่มตรงกับชีต' });
  const lost = { ...clean, dropped: { n: 3, setup: 1600, rows: [3, 4, 6] }, skipped: 1 };
  const s = migrateCheckState(same, lost);
  assert.equal(s.mismatch, true);
  assert.notEqual(s.msg, 'ยอดทุกกลุ่มตรงกับชีต');
  assert.match(s.msg, /ไม่ได้นำเข้า 3 แถว/);
  assert.equal(migrateCheckState([{ group: 'UC', mismatch: true }], clean).mismatch, true);
  assert.equal(migrateCheckState([{ group: 'UC', mismatch: true }], clean).msg, 'ยอดบางกลุ่มไม่ตรงกับชีต');
});

test('C1 migrateReadWarnHtml: rows left out with their setup amount and sheet rows; check gaps; never an HN', () => {
  const p = { rows: [], skipped: 1, dropped: { n: 25, setup: 1600.5, rows: Array.from({ length: 20 }, (_, i) => i + 3) }, checkGaps: { n: 2, rows: [7, 9] } };
  const out = migrateReadWarnHtml(p);
  assert.ok(out.includes('ไม่ได้นำเข้า 25 แถว ยอดตั้งหนี้ 1,600.50 บาท'), out);
  assert.ok(out.includes('แถวที่ 3, 4, 5') && out.includes('แสดง 20 แถวแรก'));
  assert.ok(out.includes('ไม่มี HN 1 แถว'));
  assert.ok(out.includes('ยืนยันนำเข้าทั้งที่ยอดไม่ตรง'));
  assert.ok(out.includes('2 แถว') && out.includes('แถวที่ 7, 9'));
  assert.equal(migrateReadWarnHtml({ rows: [], skipped: 0, dropped: { n: 0, setup: 0, rows: [] }, checkGaps: { n: 0, rows: [] } }), '');
  assert.equal(migrateReadWarnHtml(undefined), '');
});

test('MIGRATE template form: key, right and setup are required; optional columns are omitted when blank', () => {
  const base = { keyMode: 'hnDateTime', hn: 'HN', date: 'วันที่', time: 'เวลา', right: 'สิทธิ', mSetup: 'ตั้งหนี้' };
  const ok = typedTemplateFromForm('MIGRATE', { ...base, mDue: 'ภาระ', mPaidAmt: 'รับ' });
  assert.equal(ok.error, null);
  assert.deepEqual(ok.spec, { type: 'MIGRATE', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'สิทธิ', setup: 'ตั้งหนี้', due: 'ภาระ', paidAmt: 'รับ' });
  assert.ok(typedTemplateFromForm('MIGRATE', { ...base, time: '' }).error);
  assert.ok(typedTemplateFromForm('MIGRATE', { ...base, right: '' }).error);
  assert.ok(typedTemplateFromForm('MIGRATE', { ...base, mSetup: '' }).error);
  const vn = typedTemplateFromForm('MIGRATE', { ...base, keyMode: 'hnVn', vn: 'VN', vnCol: 'VN2', name: 'ชื่อ' });
  assert.deepEqual(vn.spec.key, { hn: 'HN', vn: 'VN' });
  assert.equal(vn.spec.vn, undefined);
  const form = typedTemplateFormHtml('MIGRATE', ['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ตั้งหนี้'], null);
  assert.match(form, /id="t-msetup"/);
  assert.match(form, /data-type="MIGRATE"/);
});

test('OPD report tables drop the accrued columns and use the OPD labels', () => {
  const h = reportTable('outstanding', { rows: [] }, 'OPD').headers;
  assert.deepEqual(h, ['กลุ่ม', 'เดือนตั้งหนี้', 'ราย', 'ภาระหนี้', 'ประมาณการชดเชย', 'ปรับปรุงลดลูกหนี้', 'ปรับปรุงเพิ่มรายได้และลูกหนี้', 'ลูกหนี้รอชำระ', 'รับชำระลูกหนี้', 'ลูกหนี้คงเหลือ']);
  assert.ok(!h.join().includes('รายได้ค้างรับ'));
  assert.ok(!reportTable('receipt', { pending: false, totals: [] }, 'OPD').headers.join().includes('รายได้ค้างรับ'));
  assert.ok(!reportTable('receipt', { pending: true, totals: [] }, 'OPD').headers.join().includes('รายได้ค้างรับ'));
  assert.ok(!reportTable('setup', { rows: [] }, 'OPD').headers.includes('พ.ร.บ.'));
  assert.ok(reportTable('setup', { rows: [] }).headers.includes('พ.ร.บ.'));
  assert.ok(reportTable('outstanding', { rows: [] }).headers.includes('รายได้ค้างรับ'));
  const rows = reportTable('outstanding', { rows: [{ n: 1, due: 5, high: 2, low: 1, net: 4, received: 3, outstanding: 1 }] }, 'OPD').rows[0];
  assert.equal(rows.length, 10);
  const c = receiptCaseTable({ pending: false, rows: [{ an: '99', due: 1, received: 1 }] }, 'OPD');
  assert.equal(c.headers[0], 'VN');
  assert.ok(!c.headers.join().includes('รายได้ค้างรับ'));
  assert.equal(c.rows[0].length, c.headers.length);
});

test('refsRowsHtml of OPD has no accrued column', () => {
  const r = { ref: '12/69', payer: 'UC', n_cases: 1, total_comp: 5, net: 4, accrued: 0, status: 'รอ' };
  assert.ok(refsRowsHtml([r], {}).includes('รายได้ค้างรับ'));
  assert.ok(!refsRowsHtml([r], { rule: 'OPD' }).includes('รายได้ค้างรับ'));
});
