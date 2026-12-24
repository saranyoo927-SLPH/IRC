import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';

const { ev } = loadGas();
const G2 = Object.fromEntries(['capsOf_', 'can_', 'requireCap_', 'apiError_', 'isApiError_'].map((n) => [n, ev(n)]));

const COLS = ['PUBLIC', 'VIEWER', 'EXECUTIVE', 'AUDITOR', 'CLAIM_STAFF', 'ADMIN'];
const MATRIX = {
  'view.summary': [1, 1, 1, 1, 1, 1],
  'account': [0, 1, 1, 1, 1, 1],
  'view.reports': [0, 1, 1, 1, 1, 1],
  'view.individual': [0, 0, 1, 1, 1, 1],
  'unmask': [0, 0, 0, 1, 1, 1],
  'view.hn': [0, 0, 0, 1, 1, 1],
  'dmis.cases.edit': [0, 0, 0, 1, 1, 1],
  'dmis.import': [0, 0, 0, 0, 1, 1],
  'inst.price.edit': [0, 0, 0, 0, 1, 1],
  'dmis.dnap.individual': [0, 0, 0, 0, 1, 1],
  'ar.import': [0, 0, 0, 0, 1, 1],
  'ar.edit': [0, 0, 0, 0, 1, 1],
  'pp.cases.edit': [0, 0, 0, 1, 1, 1],
  'pp.verify': [0, 0, 0, 0, 1, 1],
  'ct.import': [0, 0, 0, 0, 1, 1],
  'pp.import': [0, 0, 0, 0, 1, 1],
  'admin': [0, 0, 0, 0, 0, 1],
};

for (const [cap, row] of Object.entries(MATRIX)) {
  COLS.forEach((role, i) => {
    test(`can_ ${role} ${cap} = ${!!row[i]}`, () => {
      assert.equal(G2.can_(role, cap), !!row[i]);
      assert.equal(plain(G2.capsOf_(role)).includes(cap), !!row[i]);
    });
  });
}

test('roles: pp.cases.edit for AUDITOR/CLAIM_STAFF/ADMIN, pp.verify for CLAIM_STAFF/ADMIN only', () => {
  for (const r of ['PUBLIC', 'VIEWER', 'EXECUTIVE']) { assert.equal(G2.can_(r, 'pp.cases.edit'), false); assert.equal(G2.can_(r, 'pp.verify'), false); }
  assert.equal(G2.can_('AUDITOR', 'pp.cases.edit'), true);
  assert.equal(G2.can_('AUDITOR', 'pp.verify'), false);
  for (const r of ['CLAIM_STAFF', 'ADMIN']) { assert.equal(G2.can_(r, 'pp.cases.edit'), true); assert.equal(G2.can_(r, 'pp.verify'), true); }
});

test('ROLES list and unknown role', () => {
  assert.deepEqual(plain(ev('ROLES')), ['VIEWER', 'EXECUTIVE', 'AUDITOR', 'CLAIM_STAFF', 'ADMIN']);
  assert.deepEqual(plain(G2.capsOf_('NOPE')), []);
  assert.equal(G2.can_('NOPE', 'view.summary'), false);
});

test('requireCap_ public → AUTH_REQUIRED, viewer → FORBIDDEN', () => {
  assert.throws(() => G2.requireCap_({ role: 'PUBLIC', caps: G2.capsOf_('PUBLIC') }, 'view.reports'), e => e.apiCode === 'AUTH_REQUIRED');
  assert.throws(() => G2.requireCap_({ role: 'VIEWER', caps: G2.capsOf_('VIEWER') }, 'view.individual'), e => e.apiCode === 'FORBIDDEN');
});

test('requireCap_ passes when role has cap, role is authoritative over caps', () => {
  assert.doesNotThrow(() => G2.requireCap_({ role: 'ADMIN' }, 'admin'));
  assert.throws(() => G2.requireCap_({ role: 'VIEWER', caps: ['admin'] }, 'admin'), e => e.apiCode === 'FORBIDDEN');
});

test('apiError_ default message', () => assert.equal(G2.apiError_('FORBIDDEN').apiMessage, 'ไม่มีสิทธิ์ใช้งานส่วนนี้'));

test('apiError_ defaults for every code, custom message, isApiError_', () => {
  const msgs = plain(ev('ERROR_MESSAGES'));
  assert.deepEqual(Object.keys(msgs), ['AUTH_REQUIRED', 'FORBIDDEN', 'LOCKED', 'INVALID_INPUT', 'CONFLICT', 'UPSTREAM_FAILED', 'INTERNAL']);
  assert.equal(msgs.AUTH_REQUIRED, 'กรุณาเข้าสู่ระบบ');
  assert.equal(msgs.LOCKED, 'บัญชีถูกล็อกชั่วคราว กรุณาลองใหม่ภายหลัง');
  assert.equal(msgs.INVALID_INPUT, 'ข้อมูลที่ส่งมาไม่ถูกต้อง');
  assert.equal(msgs.CONFLICT, 'มีงานอื่นกำลังทำอยู่ หรือข้อมูลซ้ำ');
  assert.equal(msgs.UPSTREAM_FAILED, 'ดึงข้อมูลจากระบบต้นทางไม่สำเร็จ');
  assert.equal(msgs.INTERNAL, 'เกิดข้อผิดพลาดในระบบ');
  const e = G2.apiError_('INVALID_INPUT', 'ข้อความเอง');
  assert.equal(e.apiCode, 'INVALID_INPUT');
  assert.equal(e.apiMessage, 'ข้อความเอง');
  assert.equal(G2.isApiError_(e), true);
  assert.equal(G2.isApiError_(new Error('x')), false);
  assert.equal(G2.isApiError_({ apiCode: 'X', apiMessage: 'y' }), false);
  assert.equal(G2.isApiError_(null), false);
});
