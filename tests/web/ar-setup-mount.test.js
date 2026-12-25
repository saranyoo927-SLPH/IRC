import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush, xlsxFile, visible } from '../helpers/fake-dom.js';

const { mount } = await import('../../web/js/views/ar-setup.js');

// Synthetic rows only: AN and HN start with 99, no 13-digit numbers.
const MAIN = [['รายชื่อผู้ป่วยใน จำหน่าย(ทะเบียนตั้งหนี้)'],
  ['ที่', 'AN', 'HN', 'ชื่อผู้ป่วย', 'วันรับรักษา', 'วันจำหน่าย', 'ชื่อสิทธิ', 'ค่าใช้จ่าย', 'ส่วนลด', 'ชำระแล้ว', 'ภาระหนี้'],
  [1, '990000001', '990001', 'ผู้ป่วยทดสอบ', '01/11/2569', '03/11/2569', 'UC ทดสอบ', 1000, 0, 0, 1000]];
const SERVICE = [['ข้อมูลรับบริการผู้ป่วยใน'],
  ['AN', 'HN', 'ชื่อ-สกุล', 'รับไว้รักษา', 'จำหน่าย', 'สิทธิหลัก', 'สิทธิย่อย', 'รวมค่ารักษา', 'ชำระเงินแล้ว', 'Instrument'],
  ['990000001', '990001', 'ผู้ป่วยทดสอบ', '25691001', '25691003', 'UCS', 'UC', 5000, 0, 300]];
const PV = { total: 1, counts: { new: 1, same: 0, conflict: 0 }, byAccount: [], unmapped: [], conflictTotal: 0, conflicts: [] };
const EMPTY = 'ทะเบียนนี้ยังไม่มีข้อมูล (ยังไม่ได้ย้ายทะเบียนเดิม)';
const UNKNOWN = 'อ่านจำนวนรายในทะเบียนไม่สำเร็จ จึงถือเป็นทะเบียนว่าง';
const AFTER = 'หลังนำเข้าตั้งหนี้ จะย้ายทะเบียนเดิมเข้าทะเบียนนี้ไม่ได้อีก';

// The IPD setup page against a fake backend whose register holds `cases` (a list: one answer per ar.meta call, the last
// one repeats; null: ar.meta fails).
async function open(t, { cases = [0], caps = ['ar.import'] } = {}) {
  let metaCalls = 0;
  const api = async (action) => {
    if (action === 'ar.meta') {
      const n = cases[Math.min(metaCalls++, cases.length - 1)];
      if (n === null) throw Object.assign(new Error('อ่านไม่สำเร็จ'), { code: 'INTERNAL' });
      return { counts: { cases: n, unmapped: 0 } };
    }
    if (action === 'ar.imports.list') return { imports: [] };
    if (action === 'ar.import.begin') return { importId: 'I1' };
    if (action === 'ar.import.chunk') return {};
    if (action === 'ar.import.preview') return PV;
    if (action === 'ar.import.commit') return { created: 1, crCreated: 0, same: 0, conflicts: 0, applied: 0 };
    if (action === 'ar.import.cancel') return {};
    throw new Error(`unexpected ${action}`);
  };
  const dom = installDom({ api, caps });
  t.after(() => dom.uninstall());
  await mount(dom.root, { params: { reg: 'IPD' } });
  await flush();
  const q = (s) => dom.root.querySelector(s);
  const drop = async (name, rows) => { q('#s-file').files = [xlsxFile(name, rows)]; fire(q('#s-file'), 'change'); await flush(); };
  const check = async () => { q('#s-check').click(); await flush(); };
  const commits = () => dom.calls.filter(([a]) => a === 'ar.import.commit').length;
  return { dom, q, drop, check, commits };
}

test('an empty register warns before any file is dropped and names where to move the old register', async (t) => {
  const p = await open(t, { caps: ['ar.import', 'admin'] });
  const box = p.q('#s-empty');
  assert.ok(visible(box));
  assert.ok(box.textContent.includes(EMPTY));
  assert.ok(box.textContent.includes(AFTER));
  assert.ok(box.querySelector('a[href="#/ar/IPD/settings"]'), 'an admin gets the link to ตั้งค่าลูกหนี้ IPD');
  // without the admin cap the page names the settings page but gives no link
  const v = await open(t, { caps: ['ar.import'] });
  assert.ok(v.q('#s-empty').textContent.includes('ตั้งค่าลูกหนี้ IPD'));
  assert.equal(v.q('#s-empty').querySelector('a'), null);
});

test('an empty register imports only after the clerk ticks the box, which a new check clears', async (t) => {
  const p = await open(t, { cases: [0, 0, 0, 1] });
  await p.drop('main.xlsx', MAIN);
  await p.check();
  const ok = p.q('#s-empty-ok');
  assert.ok(visible(ok), 'the box shows with the import buttons');
  assert.equal(ok.checked, false);
  assert.equal(p.q('#s-go').disabled, true);
  p.q('#s-go').click();
  await flush();
  assert.equal(p.commits(), 0, 'no import without the tick');
  ok.click();
  assert.equal(p.q('#s-go').disabled, false);
  // a new check asks again
  p.q('#s-cancel').click();
  await flush();
  await p.drop('main.xlsx', MAIN);
  await p.check();
  assert.equal(p.q('#s-empty-ok').checked, false);
  assert.equal(p.q('#s-go').disabled, true);
  p.q('#s-empty-ok').click();
  p.q('#s-go').click();
  await flush();
  assert.equal(p.commits(), 1);
  // once the register holds cases the warning goes away
  assert.equal(visible(p.q('#s-empty')), false);
});

test('a register that already holds cases shows no warning and no box', async (t) => {
  const p = await open(t, { cases: [5] });
  assert.equal(visible(p.q('#s-empty')), false);
  await p.drop('main.xlsx', MAIN);
  await p.check();
  assert.equal(visible(p.q('#s-empty-ok')), false);
  assert.equal(p.q('#s-go').disabled, false);
  p.q('#s-go').click();
  await flush();
  assert.equal(p.commits(), 1);
});

test('a case count that cannot be read counts as empty and says so', async (t) => {
  const p = await open(t, { cases: [null] });
  assert.ok(visible(p.q('#s-empty')));
  assert.ok(p.q('#s-empty').textContent.includes(UNKNOWN));
  await p.drop('main.xlsx', MAIN);
  await p.check();
  assert.equal(p.q('#s-go').disabled, true);
  // the count is read again at each check: a register filled meanwhile drops the box
  const q = await open(t, { cases: [0, 3] });
  await q.drop('main.xlsx', MAIN);
  await q.check();
  assert.equal(visible(q.q('#s-empty')), false);
  assert.equal(visible(q.q('#s-empty-ok')), false);
  assert.equal(q.q('#s-go').disabled, false);
});

test('the IPD service export is named and gives nothing to check', async (t) => {
  const p = await open(t, { cases: [5] });
  await p.drop('ข้อมูลรับบริการผู้ป่วยใน ตค69.xls', SERVICE);
  const kinds = p.q('#s-kinds').textContent;
  assert.ok(kinds.includes('อ่านไม่ได้'));
  assert.ok(kinds.includes('ไม่ใช่ไฟล์ตั้งหนี้'));
  assert.ok(!kinds.includes('INSTRUMENT (CR)'));
  assert.equal(visible(p.q('#s-check')), false);
});
