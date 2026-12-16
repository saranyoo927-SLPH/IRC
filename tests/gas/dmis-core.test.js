import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';

const { ev } = loadGas();
const G = Object.fromEntries(['dmisParseRepNo_', 'dmisNormItem_', 'dmisCaseKey_', 'dmisRound2_', 'dmisPct_', 'dmisRepFromParams_',
  'dmisNormalizeItemRow_', 'dmisDeriveCase_', 'dmisCaseState_', 'dmisBuildAgg_'].map((n) => [n, ev(n)]));

const D = { R1: '2026-08-31', R2: '2026-09-15', R3: '2026-10-31', R4: '2026-11-30' };
function row(rep, status, o = {}) {
  return {
    rep_no: rep, trans_id: 'T1', pid: '9000000000011', service_date: '2026-08-01', item: 'ยา A', right: o.right === undefined ? 'UCS' : o.right,
    status, claim: String(o.claim || 0), pay: String(o.pay || 0), deny: String(o.deny || 0), add: String(o.add || 0), recall: '0', deny_code: o.code || '',
  };
}

test('dmisParseRepNo_', () => {
  assert.deepEqual(plain(G.dmisParseRepNo_('DMTB69103100115')), { fund: 'DMTB', ymd: '2026-10-31' });
  assert.equal(G.dmisParseRepNo_('DMTB69133100115'), null);
  assert.equal(G.dmisParseRepNo_('DMTB69023100115'), null);
  assert.equal(G.dmisParseRepNo_('dmtb69103100115'), null);
});
test('norm item, case key, round, pct', () => {
  assert.equal(G.dmisNormItem_('  ยา   A \t B '), 'ยา A B');
  assert.equal(G.dmisCaseKey_('DMTB', '9000000000011', '2026-08-01', ' ยา  A '), 'DMTB|9000000000011|2026-08-01|ยา A');
  assert.equal(G.dmisRound2_(1.005 + 0.001), 1.01);
  assert.equal(G.dmisRound2_(2.345678), 2.35);
  assert.equal(G.dmisPct_(0, 0), null);
  assert.equal(G.dmisPct_(36640, 36720), (36640 / 36720) * 100);
});
test('derive: first REP paid → no case, even when later denied', () => {
  assert.equal(G.dmisDeriveCase_([row('R1', 'ชดเชย', { pay: 20 }), row('R1', 'ไม่ชดเชย', { deny: 20, code: 'TB104' }), row('R2', 'ไม่ชดเชย', { code: 'TB104' })], D), null);
});
test('derive: denied, denied, paid → PAID with one resubmit (input out of order)', () => {
  const d = plain(G.dmisDeriveCase_([row('R3', 'ชดเชย', { pay: 300, claim: 300 }), row('R1', 'ไม่ชดเชย', { claim: 300, code: 'TB305' }), row('R2', 'ไม่ชดเชย', { claim: 300, code: 'TB305' })], D));
  assert.equal(d.derived, 'PAID'); assert.equal(d.resubmit_count, 1); assert.equal(d.first_rep, 'R1'); assert.equal(d.last_rep, 'R2');
  assert.equal(d.recovered_amount, 300); assert.equal(d.paid_rep, 'R3'); assert.deepEqual(d.deny_rep_dates, ['2026-08-31', '2026-09-15']);
  assert.equal(d.claim_amount, 300); assert.equal(d.first_code, 'TB305'); assert.equal(d.paid_rep_date, '2026-10-31');
});
test('derive: PAID stays PAID (TB104 → paid → TB104)', () => {
  const d = G.dmisDeriveCase_([row('R2', 'ไม่ชดเชย', { code: 'TB104' }), row('R3', 'ชดเชย', { pay: 50 }), row('R4', 'ไม่ชดเชย', { code: 'TB104' })], D);
  assert.equal(d.derived, 'PAID'); assert.equal(d.recovered_amount, 50); assert.equal(d.resubmit_count, 0);
});
test('derive: add > 0 counts as paid and adds to recovered', () => {
  const d = G.dmisDeriveCase_([row('R1', 'ไม่ชดเชย', { claim: 200, code: 'TB301' }), row('R2', 'ไม่ชดเชย', { add: 200 })], D);
  assert.equal(d.derived, 'PAID'); assert.equal(d.recovered_amount, 200);
});
test('derive: several codes in one REP → first row code; open case', () => {
  const d = G.dmisDeriveCase_([row('R1', 'ไม่ชดเชย', { code: 'TB301' }), row('R1', 'ไม่ชดเชย', { code: 'TB305' })], D);
  assert.equal(d.derived, 'OPEN'); assert.equal(d.first_code, 'TB301'); assert.equal(d.resubmit_count, 0);
  assert.equal(d.paid_rep, ''); assert.equal(d.recovered_amount, 0);
});
test('state rules', () => {
  const open1 = { derived: 'OPEN', resubmit_count: 1, deny_rep_dates: ['2026-10-31', '2026-11-30'] };
  const st = (d, m, fx) => plain(G.dmisCaseState_(d, m, fx));
  assert.deepEqual(st({ ...open1, derived: 'PAID' }, { manual_state: 'WONT_FIX' }, true), { state: 'PAID', failed_n: 0 });
  assert.deepEqual(st(open1, {}, true), { state: 'TODO', failed_n: 1 });
  assert.deepEqual(st(open1, {}, false), { state: 'NO_ACTION', failed_n: 0 });
  assert.deepEqual(st(open1, { manual_state: 'TODO', manual_state_at: '2026-12-01T09:00:00+07:00' }, false), { state: 'TODO', failed_n: 1 });
  assert.deepEqual(st(open1, { manual_state: 'RESUBMITTED', manual_state_at: '2026-11-30T09:00:00+07:00' }, true), { state: 'TODO', failed_n: 1 });
  assert.deepEqual(st(open1, { manual_state: 'RESUBMITTED', manual_state_at: '2026-12-01T09:00:00+07:00' }, true), { state: 'RESUBMITTED', failed_n: 0 });
  assert.deepEqual(st(open1, { manual_state: 'WONT_FIX', manual_state_at: '2026-12-01T09:00:00+07:00' }, true), { state: 'WONT_FIX', failed_n: 0 });
});

const NUMS = ['normal_claim_n', 'normal_claim', 'normal_pay_n', 'normal_pay', 'normal_deny_n', 'normal_deny', 'appeal_orig_claim_n', 'appeal_orig_claim', 'appeal_orig_pay_n', 'appeal_orig_pay',
  'appeal_new_claim_n', 'appeal_new_claim', 'appeal_new_pay_n', 'appeal_new_pay', 'appeal_add_n', 'appeal_add', 'appeal_recall_n', 'appeal_recall'];
function rawRep(o = {}) {
  const r = { rep_no: 'DMTB69103100115', rep_date: '2026-10-31', period: 'x', hcode: '11069', row_count: 12, file_name: 'a.xlsx' };
  NUMS.forEach((k, i) => { r[k] = i; });
  return { ...r, ...o };
}
const bad = (raw) => assert.throws(() => G.dmisRepFromParams_(raw, '11069'),
  (e) => e.apiCode === 'INVALID_INPUT' && /[\u0E00-\u0E7F]/.test(e.apiMessage) && !e.apiMessage.includes('DMTB69103100115'));
test('dmisRepFromParams_', () => {
  const r = plain(G.dmisRepFromParams_(rawRep(), '11069'));
  assert.equal(r.fund, 'DMTB'); assert.equal(r.fy, 2570); assert.equal(r.rep_month, '2026-10'); assert.equal(r.row_count, 12);
  assert.equal(r.normal_claim, 1); assert.equal(r.appeal_recall, 17); assert.equal(r.hcode, '11069');
  bad(rawRep({ rep_no: 'XX1' }));
  bad(rawRep({ rep_date: '2026-10-30' }));
  bad(rawRep({ hcode: '99999' }));
  bad(rawRep({ normal_pay: 'abc' }));
  bad(rawRep({ normal_pay: Infinity }));
  bad(rawRep({ row_count: 0 }));
  bad(rawRep({ row_count: 20001 }));
  bad(rawRep({ row_count: 1.5 }));
});
test('dmisNormalizeItemRow_', () => {
  const raw = { rep_no: 'R', trans_id: ' T1 ', pid: ' 9000000000011 ', name: 'x', service_date: '2026-08-01', item: ' ยา ', status: 'ชดเชย', claim: '1,200', pay: '', hn: 'h'.repeat(600),
    case_key: 'zzz', import_id: 'zzz', junk: 'q' };
  const r = plain(G.dmisNormalizeItemRow_(raw, 'R', 0));
  assert.equal(r.trans_id, 'T1'); assert.equal(r.pid, '9000000000011'); assert.equal(r.item, 'ยา');
  assert.equal(r.claim, '1,200'); assert.equal(r.pay, '0'); assert.equal(r.deny, '0'); assert.equal(r.add, '0'); assert.equal(r.recall, '0');
  assert.equal(r.hn.length, 500); assert.equal(r.an, '');
  assert.ok(!('case_key' in r) && !('import_id' in r) && !('junk' in r));
  const t = (o) => assert.throws(() => G.dmisNormalizeItemRow_({ ...raw, ...o }, 'R', 2), (e) => e.apiCode === 'INVALID_INPUT' && e.apiMessage.startsWith('แถวที่ 3: ') && !e.apiMessage.includes('9000000000011'));
  t({ rep_no: 'Q' }); t({ trans_id: '' }); t({ pid: '' }); t({ service_date: '01/08/2026' }); t({ item: ' ' }); t({ status: 'อื่น' }); t({ claim: 'abc' });
});
test('dmisNormalizeItemRow_ errors never echo patient data', () => {
  assert.throws(() => G.dmisNormalizeItemRow_({ rep_no: 'X', pid: '9000000000011', name: 'นาย ทดสอบ' }, 'Y', 4),
    (e) => e.apiCode === 'INVALID_INPUT' && e.apiMessage.startsWith('แถวที่ 5') && !e.apiMessage.includes('9000000000011') && !e.apiMessage.includes('ทดสอบ'));
});
test('dmisBuildAgg_', () => {
  const rep = { rep_no: 'DMTB69103100115', fund: 'DMTB', fy: 2570, rep_month: '2026-10' };
  const mk = (right, status, item, o) => ({ ...row('R1', status, { ...o, right }), item });
  const rows = [
    mk('UCS', 'ชดเชย', 'ยา  A', { claim: 20, pay: 20 }),
    mk('UCS', 'ไม่ชดเชย', 'ยา A', { claim: 20, deny: 20, code: 'TB104' }),
    mk('WEL', 'ไม่ชดเชย', 'ยา B', { claim: 300, deny: 300, code: 'TB305' }),
    mk('', 'ไม่ชดเชย', 'ยา B', { claim: 160, deny: 0, code: 'KT099' }),
    mk('SSS', 'ชดเชย', 'ยา C', { claim: 100, pay: 100 }),
  ];
  const base = { rep_no: rep.rep_no, fund: 'DMTB', fy: 2570, rep_month: '2026-10' };
  const a = (dimension, key, n, claim, pay, deny) => ({ ...base, dimension, key, n, claim, pay, deny });
  assert.deepEqual(plain(G.dmisBuildAgg_(rep, rows)), [
    a('right', 'UCS', 2, 40, 20, 20), a('right', 'WEL', 1, 300, 0, 300), a('right', '(ไม่ระบุ)', 1, 160, 0, 0), a('right', 'SSS', 1, 100, 100, 0),
    a('status', 'ชดเชย', 2, 120, 120, 0), a('status', 'ไม่ชดเชย', 3, 480, 0, 320),
    a('item', 'ยา A', 2, 40, 20, 20), a('item', 'ยา B', 2, 460, 0, 300), a('item', 'ยา C', 1, 100, 100, 0),
    a('deny_code', 'TB104', 1, 20, 0, 20), a('deny_code', 'TB305', 1, 300, 0, 300), a('deny_code', 'KT099', 1, 160, 0, 0),
  ]);
});
