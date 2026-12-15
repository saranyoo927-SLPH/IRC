import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
globalThis.location = { hash: '#/tlm', hostname: 'example.org' };

const { tlmKpiTiles, tlmStatusBreakdown, tlmMonthlyRows, tlmGroupRows } = await import('../../web/js/views/tlm-dashboard.js');
const { paidCell, statusLabel, renderPatientRows } = await import('../../web/js/views/tlm-patients.js');
const { exportXlsx } = await import('../../web/js/ui/export.js');
const { barChart } = await import('../../web/js/ui/charts.js');

// Synthetic: tlmStats_ over the Task 8 fixture, fy 2570.
const stats = {"totalRecords":6,"totalClaim":1550,"totalPaid":700,"successCount":3,"pendingCount":1,"pendingAmount":300,"errorCCount":1,"errorCAmount":400,"uniquePatientCount":5,"claimCountRate":50,"claimAmountRate":45.16129032258064,"errorCRate":16.666666666666664,"averagePaidPerVisit":116.66666666666667,"averagePaidPerPatient":140,"groupCounts":[{"group":"A","count":3},{"group":"B","count":2},{"group":"ไม่ระบุ","count":1}],"monthly":[{"monthKey":"2026-10","claim":800,"paid":500,"serviceCount":2,"uniquePatientCount":1,"claimRate":62.5},{"monthKey":"2026-11","claim":600,"paid":150,"serviceCount":2,"uniquePatientCount":2,"claimRate":25},{"monthKey":"2026-12","claim":150,"paid":50,"serviceCount":2,"uniquePatientCount":2,"claimRate":33.33333333333333}]};

test('kpi tiles', () => {
  const t = tlmKpiTiles(stats);
  assert.equal(t.length, 8);
  assert.equal(t[0].label, 'อัตราชดเชยตามรายการ');
  assert.equal(t[0].value, '50.0%');
  assert.equal(t[0].sub, 'จ่ายแล้ว 3 จาก 6 รายการ');
  assert.equal(t[1].sub, 'ได้รับ ฿700');
  assert.equal(t[2].value, '1 รายการ'); assert.equal(t[2].sub, 'คอลัมน์ F = #N/A');
  assert.equal(t[3].value, '฿400'); assert.equal(t[3].sub, '1 รายการที่ต้องแก้ไข');
  assert.equal(t[4].sub, 'จำนวนรายการ F = 0 ÷ รายการทั้งหมด');
  assert.equal(t[5].label, 'ผู้ป่วยไม่ซ้ำ'); assert.equal(t[5].sub, 'นับจาก CID / HN / ชื่อผู้ป่วย');
  assert.equal(t[6].sub, 'ยอดชดเชย ÷ จำนวนครั้งบริการ');
  assert.equal(t[7].sub, 'ยอดชดเชย ÷ ผู้ป่วยไม่ซ้ำ');
});

test('kpi tiles with all-zero stats do not throw', () => {
  const z = { totalRecords: 0, totalClaim: 0, totalPaid: 0, successCount: 0, pendingCount: 0, pendingAmount: 0, errorCCount: 0, errorCAmount: 0,
    uniquePatientCount: 0, claimCountRate: 0, claimAmountRate: 0, errorCRate: 0, averagePaidPerVisit: 0, averagePaidPerPatient: 0, groupCounts: [], monthly: [] };
  assert.equal(tlmKpiTiles(z).length, 8);
});

test('status breakdown', () => {
  const b = tlmStatusBreakdown(stats);
  assert.deepEqual(b.map((x) => x.label), ['ได้รับการชดเชยแล้ว', 'รอรับชดเชย', 'ติด C ต้องแก้ไขข้อมูล']);
  assert.deepEqual(b.map((x) => x.count), [3, 1, 1]);
});

test('monthly and group rows', () => {
  const m = tlmMonthlyRows(stats);
  assert.equal(m[0].month, 'ต.ค. 2569');
  assert.equal(m[2].month, 'ธ.ค. 2569');
  assert.equal(m[0].claim, '฿800');
  assert.equal(m[0].rate, '62.5%');
  const g = tlmGroupRows(stats);
  assert.deepEqual(g[0], { group: 'A', count: 3, pct: '50.0' });
  assert.deepEqual(tlmGroupRows({ totalRecords: 0, groupCounts: [{ group: 'A', count: 0 }] })[0].pct, '0.0');
});

test('paidCell and statusLabel', () => {
  assert.equal(paidCell({ paidState: 'PENDING', paid: null }), '#N/A');
  assert.equal(paidCell({ paidState: 'UNKNOWN', paid: null }), '-');
  assert.equal(paidCell({ paidState: 'PAID', paid: 150 }), '฿150');
  assert.equal(paidCell({ paidState: 'PAID', paid: 0 }), '฿0');
  assert.equal(statusLabel({ status: '', paidState: 'ERROR_C' }), 'ติด C');
  assert.equal(statusLabel({ status: 'อนุมัติ', paidState: 'PAID' }), 'อนุมัติ');
  assert.equal(statusLabel({ status: '', paidState: 'PENDING' }), 'รอรับชดเชย');
  assert.equal(statusLabel({ status: '', paidState: 'PAID' }), 'ได้รับชดเชยแล้ว');
  assert.equal(statusLabel({ status: '', paidState: 'UNKNOWN' }), 'ไม่ระบุ');
});

test('patient rows escape sheet text', () => {
  const s = String(renderPatientRows([{ id: 7, cid: '110******0064', hn: '00**64', name: 'นาย <b>x</b> ทดสอบ', ymd: '2026-12-03',
    claim: 50, paid: 50, paidState: 'PAID', status: '', remark: '<img src=x onerror=alert(1)>', item: '' }]));
  assert.ok(!s.includes('<img')); assert.ok(!s.includes('<b>x</b>')); assert.ok(s.includes('03/12/2569'));
});

test('patient rows show - for null/empty values', () => {
  const s = String(renderPatientRows([{ id: 8, cid: '110******0064', hn: null, name: 'x', ymd: '2026-12-03',
    claim: 50, paid: 50, paidState: 'PAID', status: '', remark: null, item: '' }]));
  const cells = s.match(/<td[^>]*>.*?<\/td>/g);
  assert.equal(cells.length, 10);
  assert.equal(cells[2], '<td>-</td>');
  assert.equal(cells[8], '<td>-</td>');
  assert.equal(cells[9], '<td>-</td>');
});

test('exportXlsx and barChart degrade without libraries', () => {
  assert.throws(() => exportXlsx('a.xlsx', ['a'], [[1]]), /ไม่พบไลบรารีส่งออก Excel/);
  assert.equal(barChart({}, { labels: [], series: [] }), null);
  const calls = [];
  globalThis.XLSX = { utils: { aoa_to_sheet: (a) => { calls.push(['aoa', a]); return 'ws'; }, book_new: () => 'wb', book_append_sheet: (...a) => calls.push(['app', ...a]) }, writeFile: (...a) => calls.push(['write', ...a]) };
  exportXlsx('f.xlsx', ['h'], [[1]]);
  delete globalThis.XLSX;
  assert.deepEqual(calls, [['aoa', [['h'], [1]]], ['app', 'wb', 'ws', 'data'], ['write', 'wb', 'f.xlsx']]);
});
