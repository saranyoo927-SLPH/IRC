import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush } from '../helpers/fake-dom.js';

const dash = await import('../../web/js/views/ct-dashboard.js');
const items = await import('../../web/js/views/ct-items.js');

// Synthetic data only: HN/AN start with 99, no 13-digit numbers.
const SUMMARY = {
  fy: 2570, last_sync_at: '2026-12-23T19:00:00.000Z', ar_changed: false,
  kpi: { items: 7, ct_n: 6, ep_n: 4, cost: 2050000, billed: 3300000, comp: 52000.5, comp_n: 3, waiting_n: 2, no_comp_n: 1 },
  months: [{ month: '2026-10', ct_n: 4, cost: 1000, comp: 500 }, { month: '2026-11', ct_n: 2, cost: 800, comp: 0 }],
  by_main: [{ main_right: 'UC ในCUP', ep_n: 3, ct_n: 5, billed: 9600, cost: 5220, comp_n: 2, comp: 7000, comp_minus_cost: 1780, waiting_n: 1 }],
  by_order: [{ ct_order: 'CT Brain without contrast study', n: 4, unit_cost: 1980, cost: 7920, billed: 12400 }],
  statuses: { AR_PAID: 2, LEGACY: 1, CAPITATION: 0, SELF_PAY: 1, WAIT_REP: 3, AMBIGUOUS: 1, NOT_FOUND: 2 },
  filters: { fys: [2570], months: ['2026-10', '2026-11'], main_rights: ['UC ในCUP'] },
};

async function mountDash(t, { caps = ['view.reports'], summary = SUMMARY, hold } = {}) {
  const calls = [];
  const api = async (action, p) => {
    calls.push([action, p]);
    if (action === 'ct.summary') { if (hold && calls.filter((c) => c[0] === 'ct.summary').length === 1) await hold; return summary; }
    if (action === 'ct.sync') return { ok: true };
    throw new Error(`unexpected ${action}`);
  };
  const dom = installDom({ api, caps });
  t.after(() => dom.uninstall());
  const done = dash.mount(dom.root, { query: { fy: '2570' } });
  return { dom, calls, done, q: (s) => dom.root.querySelector(s), text: () => dom.root.textContent };
}

test('dashboard: no 0 or placeholder figures while loading; KPI, by-main and by-order tables after load', async (t) => {
  let release;
  const hold = new Promise((r) => { release = r; });
  const p = await mountDash(t, { hold });
  await flush();
  assert.match(p.text(), /กำลังโหลด/);
  assert.equal(p.q('.kpi-tile .v'), null, 'no figure while loading');
  assert.doesNotMatch(p.text(), /฿/);
  release(); await p.done; await flush();
  const vals = p.dom.root.querySelectorAll('.kpi-tile .v').map((e) => e.textContent);
  assert.deepEqual(vals, ['6 รายการ', '2.0 ล้าน', '3.3 ล้าน', '฿52,000.50', '2 ราย']);
  assert.match(p.q('.kpi-grid').textContent, /จาก 3 ราย/);
  assert.match(p.q('#ct-by-main').textContent, /UC ในCUP/);
  assert.match(p.q('#ct-by-main').textContent, /฿9,600/);
  assert.match(p.q('#ct-by-order').textContent, /CT Brain without contrast study/);
  assert.match(p.q('#ct-by-order').textContent, /฿1,980/);
});

test('dashboard: last sync line, ar_changed notice, sync button only with ct.import; never-synced text', async (t) => {
  const a = await mountDash(t, { caps: ['view.reports'], summary: { ...SUMMARY, ar_changed: true } });
  await a.done; await flush();
  assert.match(a.q('#ct-syncline').textContent, /ดึงเงินชดเชยล่าสุด 24\/12\/2569 02:00/);
  assert.match(a.q('#ct-notice').textContent, /ทะเบียนลูกหนี้เปลี่ยน/);
  assert.equal(a.q('#ct-sync'), null);
  a.dom.uninstall();

  const b = await mountDash(t, { caps: ['view.reports', 'ct.import'], summary: { ...SUMMARY, last_sync_at: '' } });
  await b.done; await flush();
  assert.equal(b.q('#ct-syncline').textContent, 'ยังไม่เคยดึงเงินชดเชย');
  assert.equal(b.q('#ct-notice').textContent, '');
  b.q('#ct-sync').click();
  await flush();
  assert.ok(b.calls.some((c) => c[0] === 'ct.sync'));
  assert.equal(b.calls.filter((c) => c[0] === 'ct.summary').length >= 2, true, 'reloaded after the sync');
});

test('dashboard: status counts link to #/ct/items?status=… only with view.individual; filter reload', async (t) => {
  const a = await mountDash(t, { caps: ['view.reports', 'view.individual'] });
  await a.done; await flush();
  const links = a.dom.root.querySelectorAll('#ct-statuses a');
  assert.equal(links.length, 7);
  assert.equal(links[4].getAttribute('href'), '#/ct/items?fy=2570&status=WAIT_REP');
  assert.match(links[4].textContent, /รอ REP 3/);
  a.q('#ct-type').value = 'IP'; fire(a.q('#ct-type'), 'change'); await flush();
  const last = a.calls.filter((c) => c[0] === 'ct.summary').at(-1)[1];
  assert.equal(last.type, 'IP');
  assert.equal(last.fy, 2570);
  assert.match(a.dom.root.querySelectorAll('#ct-statuses a')[4].getAttribute('href'), /type=IP&status=WAIT_REP/);
  a.dom.uninstall();

  const b = await mountDash(t, { caps: ['view.reports'] });
  await b.done; await flush();
  assert.equal(b.dom.root.querySelectorAll('#ct-statuses a').length, 0);
  assert.equal(b.dom.root.querySelectorAll('#ct-statuses .status-link').length, 7);
  assert.match(b.q('#ct-statuses').textContent, /ไม่พบในทะเบียนลูกหนี้ 2/);
});

test('ctMoneyTile: millions with one decimal, null stays a dash, never 0', () => {
  assert.equal(dash.ctMoneyTile(2000000), '2.0 ล้าน');
  assert.equal(dash.ctMoneyTile(999999.5), '฿999,999.50');
  assert.doesNotMatch(dash.ctMoneyTile(999999.5), /ล้าน/);
  assert.doesNotMatch(dash.ctMoneyTile(null), /0/);
  assert.equal(dash.ctMoneyTile(undefined), dash.ctMoneyTile(null));
});

const ROW = (ep, extra = {}) => ({
  ep, type: 'IP', hn: '99****1', first_date: '2026-10-03', month: '2026-10', ct_n: 2, ct_billed: 9600, ct_cost: 5220, main_right: 'UC ในCUP', billing: 'เรียกเก็บได้', right_name: 'UC', status: 'AR_PAID',
  comp: 8000, total: 12000, diff: -1600, comp_minus_cost: 2780, total_minus_cost: 6780, net: -4000, cost_missing: false, zero_price: false,
  items: [{ order: 'CT Brain without contrast study', date: '2026-10-03', time: '10:15:00', qty: 1, price: 3100, billed: 3100, cost: 1980 }, { order: 'CT Chest with contrast', date: '2026-10-04', time: '09:00:00', qty: 1, price: 6500, billed: 6500, cost: null }],
  ...extra,
});

async function mountItems(t, { caps = ['view.reports', 'view.individual'], pages = {}, query = { fy: '2570' } } = {}) {
  const calls = [];
  const api = async (action, p) => {
    calls.push([action, p]);
    if (action === 'ct.items') return p.all ? { total: 2, page: 1, pageSize: 100, rows: [ROW('990000001'), ROW('990000002', { comp: null, comp_minus_cost: null, total: null, status: 'WAIT_REP' })] } : (pages[p.page || 1] || { total: 2, page: 1, pageSize: 100, rows: [ROW('990000001')] });
    if (action === 'audit.export') return {};
    throw new Error(`unexpected ${action}`);
  };
  const dom = installDom({ api, caps });
  t.after(() => dom.uninstall());
  await items.mount(dom.root, { query });
  await flush();
  return { dom, calls, q: (s) => dom.root.querySelector(s) };
}

test('items: expanding a row shows its CT items; paging moves to page 2', async (t) => {
  const p = await mountItems(t, { pages: {
    1: { total: 150, page: 1, pageSize: 100, rows: [ROW('990000001')] },
    2: { total: 150, page: 2, pageSize: 100, rows: [ROW('990000077')] },
  } });
  assert.equal(p.dom.root.querySelectorAll('.ct-detail').length, 0);
  const tg = p.q('.ct-toggle');
  assert.equal(tg.getAttribute('aria-expanded'), 'false');
  tg.click(); await flush();
  assert.equal(p.q('.ct-toggle').getAttribute('aria-expanded'), 'true');
  const d = p.q('.ct-detail').textContent;
  assert.match(d, /CT Brain without contrast study/);
  assert.match(d, /CT Chest with contrast/);
  assert.match(d, /03\/10\/2569 10:15/);
  assert.match(d, /—/, 'unknown cost is a dash, not 0');
  p.q('[data-pg="1"]').click(); await flush();
  assert.equal(p.calls.filter((c) => c[0] === 'ct.items').at(-1)[1].page, 2);
  assert.match(p.q('#ci-table').textContent, /990000077/);
});

test('items: export calls audit.export first with module ct.items, then writes two sheets; the CT sheet has no compensation column', async (t) => {
  const p = await mountItems(t);
  const order = [];
  let written = null;
  const origApi = p.calls;
  globalThis.XLSX = {
    utils: { book_new: () => ({ sheets: [] }), aoa_to_sheet: (aoa) => aoa, book_append_sheet: (wb, ws, name) => wb.sheets.push({ name, aoa: ws }) },
    writeFile: (wb, name) => { order.push('write'); written = { wb, name }; },
  };
  p.q('#ct-export').click(); await flush();
  const seq = origApi.map((c) => c[0]);
  assert.ok(seq.indexOf('audit.export') > seq.lastIndexOf('ct.items'), 'items fetched, then audit');
  const audit = origApi.find((c) => c[0] === 'audit.export')[1];
  assert.deepEqual(audit, { module: 'ct.items', rowCount: 2, masked: true });
  assert.equal(origApi.filter((c) => c[0] === 'ct.items').at(-1)[1].all, true);
  assert.deepEqual(order, ['write']);
  const [ep, it] = written.wb.sheets;
  assert.deepEqual([ep.name, it.name], ['รายแอดมิท', 'รายการ CT']);
  assert.equal(ep.aoa.length, 3);
  assert.equal(it.aoa.length, 1 + 4, 'one row per CT item');
  assert.ok(!it.aoa[0].some((h) => /ชดเชย|ค่าใช้จ่าย|สุทธิ/.test(h)));
  assert.ok(ep.aoa[0].includes('ชดเชย'));
  assert.equal(ep.aoa[1][1], '990000001');
  assert.equal(ep.aoa[2][ep.aoa[0].indexOf('ชดเชย')], null, 'unknown compensation stays empty, not 0');
});

test('items: filters and search are sent to ct.items; query status preselects the filter', async (t) => {
  const p = await mountItems(t, { caps: ['view.reports', 'view.individual', 'view.hn'], query: { fy: '2570', status: 'WAIT_REP', main: 'จ่ายตรง', type: 'OP', month: '2026-11' } });
  const first = p.calls.find((c) => c[0] === 'ct.items')[1];
  assert.equal(first.status, 'WAIT_REP');
  assert.equal(first.main_right, 'จ่ายตรง');
  assert.equal(first.type, 'OP');
  assert.equal(first.month, '2026-11');
  assert.equal(first.fy, 2570);
  assert.equal(p.q('#ci-status').value, 'WAIT_REP');
  assert.equal(p.q('#ci-mask').textContent, '');
  p.q('#ci-q').value = '990000001';
  p.q('#ci-below').click(); p.q('#ci-zero').click(); p.q('#ci-nocost').click();
  p.q('#ci-status').value = '';
  fire(p.q('#ct-form'), 'submit'); await flush();
  const last = p.calls.filter((c) => c[0] === 'ct.items').at(-1)[1];
  assert.equal(last.q, '990000001');
  assert.equal(last.below_cost, true);
  assert.equal(last.zero_price, true);
  assert.equal(last.no_cost, true);
  assert.equal(last.status, '');
  assert.equal(last.page, 1);
});

test('items: changing the fiscal year does not apply until ค้นหา; export and paging keep the applied filters', async (t) => {
  const p = await mountItems(t, { query: { fy: '2570', month: '2026-11' }, pages: {
    1: { total: 150, page: 1, pageSize: 100, rows: [ROW('990000001')] },
    2: { total: 150, page: 2, pageSize: 100, rows: [ROW('990000077')] },
  } });
  globalThis.XLSX = { utils: { book_new: () => ({}), aoa_to_sheet: (a) => a, book_append_sheet: () => {} }, writeFile: () => {} };
  const itemCalls = () => p.calls.filter((c) => c[0] === 'ct.items').map((c) => c[1]);
  p.q('#ci-fy').value = '2569'; fire(p.q('#ci-fy'), 'change'); await flush();
  assert.match(p.q('#ci-month').textContent, /ต.ค. 2568/, 'month choices follow the picked year');
  p.q('[data-pg="1"]').click(); await flush();
  p.q('#ct-export').click(); await flush();
  const before = itemCalls();
  assert.equal(before.length, 3);
  assert.ok(before.every((c) => c.fy === 2570 && c.month === '2026-11'), 'still the applied year and month');
  assert.equal(before.at(-1).all, true);
  assert.equal(before.at(-2).page, 2);
  fire(p.q('#ct-form'), 'submit'); await flush();
  const after = itemCalls().at(-1);
  assert.equal(after.fy, 2569);
  assert.equal(after.month, '');
  assert.equal(after.page, 1);
});
