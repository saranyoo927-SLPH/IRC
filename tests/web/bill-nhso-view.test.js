import { test } from 'node:test'; import assert from 'node:assert/strict';
import { installDom, fire, flush } from '../helpers/fake-dom.js';
import { ENDPOINTS } from '../../web/js/bill/nhso-fetch.js';
import { smtRow } from '../fixtures/bill-nhso.js';
import { billBody } from '../fixtures/bill.js';
import { billTables } from '../../web/js/bill/tables.js';
import { billFundMonthly, billAsOf, billNhsoNotes } from '../../web/js/bill/model.js';
import { billTableHtml } from '../../web/js/views/bill-detail.js';
import { billReportModel } from '../../web/js/bill/report.js';
const view = await import('../../web/js/views/bill-nhso.js');

const CMP = [{ key: 'smt.net', label: 'คงเหลือทดสอบ', unit: 'บาท', prev: 100, now: 150, sheet: 150 }, { key: 'ofc', label: 'OFC', unit: 'บาท', prev: null, now: 5, sheet: 9 }];
const STATE = { fy: 2570, allowed: true, source: 'sheet', codes: ['OP', 'IP', 'CR'], broken: [], compare: [], history: { smt: [], mis: [] } };
const H = (id, active, total = 1) => ({ id, at: '2026-12-30T09:12:00+07:00', username: 'admin', rows: 4, total, active });
const PREVIEW = { fy: 2570, pairs: [{ fund: 'รู้จัก', sub: 'ก', code: 'OP', hint: '', n: 1, total: 5 }, { fund: '<b>ใหม่</b>', sub: 'ข', code: '', hint: 'CR', n: 1, total: 6 }], warnings: ['จำนวนลดลงทดสอบ'], compare: CMP };

async function open(t, { state = STATE, preview = PREVIEW, smt, fail = {} } = {}) {
  const calls = [];
  const dom = installDom({ caps: ['admin'], api: async (action, p) => {
    calls.push([action, p]);
    if (fail[action]) throw fail[action];
    if (action === 'bill.nhso.get') return state;
    if (action === 'bill.nhso.preview') return preview;
    return {};
  } });
  // openModal listens for Escape in the capture phase, which fake-dom has not got.
  const listen = document.addEventListener.bind(document);
  document.addEventListener = (type, fn, capture) => { if (!capture) listen(type, fn); };
  document.removeEventListener = () => {};
  const hub = globalThis.fetch;
  const asked = [];
  // The NHSO sites: SMT answers, MIS does not.
  globalThis.fetch = async (url, init) => {
    if (!Object.values(ENDPOINTS).some((e) => String(url).startsWith(e))) return hub(url, init);
    asked.push(url);
    if (url !== ENDPOINTS.smt) return { ok: false, status: 503, text: async () => '' };
    if (smt) return smt();
    return { ok: true, status: 200, text: async () => JSON.stringify({ sumAmount: '100.00', sumWait: '0.00', sumDebt: '0.00', sumTotal: '100.00', datas: [{ ...smtRow(), vndrNo: '11069' }] }) };
  };
  t.after(() => dom.uninstall());
  await view.mount(dom.root);
  const q = (s) => dom.root.querySelector(s);
  return { dom, calls, asked, q, of: (a) => calls.filter((c) => c[0] === a), text: () => dom.root.textContent };
}

test('pull, pick the code, tick the warning, save: nothing is stored before that', async (t) => {
  const p = await open(t);
  p.q('#bn-pull').click(); await flush(80);
  assert.match(p.text(), /เงินโอน SMT: ✔ 1 แถว/); assert.match(p.text(), /ตารางรายเดือน \(MIS\): ✖ เว็บ สปสช\. ไม่ตอบ/);
  assert.match(p.text(), /ดึงได้เฉพาะ เงินโอน SMT/); assert.match(p.text(), /1 รายการตรงกัน, 1 รายการต่าง/); assert.match(p.text(), /แนะนำ CR/);
  assert.equal(p.q('#bn-review').querySelector('b'), null); // the site's text is never markup
  const save = p.q('#bn-save');
  assert.equal(save.disabled, true);
  const sel = p.q('[data-pair="1"]'); sel.value = 'CR'; fire(sel, 'change');
  assert.equal(save.disabled, true);
  p.q('#bn-ack').click();
  assert.equal(save.disabled, false); assert.equal(p.of('bill.nhso.save').length, 0);
  save.click(); await flush(40);
  const sent = p.of('bill.nhso.save')[0][1];
  assert.equal(sent.ack, true); assert.equal('mis' in sent, false); assert.deepEqual(sent.codes.map((c) => c.code), ['OP', 'CR']);
  assert.match(p.text(), /บันทึกแล้ว หน้า Claim Center ยังใช้ข้อมูลจากชีท/);
});

test('a refused save says why and can be tried again', async (t) => {
  const err = Object.assign(new Error('มีคำเตือนใหม่ทดสอบ'), { code: 'CONFLICT' });
  const p = await open(t, { preview: { ...PREVIEW, pairs: [], warnings: [] }, fail: { 'bill.nhso.save': err } });
  p.q('#bn-pull').click(); await flush(80);
  p.q('#bn-save').click(); await flush(40);
  assert.match(p.q('#bn-save-msg').textContent, /มีคำเตือนใหม่ทดสอบ/); assert.equal(p.q('#bn-save').disabled, false);
});

test('leaving the page in the middle of a pull stops it: no check, no save', async (t) => {
  let release; const hold = new Promise((r) => { release = r; });
  const p = await open(t, { smt: async () => { await hold; return { ok: false, status: 500, text: async () => '' }; } });
  p.q('#bn-pull').click(); await flush(20);
  p.dom.root.remove(); release(); await flush(80);
  assert.equal(p.of('bill.nhso.preview').length, 0);
  assert.ok(p.asked.every((u) => u === ENDPOINTS.smt));
});

test('switching asks first with the figures before and after; without both parts it is off', async (t) => {
  const p = await open(t, { state: { ...STATE, compare: CMP, history: { smt: [H('s1', true)], mis: [H('m1', true)] } } });
  p.q('#bn-switch').click(); await flush();
  const box = document.querySelector('.modal');
  assert.match(box.textContent, /ก่อน \(ชีท\)/); assert.match(box.textContent, /9\.00/); assert.equal(p.of('bill.nhso.source').length, 0);
  box.querySelector('[data-ok]').click(); await flush(40);
  assert.deepEqual(p.of('bill.nhso.source')[0][1], { fy: 2570, source: 'nhso' });
  const q = await open(t);
  assert.equal(q.q('#bn-switch').disabled, true);
});

test('history: an older version goes back after a confirmation', async (t) => {
  const p = await open(t, { state: { ...STATE, history: { smt: [H('s2', true, 9), H('s1', false, 8)], mis: [] } } });
  assert.equal(p.dom.root.querySelectorAll('[data-back]').length, 1);
  p.q('[data-back]').click(); await flush();
  document.querySelector('.modal').querySelector('[data-ok]').click(); await flush(40);
  assert.deepEqual(p.of('bill.nhso.activate')[0][1], { fy: 2570, id: 's1' });
});

test('a year that uses the sheet only has no button', async (t) => {
  const p = await open(t, { state: { fy: 2569, allowed: false } });
  assert.equal(p.q('#bn-pull'), null); assert.match(p.text(), /ชีทเดิมเท่านั้น/);
});

const pulled = () => {
  const d = structuredClone(billBody);
  d.nhso = { smtAt: d.timestamp, misAt: d.timestamp, sheetOk: true, version: '3' };
  d.op.months[1].ucepTotal = null; d.ip.months[1].compAfterCut = null; d.ip.months[1].compBeforeCut = null;
  return d;
};
test('tables: ฝากครรภ์ (รวม LAB) without a LAB column, — and its note; the sheet source is unchanged', () => {
  const by = (d) => Object.fromEntries(billTables(d).map((x) => [x.id, x]));
  const a = by(pulled()), b = by(billBody);
  assert.ok(a.anc.columns.some((c) => c.label === 'ฝากครรภ์ (รวม LAB)')); assert.ok(!a.anc.columns.some((c) => c.key === 'labComp'));
  assert.match(billTableHtml(a.op).toString(), /— = ยังไม่กรอกในชีท หรือเป็น 0/);
  assert.ok(b.anc.columns.some((c) => c.key === 'labComp')); assert.equal(b.op.note, undefined);
});
test('the IP chart leaves a month without a figure empty', () => {
  assert.deepEqual(billFundMonthly(pulled(), 'IP').values, [90, null, 90]);
});
test('the date line names สปสช., and a pull older than 7 days or a silent sheet is flagged', () => {
  const d = pulled(), at = Date.parse(d.timestamp);
  assert.match(billAsOf(d, null), /^ข้อมูลจาก สปสช\. ณ/); assert.match(billAsOf(billBody, null), /^ข้อมูล ณ/);
  assert.deepEqual(billNhsoNotes(d, at + 6 * 86400000), []);
  assert.match(billNhsoNotes(d, at + 8 * 86400000)[0], /8 วัน/);
  d.nhso.sheetOk = false; assert.match(billNhsoNotes(d, at)[0], /อ่านชีทไม่ได้/); assert.deepEqual(billNhsoNotes(billBody), []);
});
test('Word report: the pulled source is named and its missing figures read —', () => {
  const m = billReportModel(pulled(), 2570, Date.parse('2026-12-31T03:00:00Z'));
  assert.ok(m.notes.some((n) => /ข้อมูลจาก สปสช\. ณ/.test(n))); assert.ok(JSON.stringify(m.sections[2].table.rows).includes('—'));
  assert.ok(!billReportModel(billBody, 2570, 0).notes.some((n) => /สปสช\. ณ/.test(n)));
});
