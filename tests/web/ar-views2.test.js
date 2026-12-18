import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { receivePayload, refsRowsHtml } = await import('../../web/js/views/ar-receipts.js');
const { reportTable, receiptCaseTable, tableHtml, REPORT_KINDS } = await import('../../web/js/views/ar-reports.js');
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
  const rc = reportTable('receipt', { totals: [{ ar_account: '1102', group: 'UC', n: 3, net: 9, accrued: 8 }] });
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
  const rows = [{ an: '99000001', hn: '9900001', name: '<b>x</b>', right_name: 'UC', group: 'UC', kind: 'CR', due: 100, comp: 90, net: 80, accrued: 70, received: 0, outstanding: 100 }];
  const t = receiptCaseTable({ rows });
  assert.ok(t.headers.every((h) => /[\u0E00-\u0E7F]|^[AH]N$/.test(h)));
  assert.equal(t.rows[0].length, t.headers.length);
  assert.deepEqual(t.rows[0].slice(6), [100, 90, 80, 70, 0, 100]);
  assert.equal(t.rows[0][5], 'CR');
  const out = tableHtml(t);
  assert.ok(!out.includes('<b>') && out.includes('&lt;b&gt;'));
  assert.deepEqual(receiptCaseTable({}).rows, []);
});
