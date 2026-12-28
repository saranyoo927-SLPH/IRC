import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call, seedDmis, importRep } from '../helpers/dmis.js';
import { PEOPLE, REPS } from '../fixtures/dmis/reps.js';

const { ctx: G } = loadGas();

const ACTIONS = ['dmis.settings.get', 'dmis.settings.saveFund', 'dmis.settings.saveCode', 'dmis.settings.saveHcode'];
const fundParams = (over = {}) => ({
  code: 'DMTB', name_th: 'วัณโรค', description: 'ทดสอบ', icon: 'wind', deadline_days: '360', assignee: '', sort: '10', active: 'Y', ...over,
});

// Admin session with the seed settings and DMTB REPs A, B, C imported (cases: P1 TODO, P4 NO_ACTION, P2/P3 PAID).
function setup(opts = {}) {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, ...opts });
  seedDmis(f, G, []);
  const admin = loginAs(f, G, 'ADMIN');
  ['A', 'B', 'C'].forEach((k) => {
    const r = importRep(f, G, admin, REPS[k]);
    assert.equal(r.ok, true, 'import ' + k + ': ' + JSON.stringify(r.error));
  });
  return { f, admin };
}
const caseOf = (f, person, item) => f.sheets.dmis.CASES.find((c) => c.pid === PEOPLE[person].pid && c.item === item);
const ver = (f) => f.svc.props.get('DMIS_VER');
const settingsAudit = (f) => f.sheets.core.AUDIT.filter((a) => a.action === 'settings');

test('only ADMIN', () => {
  const { f, admin } = setup();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  ACTIONS.forEach((a) => {
    assert.equal(call(f, G, undefined, a, fundParams()).error.code, 'AUTH_REQUIRED', a);
    assert.equal(call(f, G, claim, a, fundParams()).error.code, 'FORBIDDEN', a);
  });
  assert.equal(settingsAudit(f).length, 0);
  assert.equal(call(f, G, admin, 'dmis.settings.get').ok, true);
});

test('get returns hcode, all funds incl. inactive, codes and capacity', () => {
  const { f, admin } = setup();
  f.sheets.dmis.FUNDS.find((r) => r.code === 'DNAP').active = 'N';
  const r = call(f, G, admin, 'dmis.settings.get');
  assert.equal(r.ok, true);
  assert.equal(r.data.hcode, '11069');
  assert.equal(r.data.funds.length, f.sheets.dmis.FUNDS.length);
  assert.equal(r.data.funds.find((x) => x.code === 'DNAP').active, 'N');
  assert.ok(r.data.codes.some((c) => c.code === 'TB332'));
  assert.equal(r.data.cellWarn, false);
  assert.equal(r.data.cellLimit, 10000000);
});

test('saveCode TB332 fixable N -> open case becomes NO_ACTION and logs source settings', () => {
  const { f, admin } = setup();
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').state, 'TODO');
  const v0 = ver(f);
  const r = call(f, G, admin, 'dmis.settings.saveCode', { code: 'TB332', description: 'ทดสอบ', fixable: 'N' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.data.fixable, 'N');
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').state, 'NO_ACTION');
  assert.equal(f.sheets.dmis.DENY_CODES.filter((c) => c.code === 'TB332').length, 1);
  const log = f.sheets.dmis.CASE_LOG.filter((l) => l.source === 'settings');
  assert.equal(log.length, 1);
  assert.equal(log[0].from_state, 'TODO');
  assert.equal(log[0].to_state, 'NO_ACTION');
  assert.equal(log[0].username, 'admin1');
  assert.equal(ver(f), String(Number(v0) + 1));
  const a = settingsAudit(f);
  assert.equal(a.length, 1);
  assert.equal(a[0].module, 'dmis');
  assert.equal(a[0].target, 'TB332');
  assert.deepEqual(JSON.parse(a[0].detail).field, ['fixable']);
});

test('saveCode never changes the description, sent or not', () => {
  const { f, admin } = setup();
  const row = () => f.sheets.dmis.DENY_CODES.find((c) => c.code === 'TB332');
  row().description = 'จากไฟล์';
  assert.equal(call(f, G, admin, 'dmis.settings.saveCode', { code: 'TB332', description: 'พิมพ์เอง', fixable: 'N' }).data.description, 'จากไฟล์');
  assert.equal(call(f, G, admin, 'dmis.settings.saveCode', { code: 'TB332', fixable: 'Y' }).ok, true);
  assert.deepEqual([row().description, row().fixable], ['จากไฟล์', 'Y']);
});

test('saveCode KT099 fixable Y -> NO_ACTION case becomes TODO', () => {
  const { f, admin } = setup();
  assert.equal(caseOf(f, 'P4', 'ค่ายา').state, 'NO_ACTION');
  const r = call(f, G, admin, 'dmis.settings.saveCode', { code: 'KT099', description: 'x', fixable: 'Y' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(caseOf(f, 'P4', 'ค่ายา').state, 'TODO');
  assert.ok(f.sheets.dmis.CASE_LOG.some((l) => l.source === 'settings' && l.to_state === 'TODO'));
});

test('saveCode upserts an unknown code once and does not touch cases when fixable is unchanged', () => {
  const { f, admin } = setup();
  const before = f.sheets.dmis.CASE_LOG.length;
  const v0 = ver(f);
  const r = call(f, G, admin, 'dmis.settings.saveCode', { code: 'ZZ9', fixable: 'Y' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(f.sheets.dmis.DENY_CODES.filter((c) => c.code === 'ZZ9').map((c) => [c.fund, c.updated_by]), [['', 'admin1']]);
  assert.equal(call(f, G, admin, 'dmis.settings.saveCode', { code: 'ZZ9', description: 'แก้ไข', fixable: 'N' }).ok, true);
  assert.equal(f.sheets.dmis.DENY_CODES.filter((c) => c.code === 'ZZ9').length, 1);
  assert.equal(f.sheets.dmis.DENY_CODES.find((c) => c.code === 'ZZ9').description, '', 'a sent description is ignored');
  assert.equal(f.sheets.dmis.CASE_LOG.length, before);
  assert.equal(ver(f), String(Number(v0) + 2));
});

test('saveFund DMTB deadline 30 -> deadline_date recomputed; dmis.funds shows new name after save', () => {
  const { f, admin } = setup();
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').deadline_date, '2027-09-27');
  const nameOf = () => call(f, G, admin, 'dmis.funds', { fy: 2570 }).data.cards.find((c) => c.code === 'DMTB').name;
  const oldName = nameOf();
  const r = call(f, G, admin, 'dmis.settings.saveFund', fundParams({ name_th: 'วัณโรคใหม่', deadline_days: '30' }));
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.data.deadline_days, '30');
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').deadline_date, '2026-11-01');
  assert.equal(nameOf(), 'วัณโรคใหม่');
  assert.notEqual(oldName, 'วัณโรคใหม่');
  const a = settingsAudit(f);
  assert.equal(a.length, 1);
  assert.equal(a[0].target, 'DMTB');
  assert.ok(JSON.parse(a[0].detail).field.includes('deadline_days'));
  assert.ok(JSON.parse(a[0].detail).field.includes('name_th'));
});

// 2026-12-28: a save stopped while the whole CASES sheet was being rewritten, after the DENY_CODES row was written.
test('a settings save patches only the state columns of the changed cases, state last', () => {
  const { f, admin } = setup();
  const id = caseOf(f, 'P1', 'ค่าบริการ').case_id;
  const store = f.svc.store;
  const patched = [];
  f.svc.store = (db) => {
    const st = store(db);
    return db !== 'dmis' ? st : {
      ...st,
      writeAll: (sheet, rows) => { if (sheet === 'CASES') throw new Error('whole CASES rewrite'); return st.writeAll(sheet, rows); },
      patchMany: (sheet, key, patches) => { patched.push([sheet, key, patches]); return st.patchMany(sheet, key, patches); },
    };
  };
  const r = call(f, G, admin, 'dmis.settings.saveCode', { code: 'TB332', description: 'x', fixable: 'N' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(patched.length, 1);
  const [sheet, key, patches] = patched[0];
  assert.deepEqual([sheet, key], ['CASES', 'case_id']);
  assert.deepEqual(Object.keys(patches), [id]);
  assert.deepEqual(Object.keys(patches[id]), ['deadline_date', 'failed_n', 'updated_at', 'state']);
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').state, 'NO_ACTION');
});

test('saving a code again finishes a restate that stopped midway', () => {
  const { f, admin } = setup();
  f.sheets.dmis.DENY_CODES.find((c) => c.code === 'TB332').fixable = 'N'; // written; the cases were not
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').state, 'TODO');
  const v0 = ver(f);
  const save = () => call(f, G, admin, 'dmis.settings.saveCode', { code: 'TB332', description: 'x', fixable: 'N' });
  assert.equal(save().ok, true);
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').state, 'NO_ACTION');
  const logs = () => f.sheets.dmis.CASE_LOG.filter((l) => l.source === 'settings').length;
  assert.equal(logs(), 1);
  assert.equal(ver(f), String(Number(v0) + 1));
  assert.equal(save().ok, true);
  assert.equal(logs(), 1, 'nothing left to restate');
});

test('saving a fund again finishes a deadline restate that stopped midway', () => {
  const { f, admin } = setup();
  f.sheets.dmis.FUNDS.find((x) => x.code === 'DMTB').deadline_days = '30';
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').deadline_date, '2027-09-27');
  assert.equal(call(f, G, admin, 'dmis.settings.saveFund', fundParams({ deadline_days: '30' })).ok, true);
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').deadline_date, '2026-11-01');
});

test('saveFund without a deadline change does not restate cases; bumps once', () => {
  const { f, admin } = setup();
  const logs = f.sheets.dmis.CASE_LOG.length;
  const dl = caseOf(f, 'P1', 'ค่าบริการ').deadline_date;
  const v0 = ver(f);
  const cur = f.sheets.dmis.FUNDS.find((x) => x.code === 'DMTB');
  const r = call(f, G, admin, 'dmis.settings.saveFund', fundParams({ deadline_days: cur.deadline_days, name_th: 'ชื่อใหม่' }));
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').deadline_date, dl);
  assert.equal(f.sheets.dmis.CASE_LOG.length, logs);
  assert.equal(ver(f), String(Number(v0) + 1));
  assert.deepEqual(JSON.parse(settingsAudit(f)[0].detail).field.filter((x) => !['name_th', 'description', 'icon', 'sort', 'active', 'assignee'].includes(x)), []);
});

test('saveFund inserts a new fund and validates the assignee', () => {
  const { f, admin } = setup();
  const n = f.sheets.dmis.FUNDS.length;
  const r = call(f, G, admin, 'dmis.settings.saveFund', fundParams({ code: 'NEWF', name_th: 'กองทุนใหม่', deadline_days: '' }));
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(f.sheets.dmis.FUNDS.length, n + 1);
  assert.equal(JSON.parse(settingsAudit(f)[0].detail).field.length, 8);
  const bad = call(f, G, admin, 'dmis.settings.saveFund', fundParams({ code: 'NEWF', assignee: 'nobody' }));
  assert.equal(bad.error.code, 'INVALID_INPUT');
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const good = call(f, G, admin, 'dmis.settings.saveFund', fundParams({ code: 'NEWF', name_th: 'กองทุนใหม่', deadline_days: '', assignee: 'claim1' }));
  assert.equal(good.ok, true, JSON.stringify(good.error));
  assert.ok(claim);
  assert.equal(f.sheets.dmis.FUNDS.find((x) => x.code === 'NEWF').assignee, 'claim1');
});

test('saveHcode then importBegin of a REP with the old hcode -> INVALID_INPUT', () => {
  const { f, admin } = setup();
  const v0 = ver(f);
  const r = call(f, G, admin, 'dmis.settings.saveHcode', { hcode: '10999' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(call(f, G, admin, 'dmis.settings.get').data.hcode, '10999');
  const row = f.sheets.core.SETTINGS.find((s) => s.key === 'dmis.hcode');
  assert.equal(row.value, '10999');
  assert.equal(row.updated_by, 'admin1');
  assert.ok(row.updated_at);
  const def = REPS.D || REPS.E;
  const b = call(f, G, admin, 'dmis.importBegin', { rep: def.rep, denyCodes: def.denyCodes, fileName: 'x.xls', rowCount: def.items.length });
  assert.equal(b.ok, false);
  assert.equal(b.error.code, 'INVALID_INPUT');
  // second save updates the same row
  assert.equal(call(f, G, admin, 'dmis.settings.saveHcode', { hcode: '11069' }).ok, true);
  assert.equal(f.sheets.core.SETTINGS.filter((s) => s.key === 'dmis.hcode').length, 1);
  assert.equal(ver(f), String(Number(v0) + 2));
  assert.equal(settingsAudit(f).length, 2);
});

test('validation', () => {
  const { f, admin } = setup();
  const v0 = ver(f);
  const bad = (action, p) => assert.equal(call(f, G, admin, action, p).error.code, 'INVALID_INPUT', JSON.stringify(p));
  bad('dmis.settings.saveFund', fundParams({ icon: 'x y' }));
  bad('dmis.settings.saveFund', fundParams({ deadline_days: '0' }));
  bad('dmis.settings.saveFund', fundParams({ deadline_days: '3651' }));
  bad('dmis.settings.saveFund', fundParams({ deadline_days: '1.5' }));
  bad('dmis.settings.saveFund', fundParams({ name_th: '' }));
  bad('dmis.settings.saveFund', fundParams({ name_th: 'ก'.repeat(81) }));
  bad('dmis.settings.saveFund', fundParams({ description: 'ก'.repeat(201) }));
  bad('dmis.settings.saveFund', fundParams({ code: 'dmtb' }));
  bad('dmis.settings.saveFund', fundParams({ code: 'A' }));
  bad('dmis.settings.saveFund', fundParams({ sort: '10000' }));
  bad('dmis.settings.saveFund', fundParams({ sort: '-1' }));
  bad('dmis.settings.saveFund', fundParams({ active: 'yes' }));
  bad('dmis.settings.saveCode', { code: 'tb332', description: '', fixable: 'N' });
  bad('dmis.settings.saveCode', { code: 'TB332', description: '', fixable: 'maybe' });
  bad('dmis.settings.saveHcode', { hcode: '1106' });
  bad('dmis.settings.saveHcode', { hcode: '1106a' });
  bad('dmis.settings.saveHcode', {});
  assert.equal(ver(f), v0);
  assert.equal(settingsAudit(f).length, 0);
  assert.equal(f.sheets.core.SETTINGS.length, 0);
});

test('cellWarn', () => {
  const { f, admin } = setup({ cellCountOverride: 8000000 });
  const r = call(f, G, admin, 'dmis.settings.get');
  assert.equal(r.data.cellCount, 8000000);
  assert.equal(r.data.cellWarn, true);
});
