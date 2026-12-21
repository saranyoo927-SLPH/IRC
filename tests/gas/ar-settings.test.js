import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { seedAr, assertNoPii, AR_PII } from '../helpers/ar.js';
import fx from '../fixtures/tlm-upstream.js';

const { ctx: G } = loadGas();
const MAPPING = [
  { right_name: 'UC ใน จังหวัด', group: 'UC', ar_account: '1101', rev_account: '4101' },
  { right_name: 'ประกันสังคม', group: 'SSO', ar_account: '1102', rev_account: '4102' },
];
const base = { hn: '990100201', name: 'สมชาย ทดสอบ', admit_date: '2026-10-01', origin_right: 'UC ใน จังหวัด', right_name: 'UC ใน จังหวัด', kind: 'MAIN', adj_amount: 0 };
const CASES = [
  { ...base, case_key: '990000101', case_id: 'aaaaaaaaaaaa', an: '990000101', disch_date: '2026-11-05', setup_amount: 10000, comp: 8000, refs: 'R1' },
  { ...base, case_key: '990000102', case_id: 'bbbbbbbbbbbb', an: '990000102', disch_date: '2026-11-20', setup_amount: 5000, comp: 7000, refs: 'R1', receipt_no: 'RC1', received_date: '2026-12-01' },
  { ...base, case_key: '990000103', case_id: 'cccccccccccc', an: '990000103', origin_right: 'ประกันสังคม', right_name: 'ประกันสังคม', disch_date: '2026-05-01', setup_amount: 3000 },
];

function fake({ cases = CASES } = {}) {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, fetch: () => ({ status: 200, text: JSON.stringify(fx) }) });
  seedAr(f, { mapping: MAPPING, cases });
  return f;
}
const api = (f, tok, action, p = {}) => {
  const r = call(f, G, tok, action, { reg: 'IPD', ...p });
  if (!r.ok) AR_PII.forEach((x) => assert.ok(!r.error.message.includes(x)));
  return r;
};
const row = (n) => ({ right_name: 'สิทธิ ' + n, group: 'G' + n, ar_account: '11' + n, rev_account: '41' + n });

test('mapping.save replaces everything, normalises, audits and bumps', () => {
  const f = fake();
  const t = loginAs(f, G, 'ADMIN');
  const r = api(f, t, 'ar.mapping.save', { rows: [{ right_name: '  สิทธิ   หนึ่ง ', group: ' A ', ar_account: ' 1 ', rev_account: '' }, row(2)] });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(f.sheets['ar:IPD'].MAPPING, [{ right_name: 'สิทธิ หนึ่ง', group: 'A', ar_account: '1', rev_account: '' }, row(2)]);
  const a = f.sheets.core.AUDIT.find((x) => x.action === 'mapping.save');
  assert.equal(a.module, 'ar'); assert.equal(a.target, 'IPD');
  assert.deepEqual(JSON.parse(a.detail), { rows: 2 });
  assert.equal(f.svc.props.get('AR_IPD_VER'), '1');
});

test('mapping.save validation and capability', () => {
  const f = fake();
  const t = loginAs(f, G, 'ADMIN');
  const dup = api(f, t, 'ar.mapping.save', { rows: [row(1), { ...row(2), right_name: 'สิทธิ  1' }] });
  assert.equal(dup.error.code, 'INVALID_INPUT');
  assert.equal(dup.error.message, 'สิทธิซ้ำ แถวที่ 2');
  assert.equal(api(f, t, 'ar.mapping.save', { rows: [] }).error.code, 'INVALID_INPUT');
  assert.equal(api(f, t, 'ar.mapping.save', { rows: Array.from({ length: 501 }, (_, i) => row(i)) }).error.code, 'INVALID_INPUT');
  assert.equal(api(f, t, 'ar.mapping.save', { rows: [{ ...row(1), group: '' }] }).error.code, 'INVALID_INPUT');
  assert.equal(api(f, t, 'ar.mapping.save', { rows: [{ ...row(1), ar_account: 'x'.repeat(41) }] }).error.code, 'INVALID_INPUT');
  assert.equal(api(f, t, 'ar.mapping.save', { rows: ['x'] }).error.code, 'INVALID_INPUT');
  assert.equal(f.sheets['ar:IPD'].MAPPING.length, 2);
  assert.equal(api(f, loginAs(f, G, 'CLAIM_STAFF'), 'ar.mapping.save', { rows: [row(1)] }).error.code, 'FORBIDDEN');
});

test('settings.save: source goes to core SETTINGS, cr/prb to the register, audit, bump', () => {
  const f = fake();
  const t = loginAs(f, G, 'ADMIN');
  assert.equal(api(f, t, 'ar.meta').data.source, 'legacy');
  assert.equal(api(f, t, 'ar.settings.save', {}).error.code, 'INVALID_INPUT');
  assert.equal(api(f, t, 'ar.settings.save', { source: 'x' }).error.code, 'INVALID_INPUT');
  assert.equal(api(f, t, 'ar.settings.save', { cr_right: '' }).error.code, 'INVALID_INPUT');
  const r = api(f, t, 'ar.settings.save', { source: 'irc', cr_right: ' สิทธิ CR ใหม่ ', prb_right: 'สิทธิ PRB ใหม่' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(f.sheets.core.SETTINGS.find((x) => x.key === 'ar.IPD.source').value, 'irc');
  assert.equal(f.sheets['ar:IPD'].SETTINGS.find((x) => x.key === 'cr_right').value, 'สิทธิ CR ใหม่');
  assert.equal(api(f, t, 'ar.meta').data.source, 'irc');
  assert.equal(api(f, t, 'ar.meta').data.settings.prb_right, 'สิทธิ PRB ใหม่');
  api(f, t, 'ar.settings.save', { source: 'legacy' });
  assert.equal(f.sheets.core.SETTINGS.filter((x) => x.key === 'ar.IPD.source').length, 1);
  assert.equal(api(f, t, 'ar.meta').data.source, 'legacy');
  const a = f.sheets.core.AUDIT.filter((x) => x.action === 'settings.save');
  assert.deepEqual(JSON.parse(a[0].detail), { source: 'irc', cr_right: 'สิทธิ CR ใหม่', prb_right: 'สิทธิ PRB ใหม่' });
  assert.equal(f.svc.props.get('AR_IPD_VER'), '2');
  assert.equal(api(f, loginAs(f, G, 'CLAIM_STAFF'), 'ar.settings.save', { source: 'irc' }).error.code, 'FORBIDDEN');
});

test('ar.data with source irc: no legacy call, 9 fields, no personal value', () => {
  const f = fake();
  const t = loginAs(f, G, 'ADMIN');
  api(f, t, 'ar.settings.save', { source: 'irc' });
  const n = f.fetchCalls.length;
  const r = call(f, G, undefined, 'ar.data');
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(f.fetchCalls.length, n);
  // d/m/yyyy (CE) is the shape the dashboard's arAsOfBE turns into BE (M8)
  assert.equal(r.data.asOf, '15/12/2026');
  assert.equal(r.data.rows.length, 3);
  r.data.rows.forEach((x) => assert.deepEqual(Object.keys(x).sort(), ['ag', 'cl', 'cp', 'db', 'fn', 'md', 'ou', 'pd', 'st']));
  assert.deepEqual(r.data.rows[0], { fn: 'UC', db: 10000, cp: 8000, pd: 0, ou: 8000, md: '11/2569', st: 'ค้างชำระ', ag: '90 วัน', cl: 'ได้รับ REP แล้ว' });
  assert.deepEqual(r.data.rows[1], { fn: 'UC', db: 5000, cp: 7000, pd: 5000, ou: 0, md: '11/2569', st: 'ชำระแล้ว', ag: '30 วัน', cl: 'ได้รับ REP แล้ว' });
  assert.equal(r.data.rows[2].cl, 'รอ REP');
  assertNoPii(r);
  assert.ok(r.meta.cachedAt);
});

test('home AR card from the register; a register write invalidates the home cache', () => {
  const f = fake();
  const t = loginAs(f, G, 'ADMIN');
  api(f, t, 'ar.settings.save', { source: 'irc' });
  const home = () => G.handle_({ action: 'home.summary', fy: 2570 }, f.svc).data.cards.AR;
  const c = JSON.parse(JSON.stringify(home()));
  assert.equal(c.state, 'ok');
  assert.equal(c.badge.label, 'เก็บได้ (IPD)');
  assert.ok(Math.abs(c.badge.value - (5000 / 15000) * 100) < 1e-9);
  assert.deepEqual(c.metrics, [{ label: 'ลูกหนี้คงเหลือ (IPD)', value: 11000, unit: 'บาท' }, { label: 'จำนวนราย (IPD)', value: 3, unit: 'ราย' }]);
  f.sheets['ar:IPD'].CASES.pop();
  assert.equal(home().metrics[1].value, 3); // cached
  api(f, t, 'ar.settings.save', { cr_right: 'ใหม่' }); // bump
  assert.equal(home().metrics[1].value, 2);
  f.sheets['ar:IPD'].CASES.length = 0;
  api(f, t, 'ar.settings.save', { cr_right: 'ใหม่2' });
  assert.equal(home().state, 'nodata');
});

// ---- one OPD register per right ----
const opdFake = (props = {}) => makeFakeSvc({ props: { PIN_PEPPER: 'pep', AR_OPD_UC_SPREADSHEET_ID: 'u', AR_OPD_OFC_SPREADSHEET_ID: 'o', ...props } });
const opdApi = (f, tok, reg, action, p = {}) => call(f, G, tok, action, { reg, ...p });
const m = (right_name) => ({ right_name, group: 'G', ar_account: '', rev_account: '' });

test('OPD mapping.save refuses a right another installed OPD register has, names it, and writes nothing', () => {
  const f = opdFake();
  seedAr(f, { mapping: [m('UC ใน จังหวัด')] }, 'OPD_UC');
  const t = loginAs(f, G, 'ADMIN');
  const auditBefore = f.sheets.core.AUDIT.length;
  const r = opdApi(f, t, 'OPD_OFC', 'ar.mapping.save', { rows: [m('ข้าราชการ'), m('UC  ใน   จังหวัด')] });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'CONFLICT');
  assert.ok(r.error.message.includes('UC ใน จังหวัด (ผู้ป่วยนอก UC)'), r.error.message);
  assert.equal(f.sheets['ar:OPD_OFC'].MAPPING.length, 0);
  assert.equal(f.sheets.core.AUDIT.length, auditBefore);
});

test('the cr_right of either register is not a clash', () => {
  const f = opdFake();
  seedAr(f, { mapping: [m('กองทุนย่อยCENTRAL REIMBURSE')] }, 'OPD_UC');
  const t = loginAs(f, G, 'ADMIN');
  const r = opdApi(f, t, 'OPD_OFC', 'ar.mapping.save', { rows: [m('กองทุนย่อยCENTRAL REIMBURSE'), m('ข้าราชการ')] });
  assert.equal(r.ok, true, JSON.stringify(r.error));
});

test('a register without its Script Property is skipped', () => {
  const f = opdFake({ AR_OPD_UC_SPREADSHEET_ID: '' });
  seedAr(f, { mapping: [m('UC ใน จังหวัด')] }, 'OPD_UC');
  const t = loginAs(f, G, 'ADMIN');
  const r = opdApi(f, t, 'OPD_OFC', 'ar.mapping.save', { rows: [m('UC ใน จังหวัด')] });
  assert.equal(r.ok, true, JSON.stringify(r.error));
});

test('IPD is outside the rule both ways', () => {
  const f = opdFake();
  seedAr(f, { mapping: [m('UC ใน จังหวัด')] }, 'OPD_UC');
  const t = loginAs(f, G, 'ADMIN');
  assert.equal(opdApi(f, t, 'IPD', 'ar.mapping.save', { rows: [m('UC ใน จังหวัด')] }).ok, true);
  assert.equal(opdApi(f, t, 'OPD_UC', 'ar.mapping.save', { rows: [m('UC ใน จังหวัด')] }).ok, true);
});

test('more than ten clashes list ten and a count', () => {
  const f = opdFake();
  const names = Array.from({ length: 12 }, (_, i) => 'ส' + i);
  seedAr(f, { mapping: names.map(m) }, 'OPD_UC');
  const t = loginAs(f, G, 'ADMIN');
  const r = opdApi(f, t, 'OPD_OFC', 'ar.mapping.save', { rows: names.map(m) });
  assert.equal(r.error.code, 'CONFLICT');
  assert.ok(r.error.message.includes(' และอีก 2 สิทธิ'), r.error.message);
  assert.equal(r.error.message.split('(ผู้ป่วยนอก UC)').length - 1, 10);
});

test('ar.mappings: installed OPD registers only, right names only, needs ar.import', () => {
  const f = opdFake();
  seedAr(f, { mapping: [m('ก'), m('ข')] }, 'OPD_UC');
  seedAr(f, { mapping: [m('ค')] }, 'OPD_OFC');
  seedAr(f, { mapping: [m('ง')] }, 'IPD');
  seedAr(f, { mapping: [m('จ')] }, 'OPD_LGO');
  const t = loginAs(f, G, 'ADMIN');
  const r = opdApi(f, t, 'OPD_UC', 'ar.mappings');
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(JSON.parse(JSON.stringify(r.data)), { regs: { OPD_UC: ['ก', 'ข'], OPD_OFC: ['ค'] } });
  const v = loginAs(f, G, 'VIEWER');
  assert.equal(opdApi(f, v, 'OPD_UC', 'ar.mappings').error.code, 'FORBIDDEN');
});

test('a custom cr_right is exempt on both sides: the saving register\'s own and the owner\'s; other shared rights still clash', () => {
  const CR = 'สิทธิ CR ทดสอบ';
  const f = opdFake();
  seedAr(f, { mapping: [m(CR), m('ร่วม')] }, 'OPD_UC');
  const t = loginAs(f, G, 'ADMIN');
  // own side: OFC's custom cr_right may sit in its MAPPING although UC lists it too
  assert.equal(opdApi(f, t, 'OPD_OFC', 'ar.settings.save', { cr_right: CR }).ok, true);
  let r = opdApi(f, t, 'OPD_OFC', 'ar.mapping.save', { rows: [m(CR), m('ข้าราชการ')] });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  // a different shared right still clashes
  r = opdApi(f, t, 'OPD_OFC', 'ar.mapping.save', { rows: [m(CR), m('ร่วม')] });
  assert.equal(r.error.code, 'CONFLICT');
  assert.ok(r.error.message.includes('ร่วม') && !r.error.message.includes(CR), r.error.message);
  // owner side: UC's custom cr_right is not an owner of that right for a third register
  const g = opdFake({ AR_OPD_LGO_SPREADSHEET_ID: 'l' });
  seedAr(g, { mapping: [m(CR)] }, 'OPD_UC');
  const u = loginAs(g, G, 'ADMIN');
  assert.equal(opdApi(g, u, 'OPD_UC', 'ar.settings.save', { cr_right: CR }).ok, true);
  r = opdApi(g, u, 'OPD_LGO', 'ar.mapping.save', { rows: [m(CR)] });
  assert.equal(r.ok, true, JSON.stringify(r.error));
});

test('IPD is not an OPD owner: its MAPPING never clashes and ar.mappings does not list it', () => {
  const f = opdFake({ AR_IPD_SPREADSHEET_ID: 'i' });
  seedAr(f, { mapping: [m('R')] }, 'IPD');
  const t = loginAs(f, G, 'ADMIN');
  const r = opdApi(f, t, 'OPD_OFC', 'ar.mapping.save', { rows: [m('R')] });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const l = opdApi(f, t, 'OPD_OFC', 'ar.mappings');
  assert.equal(l.ok, true, JSON.stringify(l.error));
  assert.ok(!('IPD' in l.data.regs), JSON.stringify(l.data));
});
