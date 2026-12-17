import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
globalThis.location = { hash: '#/inst/verify', hostname: 'example.org' };

const X = await import('../../web/js/inst/excel.js');
const { instVerifyTableHtml } = await import('../../web/js/views/inst-verify.js');
const { instAuditRowsHtml, instDetailBodyHtml, instAiBoxHtml, instDetailTitle } = await import('../../web/js/views/inst-audit.js');
const { instReportRowsHtml } = await import('../../web/js/views/inst-report.js');

const BAD = '<img src=x onerror=alert(1)>';
const ROW = (...cells) => cells;

test('instRightFromFileName: finds the right in the upper-cased name, default UCS', () => {
  assert.equal(X.instRightFromFileName('rep_OFC_01.xlsx'), 'OFC');
  assert.equal(X.instRightFromFileName('rep_lgo.xlsx'), 'LGO');
  assert.equal(X.instRightFromFileName('report.xlsx'), 'UCS');
  assert.equal(X.instRightFromFileName(undefined), 'UCS');
});

const verifyRows = () => [
  ROW('หัวรายงาน'),
  ROW('[01] ยา'), ROW(null, 'ยาก่อนหมวด [Z9]', 'ขวด', 0, 0, 0, 1, 10),
  ROW('[02] อวัยวะเทียม'),
  ROW(null, 'ข้อเข่าเทียมทดสอบ [AB-12]', null, 0, 0, 0, '2', '1500'),
  ROW(null, 'เลนส์ทดสอบ', 'ชิ้น', 0, 0, 0, 1, 500),
  ROW('หมวดค่ารักษา: อื่น ๆ'),
  ROW(null, 'หลังหมวด [Q1]', 'x', 0, 0, 0, 1, 1),
];

test('instParseVerify: reads only the category 02 block; code from the trailing bracket; unit defaults to -', () => {
  const r = X.instParseVerify(verifyRows(), 'OFC');
  assert.deepEqual(r, [
    { name: 'ข้อเข่าเทียมทดสอบ [AB-12]', unit: '-', rightStr: 'OFC', qty: 2, unitPrice: 1500, adpCode: 'AB-12' },
    { name: 'เลนส์ทดสอบ', unit: 'ชิ้น', rightStr: 'OFC', qty: 1, unitPrice: 500, adpCode: '' },
  ]);
});

test('instParseVerify: no category 02 -> Thai error; unknown right rejected', () => {
  assert.throws(() => X.instParseVerify([ROW('x'), ROW(null, 'a')], 'UCS'), { message: 'ไม่พบข้อมูลหมวด 02' });
  assert.throws(() => X.instParseVerify(verifyRows(), 'XXX'), /สิทธิ/);
});

test('instParseVerify: coerces odd cells so the hub format checks pass', () => {
  const rows = [ROW('[02] อวัยวะเทียม'), ROW(null, 'ก'.repeat(400) + ' [' + 'C'.repeat(40) + ']', 'u'.repeat(80), 0, 0, 0, 'abc', -5),
    ROW(null, 'ข', null, 0, 0, 0, Infinity, '1e999')];
  const [a, b] = X.instParseVerify(rows, 'UCS');
  assert.equal(a.name.length, 300);
  assert.equal(a.unit.length, 50);
  assert.equal(a.adpCode.length, 30);
  assert.equal(a.qty, 0);
  assert.equal(a.unitPrice, 0);
  assert.equal(b.qty, 0);
  assert.equal(b.unitPrice, 0);
});

const dev = (code, name, qty, price, total) => `[A | 02 | x | ${code} ${name} | ${qty} | ${price} | ${total}]`;
const auditRows = () => [
  ROW('AN', 'HN'),
  (() => { const r = []; r[0] = '990001'; r[1] = '990002'; r[7] = '2025-01-05'; r[37] = 'UCS'; r[39] = ''; r[53] = dev('AB1', 'ชุดทดสอบ', 2, 100, 200) + dev('CD2', 'อีกชิ้น', 1, 50, ''); r[54] = '500'; return r; })(),
  (() => { const r = []; r[0] = '990003'; r[1] = '990004'; r[7] = 45000; r[37] = 'UCS'; r[39] = 'A9 | 32 | 32 รถมี พ.ร.บ. (ส่งหลักฐานครบ)'; r[53] = dev('EF3', 'ทดสอบ', 1, 10, 10); r[54] = 10; return r; })(),
  (() => { const r = []; r[0] = '990005'; r[1] = '990006'; r[53] = 'ไม่มีหมวดนี้ [A | 01 | x | y | 1 | 1 | 1]'; return r; })(),
  (() => { const r = []; r[0] = '990007'; r[1] = '990008'; r[37] = 12345; r[53] = '| 02 | แต่ไม่มีวงเล็บ'; return r; })(),
];

test('instParseAudit: POR rule gives OFC; rows without a 02 block skipped; empty total = qty x price', () => {
  const p = X.instParseAudit(auditRows());
  assert.equal(p.length, 2);
  assert.equal(p[0].an, '990001');
  assert.equal(p[0].hn, '990002');
  assert.equal(p[0].rightStr, 'UCS');
  assert.equal(p[0].isPorRorBor, false);
  assert.equal(p[0].totalClaim, 500);
  assert.deepEqual(p[0].devices[1], { name: 'CD2 อีกชิ้น', adpCode: 'CD2', qty: 1, unitPrice: 50, totalPrice: 50 });
  assert.equal(p[1].rightStr, 'OFC');
  assert.equal(p[1].isPorRorBor, true);
  assert.equal(p[1].date, 45000);
});

test('instParseAudit: none -> Thai error', () => {
  assert.throws(() => X.instParseAudit([ROW('AN'), []]), { message: 'ไม่พบข้อมูลหมวด 02' });
});

test('instParseAudit/instBatchPayload: coerce right, date, claim and device numbers', () => {
  const r = []; r[0] = '990009'; r[1] = '990010'; r[7] = { not: 'a date' }; r[37] = 12345; r[54] = 'abc';
  r[53] = '[A | 02 | x | ' + 'Z'.repeat(40) + ' ' + 'n'.repeat(400) + ' | -3 | abc | -9]';
  const [p] = X.instParseAudit([ROW('h'), r]);
  assert.equal(p.date, '-');
  assert.equal(p.rightStr, '12345');
  assert.equal(p.totalClaim, 0);
  assert.equal(p.devices[0].adpCode.length, 30);
  assert.equal(p.devices[0].name.length, 300);
  assert.deepEqual([p.devices[0].qty, p.devices[0].unitPrice, p.devices[0].totalPrice], [0, 0, 0]);
  const [q] = X.instBatchPayload([{ an: 'a', hn: 'h', date: 'd'.repeat(50), rightStr: 'r'.repeat(150), isPorRorBor: 1, totalClaim: NaN,
    devices: [{ name: 'n'.repeat(400), adpCode: 'c'.repeat(50), qty: -1, unitPrice: Infinity, totalPrice: '7' }] }]);
  assert.equal(q.date.length, 30);
  assert.equal(q.rightStr.length, 100);
  assert.equal(q.isPorRorBor, false);
  assert.equal(q.totalClaim, 0);
  assert.deepEqual(q.devices[0], { name: 'n'.repeat(300), adpCode: 'c'.repeat(30), qty: 0, unitPrice: 0, totalPrice: 7 });
  assert.equal(X.instBatchPayload([{ date: 45000, devices: [] }])[0].date, 45000);
  assert.equal(X.instBatchPayload([{ date: null, devices: [] }])[0].date, '-');
});

test('instBatchPayload: no an/hn anywhere, ref = position', () => {
  const pts = X.instParseAudit(auditRows());
  const payload = X.instBatchPayload(pts);
  const s = JSON.stringify(payload);
  assert.doesNotMatch(s, /"an"|"hn"|99000/);
  assert.deepEqual(payload.map((p) => p.ref), [0, 1]);
  assert.deepEqual(Object.keys(payload[0]).sort(), ['date', 'devices', 'isPorRorBor', 'rightStr', 'totalClaim', 'ref'].sort());
});

test('instJoinBatch pairs by ref even when the hub rows come back reordered', () => {
  const pts = X.instParseAudit(auditRows());
  const rows = [{ ref: 1, status: 'ปกติ' }, { ref: 0, status: 'ผิดปกติ' }, { ref: 9, status: 'x' }];
  const j = X.instJoinBatch(pts, rows);
  assert.deepEqual(j.map((r) => [r.ref, r.an, r.hn]), [[1, '990003', '990004'], [0, '990001', '990002']]);
  assert.equal(j[0].rightStr, 'OFC');
  assert.equal(j[1].status, 'ผิดปกติ');
});

test('instChunk: 650 -> 300, 300, 50', () => {
  const sizes = X.instChunk(Array.from({ length: 650 }, (_, i) => i), 300).map((c) => c.length);
  assert.deepEqual(sizes, [300, 300, 50]);
  assert.deepEqual(X.instChunk([], 300), []);
});

test('instAggregateUsage: merges same name and price, splits on a different price, sorted by total', () => {
  const mk = (...ds) => { const r = []; r[5] = ds.join(' '); return r; };
  const rows = [ROW('h'), mk(dev('AB1', 'ก', 1, 100, 100)), mk(dev('AB1', 'ก', 2, 100, 200), dev('CD2', 'ข', 1, 900, '')), mk(dev('AB1', 'ก', 1, 120, 120))];
  const a = X.instAggregateUsage(rows);
  assert.deepEqual(a.map((x) => [x.code, x.name, x.qty, x.unitPrice, x.total]),
    [['CD2', 'ข', 1, 900, 900], ['AB1', 'ก', 3, 100, 300], ['AB1', 'ก', 1, 120, 120]]);
  assert.equal(a[1].rawName, 'AB1 ก');
});

test('instFilterUsage filters by code and name, case-insensitively', () => {
  const list = [{ code: 'AB1', rawName: 'AB1 knee', name: 'knee' }, { code: 'CD2', rawName: 'CD2 lens', name: 'lens' }];
  assert.equal(X.instFilterUsage(list, 'ab', '').length, 1);
  assert.equal(X.instFilterUsage(list, '', 'LENS')[0].code, 'CD2');
  assert.equal(X.instFilterUsage(list, '', '').length, 2);
  assert.equal(X.instFilterUsage(list, 'zz', '').length, 0);
});

test('maskHnWeb: same as the backend', () => {
  assert.equal(X.maskHnWeb('990001'), '99**01');
  assert.equal(X.maskHnWeb('1234'), '****');
  assert.equal(X.maskHnWeb(''), '-');
  assert.equal(X.maskHnWeb(null), '-');
  assert.equal(X.maskHnWeb('-'), '-');
});

test('instAiDevices: bad code -> empty, qty clamped, first 100 only', () => {
  const list = Array.from({ length: 120 }, (_, i) => ({ adpCode: i === 0 ? 'bad code!' : 'AB1', name: 'n', qty: i === 1 ? 1e9 : -2 }));
  const out = X.instAiDevices(list);
  assert.equal(out.length, 100);
  assert.equal(out[0].adpCode, '');
  assert.equal(out[1].qty, 100000);
  assert.equal(out[2].qty, 0);
  assert.equal(X.instAiDevices([{ adpCode: '-', name: 'n', qty: 1 }])[0].adpCode, '-');
});

const devRow = (o) => ({ name: BAD, adpCode: BAD, qty: 1, unitPrice: 100, totalPrice: 100, coveredUnitPrice: 80, isMismatch: true, excess: 20, ...o });
const pat = (o) => ({ ref: 0, an: BAD, hn: '990001', date: BAD, rightStr: BAD, mappedRight: BAD, status: 'ผิดปกติ', mismatchCount: 1, isPorRorBor: true,
  totalClaim: 100, totalCost: 100, totalCovered: 80, totalExcess: 20, devices: [devRow()], ...o });

test('HTML escapes upstream/file strings: verify table', () => {
  const h = instVerifyTableHtml([{ name: BAD, adpCode: BAD, rightUsed: BAD, qty: 1, unit: BAD, unitPrice: 100, coveredUnitPrice: 80, totalPrice: 100, totalCovered: 80, excess: 20 }],
    { totalCost: 100, totalCovered: 80, totalExcess: 20 }).toString();
  assert.doesNotMatch(h, /<img/);
  assert.match(h, /&lt;img/);
  assert.match(h, /อ้างอิง: /);
});

test('HTML escapes: audit table, HN masking, detail modal, AI box, report', () => {
  const list = [pat()];
  const t = instAuditRowsHtml(list, false).toString();
  assert.doesNotMatch(t, /<img/);
  assert.match(t, /99\*\*01/);
  assert.doesNotMatch(t, /990001/);
  assert.match(instAuditRowsHtml(list, true).toString(), /990001/);
  const d = instDetailBodyHtml(pat(), false).toString();
  assert.doesNotMatch(d, /<img/);
  assert.match(d, /อ้างอิงราคา OFC/);
  assert.match(instDetailTitle(pat({ an: '990011' }), false), /AN 990011 \| HN 99\*\*01 \(สิทธิ พรบ\.\)/);
  assert.match(instDetailTitle(pat({ an: '990011', isPorRorBor: false }), true), /HN 990001$/);
  const ai = instAiBoxHtml('AI', '<img src=x onerror=alert(1)>\nบรรทัดสอง').toString();
  assert.doesNotMatch(ai, /<img|<br/);
  assert.match(ai, /ai-box/);
  const rep = instReportRowsHtml([{ code: BAD, name: BAD, rawName: BAD, qty: 1, unitPrice: 5, total: 5 }]).toString();
  assert.doesNotMatch(rep, /<img/);
});

test('instAssertVerifyCap: 500 items pass, 501 throw the Thai message', () => {
  assert.doesNotThrow(() => X.instAssertVerifyCap(new Array(500).fill({})));
  assert.throws(() => X.instAssertVerifyCap(new Array(501).fill({})), /เกินที่วิเคราะห์ได้ครั้งละ 500 รายการ/);
});

test('instAssertDeviceCap: 100 devices pass, 101 throw the Thai message', () => {
  assert.doesNotThrow(() => X.instAssertDeviceCap([{ devices: new Array(100).fill({}) }]));
  assert.throws(() => X.instAssertDeviceCap([{ devices: [] }, { devices: new Array(101).fill({}) }]), /เกิน 100 รายการในครั้งเดียว/);
});

test('instDateBE: Excel serial and ISO dates become BE dd/mm/yyyy, anything else is kept', () => {
  assert.equal(X.instDateBE(45658), '01/01/2568');
  assert.equal(X.instDateBE(45658.75), '01/01/2568');
  assert.equal(X.instDateBE('2025-03-09'), '09/03/2568');
  assert.equal(X.instDateBE('09/03/2568'), '09/03/2568');
  assert.equal(X.instDateBE('2025-13-45'), '2025-13-45');
  assert.equal(X.instDateBE('-'), '-');
  assert.equal(X.instDateBE(null), '');
  assert.equal(X.instDateBE(-5), '-5');
});

test('instAuditCountText: plain count, or "ตรวจได้ x จาก y ราย" when the hub returned fewer', () => {
  assert.equal(X.instAuditCountText(10, 10), '10 ราย');
  assert.equal(X.instAuditCountText(10, 7), 'ตรวจได้ 7 จาก 10 ราย');
  assert.equal(X.instAuditCountText(1200, 0), 'ตรวจได้ 0 จาก 1,200 ราย');
});
