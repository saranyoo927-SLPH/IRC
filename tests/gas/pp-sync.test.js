import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { PP_PII, assertNoPpPii, toTabs } from '../helpers/pp.js';
import { PP_SCENARIOS } from '../fixtures/pp/scenarios.js';

const { ctx: G, ev } = loadGas();
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../gas/src');

// Synthetic sheet ids: registry and Statement files of FY 2569 and FY 2570.
const SVC_FILE = 'S1b2C3d4E5f6G7h8I9j0K1l2';
const STM_FILE = 'T1b2C3d4E5f6G7h8I9j0K1l2';
const SVC_FILE_70 = 'U1b2C3d4E5f6G7h8I9j0K1l2';
const STM_FILE_70 = 'V1b2C3d4E5f6G7h8I9j0K1l2';
const FILE_IDS = [SVC_FILE, STM_FILE, SVC_FILE_70, STM_FILE_70];

const scenario = (id) => PP_SCENARIOS.find((s) => s.id === id);
const fx = (id, rows) => rows.find((r) => r._fx === id);
const shift = (r, o) => ({ ...r, ...o });
// Every scenario row once (ambiguous and human-verified share theirs).
const ALL_SVC = [...new Set(PP_SCENARIOS.flatMap((s) => s.services))];
const ALL_STM = [...new Set(PP_SCENARIOS.flatMap((s) => s.stm))];
const ANC_A = scenario('paid-single').services[0];
const STM_A = scenario('paid-single').stm[0];
// One service and its Statement row in FY 2570, and one unpaid service in FY 2568: never part of FY 2569.
const SVC_70 = shift(ANC_A, { _fx: 'x-anc70', row: 90, date: '2026-10-05', rep_ref: '690000101', seq: '' });
const STM_70 = shift(STM_A, { _fx: 'x-stm70', date: '2026-10-05', rep: '690000101', tran: '710101', seq: '' });
const SVC_68 = shift(ANC_A, { _fx: 'x-anc68', row: 91, date: '2025-09-20', rep_ref: '690000102', seq: '' });

const inFy69 = (d) => d >= '2025-10-01' && d <= '2026-09-30';
const setting = (f, key) => (f.sheets.pp.SETTINGS.find((r) => r.key === key) || {}).value;
// The live-slot pointer of an FY: its one SETTINGS row parsed, {} before the first sync.
const active = (f, fy = 2569) => JSON.parse(setting(f, 'fy.' + fy + '.active') || '{}');
const lastLog = (f) => f.sheets.pp.SYNC_LOG[f.sheets.pp.SYNC_LOG.length - 1];
const warningsOf = (row) => JSON.parse(row.warnings);
const parseE = () => G.ppEngineBuild_({ fy: 2569, nowMs: 0, prices: [] });

// A Statement export that still has its detail tab but no data row (the header and a blank line).
function emptyStatementFile() {
  const file = toTabs([STM_A], 'statement');
  file.tabs[0].values[1] = file.tabs[0].values[1].map(() => '');
  return file;
}

function setup({ services = [...ALL_SVC, SVC_70, SVC_68], statements = [...ALL_STM, STM_70], stmFile, now, cellCountOverride } = {}) {
  const sources = { [SVC_FILE]: toTabs(services, 'service'), [STM_FILE]: stmFile || toTabs(statements, 'statement') };
  const f = makeFakeSvc({ gas: G, sources, props: { PIN_PEPPER: 'pep' }, ...(now ? { now } : {}), ...(cellCountOverride !== undefined ? { cellCountOverride } : {}) });
  f.sources = sources;
  f.svc.store('pp').append('PRICES', G.ppSeedPriceRows_(2569));
  configure(f, 2569, [SVC_FILE], [STM_FILE]);
  return f;
}
function configure(f, fy, service, statement) {
  G.ppSetSettings_(f.svc, { ['fy.' + fy + '.service_ids']: JSON.stringify(service), ['fy.' + fy + '.statement_ids']: JSON.stringify(statement) }, 'admin1');
}
const sync = (f, opts = {}) => plain(G.ppSync_(f.svc, opts.fy || 2569, { trigger: 'manual', username: 'admin1', ...opts }));
const slotSheet = (f, kind, slot, fy = 2569) => f.sheets.pp[kind + '_' + fy + '_' + slot];

// Registry rows as the sync reads them: parsed and keyed per file.
function parsedServices(f, id = SVC_FILE) {
  const rows = plain(G.ppParseServiceTabs_(parseE(), f.sources[id]).rows);
  return plain(G.ppAssignServiceKeys_(rows));
}
const svcKeyOf = (f, pred) => parsedServices(f).find(pred)._key;
const stmKeyOf = (f, pred) => {
  const E = parseE();
  return E.statementNaturalKey(G.ppParseStatementTabs_(E, f.sources[STM_FILE]).rows.find(pred));
};

// Wraps svc.store so a test can watch or act on one db's writes (the fake builds a store per call).
function hookStore(f, db, hooks) {
  const orig = f.svc.store;
  f.svc.store = (name) => {
    const s = orig.call(f.svc, name);
    if (name !== db) return s;
    const out = { ...s };
    Object.entries(hooks).forEach(([fn, h]) => { out[fn] = (...a) => h(s, ...a); });
    return out;
  };
  return () => { f.svc.store = orig; };
}

test('pp sync: toTabs gives the parsers back the scenario rows', () => {
  const E = parseE();
  const services = plain(G.ppParseServiceTabs_(E, toTabs(ALL_SVC, 'service')));
  assert.equal(services.rows.length, ALL_SVC.length);
  assert.deepEqual(services.tabsSkipped, []);
  const strip = (r) => { const o = { ...r }; delete o._fx; delete o.row; return o; };
  // Tabs group rows by sheet, so compare as sorted lists.
  const sorted = (rows) => rows.map((r) => JSON.stringify(Object.fromEntries(Object.entries(strip(r)).sort()))).sort();
  assert.deepEqual(sorted(services.rows), sorted(ALL_SVC.map((r) => ({ ...r, hn: E.normHN(r.hn), cid: E.normCID(r.cid) }))));
  const stm = plain(G.ppParseStatementTabs_(E, toTabs(ALL_STM, 'statement')));
  // The parser drops a row seen before in the same file (du-stm-copy repeats du-stm on another tab).
  assert.equal(stm.rows.length, ALL_STM.length - 1);
  stm.rows.forEach((got) => {
    const want = ALL_STM.find((x) => x.tran === got.tran && x.sheet === got.sheet);
    assert.deepEqual({ ...got }, strip({ ...want, hn: E.normHN(want.hn), cid: E.normCID(want.cid) }), want._fx);
  });
});

test('pp sync: case_key is PPC- + 32 hex of the anchor hash; the type ranking matches the engine', () => {
  const f = setup();
  const key = G.ppSyncCaseKey_(f.svc, { kind: 'SVC', key: '990000301|2025-12-01|x' });
  assert.equal(key, 'PPC-' + f.svc.crypto.sha256Hex('SVC:990000301|2025-12-01|x').slice(0, 32));
  assert.notEqual(G.ppSyncCaseKey_(f.svc, { kind: 'STM', key: '990000301|2025-12-01|x' }), key);
  const text = fs.readFileSync(path.join(SRC, 'PpEngineExceptions.js'), 'utf8');
  const literal = /const typeRank=(\{[^}]*\})/.exec(text)[1];
  assert.deepEqual(plain(ev('PP_SYNC_TYPE_RANK')), JSON.parse(literal.replace(/'/g, '"')));
});

test('pp sync: jobs sharing an anchor fold into one case of the top-ranked type with the union of services', () => {
  const f = setup();
  const E = parseE();
  const stmRow = { rep: '690000010', tran: '710010', hn: '990000302', cid: '', date: '2026-02-10', pp_paid: 390, seq: '' };
  const job = (type, score, svcKeys, fund) => ({
    type, score, priority: 'high', days: 3, financialRisk: type === 'ambiguous' ? 0 : 40, date: '2026-02-09', fund, service: fund + ' svc',
    anchor: { kind: 'STM', key: 'K1', svcKeys }, source: type === 'ambiguous' ? { _ambiguityStatement: stmRow } : { _id: 'REP-GROUP|K1', _repGroupStatement: stmRow },
  });
  const other = { type: 'unpaid', score: 90, priority: 'high', days: 1, financialRisk: 80, date: '2026-01-01', fund: 'F3', service: 's', anchor: { kind: 'SVC', key: 'K2', svcKeys: ['c'] }, source: { claims: [] } };
  const cases = plain(G.ppSyncFoldJobs_(f.svc, E, [job('ambiguous', 88, ['a', 'b'], 'F1'), other, job('rep-confirmed', 70, ['b', 'd'], 'F2')]));
  assert.equal(cases.length, 2);
  const c = cases.find((x) => x.kind === 'STM');
  assert.equal(c.caseKey, G.ppSyncCaseKey_(f.svc, { kind: 'STM', key: 'K1' }));
  assert.equal(c.top.type, 'rep-confirmed');
  assert.deepEqual([c.fund, c.service, c.month, c.date], ['F2', 'F2 svc', '2026-02', '2026-02-10']);
  assert.deepEqual(c.svcKeys, ['a', 'b', 'd']);
  assert.deepEqual(c.stmKeys, [E.statementNaturalKey(stmRow)]);
  assert.equal(c.risk, 40);
  assert.deepEqual(cases.map((x) => x.kind), ['SVC', 'STM'], 'cases are ordered by score, highest first');
});

test('pp sync: writes slot A, flips pointer, logs ok, rows only in FY', () => {
  const f = setup();
  const r = sync(f);
  assert.equal(r.status, 'ok');
  assert.match(r.runId, /^[0-9a-f]{16}$/);
  assert.equal(active(f).slot, 'A');
  assert.equal(active(f).run_id, r.runId);
  assert.equal(active(f).synced_at, f.svc.clock.nowIso());
  assert.equal(slotSheet(f, 'SVC', 'B'), undefined);

  const SVC = slotSheet(f, 'SVC', 'A'), STM = slotSheet(f, 'STM', 'A'), EXC = slotSheet(f, 'EXC', 'A'), AGG = slotSheet(f, 'AGG', 'A');
  assert.equal(SVC.length, r.svcRows);
  // stm_rows counts the FY's Statement rows; the PP(AI) 0 row nobody names (up-stm0) stays out of the slot.
  assert.equal(STM.length, r.stmRows - 1);
  assert.ok(warningsOf(lastLog(f)).includes('ไม่เก็บแถว Statement ที่ PP(AI) เป็น 0 และไม่มีบริการหรืองานอ้างถึง 1 แถว'));
  assert.ok(SVC.length > 10 && STM.length > 10);
  [SVC, STM, EXC, AGG].forEach((rows) => rows.forEach((x) => assert.equal(x.run_id, r.runId)));
  SVC.forEach((x) => { assert.ok(inFy69(x.date), x.date); assert.match(x.svc_id, /^[0-9a-f]{16}$/); });
  STM.forEach((x) => { assert.ok(inFy69(x.date), x.date); assert.match(x.stm_id, /^[0-9a-f]{16}$/); });
  assert.equal(new Set(SVC.map((x) => x.svc_id)).size, SVC.length);
  assert.equal(new Set(STM.map((x) => x.stm_id)).size, STM.length);
  assert.ok(!SVC.some((x) => x.date === '2026-10-05' || x.date === '2025-09-20'));
  assert.ok(!STM.some((x) => x.date === '2026-10-05'));
  // A reader of the slot (through either pp store) gets exactly the declared columns of each result sheet.
  ['SVC', 'STM', 'EXC', 'AGG'].forEach((kind) => {
    const cols = plain(ev('PP_RESULT_COLUMNS.' + kind));
    const read = plain(f.svc.store('pp').read(kind + '_2569_A'));
    assert.ok(read.length > 0, kind);
    read.forEach((x) => assert.deepEqual(Object.keys(x), cols, kind));
    assert.deepEqual(plain(f.svc.store('pp:raw').read(kind + '_2569_A')), read);
  });

  // One EXC row per case; every case of this run is open in CASES.
  const CASES = f.sheets.pp.CASES;
  assert.ok(EXC.length > 5);
  assert.equal(new Set(EXC.map((x) => x.case_id)).size, EXC.length);
  assert.equal(CASES.length, EXC.length);
  EXC.forEach((x) => assert.ok(CASES.some((c) => c.case_id === x.case_id)));
  CASES.forEach((c) => {
    assert.match(c.case_key, /^PPC-[0-9a-f]{32}$/);
    assert.deepEqual([c.fy, c.manual_state, c.assignee, c.note, c.open, c.first_seen_run, c.last_seen_run], ['2569', 'TODO', '', '', 'TRUE', r.runId, r.runId]);
    assert.ok(['SVC', 'STM'].includes(c.anchor_kind));
    assert.ok(Array.isArray(JSON.parse(c.svc_keys)));
    assert.ok(inFy69(c.month + '-01'), c.month);
  });
  // Every service named by a job links to it.
  const caseIds = new Set(EXC.map((x) => x.case_id));
  SVC.filter((x) => x.case_id).forEach((x) => assert.ok(caseIds.has(x.case_id)));
  EXC.forEach((x) => x.svc_ids.split(',').filter(Boolean).forEach((id) => assert.ok(SVC.some((s) => s.svc_id === id))));
  EXC.forEach((x) => x.stm_ids.split(',').filter(Boolean).forEach((id) => assert.ok(STM.some((s) => s.stm_id === id))));
  assert.ok(STM.some((x) => x.svc_ids) && SVC.some((x) => x.stm_ids), 'allocations link both ways');

  // AGG: one row per kind; PP(AI) received is the FY's Statement rows only.
  assert.deepEqual(AGG.map((x) => [x.kind, x.key]), [['cards', ''], ['months', ''], ['funds', ''], ['services', ''], ['refs', ''], ['ruleHealth', ''], ['patternCandidates', '']]);
  const cards = JSON.parse(AGG[0].value_json);
  assert.equal(cards.paid, STM.reduce((a, x) => a + Number(x.pp), 0));
  assert.ok(JSON.parse(AGG[1].value_json).every((m) => inFy69(m.month + '-01')));
  assert.ok(Array.isArray(JSON.parse(AGG[5].value_json).disabled));

  const log = f.sheets.pp.SYNC_LOG;
  assert.equal(log.length, 1);
  assert.deepEqual([log[0].run_id, log[0].fy, log[0].trigger, log[0].by, log[0].status, log[0].slot, log[0].svc_rows, log[0].stm_rows],
    [r.runId, '2569', 'manual', 'admin1', 'ok', 'A', String(r.svcRows), String(r.stmRows)]);
  assert.equal(log[0].tabs_read, String(f.sources[SVC_FILE].tabs.length + f.sources[STM_FILE].tabs.length));
  assert.ok(Array.isArray(warningsOf(log[0])));
  assert.equal(f.propsMap.has('PP_SYNC_LEASE'), false);

  // Result sheets go through the unlocked store; CASES and SYNC_LOG under the script lock.
  const writes = (sheet) => f.appendLog.filter((a) => a.sheet === sheet);
  ['SVC_2569_A', 'STM_2569_A', 'EXC_2569_A', 'AGG_2569_A'].forEach((s) => {
    assert.equal(writes(s).length, 2, s + ' ensureSheet + writeAll');
    assert.ok(writes(s).every((a) => !a.held), s);
  });
  ['CASES', 'SYNC_LOG'].forEach((s) => assert.ok(writes(s).length && writes(s).every((a) => a.held), s));
});

test('pp sync: second run writes slot B; first slot left untouched', () => {
  const f = setup();
  const r1 = sync(f);
  const before = plain(['SVC', 'STM', 'EXC', 'AGG'].map((k) => slotSheet(f, k, 'A')));
  const ids1 = slotSheet(f, 'EXC', 'A').map((x) => x.case_id).sort();
  f.setNow('2026-12-15T11:00:00+07:00');
  const r2 = sync(f);
  assert.equal(r2.status, 'ok');
  assert.notEqual(r2.runId, r1.runId);
  assert.equal(active(f).slot, 'B');
  assert.equal(active(f).run_id, r2.runId);
  assert.equal(active(f).synced_at, '2026-12-15T11:00:00+07:00');
  assert.deepEqual(plain(['SVC', 'STM', 'EXC', 'AGG'].map((k) => slotSheet(f, k, 'A'))), before);
  ['SVC', 'STM', 'EXC', 'AGG'].forEach((k) => slotSheet(f, k, 'B').forEach((x) => assert.equal(x.run_id, r2.runId)));
  assert.equal(slotSheet(f, 'SVC', 'B').length, r1.svcRows);
  // Same data, same cases: case ids hold across runs and no case is added.
  assert.deepEqual(slotSheet(f, 'EXC', 'B').map((x) => x.case_id).sort(), ids1);
  assert.equal(f.sheets.pp.CASES.length, ids1.length);
  // Nothing changed, so no row is written: an open case is seen by every run until one closes it.
  f.sheets.pp.CASES.forEach((c) => { assert.equal(c.first_seen_run, r1.runId); assert.equal(c.last_seen_run, r1.runId); });
  assert.equal(f.sheets.pp.CASE_LOG.length, 0, 'nothing changed, nothing logged');
  // A third run goes back to A.
  const r3 = sync(f);
  assert.equal(active(f).slot, 'A');
  slotSheet(f, 'SVC', 'A').forEach((x) => assert.equal(x.run_id, r3.runId));
});

test('pp sync: a failed slot write keeps the pointer on the previous slot', () => {
  const f = setup();
  const r1 = sync(f);
  f.failAppend.add('EXC_2569_B');
  assert.throws(() => G.ppSync_(f.svc, 2569, { trigger: 'manual', username: 'admin1' }), /writeAll failed/);
  assert.equal(active(f).slot, 'A');
  assert.equal(active(f).run_id, r1.runId);
  const log = lastLog(f);
  assert.equal(log.status, 'failed');
  assert.equal(log.slot, '');
  assert.equal(warningsOf(log)[0], 'เกิดข้อผิดพลาดระหว่างซิงก์');
  f.sheets.pp.CASES.forEach((c) => assert.equal(c.last_seen_run, r1.runId));
  assert.equal(f.propsMap.has('PP_SYNC_LEASE'), false);
  // A nightly run returns the failure instead of throwing.
  const n = plain(G.ppSync_(f.svc, 2569, { trigger: 'nightly', username: 'system' }));
  assert.deepEqual([n.status, n.message], ['failed', 'เกิดข้อผิดพลาดระหว่างซิงก์']);
  assert.equal(lastLog(f).trigger, 'nightly');
  assert.equal(active(f).slot, 'A');
});

test('pp sync: PP_VER names the run of the last slot flip; a timed-out or failed run leaves it', () => {
  const f = setup();
  assert.equal(f.svc.props.get('PP_VER'), null);
  const r1 = sync(f);
  assert.equal(f.svc.props.get('PP_VER'), r1.runId);
  assert.equal(sync(f, { budgetMs: 0 }).status, 'timeout');
  f.failAppend.add('EXC_2569_B');
  assert.throws(() => sync(f), /writeAll failed/);
  assert.equal(f.svc.props.get('PP_VER'), r1.runId);
  f.failAppend.delete('EXC_2569_B');
  const r2 = sync(f);
  assert.equal(f.svc.props.get('PP_VER'), r2.runId);
});

test('pp sync: registry with no service tab fails and keeps the previous slot', () => {
  const f = setup();
  const admin = loginAs(f, G, 'ADMIN');
  const r1 = sync(f);
  configure(f, 2569, [STM_FILE], [STM_FILE]);
  const r = call(f, G, admin, 'pp.sync.run', { fy: 2569 });
  assert.equal(r.ok, false);
  assert.deepEqual(r.error, { code: 'INVALID_INPUT', message: 'ไม่พบแถวบริการในไฟล์ทะเบียน ตรวจว่าใส่ไฟล์ถูกฝั่ง' });
  assert.equal(active(f).slot, 'A');
  assert.equal(active(f).run_id, r1.runId);
  const log = lastLog(f);
  assert.equal(log.status, 'failed');
  assert.equal(warningsOf(log)[0], 'ไม่พบแถวบริการในไฟล์ทะเบียน ตรวจว่าใส่ไฟล์ถูกฝั่ง');
  assert.deepEqual(JSON.parse(log.tabs_skipped), ['REP', 'REP (2)']);
  assert.equal(f.propsMap.has('PP_SYNC_LEASE'), false);

  // The other set-up errors: a file that cannot be opened, no price table, no registry file.
  configure(f, 2569, [SVC_FILE], [STM_FILE]);
  f.failSource.add(STM_FILE);
  assert.deepEqual(call(f, G, admin, 'pp.sync.run', { fy: 2569 }).error, { code: 'UPSTREAM_FAILED', message: 'เปิดไฟล์ Statement ลำดับที่ 1 ไม่ได้ ตรวจ ID และสิทธิ์การอ่าน' });
  configure(f, 2571, [SVC_FILE], [STM_FILE]);
  assert.deepEqual(call(f, G, admin, 'pp.sync.run', { fy: 2571 }).error, { code: 'INVALID_INPUT', message: 'ยังไม่มีตารางราคาของปีงบนี้' });
  assert.deepEqual(call(f, G, admin, 'pp.sync.run', { fy: 2572 }).error, { code: 'INVALID_INPUT', message: 'ยังไม่ได้ตั้งค่าไฟล์ทะเบียนของปีงบนี้' });
  assert.equal(active(f).slot, 'A');
  assert.equal(active(f, 2571).slot, undefined);
});

test('pp sync: an FY with no Statement file (or no registry file) is refused; nothing is read or written', () => {
  const f = setup();
  const admin = loginAs(f, G, 'ADMIN');
  configure(f, 2569, [SVC_FILE], []);
  const r = call(f, G, admin, 'pp.sync.run', { fy: 2569 });
  assert.deepEqual(r.error, { code: 'INVALID_INPUT', message: 'ยังไม่ได้ตั้งค่าไฟล์ Statement ของปีงบนี้' });
  const log = lastLog(f);
  assert.deepEqual([log.status, log.slot, log.svc_rows], ['failed', '', '0']);
  assert.equal(warningsOf(log)[0], 'ยังไม่ได้ตั้งค่าไฟล์ Statement ของปีงบนี้');
  assert.equal(f.sourceCalls.length, 0, 'no file is read');
  assert.deepEqual(['SVC', 'STM', 'EXC', 'AGG'].map((k) => slotSheet(f, k, 'A')), [undefined, undefined, undefined, undefined]);
  assert.deepEqual([f.sheets.pp.CASES.length, f.sheets.pp.CASE_LOG.length], [0, 0]);
  assert.equal(active(f).slot, undefined);
  // After a good sync, a Statement list emptied by the admin leaves the live slot and the queue as they were.
  configure(f, 2569, [SVC_FILE], [STM_FILE]);
  const ok = sync(f);
  const cases = plain(f.sheets.pp.CASES);
  configure(f, 2569, [SVC_FILE], []);
  const n = plain(G.ppSync_(f.svc, 2569, { trigger: 'nightly', username: 'system' }));
  assert.deepEqual([n.status, n.message], ['failed', 'ยังไม่ได้ตั้งค่าไฟล์ Statement ของปีงบนี้']);
  assert.equal(active(f).slot, 'A');
  assert.equal(active(f).run_id, ok.runId);
  assert.deepEqual(plain(f.sheets.pp.CASES), cases);
  assert.equal(slotSheet(f, 'SVC', 'B'), undefined);
  // The registry side is checked first.
  configure(f, 2569, [], []);
  assert.deepEqual(call(f, G, admin, 'pp.sync.run', { fy: 2569 }).error, { code: 'INVALID_INPUT', message: 'ยังไม่ได้ตั้งค่าไฟล์ทะเบียนของปีงบนี้' });
  configure(f, 2569, [], [STM_FILE]);
  assert.deepEqual(call(f, G, admin, 'pp.sync.run', { fy: 2569 }).error, { code: 'INVALID_INPUT', message: 'ยังไม่ได้ตั้งค่าไฟล์ทะเบียนของปีงบนี้' });
});

test('pp nightly: an FY counts as configured only when both sides have files', () => {
  const f = setup({ now: '2026-12-15T02:00:00+07:00' });
  f.sources[SVC_FILE_70] = toTabs([SVC_70], 'service');
  f.svc.store('pp').append('PRICES', G.ppSeedPriceRows_(2570));
  configure(f, 2570, [SVC_FILE_70], []);
  const n = plain(G.ppNightly_(f.svc));
  assert.deepEqual([n.fy, n.status], [2569, 'ok']);
  assert.equal(G.ppNightly_(f.svc), null, 'FY 2570 has no Statement file: not synced, not failed');
  assert.ok(!f.sheets.pp.SYNC_LOG.some((x) => x.fy === '2570'));
  assert.equal(setting(f, 'fy.2570.nightly_on'), undefined);
  configure(f, 2570, [], [SVC_FILE_70]);
  assert.equal(G.ppNightly_(f.svc), null);
});

test('pp sync: Statement rows with PP(AI) 0 that no service or case names are left out of the slot and counted', () => {
  const z = (n, date) => shift(STM_A, { _fx: 'z' + n, hn: '990000398', cid: '', date, rep: '69000030' + n, tran: '71900' + n, pp_paid: 0, total_paid: 0, seq: '' });
  const f = setup({ statements: [...ALL_STM, STM_70, z(1, '2026-03-03'), z(2, '2026-04-04')] });
  const r = sync(f);
  const STM = slotSheet(f, 'STM', 'A'), SVC = slotSheet(f, 'SVC', 'A'), EXC = slotSheet(f, 'EXC', 'A');
  const named = new Set([...SVC, ...EXC].flatMap((x) => x.stm_ids.split(',').filter(Boolean)));
  STM.forEach((x) => assert.ok(Number(x.pp) !== 0 || named.has(x.stm_id), 'a zero row is kept only when a row names it'));
  assert.ok(!STM.some((x) => x.rep === '690000301' || x.rep === '690000302'));
  const m = warningsOf(lastLog(f)).map((w) => /^ไม่เก็บแถว Statement ที่ PP\(AI\) เป็น 0 และไม่มีบริการหรืองานอ้างถึง (\d+) แถว$/.exec(w)).find(Boolean);
  assert.ok(m, 'the dropped rows are counted in SYNC_LOG');
  assert.ok(Number(m[1]) >= 2);
  assert.equal(r.stmRows, STM.length + Number(m[1]), 'stm_rows still counts every Statement row of the FY');
  const cards = JSON.parse(slotSheet(f, 'AGG', 'A').find((x) => x.kind === 'cards').value_json);
  assert.equal(cards.paid, STM.reduce((a, x) => a + Number(x.pp), 0));
});

test('pp sync: a slot that would take IRC-PP past its cell limit fails cleanly; the previous slot stays live', () => {
  const near = /^ไฟล์ IRC-PP ใกล้เต็ม/;
  // As the AR and DMIS imports do, through the fake's cellCountOverride.
  const f = setup({ cellCountOverride: 10000000 - 100 });
  const admin = loginAs(f, G, 'ADMIN');
  const res = call(f, G, admin, 'pp.sync.run', { fy: 2569 });
  assert.equal(res.error.code, 'CONFLICT');
  assert.match(res.error.message, near);
  assertNoPpPii(res);
  assert.deepEqual([lastLog(f).status, lastLog(f).slot], ['failed', '']);
  assert.match(warningsOf(lastLog(f))[0], near);
  assert.deepEqual(['SVC', 'STM', 'EXC', 'AGG'].map((k) => slotSheet(f, k, 'A')), [undefined, undefined, undefined, undefined]);
  assert.deepEqual([f.sheets.pp.CASES.length, active(f).slot], [0, undefined]);

  // After a good sync, a run that does not fit leaves slot A live and CASES as they were; other FYs' slots stay.
  const g = setup();
  const r1 = sync(g);
  const cases = plain(g.sheets.pp.CASES);
  const restore = hookStore(g, 'pp:raw', { cellCount: () => 10000000 - 100 });
  const n = plain(G.ppSync_(g.svc, 2569, { trigger: 'nightly', username: 'system' }));
  assert.equal(n.status, 'failed');
  assert.match(n.message, near);
  assert.deepEqual([active(g).slot, active(g).run_id], ['A', r1.runId]);
  assert.equal(slotSheet(g, 'SVC', 'B'), undefined);
  assert.deepEqual(plain(g.sheets.pp.CASES), cases);
  restore();
  assert.equal(sync(g).status, 'ok');
  assert.equal(active(g).slot, 'B');
});

// An engine stand-in whose ledger holds n verified patterns; pattern i is confirmed (i % 3) + 1 times.
function manyPatternsE(n) {
  const ledger = {};
  for (let i = 0; i < n; i++) {
    for (let k = 0; k <= i % 3; k++) {
      const id = 'S' + i + '-' + k;
      ledger[id] = { id, statementId: id, status: 'verified', ppPaid: 100 + i, allocations: [{ rule: 'PPFS_' + i }, { rule: 'PPFS_X' }] };
    }
  }
  return {
    state: { humanAllocationLedger: ledger, humanDecisionIssues: [] }, num: Number,
    humanDecisionComponents: (allocs) => allocs.map((a) => ({ rule: a.rule, qty: 1, amount: 50, label: 'ชื่อบริการตามกฎ '.repeat(10) })),
    humanPatternId: (pp) => 'PAT-' + pp,
  };
}

test('pp sync: pattern candidates keep count >= 2, carry no labels, and stay under 45,000 characters', () => {
  const list = plain(G.ppSyncPatternCandidates_(manyPatternsE(3000)));
  assert.equal(list.length, 2000, 'patterns confirmed once are left out');
  assert.ok(list.every((c) => c.count >= 2));
  assert.ok(list.every((c) => c.components.every((x) => Object.keys(x).sort().join() === 'amount,qty,rule')));
  assert.ok(list.every((c, i) => i === 0 || list[i - 1].count >= c.count), 'highest counts first');

  // Through a sync: the AGG cell holds the highest counts that fit and SYNC_LOG counts what was left out.
  const f = setup();
  const orig = G.ppSyncPatternCandidates_;
  G.ppSyncPatternCandidates_ = () => list;
  try { assert.equal(sync(f).status, 'ok'); } finally { G.ppSyncPatternCandidates_ = orig; }
  const cell = slotSheet(f, 'AGG', 'A').find((x) => x.kind === 'patternCandidates').value_json;
  assert.ok(cell.length <= 45000, String(cell.length));
  const kept = JSON.parse(cell);
  assert.ok(kept.length > 0 && kept.length < list.length);
  assert.deepEqual(kept, list.slice(0, kept.length));
  assert.ok(warningsOf(lastLog(f)).includes('เก็บรูปแบบที่ยืนยันซ้ำได้ ' + kept.length + ' จาก ' + list.length + ' รูปแบบ เพราะเกินขนาดช่องเก็บ'));
  // The read side still lists them.
  assert.equal(G.ppPatternCandidates_(f.svc, 2569).length, kept.length);
});

test('pp sync: budgetMs 0 ends with timeout and writes nothing', () => {
  const f = setup();
  f.sheets.pp.VERIFY.push({ verify_id: 'v1', fy: '2569', stm_key: 'gone', alloc_json: '[]', note: '', status: 'active' });
  const r = sync(f, { budgetMs: 0 });
  assert.equal(r.status, 'timeout');
  assert.equal(r.message, 'ข้อมูลใหญ่เกินเวลาที่ Apps Script อนุญาต');
  assert.ok(r.svcRows > 0);
  ['SVC', 'STM', 'EXC', 'AGG'].forEach((k) => assert.equal(slotSheet(f, k, 'A'), undefined, k));
  assert.equal(f.sheets.pp.CASES.length, 0);
  assert.equal(f.sheets.pp.CASE_LOG.length, 0);
  assert.equal(f.sheets.pp.VERIFY[0].status, 'active');
  assert.equal(active(f).slot, undefined);
  const touched = f.appendLog.map((a) => a.sheet).filter((s) => !['SETTINGS', 'PRICES', 'SYNC_LOG'].includes(s));
  assert.deepEqual(touched, []);
  assert.equal(f.sheets.pp.SYNC_LOG.length, 1);
  const log = lastLog(f);
  assert.deepEqual([log.status, log.slot, log.svc_rows], ['timeout', '', String(r.svcRows)]);
  assert.equal(warningsOf(log)[0], 'ข้อมูลใหญ่เกินเวลาที่ Apps Script อนุญาต');
  assert.equal(f.propsMap.has('PP_SYNC_LEASE'), false);
  // After a good run, a timeout leaves the live slot where it was.
  const ok = sync(f);
  assert.equal(sync(f, { budgetMs: 0 }).status, 'timeout');
  assert.equal(active(f).slot, 'A');
  assert.equal(active(f).run_id, ok.runId);
  assert.equal(slotSheet(f, 'SVC', 'B'), undefined);
});

test('pp sync: concurrent run is CONFLICT; an expired lease is taken over; lease released after failure', () => {
  const f = setup();
  const admin = loginAs(f, G, 'ADMIN');
  const now = f.svc.clock.nowMs();
  const held = JSON.stringify({ fy: 2570, runId: 'other', exp: now + 60000 });
  f.svc.props.set('PP_SYNC_LEASE', held);
  assert.throws(() => G.ppSync_(f.svc, 2569, { trigger: 'manual', username: 'admin1' }), (e) => e.apiCode === 'CONFLICT' && e.apiMessage === 'กำลังซิงก์อยู่');
  // A refused run is logged as busy, not as a failure.
  const busy = lastLog(f);
  assert.deepEqual([busy.fy, busy.trigger, busy.by, busy.status, busy.slot, busy.svc_rows], ['2569', 'manual', 'admin1', 'busy', '', '0']);
  assert.deepEqual(warningsOf(busy), ['กำลังซิงก์อยู่']);
  assert.deepEqual(call(f, G, admin, 'pp.sync.run', { fy: 2569 }).error, { code: 'CONFLICT', message: 'กำลังซิงก์อยู่' });
  assert.equal(JSON.parse(f.sheets.core.AUDIT.filter((a) => a.action === 'pp.sync').at(-1).detail).status, 'busy');
  const n = plain(G.ppSync_(f.svc, 2569, { trigger: 'nightly', username: 'system' }));
  assert.deepEqual([n.status, n.message, n.svcRows, n.stmRows], ['busy', 'กำลังซิงก์อยู่', 0, 0]);
  assert.deepEqual(f.sheets.pp.SYNC_LOG.map((x) => x.status), ['busy', 'busy', 'busy']);
  assert.ok(!f.sheets.pp.SYNC_LOG.some((x) => x.status === 'failed'));
  assert.equal(f.propsMap.get('PP_SYNC_LEASE'), held, 'a lease that is not ours stays');
  assert.equal(f.sourceCalls.length, 0, 'nothing read while another sync runs');
  assert.equal(active(f).slot, undefined);

  // Expired: taken over. While the run reads its files the lease names it, for 8 minutes.
  f.svc.props.set('PP_SYNC_LEASE', JSON.stringify({ fy: 2570, runId: 'other', exp: now - 1 }));
  let during = null;
  const tabs = f.svc.source.tabs;
  f.svc.source.tabs = (id, endCol) => { during = JSON.parse(f.propsMap.get('PP_SYNC_LEASE')); return tabs(id, endCol); };
  const r = sync(f);
  assert.equal(r.status, 'ok');
  assert.deepEqual(during, { fy: 2569, runId: r.runId, exp: now + 480000 });
  assert.equal(f.propsMap.has('PP_SYNC_LEASE'), false);

  // A failed run releases its lease.
  f.svc.source.tabs = tabs;
  f.failSource.add(SVC_FILE);
  assert.throws(() => G.ppSync_(f.svc, 2569, { trigger: 'manual', username: 'admin1' }), (e) => e.apiCode === 'UPSTREAM_FAILED');
  assert.equal(f.propsMap.has('PP_SYNC_LEASE'), false);
  f.failSource.delete(SVC_FILE);

  // A lease another run took over is not released by ours.
  const thief = JSON.stringify({ fy: 2569, runId: 'thief', exp: now + 999999 });
  f.svc.source.tabs = (id, endCol) => { f.svc.props.set('PP_SYNC_LEASE', thief); return tabs(id, endCol); };
  sync(f);
  assert.equal(f.propsMap.get('PP_SYNC_LEASE'), thief);
});

test('pp sync: never overwrites manual_state, assignee or note', () => {
  const services = [...scenario('unpaid').services, ...scenario('partial').services];
  const f = setup({ services, statements: [...scenario('partial').stm] });
  const ferroKey = svcKeyOf(f, (r) => r.item_detail === '14001 Ferrofolic');
  const caseKey = G.ppSyncCaseKey_(f.svc, { kind: 'SVC', key: ferroKey });
  const pre = {
    case_key: caseKey, case_id: 'aaaaaaaaaaaaaaaa', fy: '2569', anchor_kind: 'SVC', exc_type: 'unpaid', fund: 'เก่า', month: '2025-12',
    service_label: 'เก่า', svc_keys: '[]', manual_state: 'IN_PROGRESS', assignee: 'claim1', note: 'โทรแล้ว', open: 'TRUE',
    first_seen_run: 'old', last_seen_run: 'old', updated_at: '2026-12-01T09:00:00+07:00', updated_by: 'claim1',
  };
  f.sheets.pp.CASES.push({ ...pre });
  const patched = new Set();
  hookStore(f, 'pp', { patchMany: (s, sheet, keyCol, patches) => { if (sheet === 'CASES') Object.values(patches).forEach((p) => Object.keys(p).forEach((c) => patched.add(c))); return s.patchMany(sheet, keyCol, patches); } });
  const r = sync(f);
  const row = f.sheets.pp.CASES.find((c) => c.case_key === caseKey);
  assert.deepEqual([row.case_id, row.manual_state, row.assignee, row.note, row.updated_at, row.updated_by, row.first_seen_run],
    ['aaaaaaaaaaaaaaaa', 'IN_PROGRESS', 'claim1', 'โทรแล้ว', pre.updated_at, 'claim1', 'old']);
  assert.equal(row.last_seen_run, r.runId);
  assert.equal(row.fund, 'ยาเม็ดเสริมธาตุเหล็ก', 'fund, month, service_label and svc_keys take the latest values');
  assert.deepEqual(JSON.parse(row.svc_keys), [ferroKey]);
  assert.ok(slotSheet(f, 'EXC', 'A').some((x) => x.case_id === 'aaaaaaaaaaaaaaaa'));
  assert.equal(f.sheets.pp.CASES.filter((c) => c.case_key === caseKey).length, 1);
  ['manual_state', 'assignee', 'note', 'updated_at', 'updated_by', 'case_id', 'case_key'].forEach((c) => assert.ok(!patched.has(c), c));

  // A staff edit that lands while the sync writes its slot survives the CASES update.
  const other = f.sheets.pp.CASES.find((c) => c.case_key !== caseKey);
  const restore = hookStore(f, 'pp:raw', {
    writeAll: (s, sheet, rows) => {
      s.writeAll(sheet, rows);
      if (sheet === 'AGG_2569_B') Object.assign(f.sheets.pp.CASES.find((c) => c.case_key === other.case_key), { manual_state: 'RESUBMITTED', assignee: 'claim2', note: 'แก้ระหว่างซิงก์' });
    },
  });
  const r2 = sync(f);
  restore();
  const edited = f.sheets.pp.CASES.find((c) => c.case_key === other.case_key);
  assert.equal(r2.status, 'ok');
  assert.deepEqual([edited.manual_state, edited.assignee, edited.note, edited.last_seen_run], ['RESUBMITTED', 'claim2', 'แก้ระหว่างซิงก์', r.runId]);
});

test('pp sync: CASES and VERIFY are read before the lock; the same data again rewrites no CASES row; the pointer is one row', () => {
  const f = setup();
  const reads = [], updates = [];
  hookStore(f, 'pp', {
    read: (s, sheet) => { reads.push({ sheet, held: f.lockHeld }); return s.read(sheet); },
    update: (s, sheet, ...a) => { updates.push({ sheet, held: f.lockHeld }); return s.update(sheet, ...a); },
  });
  const r1 = sync(f);
  ['CASES', 'VERIFY'].forEach((s) => {
    assert.ok(reads.some((x) => x.sheet === s), s);
    assert.ok(reads.filter((x) => x.sheet === s).every((x) => !x.held), s + ' read outside the lock');
  });
  const pointerKeys = () => f.sheets.pp.SETTINGS.map((r) => r.key).filter((k) => k.startsWith('fy.2569.') && !k.endsWith('_ids'));
  assert.deepEqual(pointerKeys(), ['fy.2569.active']);
  assert.deepEqual(JSON.parse(setting(f, 'fy.2569.active')), { slot: 'A', run_id: r1.runId, synced_at: f.svc.clock.nowIso() });

  // A second run over the same files: the pointer flips with one SETTINGS write; CASES, CASE_LOG and VERIFY are untouched.
  const cases = plain(f.sheets.pp.CASES);
  const n = f.appendLog.length;
  updates.length = 0;
  f.setNow('2026-12-15T11:00:00+07:00');
  const r2 = sync(f);
  assert.deepEqual(plain(f.sheets.pp.CASES), cases);
  assert.deepEqual(f.appendLog.slice(n).map((a) => a.sheet).filter((s) => ['CASES', 'CASE_LOG', 'VERIFY'].includes(s)), []);
  assert.deepEqual(updates.filter((u) => u.sheet === 'SETTINGS').map((u) => u.held), [true]);
  assert.deepEqual(JSON.parse(setting(f, 'fy.2569.active')), { slot: 'B', run_id: r2.runId, synced_at: '2026-12-15T11:00:00+07:00' });
  assert.deepEqual(pointerKeys(), ['fy.2569.active']);
  assert.deepEqual(plain(G.ppActiveSlot_(f.svc, 2569)), { slot: 'B', runId: r2.runId, syncedAt: '2026-12-15T11:00:00+07:00' });
});

test('pp sync: a verification revoked after the sync judged it stays revoked; the others turn stale', () => {
  const f = setup();
  const admin = loginAs(f, G, 'ADMIN');
  const V = (id) => ({ verify_id: id, fy: '2569', stm_key: 'gone|x', alloc_json: '[]', note: '', status: 'active', by: 'claim1', at: '', revoked_by: '', revoked_at: '', revoke_note: '' });
  f.sheets.pp.VERIFY.push(V('v1'), V('v2'));
  let n = 0, revoked = null;
  hookStore(f, 'pp', {
    read: (s, sheet) => {
      const rows = s.read(sheet);
      // The second VERIFY read is the sync's stale check, before its lock.
      if (sheet === 'VERIFY' && ++n === 2) revoked = call(f, G, admin, 'pp.verify.revoke', { verifyId: 'v1', note: 'ผิดแถว' });
      return rows;
    },
  });
  assert.equal(sync(f).status, 'ok');
  assert.equal(revoked.ok, true);
  assert.deepEqual(f.sheets.pp.VERIFY.map((v) => [v.verify_id, v.status, v.revoke_note]), [['v1', 'revoked', 'ผิดแถว'], ['v2', 'stale', '']]);
});

test('pp sync: a work edit saved after the sync read CASES survives, and the case still takes the sync\'s changes', () => {
  const anc = fx('pa-anc', scenario('partial').services);
  const f = setup({ services: [anc], stmFile: emptyStatementFile() });
  const staff = loginAs(f, G, 'CLAIM_STAFF');
  const r1 = sync(f);
  const c1 = plain(f.sheets.pp.CASES[0]);
  assert.equal(c1.exc_type, 'unpaid');
  f.sources[STM_FILE] = toTabs([shift(fx('pa-stm', scenario('partial').stm), { pp_paid: 300, total_paid: 300 })], 'statement');
  let readCases = false, saved = null;
  hookStore(f, 'pp', { read: (s, sheet) => { if (sheet === 'CASES' && !saved) readCases = true; return s.read(sheet); } });
  hookStore(f, 'pp:raw', {
    writeAll: (s, sheet, rows) => {
      s.writeAll(sheet, rows);
      if (sheet === 'AGG_2569_B' && readCases) saved = call(f, G, staff, 'pp.work.update', { id: c1.case_id, state: 'IN_PROGRESS', note: 'โทรแล้ว' });
    },
  });
  const r2 = sync(f);
  assert.equal(saved.ok, true, 'the edit was saved while the sync ran');
  const row = f.sheets.pp.CASES.find((c) => c.case_id === c1.case_id);
  assert.deepEqual([row.manual_state, row.note, row.updated_by], ['IN_PROGRESS', 'โทรแล้ว', 'claim1']);
  assert.deepEqual([row.exc_type, row.open, row.first_seen_run, row.last_seen_run], ['partial', 'TRUE', r1.runId, r2.runId]);
  assert.deepEqual(f.sheets.pp.CASE_LOG.map((l) => [l.source, l.note]), [['user', 'โทรแล้ว'], ['sync', 'ประเภทงาน unpaid → partial']]);
});

test('pp sync: type change unpaid→partial keeps the case and logs it; vanished case closes; reappearing reopens', () => {
  const anc = fx('pa-anc', scenario('partial').services);
  const pays = (pp) => [shift(fx('pa-stm', scenario('partial').stm), { pp_paid: pp, total_paid: pp })];
  const f = setup({ services: [anc], stmFile: emptyStatementFile() });
  f.sheets.pp.CASES.push({ case_key: 'PPC-' + 'f'.repeat(32), case_id: 'bbbbbbbbbbbbbbbb', fy: '2570', anchor_kind: 'SVC', exc_type: 'unpaid', open: 'TRUE', manual_state: 'TODO' });
  const r1 = sync(f);
  const mine = () => f.sheets.pp.CASES.filter((c) => c.fy === '2569');
  assert.equal(mine().length, 1);
  const c1 = mine()[0];
  assert.deepEqual([c1.exc_type, c1.anchor_kind, c1.open], ['unpaid', 'SVC', 'TRUE']);
  const logsOf = () => f.sheets.pp.CASE_LOG.filter((l) => l.case_id === c1.case_id).map((l) => l.note);

  f.sources[STM_FILE] = toTabs(pays(300), 'statement');
  const r2 = sync(f);
  assert.equal(mine().length, 1);
  assert.deepEqual([mine()[0].case_id, mine()[0].exc_type, mine()[0].open], [c1.case_id, 'partial', 'TRUE']);
  assert.deepEqual(logsOf(), ['ประเภทงาน unpaid → partial']);
  const log = f.sheets.pp.CASE_LOG[0];
  assert.deepEqual([log.case_key, log.source, log.username, log.ts], [c1.case_key, 'sync', 'admin1', f.svc.clock.nowIso()]);
  assert.equal(slotSheet(f, 'EXC', 'B').find((x) => x.case_id === c1.case_id).type, 'partial');

  f.sources[STM_FILE] = toTabs(pays(360), 'statement');
  sync(f);
  assert.equal(mine()[0].open, 'FALSE');
  assert.equal(mine()[0].exc_type, 'partial');
  assert.equal(mine()[0].last_seen_run, r2.runId);
  assert.deepEqual(logsOf(), ['ประเภทงาน unpaid → partial', 'ปิดจากข้อมูลต้นทาง']);
  assert.equal(slotSheet(f, 'EXC', 'A').length, 0);
  assert.equal(slotSheet(f, 'SVC', 'A')[0].status, 'paid');
  assert.equal(slotSheet(f, 'SVC', 'A')[0].case_id, '');

  // Closed cases are not closed again.
  sync(f);
  assert.equal(logsOf().length, 2);

  f.sources[STM_FILE] = emptyStatementFile();
  const r5 = sync(f);
  assert.equal(mine().length, 1);
  assert.deepEqual([mine()[0].case_id, mine()[0].open, mine()[0].exc_type, mine()[0].last_seen_run, mine()[0].first_seen_run],
    [c1.case_id, 'TRUE', 'unpaid', r5.runId, r1.runId]);
  assert.deepEqual(logsOf().slice(2), ['เปิดใหม่จากข้อมูลต้นทาง', 'ประเภทงาน partial → unpaid']);
  // A case of another fiscal year is left alone.
  assert.equal(f.sheets.pp.CASES.find((c) => c.fy === '2570').open, 'TRUE');
});

test('pp sync: rows from a second file of the next FY count only in their own FY; no baht counted twice', () => {
  const B = scenario('ambiguous').services[0]; // patient B
  const C = scenario('composite-anc-1435').services[0]; // patient C
  const late69 = shift(ANC_A, { _fx: 'late69', hn: B.hn, cid: B.cid, name: B.name, row: 2, date: '2026-09-28', rep_ref: '690000201', seq: '' });
  const anc70 = shift(ANC_A, { _fx: 'anc70', hn: C.hn, cid: C.cid, name: C.name, row: 3, date: '2026-10-05', rep_ref: '690000202', seq: '' });
  const ferro70 = shift(fx('up-ferro', scenario('unpaid').services), { _fx: 'ferro70', row: 4, date: '2026-11-02', rep_ref: '690000203' });
  const stmOf = (s, tran, pp) => shift(STM_A, { _fx: 's-' + s._fx, hn: s.hn, cid: s.cid, name: s.name, date: s.date, rep: s.rep_ref, tran, pp_paid: pp, total_paid: pp, seq: '' });
  const f = setup({ services: [ANC_A, fx('pa-anc', scenario('partial').services)], statements: [STM_A, fx('pa-stm', scenario('partial').stm)] });
  f.sources[SVC_FILE_70] = toTabs([late69, anc70, ferro70], 'service', 'ทะเบียน 2570');
  f.sources[STM_FILE_70] = toTabs([stmOf(late69, '720001', 360), stmOf(anc70, '720002', 360), stmOf(ferro70, '720003', 80)], 'statement', 'statement 2570');
  f.svc.store('pp').append('PRICES', G.ppSeedPriceRows_(2570));
  configure(f, 2569, [SVC_FILE, SVC_FILE_70], [STM_FILE, STM_FILE_70]);
  configure(f, 2570, [SVC_FILE_70], [STM_FILE_70]);
  const a = sync(f, { fy: 2569 }), b = sync(f, { fy: 2570 });
  assert.deepEqual([a.status, b.status], ['ok', 'ok']);
  const svc69 = slotSheet(f, 'SVC', 'A', 2569), svc70 = slotSheet(f, 'SVC', 'A', 2570);
  const stm69 = slotSheet(f, 'STM', 'A', 2569), stm70 = slotSheet(f, 'STM', 'A', 2570);
  assert.deepEqual(svc69.map((x) => x.date).sort(), ['2025-11-03', '2026-01-12', '2026-09-28']);
  assert.deepEqual(svc70.map((x) => x.date).sort(), ['2026-10-05', '2026-11-02']);
  assert.deepEqual(stm69.map((x) => x.date).sort(), ['2025-11-03', '2026-01-12', '2026-09-28']);
  assert.deepEqual(stm70.map((x) => x.date).sort(), ['2026-10-05', '2026-11-02']);
  const keys69 = new Set(svc69.map((x) => x.svc_key));
  assert.ok(svc70.every((x) => !keys69.has(x.svc_key)));
  // The FY 2569 row in the FY 2570 file is paid by the Statement row in the FY 2570 Statement file.
  assert.equal(svc69.find((x) => x.date === '2026-09-28').status, 'paid');
  const paid = (fy, slot = 'A') => JSON.parse(slotSheet(f, 'AGG', slot, fy).find((x) => x.kind === 'cards').value_json).paid;
  assert.deepEqual([paid(2569), paid(2570)], [360 + 300 + 360, 360 + 80]);
  const sum = (rows, col) => rows.reduce((t, x) => t + Number(x[col]), 0);
  assert.equal(sum(svc69, 'paid') + sum(svc70, 'paid'), 360 + 300 + 360 + 360 + 80);
  assert.equal(sum(stm69, 'pp') + sum(stm70, 'pp'), 360 + 300 + 360 + 360 + 80);
  // Cases follow the same cut: the partial ANC is in FY 2569 only, no case of FY 2570 is dated before 2026-10.
  assert.ok(f.sheets.pp.CASES.filter((c) => c.fy === '2570').every((c) => c.month >= '2026-10'));
  assert.ok(f.sheets.pp.CASES.filter((c) => c.fy === '2569').every((c) => c.month <= '2026-09'));
});

test('pp sync: active verification whose statement disappeared becomes stale', () => {
  const am = scenario('ambiguous');
  const f = setup({ services: am.services, statements: am.stm });
  const stmKey = stmKeyOf(f, (x) => x.tran === '710010');
  const pnc = svcKeyOf(f, (r) => r.source_sheet === 'ตรวจหลังคลอด'), pill = svcKeyOf(f, (r) => r.source_sheet === 'วางแผนครอบครัว');
  const alloc = JSON.stringify([{ svcKey: pnc, qty: 1, amount: 150 }, { svcKey: pill, qty: 3, amount: 240 }]);
  const V = (id, o) => ({ verify_id: id, fy: '2569', stm_key: 'gone|x', alloc_json: '[]', note: '', status: 'active', ...o });
  f.sheets.pp.VERIFY.push(
    V('v1', { stm_key: stmKey, alloc_json: alloc, note: 'ตรวจเวชระเบียนแล้ว' }),
    V('v2'),
    V('v3', { fy: '2570' }),
    V('v4', { status: 'revoked' }),
    V('v5', { stm_key: stmKey, alloc_json: '{bad' }),
  );
  const P = (id, o) => ({ pattern_id: id, fy: '2569', components_json: JSON.stringify([{ rule: 'X', qty: 1 }]), total: '100', cases_n: '3', active: 'TRUE', ...o });
  f.sheets.pp.PATTERNS.push(P('p1'), P('p2', { active: 'FALSE' }), P('p3', { fy: '2570' }));
  let input = null;
  const run = G.ppRunEngine_;
  G.ppRunEngine_ = (x) => { input = plain(x); return run(x); };
  try { sync(f); } finally { G.ppRunEngine_ = run; }
  // Active rows of this FY only; v5 does not parse and is left out.
  assert.deepEqual(input.verifications, [{ stmKey, alloc: JSON.parse(alloc), note: 'ตรวจเวชระเบียนแล้ว' }, { stmKey: 'gone|x', alloc: [], note: '' }]);
  assert.deepEqual(input.patterns, [{ patternId: 'p1', components: [{ rule: 'X', qty: 1 }], total: 100 }]);
  assert.deepEqual([input.fy, input.prices.length > 0, input.services.length, input.statements.length], [2569, true, 2, 1]);
  assert.deepEqual(f.sheets.pp.VERIFY.map((v) => v.status), ['active', 'stale', 'active', 'revoked', 'active']);
  // The verification drove the engine; the unreadable one is counted in the log.
  const SVC = slotSheet(f, 'SVC', 'A');
  assert.deepEqual(SVC.map((x) => [x.status, x.rule]), [['paid', 'human-verified'], ['paid', 'human-verified']]);
  assert.equal(slotSheet(f, 'STM', 'A')[0].status, 'allocated');
  assert.ok(warningsOf(lastLog(f)).includes('การยืนยัน 1 รายการอ่านไม่ได้'));
});

test('pp sync: a Statement file without a detail tab fails and keeps the previous slot and VERIFY', () => {
  const f = setup();
  const admin = loginAs(f, G, 'ADMIN');
  const r1 = sync(f);
  f.sheets.pp.VERIFY.push({ verify_id: 'v1', fy: '2569', stm_key: 'gone|x', alloc_json: '[]', note: '', status: 'active' });
  const refused = (n) => ({ code: 'INVALID_INPUT', message: 'ไฟล์ Statement ลำดับที่ ' + n + ' ไม่มีแท็บรายละเอียด ตรวจว่าใส่ไฟล์ถูกฝั่ง' });
  // The registry put on the Statement side.
  configure(f, 2569, [SVC_FILE], [SVC_FILE]);
  assert.deepEqual(call(f, G, admin, 'pp.sync.run', { fy: 2569 }).error, refused(1));
  const log = lastLog(f);
  assert.deepEqual([log.status, log.slot], ['failed', '']);
  assert.equal(warningsOf(log)[0], refused(1).message);
  assert.ok(JSON.parse(log.tabs_skipped).includes('ฝากครรภ์'), 'the skipped registry tabs are named');
  // Each file is checked: a good file first does not cover a wrong one after it; an emptied file is refused too.
  configure(f, 2569, [SVC_FILE], [STM_FILE, SVC_FILE]);
  assert.deepEqual(call(f, G, admin, 'pp.sync.run', { fy: 2569 }).error, refused(2));
  f.sources[STM_FILE_70] = { title: 'ว่าง', tabs: [] };
  configure(f, 2569, [SVC_FILE], [STM_FILE_70]);
  assert.deepEqual(call(f, G, admin, 'pp.sync.run', { fy: 2569 }).error, refused(1));
  assert.equal(active(f).slot, 'A');
  assert.equal(active(f).run_id, r1.runId);
  assert.equal(f.sheets.pp.VERIFY[0].status, 'active');
  f.sheets.pp.CASES.forEach((c) => assert.equal(c.last_seen_run, r1.runId));
  assert.equal(slotSheet(f, 'SVC', 'B'), undefined);
  assert.equal(f.propsMap.has('PP_SYNC_LEASE'), false);
});

test('pp sync: a Statement detail tab without data rows syncs ok, leaves VERIFY alone and warns', () => {
  const f = setup({ stmFile: emptyStatementFile() });
  const V = (id, o) => ({ verify_id: id, fy: '2569', stm_key: 'gone|x', alloc_json: '[]', note: '', status: 'active', ...o });
  f.sheets.pp.VERIFY.push(V('v1'), V('v2', { alloc_json: JSON.stringify([{ svcKey: 'missing', qty: 1, amount: 80 }]) }), V('v3', { fy: '2570' }));
  const r = sync(f);
  assert.deepEqual([r.status, r.stmRows], ['ok', 0]);
  assert.equal(active(f).slot, 'A');
  assert.deepEqual(f.sheets.pp.VERIFY.map((v) => v.status), ['active', 'active', 'active']);
  const log = lastLog(f);
  assert.equal(log.tabs_read, String(f.sources[SVC_FILE].tabs.length + 1));
  assert.ok(warningsOf(log).includes('ไม่พบแถว Statement จึงไม่ตรวจการยืนยัน 2 รายการว่าหมดผล'), log.warnings);
  assertNoPpPii(warningsOf(log));
  assert.ok(!f.appendLog.some((a) => a.sheet === 'VERIFY'));
});

test('pp sync: a verification whose service row left the registry becomes stale; one naming a derived split half stays active', () => {
  const bi = scenario('basket-implant-2500'), pa = scenario('partial');
  const f = setup({ services: [...bi.services, ...pa.services], statements: [...bi.stm, ...pa.stm] });
  sync(f);
  const SVC = slotSheet(f, 'SVC', 'A'), STM = slotSheet(f, 'STM', 'A');
  const halves = SVC.filter((x) => x.svc_key.includes('>'));
  assert.equal(halves.length, 2, 'the implant row is split into two derived rows');
  assert.ok(halves.every((h) => !parsedServices(f).some((r) => r._key === h.svc_key)), 'derived keys are not registry keys');
  const anc = SVC.find((x) => x.service === 'ฝากครรภ์');
  const stmOn = (d) => STM.find((x) => x.date === d).stm_key;
  f.sheets.pp.VERIFY.push(
    { verify_id: 'vHalf', fy: '2569', stm_key: stmOn('2025-10-20'), status: 'active', note: '',
      alloc_json: JSON.stringify(halves.map((h) => ({ svcKey: h.svc_key, qty: 1, amount: Number(h.paid) }))) },
    { verify_id: 'vAnc', fy: '2569', stm_key: stmOn('2026-01-12'), status: 'active', note: '',
      alloc_json: JSON.stringify([{ svcKey: anc.svc_key, qty: 1, amount: 300 }]) },
  );
  // Both still hold after a sync of the same files.
  sync(f);
  assert.deepEqual(f.sheets.pp.VERIFY.map((v) => v.status), ['active', 'active']);
  // The ANC row leaves the registry while its Statement row stays.
  f.sources[SVC_FILE] = toTabs(bi.services, 'service');
  const r = sync(f);
  assert.equal(r.status, 'ok');
  assert.ok(slotSheet(f, 'STM', 'A').some((x) => x.stm_key === stmOn('2026-01-12')), 'the Statement row is still read');
  assert.deepEqual(f.sheets.pp.VERIFY.map((v) => [v.verify_id, v.status]), [['vHalf', 'active'], ['vAnc', 'stale']]);
});

test('pp sync: SYNC_LOG, CASE_LOG and AUDIT carry no PII or sheet ids', () => {
  const f = setup();
  const admin = loginAs(f, G, 'ADMIN');
  const responses = [];
  const run = (fy = 2569) => { const r = call(f, G, admin, 'pp.sync.run', { fy }); responses.push(r); return r; };
  assert.equal(run().data.status, 'ok');
  f.sources[STM_FILE] = emptyStatementFile(); // types change and Statement-only cases close
  assert.equal(run().data.status, 'ok');
  f.failSource.add(SVC_FILE);
  assert.equal(run().error.code, 'UPSTREAM_FAILED');
  f.failSource.delete(SVC_FILE);
  f.svc.props.set('PP_SYNC_LEASE', JSON.stringify({ fy: 2569, runId: 'x', exp: f.svc.clock.nowMs() + 1000 }));
  assert.equal(run().error.code, 'CONFLICT');
  f.svc.props.remove('PP_SYNC_LEASE');
  configure(f, 2569, [STM_FILE], []);
  assert.equal(run().error.code, 'INVALID_INPUT');
  responses.push(call(f, G, admin, 'pp.sync.log', { fy: 2569 }));

  const { SYNC_LOG, CASE_LOG, CASES } = f.sheets.pp;
  const AUDIT = f.sheets.core.AUDIT.filter((a) => a.action === 'pp.sync');
  assert.equal(SYNC_LOG.length, 5);
  assert.ok(CASE_LOG.length > 0);
  assert.equal(AUDIT.length, 5);
  assert.deepEqual(JSON.parse(AUDIT[0].detail), { fy: 2569, status: 'ok', svcRows: Number(SYNC_LOG[0].svc_rows), stmRows: Number(SYNC_LOG[0].stm_rows) });
  assert.deepEqual(AUDIT.map((a) => JSON.parse(a.detail).status), ['ok', 'ok', 'failed', 'busy', 'failed']);
  assert.deepEqual(SYNC_LOG.map((x) => x.status), ['ok', 'ok', 'failed', 'busy', 'failed']);
  assert.ok(AUDIT.every((a) => a.module === 'pp' && a.target === '2569'));
  const logs = { SYNC_LOG, CASE_LOG, AUDIT, caseKeys: CASES.map((c) => c.case_key), responses };
  assertNoPpPii(logs);
  const text = JSON.stringify(logs);
  FILE_IDS.forEach((id) => assert.ok(!text.includes(id), 'sheet id in logs'));
  CASE_LOG.forEach((l) => assert.match(l.case_key, /^PPC-[0-9a-f]{32}$/));
  // The padded ID numbers the parsers make still contain a PP_PII entry, so assertNoPpPii covers them too.
  assert.ok(f.sheets.pp.SVC_2569_A.some((x) => x.cid.length === 13 && PP_PII.some((p) => x.cid.includes(p))));
});

test('pp sync: pp.sync.run and pp.sync.log are admin only; the log is the FY\'s last 10, newest first', () => {
  const f = setup();
  const admin = loginAs(f, G, 'ADMIN'), staff = loginAs(f, G, 'CLAIM_STAFF');
  assert.equal(call(f, G, staff, 'pp.sync.run', { fy: 2569 }).error.code, 'FORBIDDEN');
  assert.equal(call(f, G, staff, 'pp.sync.log', { fy: 2569 }).error.code, 'FORBIDDEN');
  assert.equal(call(f, G, admin, 'pp.sync.run', { fy: 'x' }).error.code, 'INVALID_INPUT');
  const r = call(f, G, admin, 'pp.sync.run', { fy: 2569 });
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.data).sort(), ['ms', 'runId', 'status', 'stmRows', 'svcRows']);
  for (let i = 0; i < 12; i++) f.sheets.pp.SYNC_LOG.push({ run_id: 'r' + i, fy: i % 2 ? '2570' : '2569', status: 'ok' });
  const log = call(f, G, admin, 'pp.sync.log', { fy: 2569 });
  assert.equal(log.data.fy, 2569);
  assert.deepEqual(log.data.rows.map((x) => x.run_id), ['r10', 'r8', 'r6', 'r4', 'r2', 'r0', r.data.runId]);
});

test('pp nightly: picks current FY then previous until 03-31; one FY per run; skips unconfigured', () => {
  const fys = (today, configured) => plain(G.ppNightlyFys_(today, configured));
  assert.deepEqual(fys('2026-12-22', [2569, 2570]), [2570, 2569]);
  assert.deepEqual(fys('2026-10-01', [2569, 2570]), [2570, 2569]);
  assert.deepEqual(fys('2027-03-31', [2570, 2569]), [2570, 2569]);
  assert.deepEqual(fys('2027-04-01', [2569, 2570]), [2570]);
  assert.deepEqual(fys('2026-09-30', [2569, 2570]), [2569]);
  assert.deepEqual(fys('2026-12-22', [2569]), [2569]);
  assert.deepEqual(fys('2026-12-22', [2568, 2571]), []);

  const f = setup({ now: '2026-12-15T02:00:00+07:00' });
  f.sources[SVC_FILE_70] = toTabs([SVC_70], 'service');
  f.sources[STM_FILE_70] = toTabs([STM_70], 'statement');
  // FY 2570 configured but without prices: its nightly run fails, returns, and still counts as done for today.
  configure(f, 2570, [SVC_FILE_70], [STM_FILE_70]);
  configure(f, 2568, [], []);
  const n1 = plain(G.ppNightly_(f.svc));
  assert.deepEqual([n1.fy, n1.status, n1.message], [2570, 'failed', 'ยังไม่มีตารางราคาของปีงบนี้']);
  assert.equal(setting(f, 'fy.2570.nightly_on'), '2026-12-15');
  const n2 = plain(G.ppNightly_(f.svc));
  assert.deepEqual([n2.fy, n2.status], [2569, 'ok']);
  assert.equal(setting(f, 'fy.2569.nightly_on'), '2026-12-15');
  assert.equal(G.ppNightly_(f.svc), null, 'both FYs done today');
  assert.deepEqual(f.sheets.pp.SYNC_LOG.map((x) => [x.fy, x.trigger, x.by, x.status]), [['2570', 'nightly', 'system', 'failed'], ['2569', 'nightly', 'system', 'ok']]);

  // Next day FY 2570 comes first again. At 02:00 another sync holds the lease: the run is busy and nightly_on stays,
  // so the 03:00 trigger, after the lease has expired, syncs FY 2570 (through the trigger's global).
  f.svc.store('pp').append('PRICES', G.ppSeedPriceRows_(2570));
  f.setNow('2026-12-16T02:00:00+07:00');
  f.svc.props.set('PP_SYNC_LEASE', JSON.stringify({ fy: 2569, runId: 'manual-run', exp: f.svc.clock.nowMs() + 480000 }));
  const nb = plain(G.ppNightly_(f.svc));
  assert.deepEqual([nb.fy, nb.status, nb.message], [2570, 'busy', 'กำลังซิงก์อยู่']);
  assert.equal(setting(f, 'fy.2570.nightly_on'), '2026-12-15');
  assert.deepEqual([lastLog(f).fy, lastLog(f).trigger, lastLog(f).status], ['2570', 'nightly', 'busy']);
  assert.equal(active(f, 2570).slot, undefined);
  f.setNow('2026-12-16T03:00:00+07:00');
  const makeServices = G.makeServices_;
  G.makeServices_ = () => f.svc;
  try { assert.equal(G.ppNightlySync(), undefined); } finally { G.makeServices_ = makeServices; }
  assert.deepEqual([lastLog(f).fy, lastLog(f).status], ['2570', 'ok']);
  assert.equal(setting(f, 'fy.2570.nightly_on'), '2026-12-16');
  assert.equal(active(f, 2570).slot, 'A');

  // An FY without files is skipped: the first run of the day goes to the previous FY.
  configure(f, 2570, [], []);
  f.setNow('2026-12-17T02:00:00+07:00');
  assert.equal(plain(G.ppNightly_(f.svc)).fy, 2569);
  assert.equal(G.ppNightly_(f.svc), null);

  // After 03-31 of the year after it ended, the previous FY is no longer synced.
  configure(f, 2570, [SVC_FILE_70], [STM_FILE_70]);
  f.setNow('2027-04-01T02:00:00+07:00');
  assert.equal(plain(G.ppNightly_(f.svc)).fy, 2570);
  assert.equal(G.ppNightly_(f.svc), null);
  assert.equal(setting(f, 'fy.2569.nightly_on'), '2026-12-17');
});

test('pp nightly: a failed nightly run logs only the error name of a non-API error; API errors and manual runs log nothing here', () => {
  const logged = [];
  const orig = G.console;
  G.console = { ...orig, error: (...a) => logged.push(a) };
  try {
    const f = setup();
    sync(f);
    f.failAppend.add('EXC_2569_B');
    const n = plain(G.ppSync_(f.svc, 2569, { trigger: 'nightly', username: 'system' }));
    assert.equal(n.status, 'failed');
    assert.deepEqual(logged, [['INTERNAL', 'pp.nightly', 'Error']]);
    // A manual run throws on: Router logs it.
    assert.throws(() => G.ppSync_(f.svc, 2569, { trigger: 'manual', username: 'admin1' }), /writeAll failed/);
    assert.equal(logged.length, 1);
    // An API error is a known outcome (here: no prices for the FY), already in SYNC_LOG.
    const g = setup();
    g.sheets.pp.PRICES.length = 0;
    assert.equal(plain(G.ppSync_(g.svc, 2569, { trigger: 'nightly', username: 'system' })).status, 'failed');
    assert.equal(logged.length, 1);
  } finally {
    G.console = orig;
  }
});

test('pp sync: Statement rows with PP(AI) above 0 and no readable date are counted in the warnings', () => {
  const undated = [
    shift(STM_A, { _fx: 'x-nodate1', date: '', rep: '690000901', tran: '719901', seq: '' }),
    shift(STM_A, { _fx: 'x-nodate2', date: 'x', rep: '690000902', tran: '719902', seq: '' }),
    shift(STM_A, { _fx: 'x-nodate0', date: '', rep: '690000903', tran: '719903', seq: '', pp_paid: 0, total_paid: 0 }),
  ];
  const f = setup({ statements: [...ALL_STM, STM_70, ...undated] });
  const r = sync(f);
  assert.equal(r.status, 'ok');
  const w = warningsOf(lastLog(f));
  assert.ok(w.includes('แถว Statement ที่ PP(AI) มากกว่า 0 แต่อ่านวันเข้ารักษาไม่ได้ 2 แถว จึงไม่นับเข้าปีงบใด'), JSON.stringify(w));
  assertNoPpPii(w);
  // Dated rows only: no such warning.
  const g = setup();
  sync(g);
  assert.ok(!warningsOf(lastLog(g)).some((x) => x.includes('อ่านวันเข้ารักษาไม่ได้')));
});
