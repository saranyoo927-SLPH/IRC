import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush, xlsxFile } from '../helpers/fake-dom.js';

const dash = await import('../../web/js/views/ct-dashboard.js');
const items = await import('../../web/js/views/ct-items.js');
const imp = await import('../../web/js/views/ct-import.js');
const settings = await import('../../web/js/views/ct-settings.js');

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

test('dashboard: the ยังรอเงิน tile links to the WAITING list only with view.individual', async (t) => {
  const a = await mountDash(t, { caps: ['view.reports', 'view.individual'] });
  await a.done; await flush();
  const link = a.dom.root.querySelectorAll('.kpi-grid a')[0];
  assert.equal(a.dom.root.querySelectorAll('.kpi-grid a').length, 1);
  assert.equal(link.getAttribute('href'), '#/ct/items?fy=2570&status=WAITING');
  assert.match(link.textContent, /ยังรอเงิน/);
  a.dom.uninstall();
  const b = await mountDash(t, { caps: ['view.reports'] });
  await b.done; await flush();
  assert.equal(b.dom.root.querySelectorAll('.kpi-grid a').length, 0);
  assert.match(b.q('.kpi-grid').textContent, /ยังรอเงิน/);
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
  assert.equal(ep.aoa[1][0], 1);
  assert.equal(ep.aoa[1][2], '990000001');
  assert.equal(ep.aoa[2][ep.aoa[0].indexOf('ชดเชย')], null, 'unknown compensation stays empty, not 0');
});

test('items: ยังรอเงิน is a status option; a WAITING route preselects it and sends WAITING', async (t) => {
  const p = await mountItems(t, { query: { fy: '2570', status: 'WAITING' } });
  const opt = p.dom.root.querySelectorAll('#ci-status option').find((o) => o.value === 'WAITING');
  assert.ok(opt);
  assert.equal(opt.textContent, 'ยังรอเงิน');
  assert.equal(p.q('#ci-status').value, 'WAITING');
  assert.equal(p.calls.find((c) => c[0] === 'ct.items')[1].status, 'WAITING');
});

test('items: the sync button shows only with ct.import, calls ct.sync, then reloads the list', async (t) => {
  const a = await mountItems(t);
  assert.equal(a.q('#ct-sync'), null);
  a.dom.uninstall();
  const calls = [];
  const api = async (action, p) => { calls.push(action); if (action === 'ct.items') return { total: 1, page: 1, pageSize: 100, rows: [ROW('990000001')] }; if (action === 'ct.sync') return { ok: true }; throw new Error(action); };
  const dom = installDom({ api, caps: ['view.reports', 'view.individual', 'ct.import'] });
  t.after(() => dom.uninstall());
  await items.mount(dom.root, { query: { fy: '2570' } }); await flush();
  const btn = dom.root.querySelector('#ct-sync');
  assert.ok(btn);
  assert.match(btn.textContent, /ดึงเงินชดเชยล่าสุด/);
  btn.click(); await flush();
  assert.deepEqual(calls, ['ct.items', 'ct.sync', 'ct.items']);
});

test('items: rows whose masked AN/VN collide expand independently; the exports carry a ลำดับ per admission', async (t) => {
  const A = ROW('69*****45', { hn: '99****1' }), B = ROW('69*****45', { hn: '99****2', items: [{ order: 'CT Knee', date: '2026-10-09', time: '08:00:00', qty: 1, price: 1, billed: 1, cost: 1 }] });
  const p = await mountItems(t, { pages: { 1: { total: 2, page: 1, pageSize: 100, rows: [A, B] } } });
  p.dom.root.querySelectorAll('.ct-toggle')[1].click(); await flush();
  const toggles = p.dom.root.querySelectorAll('.ct-toggle');
  assert.deepEqual(toggles.map((b) => b.getAttribute('aria-expanded')), ['false', 'true']);
  assert.equal(p.dom.root.querySelectorAll('.ct-detail').length, 1);
  assert.match(p.q('.ct-detail').textContent, /CT Knee/);
  const [ep, it] = items.ctExportSheets([A, B]);
  assert.equal(ep.headers[0], 'ลำดับ');
  assert.equal(it.headers[0], 'ลำดับ');
  assert.deepEqual(ep.rows.map((r) => r[0]), [1, 2]);
  assert.deepEqual(it.rows.map((r) => r[0]), [1, 1, 2]);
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

// ---- import page ----
const HEAD = ['ประเภท', 'วันที่', 'HN', 'AN/VN', 'CID', 'ชื่อ-สกุล', 'Age', 'CT order', 'จำนวน', 'ราคา', 'เรียกเก็บ', 'สิทธิ'];
const CID = '1234567890', NAME = 'สมมุติ ทดสอบ', AGE = 77;
const FILE_ROWS = [HEAD,
  ['IP', '2026-11-05', '990001', '990000001', CID, NAME, AGE, 'CT Brain without contrast study', 1, 3000, 3000, 'UC ในCUP'],
  ['OP', '2026-11-06', '990002', '690105103000', CID, NAME, AGE, 'CT Brain without contrast study', 1, 3000, 3000, 'UC ในCUP'],
  ['IP', 'วันไม่ถูก', '990003', '990000003', CID, NAME, AGE, 'CT Brain without contrast study', 1, 3000, 3000, 'UC ในCUP']];
const PREVIEW = {
  byType: { IP: { n: 1, min: '2025-10-01', max: '2026-12-23', replaced: 4 }, OP: { n: 1, min: '2025-10-01', max: '2026-12-22', replaced: 0 } },
  legacy: { n: 12 },
  rights: { add: 2, conflicts: ['สิทธิซ้ำ'], unknown: [{ right_name: 'สิทธิใหม่ A', n: 3 }] },
  costs: { add: 1, conflicts: [], missing: [{ ct_order: 'CT Chest', n: 4 }] },
};

async function mountImport(t, { rows = FILE_ROWS, handler = {} } = {}) {
  const calls = [];
  const api = async (action, p) => {
    calls.push([action, p]);
    if (handler[action]) return handler[action](p);
    if (action === 'ct.import.preview') return PREVIEW;
    if (action === 'ct.import.commit') return { ...PREVIEW, importId: 'i1', sync: { ok: true, episodes: 5 } };
    if (action === 'ct.sync') return { ok: true, episodes: 5 };
    throw new Error(`unexpected ${action}`);
  };
  const dom = installDom({ api, caps: ['ct.import'] });
  t.after(() => dom.uninstall());
  await imp.mount(dom.root);
  const q = (s) => dom.root.querySelector(s);
  const pick = async (file) => { const i = q('#ci-file'); i.files = [file]; fire(i, 'change'); await flush(); };
  return { dom, calls, q, pick, text: () => dom.root.textContent, file: () => xlsxFile('CT.xlsx', { Sheet1: rows }) };
}

test('import: unknown file shows ไม่รู้จักไฟล์นี้ and the missing headers; no api call', async (t) => {
  const p = await mountImport(t);
  await p.pick(xlsxFile('x.xlsx', { Sheet1: [['HN', 'อะไรก็ไม่รู้']] }));
  assert.match(p.text(), /ไม่รู้จักไฟล์นี้/);
  assert.match(p.text(), /AN\/VN/);
  assert.equal(p.calls.length, 0);
  assert.equal(p.q('#ci-commit'), null);
});

test('import: preview lists per-type rows, ranges (B.E.), replaced rows, legacy count, unknown rights, missing costs, row errors (แถวที่ n)', async (t) => {
  const p = await mountImport(t);
  assert.match(p.text(), /ดึงรายงาน CT จาก HOSxP ตามวันที่ทำ CT/);
  await p.pick(p.file());
  const box = p.q('#ci-preview').textContent;
  assert.match(box, /CT\.xlsx/);
  assert.match(box, /Sheet1/);
  assert.match(box, /IP\s*1 แถว\s*ช่วง 01\/10\/2568–23\/12\/2569\s*แทนที่แถวเดิม 4 แถว/);
  assert.match(box, /OP\s*1 แถว\s*ช่วง 01\/10\/2568–22\/12\/2569\s*แทนที่แถวเดิม 0 แถว/);
  assert.match(box, /ยอดชดเชยจากไฟล์เดิม 12 ราย/);
  assert.match(box, /สิทธิใหม่ A/);
  assert.match(box, /สิทธิซ้ำ/);
  assert.match(box, /CT Chest/);
  assert.match(box, /แถวที่ 4: วันที่อ่านไม่ได้/);
  assert.match(box, /แถวที่อ่านไม่ได้ 1 แถว/);
  assert.ok(p.q('#ci-commit'));
});

test('import: with row errors the preview warns that error rows are skipped and old rows in the range are still replaced; no warning without errors', async (t) => {
  const p = await mountImport(t);
  await p.pick(p.file());
  assert.match(p.q('#ci-preview').textContent, /แถวที่มีข้อผิดพลาดจะไม่ถูกนำเข้า แต่แถวเดิมที่เก็บไว้ในประเภทและช่วงวันที่เดียวกันยังถูกแทนที่/);
  const q = await mountImport(t, { rows: [HEAD, FILE_ROWS[1]] });
  await q.pick(q.file());
  assert.ok(q.q('#ci-commit'));
  assert.doesNotMatch(q.q('#ci-preview').textContent, /ยังถูกแทนที่/);
});

test('import: more than 20 row errors lists the first 20 and counts the rest', async (t) => {
  const bad = Array.from({ length: 25 }, (_, i) => ['IP', 'ไม่ใช่วัน', '990001', `9900000${String(i).padStart(2, '0')}`, CID, NAME, AGE, 'CT Brain without contrast study', 1, 1, 1, 'UC']);
  const p = await mountImport(t, { rows: [HEAD, FILE_ROWS[1], ...bad] });
  await p.pick(p.file());
  const items = p.dom.root.querySelectorAll('#ci-errors li');
  assert.equal(items.length, 20);
  assert.match(p.q('#ci-preview').textContent, /และอีก 5 แถว/);
});

test('import: the rows sent to ct.import.preview / commit carry no CID, name or age', async (t) => {
  const p = await mountImport(t);
  await p.pick(p.file());
  p.q('#ci-commit').click(); await flush();
  const sent = p.calls.filter((c) => c[0].startsWith('ct.import'));
  assert.deepEqual(sent.map((c) => c[0]), ['ct.import.preview', 'ct.import.commit']);
  assert.deepEqual(sent[0][1], sent[1][1], 'commit sends the same rows as preview');
  assert.equal(sent[0][1].fileName, 'CT.xlsx');
  assert.equal(sent[0][1].sheet, 'Sheet1');
  assert.equal(sent[0][1].rows.length, 2);
  const json = JSON.stringify(sent);
  for (const v of [CID, NAME, String(AGE)]) assert.ok(!json.includes(v), `${v} must not be sent`);
  for (const k of ['cid', 'name', 'age', 'pid']) assert.ok(sent[0][1].rows.every((r) => !(k in r)));
});

test('import: commit success with sync ok; sync failure shows นำเข้าแล้ว แต่ดึงเงินชดเชยไม่สำเร็จ and a sync button', async (t) => {
  const a = await mountImport(t);
  await a.pick(a.file());
  a.q('#ci-commit').click(); await flush();
  assert.match(a.q('#ci-result').textContent, /นำเข้าแล้ว/);
  assert.doesNotMatch(a.q('#ci-result').textContent, /ไม่สำเร็จ/);
  assert.equal(a.q('#ci-sync'), null);
  assert.equal(a.q('#ci-preview').textContent.trim(), '', 'preview cleared after commit');
  a.dom.uninstall();

  const b = await mountImport(t, { handler: { 'ct.import.commit': () => ({ ...PREVIEW, importId: 'i2', sync: { ok: false, message: 'ระบบไม่ว่าง' } }) } });
  await b.pick(b.file());
  b.q('#ci-commit').click(); await flush();
  assert.match(b.q('#ci-result').textContent, /นำเข้าแล้ว แต่ดึงเงินชดเชยไม่สำเร็จ/);
  assert.match(b.q('#ci-result').textContent, /ระบบไม่ว่าง/);
  b.q('#ci-sync').click(); await flush();
  assert.ok(b.calls.some((c) => c[0] === 'ct.sync'));
  assert.match(b.q('#ci-result').textContent, /ดึงเงินชดเชยแล้ว/);
  assert.equal(b.q('#ci-sync'), null);
});

test('import: a commit backend error is shown and the preview stays', async (t) => {
  const p = await mountImport(t, { handler: { 'ct.import.commit': () => { throw new Error('แถวที่ 3: สิทธิว่าง'); } } });
  await p.pick(p.file());
  p.q('#ci-commit').click(); await flush();
  assert.match(p.q('#ci-msg').textContent, /แถวที่ 3: สิทธิว่าง/);
  assert.ok(p.q('#ci-commit'));
});

test('import: cancel clears the preview; a file with no usable rows shows ไม่พบแถวข้อมูลที่นำเข้าได้', async (t) => {
  const p = await mountImport(t);
  await p.pick(p.file());
  p.q('#ci-cancel').click(); await flush();
  assert.equal(p.q('#ci-commit'), null);
  assert.equal(p.q('#ci-preview').textContent.trim(), '');
  const before = p.calls.length;
  await p.pick(xlsxFile('e.xlsx', { Sheet1: [HEAD] }));
  assert.match(p.text(), /ไม่พบแถวข้อมูลที่นำเข้าได้/);
  assert.equal(p.calls.length, before, 'no api call');
  assert.equal(p.q('#ci-commit'), null);
});

// ---- settings page ----
const SETTINGS = {
  rights: [{ right_name: 'สิทธิ ก', main_right: 'UC ในCUP', billing: 'เหมาจ่ายรายหัวใน CUP' }, { right_name: 'สิทธิ ข', main_right: 'จ่ายตรง', billing: 'เรียกเก็บได้' }],
  costs: [{ ct_order: 'CT Brain', cost: 1980, from_date: '' }, { ct_order: 'CT Chest', cost: 2200, from_date: '2026-01-01' }],
  missing_rights: [{ right_name: 'สิทธิใหม่', n: 6 }], missing_costs: [{ ct_order: 'CT Abdomen', n: 3 }], right_mixed_n: 0,
  main_rights: ['UC ในCUP', 'UC นอกCUP', 'จ่ายตรง', 'ประกันสังคม', 'พรบ.', 'ชำระเงินเอง'],
  billings: ['เหมาจ่ายรายหัวใน CUP', 'UC ในเครือข่ายจ.ร้อยเอ็ด', 'เรียกเก็บได้'],
};

async function mountSettings(t, { save } = {}) {
  const calls = [];
  const api = async (action, p) => {
    calls.push([action, p]);
    if (action === 'ct.settings.get') return SETTINGS;
    if (action === 'ct.settings.save') return save ? save(p) : { rights: 3, costs: 2 };
    throw new Error(`unexpected ${action}`);
  };
  const dom = installDom({ api, caps: ['admin'] });
  t.after(() => dom.uninstall());
  await settings.mount(dom.root);
  await flush();
  return { dom, calls, q: (s) => dom.root.querySelector(s), all: (s) => dom.root.querySelectorAll(s), text: () => dom.root.textContent };
}

test('settings: edit a right main/billing, add and delete a cost row, save sends the whole tables; missing bars show counts', async (t) => {
  const p = await mountSettings(t);
  assert.match(p.q('#cs-missing-rights').textContent, /1 ชื่อ/);
  assert.match(p.q('#cs-missing-rights').textContent, /สิทธิใหม่ \(6 รายการ\)/);
  assert.match(p.q('#cs-missing-costs').textContent, /1 ชนิด/);
  assert.match(p.q('#cs-missing-costs').textContent, /CT Abdomen \(3 รายการ\)/);
  assert.equal(p.all('#cs-rights tbody tr').length, 3, 'two saved + one missing');
  const mains = p.all('.cs-main');
  mains[0].value = 'พรบ.'; fire(mains[0], 'change');
  // fill the missing right
  mains[2].value = 'ชำระเงินเอง'; fire(mains[2], 'change');
  const bills = p.all('.cs-billing');
  bills[2].value = 'เรียกเก็บได้'; fire(bills[2], 'change');
  // delete the first cost row, add a new one
  p.all('.cs-cost-del')[0].click();
  p.q('#cs-cost-add').click();
  const orders = p.all('.cs-cost-order'), amounts = p.all('.cs-cost-amount'), dates = p.all('.cs-cost-date');
  assert.equal(orders.length, 2);
  orders[1].value = 'CT Abdomen'; fire(orders[1], 'input');
  amounts[1].value = '2500.5'; fire(amounts[1], 'input');
  dates[1].value = '2026-12-01'; fire(dates[1], 'input');
  p.q('#cs-save').click(); await flush();
  const save = p.calls.find((c) => c[0] === 'ct.settings.save')[1];
  assert.deepEqual(save.rights, [
    { right_name: 'สิทธิ ก', main_right: 'พรบ.', billing: 'เหมาจ่ายรายหัวใน CUP' },
    { right_name: 'สิทธิ ข', main_right: 'จ่ายตรง', billing: 'เรียกเก็บได้' },
    { right_name: 'สิทธิใหม่', main_right: 'ชำระเงินเอง', billing: 'เรียกเก็บได้' }]);
  assert.deepEqual(save.costs, [{ ct_order: 'CT Chest', cost: 2200, from_date: '2026-01-01' }, { ct_order: 'CT Abdomen', cost: 2500.5, from_date: '2026-12-01' }]);
  assert.match(p.q('#cs-msg').textContent, /บันทึกแล้ว/);
});

test('settings: a cost typed as "1,980" is sent as 1980', async (t) => {
  const p = await mountSettings(t);
  const mains = p.all('.cs-main');
  mains[2].value = 'ชำระเงินเอง'; fire(mains[2], 'change');
  p.all('.cs-billing')[2].value = 'เรียกเก็บได้'; fire(p.all('.cs-billing')[2], 'change');
  const a = p.all('.cs-cost-amount');
  a[0].value = ' 1,980 '; fire(a[0], 'input');
  a[1].value = '2 200.50'; fire(a[1], 'input');
  p.q('#cs-save').click(); await flush();
  const save = p.calls.find((c) => c[0] === 'ct.settings.save')[1];
  assert.deepEqual(save.costs.map((c) => c.cost), [1980, 2200.5]);
});

test('settings: after a successful save the settings are fetched again so the missing bars update', async (t) => {
  let n = 0;
  const calls = [];
  const api = async (action, p) => {
    calls.push(action);
    if (action === 'ct.settings.get') return ++n === 1 ? SETTINGS : { ...SETTINGS, missing_rights: [], missing_costs: [], right_mixed_n: 0 };
    if (action === 'ct.settings.save') return { rights: 3, costs: 2 };
    throw new Error(action);
  };
  const dom = installDom({ api, caps: ['admin'] });
  t.after(() => dom.uninstall());
  await settings.mount(dom.root); await flush();
  const q = (s) => dom.root.querySelector(s);
  assert.ok(q('#cs-missing-rights') && q('#cs-missing-costs'));
  const mains = dom.root.querySelectorAll('.cs-main');
  mains[2].value = 'ชำระเงินเอง'; fire(mains[2], 'change');
  dom.root.querySelectorAll('.cs-billing')[2].value = 'เรียกเก็บได้'; fire(dom.root.querySelectorAll('.cs-billing')[2], 'change');
  q('#cs-save').click(); await flush(); await flush();
  assert.deepEqual(calls, ['ct.settings.get', 'ct.settings.save', 'ct.settings.get']);
  assert.equal(q('#cs-missing-rights'), null);
  assert.equal(q('#cs-missing-costs'), null);
  assert.match(q('#cs-msg').textContent, /บันทึกแล้ว/);
});

test('settings: the mixed-rights warning counts right names, not main rights', async (t) => {
  const api = async (action) => (action === 'ct.settings.get' ? { ...SETTINGS, right_mixed_n: 3 } : {});
  const dom = installDom({ api, caps: ['admin'] });
  t.after(() => dom.uninstall());
  await settings.mount(dom.root); await flush();
  assert.match(dom.root.textContent, /ใช้หลายชื่อสิทธิ 3 ราย/);
  assert.doesNotMatch(dom.root.textContent, /หลายสิทธิหลัก/);
});

test('settings: a missing right with an unfilled select blocks the save with a Thai message', async (t) => {
  const p = await mountSettings(t);
  p.q('#cs-save').click(); await flush();
  assert.equal(p.calls.filter((c) => c[0] === 'ct.settings.save').length, 0);
  assert.match(p.q('#cs-msg').textContent, /สิทธิใหม่/);
  assert.match(p.q('#cs-msg').textContent, /เลือกสิทธิหลักและการเรียกเก็บ/);
});

test('settings: a backend INVALID_INPUT message is shown and the edits stay on screen', async (t) => {
  const p = await mountSettings(t, { save: () => { throw new Error('ต้นทุนของ CT Chest ต้องเป็นตัวเลข'); } });
  const mains = p.all('.cs-main');
  mains[2].value = 'ชำระเงินเอง'; fire(mains[2], 'change');
  p.all('.cs-billing')[2].value = 'เรียกเก็บได้'; fire(p.all('.cs-billing')[2], 'change');
  p.all('.cs-cost-amount')[0].value = '1234'; fire(p.all('.cs-cost-amount')[0], 'input');
  p.q('#cs-save').click(); await flush();
  assert.match(p.q('#cs-msg').textContent, /ต้นทุนของ CT Chest ต้องเป็นตัวเลข/);
  assert.equal(p.all('.cs-cost-amount')[0].value, '1234');
  assert.equal(p.all('.cs-main')[2].value, 'ชำระเงินเอง');
});
