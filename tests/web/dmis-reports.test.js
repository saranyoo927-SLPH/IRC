import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { SUMMARY_HEADERS, summaryExportRows, filterReps } = await import('../../web/js/views/dmis-summary.js');
const { ITEM_HEADERS, collectDmisItems, itemExportRows, repFilterError, itemsExportName } = await import('../../web/js/views/dmis-items.js');

const rep = (over = {}) => ({
  rep_no: 'DMTB69103100115', fund: 'DMTB', period: '6910001', rep_date: '2026-10-31',
  normal_claim_n: 3, normal_claim: 420, normal_pay_n: 2, normal_pay: 320, normal_deny_n: 1, normal_deny: 100,
  appeal_orig_claim_n: 0, appeal_orig_claim: 0, appeal_orig_pay_n: 0, appeal_orig_pay: 0,
  appeal_new_claim_n: 0, appeal_new_claim: 0, appeal_new_pay_n: 0, appeal_new_pay: 0,
  appeal_add_n: 1, appeal_add: 50, appeal_recall_n: 0, appeal_recall: 0, pct: 76.19, netPay: 370, ...over,
});

test('summaryExportRows: BE date, numbers, appeal columns', () => {
  const [row] = summaryExportRows([rep()]);
  assert.equal(row.length, SUMMARY_HEADERS.length);
  assert.equal(row[0], 'DMTB69103100115');
  assert.equal(row[3], '31/10/2569');
  assert.equal(row[5], 420);
  assert.equal(typeof row[5], 'number');
  assert.equal(row[row.length - 2], 76.19);
  assert.equal(row[row.length - 1], 370);
  assert.equal(SUMMARY_HEADERS.slice(0, 4).join('|'), 'เลข REP|กองทุน|งวด|วันที่ REP');
  assert.equal(SUMMARY_HEADERS.length, 4 + 6 + 12 + 2);
  assert.ok(SUMMARY_HEADERS[10].startsWith('ข้อมูลอุทธรณ์'));
});

test('summaryExportRows: missing numbers stay empty, not zero', () => {
  const [row] = summaryExportRows([rep({ pct: null, netPay: null })]);
  assert.equal(row[row.length - 2], '');
  assert.equal(row[row.length - 1], '');
});

test('filterReps: text on rep_no and period', () => {
  const rows = [rep(), rep({ rep_no: 'DKTP69113000050', period: '6911001' })];
  assert.equal(filterReps(rows, 'dktp').length, 1);
  assert.equal(filterReps(rows, '6910001').length, 1);
  assert.equal(filterReps(rows, '').length, 2);
});

const fakeApi = (total, maskedFor = () => true) => {
  const calls = [];
  const fn = async (action, params, opts) => {
    calls.push({ action, params: { ...params }, opts });
    await Promise.resolve();
    return { data: { rows: [{ trans_id: 'T' + params.page }], total, page: params.page, pageSize: 100 }, meta: { masked: maskedFor(params.page) } };
  };
  fn.calls = calls;
  return fn;
};

test('collectDmisItems: snapshots filter and fetches every page', async () => {
  const api = fakeApi(250);
  const filter = { fund: 'DMTB', fy: '2569', rep: 'R1', status: '', code: '', right: '', item: 'ยา', from: '', to: '', q: 'abc' };
  const p = collectDmisItems(api, filter);
  filter.q = 'CHANGED'; filter.rep = 'OTHER'; filter.item = 'CHANGED'; // caller mutates while waiting
  const out = await p;
  assert.equal(api.calls.length, 3);
  assert.deepEqual(api.calls.map((c) => c.params.page), [1, 2, 3]);
  for (const c of api.calls) { assert.equal(c.action, 'dmis.items'); assert.equal(c.params.q, 'abc'); assert.equal(c.params.fy, '2569'); assert.equal(c.params.rep, 'R1'); assert.equal(c.params.item, 'ยา'); assert.equal(c.opts.withMeta, true); }
  assert.equal(out.rows.length, 3);
  assert.equal(out.total, 250);
  assert.equal(out.masked, true);
});

test('collectDmisItems: refuses above maxPages after the first call', async () => {
  const api = fakeApi(5100);
  await assert.rejects(collectDmisItems(api, { fund: 'DMTB' }, { maxPages: 50 }), /มากเกินไป/);
  assert.equal(api.calls.length, 1);
});

test('collectDmisItems: masked false if any page unmasked', async () => {
  const api = fakeApi(250, (page) => page !== 2);
  const out = await collectDmisItems(api, { fund: 'DMTB' });
  assert.equal(out.masked, false);
});

test('itemExportRows keeps masked values as given and converts date to BE', () => {
  const [row] = itemExportRows([{ rep_no: 'R', trans_id: 'T1', pid: '900******0029', name: 'ส****', hn: '12***', an: '', right: 'UCS',
    service_date: '2026-10-05', item: 'x', claim: 100, pay: 80, deny: 20, add: 0, recall: 0, status: 'ไม่ชดเชย', deny_code: 'TB104', stm_note: 'n' }]);
  assert.equal(row.length, ITEM_HEADERS.length);
  assert.ok(row.includes('900******0029'));
  assert.ok(row.includes('ส****'));
  assert.ok(row.includes('05/10/2569'));
  assert.ok(row.includes(100));
});

test('items page: REP filter accepts only a REP number; the export name carries the year only when one is picked', () => {
  assert.equal(repFilterError(''), '');
  assert.equal(repFilterError('DMTB69091500001'), '');
  assert.equal(repFilterError('9000000000001'), 'เลข REP ไม่ถูกต้อง');
  assert.equal(repFilterError('นายทดสอบ'), 'เลข REP ไม่ถูกต้อง');
  assert.equal(itemsExportName('DMTB'), 'dmis-items-DMTB.xlsx');
  assert.equal(itemsExportName('DMTB', '2569'), 'dmis-items-DMTB-2569.xlsx');
});
