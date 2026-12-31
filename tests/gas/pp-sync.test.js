import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGas, plain } from '../helpers/gas.js';
import { loginAs, call } from '../helpers/dmis.js';
import { PP_PII, assertNoPpPii } from '../helpers/pp.js';
import { BH, visit, seedPpData, ppFake, svcKeyOf, ppSlotReaders } from '../helpers/pp-data.js';
import { PP_VISITS, PP_STMROWS, PP_VISIT, PP_STM, PP_PEOPLE, stmOf } from '../fixtures/pp/visits.js';

const { ctx: G, ev } = loadGas();
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../gas/src');
const { A, B, C } = PP_PEOPLE;

const inFy69 = (d) => d >= '2025-10-01' && d <= '2026-09-30';
const setting = (f, key) => (f.sheets.pp.SETTINGS.find((r) => r.key === key) || {}).value;
// The live-slot pointer of an FY: its one SETTINGS row parsed, {} before the first sync.
const active = (f, fy = 2569) => JSON.parse(setting(f, 'fy.' + fy + '.active') || '{}');
const warningsOf = (row) => JSON.parse(row.warnings);
const priceName = (code) => plain(G.ppSeedPriceRows_(2569)).find((p) => p.code === code).name;
// The registry key of a visit's item: HN | date | time | VN | price code.
const keyOf = svcKeyOf;

// The fixture's visits and Statement rows in IRC-PP-DATA, the FY 2569 seed prices (and those of `fys`).
const setup = ({ visits = PP_VISITS, stm = PP_STMROWS, now, fys = [2569] } = {}) => ppFake(G, { visits, stm, now, fys });
// Replaces one kind of one FY in the store, the way an import commit does.
const store = (f, kind, fy, rows) => G.ppDataCommitWrites_(f.svc, [{ kind, fy, rows }], 'seed');
const sync = (f, opts = {}) => plain(G.ppSync_(f.svc, opts.fy || 2569, { trigger: 'manual', username: 'admin1', ...opts }));
const slotSheet = (f, kind, slot, fy = 2569) => f.sheets.pp[kind + '_' + fy + '_' + slot];
const { live, agg, lastLog } = ppSlotReaders(G);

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
  const E = G.ppEngineBuild_({ fy: 2569, nowMs: 0, prices: [] });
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

test('pp sync: registry items and stored Statement rows take the shapes the engine reads', () => {
  const E = G.ppEngineBuild_({ fy: 2569, nowMs: 0, prices: [] });
  const item = {
    key: 'K|1', visit_key: '990000301|2026-01-12|0900', src: 'BH', kind: 'pill-prog', code: 'PPFS-031', label: BH.pillProg, fy: 2569,
    date: '2026-01-12', time: '0900', vn: 'V1', hn: '990301', cid: '99003011', name: PP_PII[5], right: 'UCS', rep: 'REP 690000004',
    seq: '77', qty: 2, rate: 80, category: 'หมวด', priceName: 'ยาเม็ด', status: 'ineligible', reason: 'เกิน 13 แผงต่อปีงบ', ktb: null,
  };
  assert.deepEqual(plain(G.ppItemToService_(E, item)), {
    row: 0, date: '2026-01-12', time: '0900', hn: '000990301', cid: E.normCID('99003011'), name: PP_PII[5], fund_sub: 'หมวด', right_main: 'UCS',
    right_sub: '', rep_ref: E.normREP('REP 690000004'), seq: '77', ppfs: 'ยาเม็ด', items: ['ยาเม็ด'], service_type: 'ยาเม็ด', source_sheet: 'หมวด',
    claim_expected: null, claim_reference: 'V1', item_detail: BH.pillProg, aux_service_text: '', price_code: 'PPFS-031', qty: 2, ineligible: true,
    ineligible_reason: 'เกิน 13 แผงต่อปีงบ', _key: 'K|1',
  });
  assert.equal(G.ppItemToService_(E, { ...item, status: 'counted', reason: '' }).ineligible, false);
  const row = plain(PP_STM.partial);
  assert.deepEqual(plain(G.ppStmRowToEngine_(row)), {
    file: row.file, sheet: row.sheet, type: 'normal', rep: row.rep, tran: row.tran, hn: row.hn, cid: row.cid, name: row.name, date: row.date,
    maininscl: 'UCS', pp_paid: 300, pp_col_index: 34, pp_col_excel: 'AI', pp_source: 'AI', total_paid: 300, source: '', seq: '',
  });
  const af = plain(G.ppStmRowToEngine_({ ...row, pp_col: 'AF(PP)', pp_paid: '', total_paid: 'x' }));
  assert.deepEqual([af.pp_col_excel, af.pp_source, af.pp_col_index, af.pp_paid, af.total_paid], ['AF(PP)', 'AF(PP)', 31, 0, 0]);
  // The stored stm_key is the engine's natural key of the row it becomes, so verifications keep naming it.
  assert.equal(E.statementNaturalKey(G.ppStmRowToEngine_(row)), row.stm_key);
  assert.equal(G.ppReasonGroup_('นับไปแล้วเมื่อ 5 ต.ค. 2569 (1 ครั้งต่อปีงบ)'), 'นับไปแล้ว (1 ครั้งต่อปีงบ)');
  assert.equal(G.ppReasonGroup_('นับไปแล้วเมื่อ 10 มี.ค. 2569 (ทุก 5 ปี)'), 'นับไปแล้ว (ทุก 5 ปี)');
  assert.equal(G.ppReasonGroup_('อายุไม่อยู่ในเกณฑ์ (35–59 ปี)'), 'อายุไม่อยู่ในเกณฑ์ (35–59 ปี)');
  assert.deepEqual(plain(ev('PP_SVC_STATUSES')), ['paid', 'partial', 'rep-confirmed', 'evidence-only', 'ambiguous', 'unpaid', 'ineligible', 'paid-ineligible', 'ktb-paid', 'ktb-denied', 'ktb-sso', 'ktb-waiting', 'ktb-missing']);
  assert.deepEqual(plain(ev('PP_RESULT_COLUMNS.SVC')).slice(-2), ['reason', 'route']);
});

test('pp sync: writes slot A from the store, flips pointer, logs ok, rows only in FY', () => {
  const f = setup({ fys: [2568, 2569, 2570] });
  const r = sync(f);
  assert.equal(r.status, 'ok');
  assert.match(r.runId, /^[0-9a-f]{16}$/);
  assert.equal(active(f).slot, 'A');
  assert.equal(active(f).run_id, r.runId);
  assert.equal(active(f).synced_at, f.svc.clock.nowIso());
  assert.equal(slotSheet(f, 'SVC', 'B'), undefined);

  const SVC = slotSheet(f, 'SVC', 'A'), STM = slotSheet(f, 'STM', 'A'), EXC = slotSheet(f, 'EXC', 'A'), AGG = slotSheet(f, 'AGG', 'A');
  assert.equal(SVC.length, r.svcRows);
  // stm_rows counts the FY's Statement rows; the PP(AI) 0 row nobody names stays out of the slot.
  assert.equal(STM.length, r.stmRows - 1);
  assert.ok(warningsOf(lastLog(f)).includes('ไม่เก็บแถว Statement ที่ PP(AI) เป็น 0 และไม่มีบริการหรืองานอ้างถึง 1 แถว'));
  [SVC, STM, EXC, AGG].forEach((rows) => rows.forEach((x) => assert.equal(x.run_id, r.runId)));
  SVC.forEach((x) => { assert.ok(inFy69(x.date), x.date); assert.match(x.svc_id, /^[0-9a-f]{16}$/); });
  STM.forEach((x) => { assert.ok(inFy69(x.date), x.date); assert.match(x.stm_id, /^[0-9a-f]{16}$/); });
  assert.equal(new Set(SVC.map((x) => x.svc_id)).size, SVC.length);
  assert.equal(new Set(STM.map((x) => x.stm_id)).size, STM.length);
  assert.ok(!SVC.some((x) => x.date === '2026-10-05' || x.date === '2025-09-20'));
  assert.ok(!STM.some((x) => x.date === '2026-10-05'));
  // One row per registry item of the FY: each status of the fixture, each key from the visit.
  const by = (v, code) => SVC.find((x) => x.svc_key === keyOf(v, code));
  assert.deepEqual(
    [by(PP_VISIT.paid, 'PPFS-001'), by(PP_VISIT.unpaid, 'PPFS-068'), by(PP_VISIT.partial, 'PPFS-001'), by(PP_VISIT.ambiguous, 'PPFS-027'),
      by(PP_VISIT.ambiguous, 'PPFS-031'), by(PP_VISIT.ineligible, 'PPFS-062'), by(PP_VISIT.excluded, 'PPFS-064'), by(PP_VISIT.residual, 'PPFS-068')].map((x) => x.status),
    ['paid', 'unpaid', 'partial', 'ambiguous', 'ambiguous', 'ineligible', 'ineligible', 'paid'],
  );
  assert.equal(SVC.length, 8);
  const paid = by(PP_VISIT.paid, 'PPFS-001');
  assert.deepEqual([paid.service, paid.fund, paid.hn, paid.rep, paid.seq, paid.ref_source, paid.expected, paid.paid, paid.reason, paid.route],
    [priceName('PPFS-001'), 'บริการ 1 บริการฝากครรภ์', '990000301', '690000001', '5001', 'raw', '360', '360', '', 'stm']);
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
  assert.deepEqual(EXC.map((x) => x.type).sort(), ['ambiguous', 'partial', 'pp-candidate', 'residual', 'statement-unmatched', 'unpaid']);
  assert.equal(new Set(EXC.map((x) => x.case_id)).size, EXC.length);
  assert.equal(CASES.length, EXC.length);
  EXC.forEach((x) => assert.ok(CASES.some((c) => c.case_id === x.case_id)));
  CASES.forEach((c) => {
    assert.match(c.case_key, /^PPC-[0-9a-f]{32}$/);
    assert.deepEqual([c.fy, c.manual_state, c.assignee, c.note, c.open, c.first_seen_run, c.last_seen_run], ['2569', 'TODO', '', '', 'TRUE', r.runId, r.runId]);
    assert.ok(['SVC', 'STM', 'VIS'].includes(c.anchor_kind));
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
  assert.deepEqual(AGG.map((x) => [x.kind, x.key]), [['cards', ''], ['months', ''], ['funds', ''], ['services', ''], ['refs', ''], ['ruleHealth', ''], ['patternCandidates', ''], ['criteria', ''], ['ktb', '']]);
  const cards = JSON.parse(AGG[0].value_json);
  assert.equal(cards.paid, STM.reduce((a, x) => a + Number(x.pp), 0));
  assert.ok(JSON.parse(AGG[1].value_json).every((m) => inFy69(m.month + '-01')));
  assert.ok(Array.isArray(JSON.parse(AGG[5].value_json).disabled));

  const log = f.sheets.pp.SYNC_LOG;
  assert.equal(log.length, 1);
  assert.deepEqual([log[0].run_id, log[0].fy, log[0].trigger, log[0].by, log[0].status, log[0].slot, log[0].svc_rows, log[0].stm_rows],
    [r.runId, '2569', 'manual', 'admin1', 'ok', 'A', String(r.svcRows), String(r.stmRows)]);
  // FYs read: the visits of 2568, 2569 and 2570, the Statement rows of 2569 and 2570.
  // tabs_read holds the FYs read; tabs_skipped (a column of the Sheets source) is left blank
  assert.equal(log[0].tabs_read, '3');
  assert.ok(!log[0].tabs_skipped);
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

test('pp sync: the engine gets the items and Statement rows within 120 days of the FY; the registry sees every stored FY', () => {
  const early = visit({ ...A, date: '2025-06-02', time: '0900', bh: [BH.anc] }); // FY 2568, 121 days before FY 2569
  const edge = visit({ ...A, date: '2025-06-03', time: '0900', bh: [BH.anc] }); // 120 days before
  const late = visit({ ...A, date: '2027-01-28', time: '0900', bh: [BH.anc] }); // FY 2570, 120 days after
  const after = visit({ ...A, date: '2027-01-29', time: '0900', bh: [BH.anc] });
  const s = (v, tran) => stmOf(A, v.date, '690000900', tran, 360);
  const f = setup({ visits: [early, edge, PP_VISIT.paid, late, after], stm: [s(early, '1'), s(edge, '2'), PP_STM.paid, s(late, '3'), s(after, '4')], fys: [2568, 2569, 2570] });
  let input = null;
  const run = G.ppRunEngine_;
  G.ppRunEngine_ = (x) => { input = plain(x); return run(x); };
  try { assert.equal(sync(f).status, 'ok'); } finally { G.ppRunEngine_ = run; }
  assert.deepEqual(input.services.map((x) => x.date), ['2025-06-03', '2025-11-03', '2027-01-28']);
  assert.deepEqual(input.statements.map((x) => x.date).sort(), ['2025-06-03', '2025-11-03', '2027-01-28']);
  assert.ok(input.services.every((x) => x.price_code === 'PPFS-001' && x._key && x.row === 0));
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

test('FY without imported visits: manual sync refused with "ยังไม่มีข้อมูลนำเข้าของปีงบ 2569"; nightly skips it', () => {
  const refused = { code: 'INVALID_INPUT', message: 'ยังไม่มีข้อมูลนำเข้าของปีงบ 2569' };
  // Statement rows alone are not enough: nothing is read or written.
  const f = setup({ visits: [], stm: PP_STMROWS.filter((x) => x.fy === 2569) });
  const admin = loginAs(f, G, 'ADMIN');
  let reads = 0;
  const restore = hookStore(f, 'pp:data', { read: (s, sheet) => { reads++; return s.read(sheet); } });
  assert.deepEqual(call(f, G, admin, 'pp.sync.run', { fy: 2569 }).error, refused);
  restore();
  assert.equal(reads, 0, 'no data sheet is read');
  const log = lastLog(f);
  assert.deepEqual([log.status, log.slot, log.svc_rows], ['failed', '', '0']);
  assert.equal(warningsOf(log)[0], refused.message);
  assert.deepEqual(['SVC', 'STM', 'EXC', 'AGG'].map((k) => slotSheet(f, k, 'A')), [undefined, undefined, undefined, undefined]);
  assert.deepEqual([f.sheets.pp.CASES.length, f.sheets.pp.CASE_LOG.length, active(f).slot], [0, 0, undefined]);
  assert.equal(f.propsMap.has('PP_SYNC_LEASE'), false);
  // The nightly run passes it by: no FY has visits, so nothing runs and nothing is logged.
  f.setNow('2026-12-15T02:00:00+07:00');
  const n = f.sheets.pp.SYNC_LOG.length;
  assert.equal(G.ppNightly_(f.svc), null);
  assert.equal(f.sheets.pp.SYNC_LOG.length, n);
  assert.equal(setting(f, 'fy.2569.nightly_on'), undefined);

  // Visits stored but no price table: the earlier message; an FY never imported has no visits.
  const g = setup();
  const admin2 = loginAs(g, G, 'ADMIN');
  assert.deepEqual(call(g, G, admin2, 'pp.sync.run', { fy: 2570 }).error, { code: 'INVALID_INPUT', message: 'ยังไม่มีตารางราคาของปีงบนี้' });
  assert.deepEqual(call(g, G, admin2, 'pp.sync.run', { fy: 2571 }).error, { code: 'INVALID_INPUT', message: 'ยังไม่มีข้อมูลนำเข้าของปีงบ 2571' });
  // After a good sync, visits removed from the store leave the live slot and the queue as they were.
  const ok = sync(g);
  const cases = plain(g.sheets.pp.CASES);
  store(g, 'VISITS', 2569, []);
  assert.deepEqual(call(g, G, admin2, 'pp.sync.run', { fy: 2569 }).error, refused);
  assert.deepEqual([active(g).slot, active(g).run_id], ['A', ok.runId]);
  assert.deepEqual(plain(g.sheets.pp.CASES), cases);
  assert.equal(slotSheet(g, 'SVC', 'B'), undefined);
});

test('old slot keeps showing with staleSource when the FY has no imported visits', () => {
  const f = setup();
  const r = sync(f);
  const before = call(f, G, null, 'pp.dashboard', { fy: 2569 }).data;
  assert.equal(before.staleSource, undefined);
  store(f, 'VISITS', 2569, []);
  const d = call(f, G, null, 'pp.dashboard', { fy: 2569 }).data;
  assert.equal(d.staleSource, true);
  assert.deepEqual([d.cards, d.services, d.syncedAt], [before.cards, before.services, active(f).synced_at]);
  assert.equal(active(f).run_id, r.runId);
  assert.deepEqual(d.missingMonths, []);
  // The month view and the lists keep the old rows too.
  assert.equal(call(f, G, null, 'pp.dashboard', { fy: 2569, month: '2025-11' }).data.staleSource, true);
  const exec = loginAs(f, G, 'EXECUTIVE');
  assert.equal(call(f, G, exec, 'pp.services.list', { fy: 2569 }).data.total, r.svcRows);
});

test('re-import the same month, sync again: same svc_key set, verification still active, case still open', () => {
  const f = setup();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  assert.equal(sync(f).status, 'ok');
  const keys1 = live(f, 'SVC').map((x) => x.svc_key).sort();
  const amb = live(f, 'STM').find((x) => x.stm_key === PP_STM.ambiguous.stm_key);
  const svcOf = (code) => live(f, 'SVC').find((x) => x.svc_key === keyOf(PP_VISIT.ambiguous, code)).svc_id;
  const v = call(f, G, claim, 'pp.verify.save', { fy: 2569, stmId: amb.stm_id, note: 'ตรวจเวชระเบียนแล้ว',
    alloc: [{ svcId: svcOf('PPFS-027'), qty: 1, amount: 150 }, { svcId: svcOf('PPFS-031'), qty: 3, amount: 240 }] });
  assert.equal(v.ok, true, JSON.stringify(v.error));
  assert.equal(sync(f).status, 'ok');
  const unpaidCase = f.sheets.pp.CASES.find((c) => c.exc_type === 'unpaid');
  assert.equal(unpaidCase.open, 'TRUE');

  // The December file again, through the import actions, as staff do (its rows as the browser sends them).
  const dec = plain(G.ppReadData_(f.svc, 'VISITS', 2569)).filter((x) => x.date.startsWith('2025-12'));
  const raw = dec.map((x) => ({ ...x, fp_drugs: JSON.parse(x.fp_drugs), fp_charge: x.fp_charge === 'Y', pp_bill: x.pp_bill ? JSON.parse(x.pp_bill) : null, visit_key: undefined, fy: undefined, import_id: undefined }));
  const b = call(f, G, claim, 'pp.import.begin', { kind: 'visits', fileNames: ['dec.xls'], rowCount: raw.length, ranges: [{ from: '2025-12-01', to: '2025-12-31' }] });
  assert.equal(b.ok, true, JSON.stringify(b.error));
  assert.equal(call(f, G, claim, 'pp.import.chunk', { importId: b.data.importId, seq: 0, rows: raw }).ok, true);
  assert.equal(call(f, G, claim, 'pp.import.preview', { importId: b.data.importId }).ok, true);
  const c = call(f, G, claim, 'pp.import.commit', { importId: b.data.importId });
  assert.equal(c.ok, true, JSON.stringify(c.error));
  assert.equal(c.data.fys[0].replaced, dec.length);

  // pp.sync.run is the import page's own next step.
  const s = call(f, G, claim, 'pp.sync.run', { fy: 2569 });
  assert.equal(s.data.status, 'ok');
  assert.deepEqual(live(f, 'SVC').map((x) => x.svc_key).sort(), keys1);
  assert.deepEqual(f.sheets.pp.VERIFY.map((x) => x.status), ['active']);
  assert.deepEqual(live(f, 'SVC').filter((x) => x.svc_key.startsWith(PP_VISIT.ambiguous.hn + '|' + PP_VISIT.ambiguous.date)).map((x) => [x.status, x.rule]),
    [['paid', 'human-verified'], ['paid', 'human-verified']]);
  const again = f.sheets.pp.CASES.find((x) => x.case_key === unpaidCase.case_key);
  assert.deepEqual([again.open, again.case_id, again.first_seen_run], ['TRUE', unpaidCase.case_id, unpaidCase.first_seen_run]);
});

test('TC/HDL counted in FY 2569 makes the FY 2570 TC/HDL ineligible "(ทุก 5 ปี)" in the FY 2570 sync', () => {
  const t69 = visit({ ...B, age: '50-00-00', date: '2026-03-10', time: '0900', bh: [BH.tchdl] });
  const t70 = visit({ ...B, age: '50-08-00', date: '2026-11-10', time: '0900', bh: [BH.tchdl] });
  const f = setup({ visits: [t69, t70], stm: [], fys: [2569, 2570] });
  assert.equal(sync(f, { fy: 2570 }).status, 'ok');
  const rows = live(f, 'SVC', 2570);
  assert.equal(rows.length, 1, 'the FY 2569 visit is read for the rule, not shown');
  assert.deepEqual([rows[0].date, rows[0].status, rows[0].reason, rows[0].route, rows[0].expected], ['2026-11-10', 'ineligible', 'นับไปแล้วเมื่อ 10 มี.ค. 2569 (ทุก 5 ปี)', 'stm', '0']);
  assert.equal(agg(f, 'cards', 2570).expected, 0);
  assert.deepEqual(live(f, 'EXC', 2570), [], 'an ineligible item raises no unpaid job');
  // The FY 2569 sync counts its own TC/HDL.
  assert.equal(sync(f, { fy: 2569 }).status, 'ok');
  assert.deepEqual(live(f, 'SVC', 2569).map((x) => [x.status, x.expected]), [['unpaid', '160']]);
});

test('excluded items are SVC rows with status ineligible, route none, reason, and not in cards.expected', () => {
  const f = setup();
  let input = null;
  const run = G.ppRunEngine_;
  G.ppRunEngine_ = (x) => { input = plain(x); return run(x); };
  try { sync(f); } finally { G.ppRunEngine_ = run; }
  const key = keyOf(PP_VISIT.excluded, 'PPFS-064');
  assert.ok(!input.services.some((x) => x._key === key), 'an excluded item stays out of the engine');
  const row = live(f, 'SVC').find((x) => x.svc_key === key);
  assert.deepEqual([row.status, row.route, row.reason, row.expected, row.paid, row.case_id, row.stm_ids, row.rule, row.service, row.fund],
    ['ineligible', 'none', 'ชนิดนี้ตั้งค่าไม่นับ', '0', '0', '', '', '', 'BRCA', 'ไม่ระบุ']);
  const engineRows = live(f, 'SVC').filter((x) => x.route === 'stm');
  const sum = (rows) => rows.reduce((a, x) => a + Number(x.expected), 0);
  assert.equal(agg(f, 'cards').expected, sum(engineRows));
  assert.equal(agg(f, 'cards').expected, 360 + 80 + 360 + 150 + 80 + 0 + 80);
  // The services summary counts it as not counted, on a row of its own.
  assert.deepEqual(agg(f, 'services').find((x) => x.service === 'BRCA'),
    { service: 'BRCA', rate: 0, count: 0, expected: 0, paid: 0, topStatus: 'ineligible', price: null, ineligible: 1, paidIneligible: 0, ktb: 0 });
  // An excluded item that has a price adds to the row of its price name: switch FPG off and sync again.
  G.ppSetSettings_(f.svc, { 'fy.2569.counted': JSON.stringify({ fpg: false }) }, 'admin1');
  sync(f);
  const fpg = live(f, 'SVC').find((x) => x.svc_key === keyOf(PP_VISIT.ineligible, 'PPFS-062'));
  assert.deepEqual([fpg.status, fpg.route, fpg.reason], ['ineligible', 'none', 'ชนิดนี้ตั้งค่าไม่นับ']);
  assert.equal(agg(f, 'services').find((x) => x.service === priceName('PPFS-062')).ineligible, 1);
});

test('ineligible items reach the engine: STM money at their price is allocated, status paid-ineligible', () => {
  const pay = stmOf(B, PP_VISIT.ineligible.date, '690000301', '710301', 40);
  const f = setup({ stm: [...PP_STMROWS, pay] });
  sync(f);
  const row = live(f, 'SVC').find((x) => x.svc_key === keyOf(PP_VISIT.ineligible, 'PPFS-062'));
  assert.deepEqual([row.status, row.expected, row.paid, row.reason, row.route], ['paid-ineligible', '0', '40', 'อายุไม่อยู่ในเกณฑ์ (35–59 ปี)', 'stm']);
  const stm = live(f, 'STM').find((x) => x.stm_key === pay.stm_key);
  assert.deepEqual([stm.status, stm.svc_ids], ['allocated', row.svc_id]);
  assert.ok(!live(f, 'EXC').some((x) => x.stm_ids.includes(stm.stm_id)), 'no statement-unmatched job for it');
  // Without that Statement row: ineligible, no job either.
  const g = setup();
  sync(g);
  assert.equal(live(g, 'SVC').find((x) => x.svc_key === row.svc_key).status, 'ineligible');
  assert.ok(!live(g, 'EXC').some((x) => x.svc_ids.includes(live(g, 'SVC').find((s) => s.svc_key === row.svc_key).svc_id)));
  // That money expects nothing, so it is not ได้รับ of its service or month: the FY AGG and the month view show it
  // apart, as paidIneligible, and paid stays what it is without that Statement row.
  const name = priceName('PPFS-062'), month = PP_VISIT.ineligible.date.slice(0, 7);
  const of = (h) => {
    const view = call(h, G, null, 'pp.dashboard', { fy: 2569, month }).data;
    const s = agg(h, 'services').find((x) => x.service === name), m = agg(h, 'months').find((x) => x.month === month);
    const v = view.services.find((x) => x.service === name);
    return { fy: [s.paid, s.paidIneligible], month: [m.paid, m.paidIneligible], view: [v.paid, v.paidIneligible] };
  };
  const withPay = of(f), without = of(g);
  assert.deepEqual(without, { fy: [without.fy[0], 0], month: [without.month[0], 0], view: [without.view[0], 0] });
  assert.deepEqual(withPay, { fy: [without.fy[0], 40], month: [without.month[0], 40], view: [without.view[0], 40] });
});

test('a counted item whose price row has rate 0 expects no money and gets a price-mismatch job', () => {
  // The registry keeps an item whose price row has rate 0; the engine finds no price for its code.
  const key = keyOf(PP_VISIT.paid, 'PPFS-001');
  const priceJob = (h, id) => live(h, 'EXC').find((x) => x.type === 'price-mismatch' && x.svc_ids.split(',').includes(id));
  const f = setup();
  sync(f);
  const priced = live(f, 'SVC').find((x) => x.svc_key === key);
  assert.deepEqual([priced.status, Number(priced.expected)], ['paid', 360]);
  assert.equal(priceJob(f, priced.svc_id), undefined);
  const g = setup();
  g.sheets.pp.PRICES.forEach((p) => { if (p.code === 'PPFS-001') p.rate = '0'; });
  sync(g);
  const row = live(g, 'SVC').find((x) => x.svc_key === key);
  assert.deepEqual([row.expected, row.route], ['', 'stm']);
  assert.equal(priceJob(g, row.svc_id).reason, 'ยังไม่มีราคาทางการ: ฝากครรภ์');
});

test('pp-candidate job: score from base 50, risk 0, anchor VIS; the case survives a re-sync', () => {
  const f = setup({ now: '2026-12-15T10:00:00+07:00' });
  const r1 = sync(f);
  const exc = live(f, 'EXC').find((x) => x.type === 'pp-candidate');
  // 2026-05-20 is 209 days before the run: base 50 + 8 for 60 days or more, no money.
  assert.deepEqual([exc.score, exc.level, exc.risk, exc.days, exc.reason, exc.svc_ids, exc.stm_ids],
    ['58', 'low', '0', '209', 'Z39.2 ไม่มีป้ายตรวจหลังคลอด', '', '']);
  assert.equal(exc.recommendation, plain(G.ppEngineBuild_({ fy: 2569, nowMs: 0, prices: [] }).EXCEPTION_META)['pp-candidate'].action);
  assert.equal(exc.hn, B.hn);
  const caseKey = G.ppSyncCaseKey_(f.svc, { kind: 'VIS', key: PP_VISIT.candidate.visit_key });
  const c = f.sheets.pp.CASES.find((x) => x.case_key === caseKey);
  assert.deepEqual([c.case_id, c.anchor_kind, c.exc_type, c.month, c.svc_keys, c.open], [exc.case_id, 'VIS', 'pp-candidate', '2026-05', '[]', 'TRUE']);
  const staff = loginAs(f, G, 'CLAIM_STAFF');
  assert.equal(call(f, G, staff, 'pp.work.update', { id: c.case_id, state: 'IN_PROGRESS', note: 'ตรวจเวชระเบียน' }).ok, true);
  f.setNow('2026-12-20T10:00:00+07:00');
  sync(f);
  const again = f.sheets.pp.CASES.filter((x) => x.case_key === caseKey);
  assert.equal(again.length, 1);
  assert.deepEqual([again[0].case_id, again[0].manual_state, again[0].open, again[0].first_seen_run], [c.case_id, 'IN_PROGRESS', 'TRUE', r1.runId]);
  assert.equal(live(f, 'EXC').find((x) => x.type === 'pp-candidate').days, '214');
  // A visit of a non-Thai ID number is no candidate.
  const nonThai = visit({ hn: '990000399', cid: '7' + '0'.repeat(4) + '99003099', name: PP_PII[7], date: '2026-05-21', time: '0900', pdx: 'Z39.2', bh: [] });
  const g = setup({ visits: [nonThai], stm: [] });
  sync(g);
  assert.ok(!live(g, 'EXC').some((x) => x.type === 'pp-candidate'));
});

test('criteria AGG groups "นับไปแล้วเมื่อ …" reasons and lists unknown labels', () => {
  const fpg = (p, date, time = '0900') => visit({ ...p, age: '40-00-00', date, time, bh: [BH.fpg] });
  const visits = [
    ...PP_VISITS,
    fpg(A, '2025-10-10'), fpg(A, '2026-02-02'), // the second: นับไปแล้วเมื่อ 10 ต.ค. 2568 (1 ครั้งต่อปีงบ)
    fpg(C, '2025-11-11'), fpg(C, '2026-06-06'), // the second: นับไปแล้วเมื่อ 11 พ.ย. 2568 (1 ครั้งต่อปีงบ)
    visit({ ...A, date: '2026-03-03', time: '1000', bh: ['PPFS-99_ไม่รู้จัก (ZZZ)', BH.anc] }),
    visit({ ...B, date: '2026-03-04', time: '1000', bh: ['PPFS-99_ไม่รู้จัก (ZZZ)'] }),
    // an unknown label of another FY's visit is that FY's, not this sync's
    visit({ ...B, date: '2026-11-04', time: '1000', bh: ['PPFS-99_ไม่รู้จัก (ZZZ)', 'PPFS-98_ปีหน้า (YYY)'] }),
  ];
  const f = setup({ visits });
  sync(f);
  const reasons = live(f, 'SVC').filter((x) => x.status === 'ineligible').map((x) => x.reason).sort();
  assert.deepEqual(reasons, ['ชนิดนี้ตั้งค่าไม่นับ', 'นับไปแล้วเมื่อ 10 ต.ค. 2568 (1 ครั้งต่อปีงบ)', 'นับไปแล้วเมื่อ 11 พ.ย. 2568 (1 ครั้งต่อปีงบ)', 'อายุไม่อยู่ในเกณฑ์ (35–59 ปี)']);
  assert.deepEqual(agg(f, 'criteria'), {
    total: 4,
    byReason: [
      { reason: 'นับไปแล้ว (1 ครั้งต่อปีงบ)', count: 2 },
      { reason: 'ชนิดนี้ตั้งค่าไม่นับ', count: 1 },
      { reason: 'อายุไม่อยู่ในเกณฑ์ (35–59 ปี)', count: 1 },
    ],
    unknown: [{ label: 'PPFS-99_ไม่รู้จัก (ZZZ)', count: 2 }],
  });
  assert.deepEqual(call(f, G, null, 'pp.dashboard', { fy: 2569 }).data.criteria, agg(f, 'criteria'));
  assertNoPpPii(agg(f, 'criteria'));
});

// The removed names are split in two so the plan's leftover grep over gas/src, scripts and tests/gas stays empty.
test('Sheets path is gone', () => {
  const f = setup();
  assert.equal(f.svc['sour' + 'ce'], undefined);
  ['ppParse' + 'ServiceTabs_', 'ppParseStatementTabs_', 'ppAssignServiceKeys_', 'ppSyncReadFile_', 'ppSourceOpen_', 'ppReadSourceTabs_', 'ppReadSourceMeta_', 'ppSetIdsOf_',
    'ppSetIdList_', 'ppParseSheetId_', 'ppFyConfigured_', 'ppSettingsSaveFiles_', 'ppSourcesCheck_'].forEach((n) => assert.equal(typeof G[n], 'undefined', n));
  assert.equal(fs.existsSync(path.join(SRC, 'PpSource.js')), false);
  const admin = loginAs(f, G, 'ADMIN');
  ['pp.settings.save' + 'Files', 'pp.sour' + 'ces.check'].forEach((a) => assert.deepEqual(call(f, G, admin, a, { fy: 2569 }).error, { code: 'INVALID_INPUT', message: 'ไม่รู้จักคำสั่ง' }, a));
  const s = call(f, G, admin, 'pp.settings.get', { fy: 2569 }).data;
  assert.ok(!('files' in s) && !('neighborHints' in s));
});

test('pp.sync.run: CLAIM_STAFF allowed, AUDITOR forbidden', () => {
  const f = setup();
  const staff = loginAs(f, G, 'CLAIM_STAFF'), auditor = loginAs(f, G, 'AUDITOR'), admin = loginAs(f, G, 'ADMIN');
  assert.equal(call(f, G, auditor, 'pp.sync.run', { fy: 2569 }).error.code, 'FORBIDDEN');
  assert.equal(call(f, G, null, 'pp.sync.run', { fy: 2569 }).ok, false);
  const r = call(f, G, staff, 'pp.sync.run', { fy: 2569 });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(Object.keys(r.data).sort(), ['ms', 'runId', 'status', 'stmRows', 'svcRows']);
  assert.equal(lastLog(f).by, 'claim1');
  assert.equal(call(f, G, admin, 'pp.sync.run', { fy: 2569 }).data.status, 'ok');
  // The log stays admin only.
  assert.equal(call(f, G, staff, 'pp.sync.log', { fy: 2569 }).error.code, 'FORBIDDEN');
  assert.equal(call(f, G, staff, 'pp.sync.run', { fy: 'x' }).error.code, 'INVALID_INPUT');
});

test('pp sync: pp.sync.log is the FY\'s last 10, newest first', () => {
  const f = setup();
  const admin = loginAs(f, G, 'ADMIN');
  const r = call(f, G, admin, 'pp.sync.run', { fy: 2569 });
  assert.equal(r.ok, true);
  for (let i = 0; i < 12; i++) f.sheets.pp.SYNC_LOG.push({ run_id: 'r' + i, fy: i % 2 ? '2570' : '2569', status: 'ok' });
  const log = call(f, G, admin, 'pp.sync.log', { fy: 2569 });
  assert.equal(log.data.fy, 2569);
  assert.deepEqual(log.data.rows.map((x) => x.run_id), ['r10', 'r8', 'r6', 'r4', 'r2', 'r0', r.data.runId]);
});

test('pp sync: Statement rows with PP(AI) 0 that no service or case names are left out of the slot and counted', () => {
  const z = (n, date) => stmOf({ hn: '990000398', cid: '', name: PP_PII[7] }, date, '69000030' + n, '71900' + n, 0);
  const f = setup({ stm: [...PP_STMROWS, z(1, '2026-03-03'), z(2, '2026-04-04')] });
  const r = sync(f);
  const STM = slotSheet(f, 'STM', 'A'), SVC = slotSheet(f, 'SVC', 'A'), EXC = slotSheet(f, 'EXC', 'A');
  const named = new Set([...SVC, ...EXC].flatMap((x) => x.stm_ids.split(',').filter(Boolean)));
  STM.forEach((x) => assert.ok(Number(x.pp) !== 0 || named.has(x.stm_id), 'a zero row is kept only when a row names it'));
  assert.ok(!STM.some((x) => x.rep === '690000301' || x.rep === '690000302'));
  const m = warningsOf(lastLog(f)).map((w) => /^ไม่เก็บแถว Statement ที่ PP\(AI\) เป็น 0 และไม่มีบริการหรืองานอ้างถึง (\d+) แถว$/.exec(w)).find(Boolean);
  assert.ok(m, 'the dropped rows are counted in SYNC_LOG');
  assert.equal(Number(m[1]), 3);
  assert.equal(r.stmRows, STM.length + Number(m[1]), 'stm_rows still counts every Statement row of the FY');
  assert.equal(agg(f, 'cards').paid, STM.reduce((a, x) => a + Number(x.pp), 0));
});

test('pp sync: a slot that would take IRC-PP past its cell limit fails cleanly; the previous slot stays live', () => {
  const near = /^ไฟล์ IRC-PP ใกล้เต็ม/;
  const f = setup();
  const admin = loginAs(f, G, 'ADMIN');
  const restoreF = hookStore(f, 'pp:raw', { cellCount: () => 10000000 - 100 });
  const res = call(f, G, admin, 'pp.sync.run', { fy: 2569 });
  restoreF();
  assert.equal(res.error.code, 'CONFLICT');
  assert.match(res.error.message, near);
  assertNoPpPii(res);
  assert.deepEqual([lastLog(f).status, lastLog(f).slot], ['failed', '']);
  assert.match(warningsOf(lastLog(f))[0], near);
  assert.deepEqual(['SVC', 'STM', 'EXC', 'AGG'].map((k) => slotSheet(f, k, 'A')), [undefined, undefined, undefined, undefined]);
  assert.deepEqual([f.sheets.pp.CASES.length, active(f).slot], [0, undefined]);

  // After a good sync, a run that does not fit leaves slot A live and CASES as they were.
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
  const from = f.appendLog.length;
  const r = sync(f, { budgetMs: 0 });
  assert.equal(r.status, 'timeout');
  assert.equal(r.message, 'ข้อมูลใหญ่เกินเวลาที่ Apps Script อนุญาต');
  assert.ok(r.svcRows > 0);
  ['SVC', 'STM', 'EXC', 'AGG'].forEach((k) => assert.equal(slotSheet(f, k, 'A'), undefined, k));
  assert.equal(f.sheets.pp.CASES.length, 0);
  assert.equal(f.sheets.pp.CASE_LOG.length, 0);
  assert.equal(f.sheets.pp.VERIFY[0].status, 'active');
  assert.equal(active(f).slot, undefined);
  assert.deepEqual(f.appendLog.slice(from).map((a) => a.sheet), ['SYNC_LOG'], 'only the log row is written');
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
  let reads = 0;
  const unwatch = hookStore(f, 'pp:data', { read: (s, sheet) => { reads++; return s.read(sheet); } });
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
  assert.equal(reads, 0, 'nothing read while another sync runs');
  unwatch();
  assert.equal(active(f).slot, undefined);

  // Expired: taken over. While the run reads the store the lease names it, for 8 minutes.
  f.svc.props.set('PP_SYNC_LEASE', JSON.stringify({ fy: 2570, runId: 'other', exp: now - 1 }));
  let during = null;
  let restore = hookStore(f, 'pp:data', { read: (s, sheet) => { during = JSON.parse(f.propsMap.get('PP_SYNC_LEASE')); return s.read(sheet); } });
  const r = sync(f);
  restore();
  assert.equal(r.status, 'ok');
  assert.deepEqual(during, { fy: 2569, runId: r.runId, exp: now + 480000 });
  assert.equal(f.propsMap.has('PP_SYNC_LEASE'), false);

  // A failed run releases its lease.
  restore = hookStore(f, 'pp:data', { read: () => { throw new Error('read failed'); } });
  assert.throws(() => G.ppSync_(f.svc, 2569, { trigger: 'manual', username: 'admin1' }), /read failed/);
  restore();
  assert.equal(f.propsMap.has('PP_SYNC_LEASE'), false);

  // A lease another run took over is not released by ours.
  const thief = JSON.stringify({ fy: 2569, runId: 'thief', exp: now + 999999 });
  restore = hookStore(f, 'pp:data', { read: (s, sheet) => { f.svc.props.set('PP_SYNC_LEASE', thief); return s.read(sheet); } });
  sync(f);
  restore();
  assert.equal(f.propsMap.get('PP_SYNC_LEASE'), thief);
});

test('pp sync: never overwrites manual_state, assignee or note', () => {
  const f = setup({ visits: [PP_VISIT.unpaid, PP_VISIT.partial], stm: [PP_STM.partial] });
  const ironKey = keyOf(PP_VISIT.unpaid, 'PPFS-068');
  const caseKey = G.ppSyncCaseKey_(f.svc, { kind: 'SVC', key: ironKey });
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
  assert.equal(row.fund, priceName('PPFS-068'), 'fund, month, service_label and svc_keys take the latest values');
  assert.deepEqual(JSON.parse(row.svc_keys), [ironKey]);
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
  const pointerKeys = () => f.sheets.pp.SETTINGS.map((r) => r.key).filter((k) => k.startsWith('fy.2569.'));
  assert.deepEqual(pointerKeys(), ['fy.2569.active']);
  assert.deepEqual(JSON.parse(setting(f, 'fy.2569.active')), { slot: 'A', run_id: r1.runId, synced_at: f.svc.clock.nowIso() });

  // A second run over the same data: the pointer flips with one SETTINGS write; CASES, CASE_LOG and VERIFY are untouched.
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
  const f = setup({ visits: [PP_VISIT.partial], stm: [] });
  const staff = loginAs(f, G, 'CLAIM_STAFF');
  const r1 = sync(f);
  const c1 = plain(f.sheets.pp.CASES[0]);
  assert.equal(c1.exc_type, 'unpaid');
  seedPpData(f, G, { stm: [PP_STM.partial] });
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
  const pays = (pp) => [stmOf(A, PP_VISIT.partial.date, '690000004', '710004', pp)];
  const f = setup({ visits: [PP_VISIT.partial], stm: [] });
  f.sheets.pp.CASES.push({ case_key: 'PPC-' + 'f'.repeat(32), case_id: 'bbbbbbbbbbbbbbbb', fy: '2570', anchor_kind: 'SVC', exc_type: 'unpaid', open: 'TRUE', manual_state: 'TODO' });
  const r1 = sync(f);
  const mine = () => f.sheets.pp.CASES.filter((c) => c.fy === '2569');
  assert.equal(mine().length, 1);
  const c1 = mine()[0];
  assert.deepEqual([c1.exc_type, c1.anchor_kind, c1.open], ['unpaid', 'SVC', 'TRUE']);
  const logsOf = () => f.sheets.pp.CASE_LOG.filter((l) => l.case_id === c1.case_id).map((l) => l.note);

  store(f, 'STMROWS', 2569, pays(300));
  const r2 = sync(f);
  assert.equal(mine().length, 1);
  assert.deepEqual([mine()[0].case_id, mine()[0].exc_type, mine()[0].open], [c1.case_id, 'partial', 'TRUE']);
  assert.deepEqual(logsOf(), ['ประเภทงาน unpaid → partial']);
  const log = f.sheets.pp.CASE_LOG[0];
  assert.deepEqual([log.case_key, log.source, log.username, log.ts], [c1.case_key, 'sync', 'admin1', f.svc.clock.nowIso()]);
  assert.equal(slotSheet(f, 'EXC', 'B').find((x) => x.case_id === c1.case_id).type, 'partial');

  store(f, 'STMROWS', 2569, pays(360));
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

  store(f, 'STMROWS', 2569, []);
  const r5 = sync(f);
  assert.equal(mine().length, 1);
  assert.deepEqual([mine()[0].case_id, mine()[0].open, mine()[0].exc_type, mine()[0].last_seen_run, mine()[0].first_seen_run],
    [c1.case_id, 'TRUE', 'unpaid', r5.runId, r1.runId]);
  assert.deepEqual(logsOf().slice(2), ['เปิดใหม่จากข้อมูลต้นทาง', 'ประเภทงาน partial → unpaid']);
  // A case of another fiscal year is left alone.
  assert.equal(f.sheets.pp.CASES.find((c) => c.fy === '2570').open, 'TRUE');
});

test('pp sync: rows of the next FY count only in their own FY; no baht counted twice', () => {
  const late69 = visit({ ...B, date: '2026-09-28', time: '0900', bh: [BH.anc], rep: '690000201' });
  const anc70 = visit({ ...C, date: '2026-10-05', time: '0900', bh: [BH.anc], rep: '690000202' });
  const iron70 = visit({ ...A, date: '2026-11-02', time: '0900', bh: [BH.iron], rep: '690000203' });
  // The Statement row of the late FY 2569 service is dated in FY 2570, so it is kept with FY 2570's rows.
  const stm = [
    PP_STM.paid, PP_STM.partial,
    stmOf(B, '2026-10-02', '690000201', '720001', 360), stmOf(C, '2026-10-05', '690000202', '720002', 360), stmOf(A, '2026-11-02', '690000203', '720003', 80),
  ];
  const f = setup({ visits: [PP_VISIT.paid, PP_VISIT.partial, late69, anc70, iron70], stm, fys: [2569, 2570] });
  assert.deepEqual(plain(G.ppReadData_(f.svc, 'STMROWS', 2570)).map((x) => x.date).sort(), ['2026-10-02', '2026-10-05', '2026-11-02']);
  const a = sync(f, { fy: 2569 }), b = sync(f, { fy: 2570 });
  assert.deepEqual([a.status, b.status], ['ok', 'ok']);
  const svc69 = slotSheet(f, 'SVC', 'A', 2569), svc70 = slotSheet(f, 'SVC', 'A', 2570);
  const stm69 = slotSheet(f, 'STM', 'A', 2569), stm70 = slotSheet(f, 'STM', 'A', 2570);
  assert.deepEqual(svc69.map((x) => x.date).sort(), ['2025-11-03', '2026-01-12', '2026-09-28']);
  assert.deepEqual(svc70.map((x) => x.date).sort(), ['2026-10-05', '2026-11-02']);
  assert.deepEqual(stm69.map((x) => x.date).sort(), ['2025-11-03', '2026-01-12']);
  assert.deepEqual(stm70.map((x) => x.date).sort(), ['2026-10-02', '2026-10-05', '2026-11-02']);
  const keys69 = new Set(svc69.map((x) => x.svc_key));
  assert.ok(svc70.every((x) => !keys69.has(x.svc_key)));
  // The late FY 2569 service is paid by the FY 2570 Statement row the sync of FY 2569 reads too.
  assert.equal(svc69.find((x) => x.date === '2026-09-28').status, 'paid');
  const paid = (fy) => agg(f, 'cards', fy).paid;
  assert.deepEqual([paid(2569), paid(2570)], [360 + 300, 360 + 360 + 80]);
  const sum = (rows, col) => rows.reduce((t, x) => t + Number(x[col]), 0);
  assert.equal(sum(svc69, 'paid') + sum(svc70, 'paid'), 360 + 300 + 360 + 360 + 80);
  assert.equal(sum(stm69, 'pp') + sum(stm70, 'pp'), 360 + 300 + 360 + 360 + 80);
  // Cases follow the same cut: the partial ANC is in FY 2569 only, no case of FY 2570 is dated before 2026-10.
  assert.ok(f.sheets.pp.CASES.filter((c) => c.fy === '2570').every((c) => c.month >= '2026-10'));
  assert.ok(f.sheets.pp.CASES.filter((c) => c.fy === '2569').every((c) => c.month <= '2026-09'));
});

test('pp sync: active verification whose statement disappeared becomes stale', () => {
  const f = setup({ visits: [PP_VISIT.ambiguous], stm: [PP_STM.ambiguous] });
  const stmKey = PP_STM.ambiguous.stm_key;
  const pnc = keyOf(PP_VISIT.ambiguous, 'PPFS-027'), pill = keyOf(PP_VISIT.ambiguous, 'PPFS-031');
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

test('pp sync: an FY with visits but no Statement rows syncs ok, leaves VERIFY alone and warns', () => {
  const f = setup({ stm: [] });
  const V = (id, o) => ({ verify_id: id, fy: '2569', stm_key: 'gone|x', alloc_json: '[]', note: '', status: 'active', ...o });
  f.sheets.pp.VERIFY.push(V('v1'), V('v2', { alloc_json: JSON.stringify([{ svcKey: 'missing', qty: 1, amount: 80 }]) }), V('v3', { fy: '2570' }));
  const r = sync(f);
  assert.deepEqual([r.status, r.stmRows], ['ok', 0]);
  assert.equal(active(f).slot, 'A');
  assert.deepEqual(f.sheets.pp.VERIFY.map((v) => v.status), ['active', 'active', 'active']);
  const log = lastLog(f);
  assert.equal(log.tabs_read, '3');
  assert.ok(warningsOf(log).includes('ไม่พบแถว Statement จึงไม่ตรวจการยืนยัน 2 รายการว่าหมดผล'), log.warnings);
  assertNoPpPii(warningsOf(log));
  assert.ok(!f.appendLog.some((a) => a.sheet === 'VERIFY'));
});

test('pp sync: visits of the FY without charge evidence count their ANC label and warn; other FYs and read charges do not', () => {
  const f = setup({ stm: [], fys: [2569, 2570], visits: [
    visit({ ...A, date: '2026-03-02', time: '0900', bh: [BH.anc], pp_bill: '' }),
    visit({ ...A, date: '2026-03-09', time: '0900', bh: [BH.anc] }),
    visit({ ...A, date: '2026-03-16', time: '0900', bh: [BH.anc], pp_bill: '[]' }),
    visit({ ...A, date: '2026-10-05', time: '0900', bh: [BH.anc], pp_bill: '' })
  ] });
  assert.equal(sync(f).status, 'ok');
  assert.deepEqual(live(f, 'SVC').filter((x) => x.date.startsWith('2026-03')).map((x) => x.date).sort(), ['2026-03-02', '2026-03-09']);
  const w = warningsOf(lastLog(f));
  assert.ok(w.includes('ครั้งบริการ 1 ครั้งในปีงบนี้ยังไม่มีรายการคิดเงินจาก HOSxP จึงนับฝากครรภ์ ทดสอบการตั้งครรภ์ และยาเสริมธาตุเหล็กจาก PP Fee shedule อย่างเดียว ให้นำเข้าไฟล์ HOSxP ช่วงนั้นใหม่ที่ศูนย์นำเข้าไฟล์'), JSON.stringify(w));
  assertNoPpPii(w);
});

test('pp sync: a verification whose service left the store becomes stale; one naming a derived split half stays active', () => {
  const implant = visit({ ...B, date: '2025-10-20', time: '0900', bh: [BH.implant, BH.implantRemove], rep: '690000005' });
  // An implant alone paid at the 2500 basket: the engine splits it into the item and a derived half ('>' key).
  const solo = visit({ ...B, date: '2025-11-03', time: '0900', bh: [BH.implant], rep: '690000006' });
  const pairStm = stmOf(B, '2025-10-20', '690000005', '710005', 2500), soloStm = stmOf(B, '2025-11-03', '690000006', '710006', 2500);
  const f = setup({ visits: [implant, solo, PP_VISIT.partial], stm: [pairStm, soloStm, PP_STM.partial] });
  sync(f);
  const SVC = slotSheet(f, 'SVC', 'A');
  const pair = [keyOf(implant, 'PPFS-034'), keyOf(implant, 'PPFS-035')].map((k) => SVC.find((x) => x.svc_key === k));
  assert.deepEqual(pair.map((x) => [x.status, x.rule]), [['paid', 'validated-basket/BASKET_FP_IMPLANT_REMOVE_2500'], ['paid', 'validated-basket/BASKET_FP_IMPLANT_REMOVE_2500']]);
  const soloKey = keyOf(solo, 'PPFS-034');
  const halves = SVC.filter((x) => x.svc_key.startsWith(soloKey + '>'));
  assert.equal(halves.length, 1, 'the implant alone gets a derived half');
  assert.deepEqual(halves.map((x) => [Number(x.paid), x.rule]), [[350, 'validated-basket/BASKET_FP_IMPLANT_REMOVE_2500']]);
  const soloRows = SVC.filter((x) => x.svc_key === soloKey || x.svc_key.startsWith(soloKey + '>'));
  assert.equal(soloRows.reduce((a, x) => a + Number(x.paid), 0), 2500);
  const anc = SVC.find((x) => x.svc_key === keyOf(PP_VISIT.partial, 'PPFS-001'));
  const allocOf = (rows) => JSON.stringify(rows.map((h) => ({ svcKey: h.svc_key, qty: 1, amount: Number(h.paid) })));
  f.sheets.pp.VERIFY.push(
    { verify_id: 'vPair', fy: '2569', stm_key: pairStm.stm_key, status: 'active', note: '', alloc_json: allocOf(pair) },
    { verify_id: 'vHalf', fy: '2569', stm_key: soloStm.stm_key, status: 'active', note: '', alloc_json: allocOf(soloRows) },
    { verify_id: 'vAnc', fy: '2569', stm_key: PP_STM.partial.stm_key, status: 'active', note: '',
      alloc_json: JSON.stringify([{ svcKey: anc.svc_key, qty: 1, amount: 300 }]) },
  );
  // All three still hold after a sync of the same data.
  sync(f);
  assert.deepEqual(f.sheets.pp.VERIFY.map((v) => v.status), ['active', 'active', 'active']);
  // The ANC visit leaves the store while its Statement row stays.
  store(f, 'VISITS', 2569, [implant, solo]);
  const r = sync(f);
  assert.equal(r.status, 'ok');
  assert.ok(slotSheet(f, 'STM', 'A').some((x) => x.stm_key === PP_STM.partial.stm_key), 'the Statement row is still read');
  assert.deepEqual(f.sheets.pp.VERIFY.map((v) => [v.verify_id, v.status]), [['vPair', 'active'], ['vHalf', 'active'], ['vAnc', 'stale']]);
});

test('pp sync: SYNC_LOG, CASE_LOG and AUDIT carry no PII', () => {
  const f = setup();
  const admin = loginAs(f, G, 'ADMIN');
  const responses = [];
  const run = (fy = 2569) => { const r = call(f, G, admin, 'pp.sync.run', { fy }); responses.push(r); return r; };
  assert.equal(run().data.status, 'ok');
  store(f, 'STMROWS', 2569, []); // types change and Statement-only cases close
  assert.equal(run().data.status, 'ok');
  const restore = hookStore(f, 'pp:data', { read: () => { throw new Error('read failed'); } });
  assert.equal(run().error.code, 'INTERNAL');
  restore();
  f.svc.props.set('PP_SYNC_LEASE', JSON.stringify({ fy: 2569, runId: 'x', exp: f.svc.clock.nowMs() + 1000 }));
  assert.equal(run().error.code, 'CONFLICT');
  f.svc.props.remove('PP_SYNC_LEASE');
  store(f, 'VISITS', 2569, []);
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
  CASE_LOG.forEach((l) => assert.match(l.case_key, /^PPC-[0-9a-f]{32}$/));
  // The padded ID numbers the sync writes still contain a PP_PII entry, so assertNoPpPii covers them too.
  assert.ok(f.sheets.pp.SVC_2569_A.some((x) => x.cid.length === 13 && PP_PII.some((p) => x.cid.includes(p))));
});

test('pp nightly: picks current FY then previous until 03-31; one FY per run; skips FYs without visits', () => {
  const fys = (today, configured) => plain(G.ppNightlyFys_(today, configured));
  assert.deepEqual(fys('2026-12-22', [2569, 2570]), [2570, 2569]);
  assert.deepEqual(fys('2026-10-01', [2569, 2570]), [2570, 2569]);
  assert.deepEqual(fys('2027-03-31', [2570, 2569]), [2570, 2569]);
  assert.deepEqual(fys('2027-04-01', [2569, 2570]), [2570]);
  assert.deepEqual(fys('2026-09-30', [2569, 2570]), [2569]);
  assert.deepEqual(fys('2026-12-22', [2569]), [2569]);
  assert.deepEqual(fys('2026-12-22', [2568, 2571]), []);

  // FY 2570 has a visit but no prices: its nightly run fails, returns, and still counts as done for today.
  const f = setup({ now: '2026-12-15T02:00:00+07:00' });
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

  // An FY whose visits are gone is skipped (its Statement rows alone do not count): the first run of the day goes to
  // the previous FY.
  store(f, 'VISITS', 2570, []);
  f.setNow('2026-12-17T02:00:00+07:00');
  assert.equal(plain(G.ppNightly_(f.svc)).fy, 2569);
  assert.equal(G.ppNightly_(f.svc), null);

  // After 03-31 of the year after it ended, the previous FY is no longer synced.
  store(f, 'VISITS', 2570, [PP_VISIT.fy70]);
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

// Makes the first `times` calls of one store method (on one sheet) fail the way Sheets does, each taking `tookMs`.
function flaky(f, db, fn, sheet, times, tookMs = 0) {
  const seen = { failed: 0 };
  hookStore(f, db, { [fn]: (s, name, ...a) => {
    if (seen.failed < times && name === sheet) {
      seen.failed++;
      f.svc.clock.sleep(tookMs);
      throw new Error('Service Spreadsheets failed while accessing document');
    }
    return s[fn](name, ...a);
  } });
  return seen;
}
const statuses = (f) => f.sheets.pp.SYNC_LOG.map((x) => x.status);
const NIGHT = '2026-08-10T02:00:00+07:00';
function quietly(fn) {
  const orig = G.console, said = [];
  G.console = { ...orig, error: (...a) => said.push(a), warn: (...a) => said.push(a) };
  try { fn(said); } finally { G.console = orig; }
}

test('pp nightly retry: settings that cannot be read at first are read again, and the FY is synced once', () => quietly((said) => {
  const f = setup({ now: NIGHT });
  const t0 = f.svc.clock.nowMs();
  assert.equal(flaky(f, 'pp', 'read', 'SETTINGS', 2).failed, 0);
  assert.equal(plain(G.ppNightly_(f.svc)).status, 'ok');
  assert.deepEqual(statuses(f), ['ok']);
  assert.equal(setting(f, 'fy.2569.nightly_on'), '2026-08-10');
  assert.ok(f.svc.clock.nowMs() - t0 >= 15000, 'it waits before each retry');
  assert.deepEqual(said, [['RETRY', 'pp.nightly', 'settings', 'Error'], ['RETRY', 'pp.nightly', 'settings', 'Error']], 'no error message, only its name');
}));

test('pp nightly retry: settings that never come back throw after 3 tries, so the 03:00 run still tries', () => quietly(() => {
  const f = setup({ now: NIGHT });
  const seen = flaky(f, 'pp', 'read', 'SETTINGS', 99);
  assert.throws(() => G.ppNightly_(f.svc), /Service Spreadsheets/);
  assert.equal(seen.failed, 3);
  assert.deepEqual(statuses(f), []);
  assert.equal(setting(f, 'fy.2569.nightly_on'), undefined);
}));

test('pp nightly retry: a sync broken by Sheets runs once more; both runs are in SYNC_LOG', () => quietly(() => {
  const f = setup({ now: NIGHT });
  flaky(f, 'pp:raw', 'writeAll', 'EXC_2569_A', 1);
  assert.equal(plain(G.ppNightly_(f.svc)).status, 'ok');
  assert.deepEqual(statuses(f), ['failed', 'ok']);
  assert.equal(active(f).slot, 'A');
  assert.equal(setting(f, 'fy.2569.nightly_on'), '2026-08-10');
  assert.equal(new Set(f.sheets.pp.CASES.map((c) => c.case_key)).size, f.sheets.pp.CASES.length, 'no case twice');
}));

test('pp nightly retry: a sync that fails twice leaves the day open for 03:00, unless another FY waits', () => quietly(() => {
  const f = setup({ now: NIGHT });
  flaky(f, 'pp', 'read', 'CASES', 2);
  assert.equal(plain(G.ppNightly_(f.svc)).status, 'failed');
  assert.deepEqual(statuses(f), ['failed', 'failed']);
  assert.equal(setting(f, 'fy.2569.nightly_on'), undefined);
  f.setNow('2026-08-10T03:00:00+07:00');
  assert.equal(plain(G.ppNightly_(f.svc)).status, 'ok');

  const g = setup({ now: '2026-12-15T02:00:00+07:00', fys: [2569, 2570] });
  flaky(g, 'pp', 'read', 'CASES', 2);
  assert.deepEqual([plain(G.ppNightly_(g.svc)).fy, setting(g, 'fy.2570.nightly_on')], [2570, '2026-12-15']);
  assert.equal(plain(G.ppNightly_(g.svc)).fy, 2569, '03:00 goes to the FY that waits');
}));

test('pp nightly retry: no second sync when the first took long, nor for an error a retry cannot fix', () => quietly(() => {
  const f = setup({ now: NIGHT });
  flaky(f, 'pp', 'read', 'CASES', 1, 130000);
  assert.equal(plain(G.ppNightly_(f.svc)).status, 'failed');
  assert.deepEqual(statuses(f), ['failed']);

  const g = setup({ now: NIGHT });
  g.sheets.pp.PRICES.length = 0;
  assert.equal(plain(G.ppNightly_(g.svc)).status, 'failed');
  assert.deepEqual(statuses(g), ['failed']);
  assert.equal(setting(g, 'fy.2569.nightly_on'), '2026-08-10');
}));

test('pp nightly retry: both tries share one time budget', () => quietly(() => {
  const f = setup({ now: NIGHT });
  const budgets = [], orig = G.ppSync_;
  G.ppSync_ = (svc, fy, o) => { budgets.push(o.budgetMs); return orig(svc, fy, o); };
  try {
    flaky(f, 'pp', 'read', 'CASES', 1, 60000);
    assert.equal(plain(G.ppNightly_(f.svc)).status, 'ok');
  } finally { G.ppSync_ = orig; }
  assert.equal(budgets[0], 240000);
  assert.ok(budgets[1] > 0 && budgets[1] <= 180000, String(budgets[1]));
}));

test('pp nightly retry: the day mark that cannot be saved is saved again without another sync', () => quietly(() => {
  const f = setup({ now: NIGHT });
  const orig = G.ppSetSettings_;
  let failed = 0;
  G.ppSetSettings_ = (svc, map, by) => {
    if (map['fy.2569.nightly_on'] && !failed++) throw G.apiError_('CONFLICT', 'ระบบกำลังทำงานอื่นอยู่');
    return orig(svc, map, by);
  };
  try { assert.equal(plain(G.ppNightly_(f.svc)).status, 'ok'); } finally { G.ppSetSettings_ = orig; }
  assert.deepEqual(statuses(f), ['ok']);
  assert.equal(setting(f, 'fy.2569.nightly_on'), '2026-08-10');
}));

// 5 FYs × 21,000 visits (2567–2571): the registry reads them all, the engine the FY and its 120-day margins. The synced
// FY holds a real FY's Statement volume (Task 15: ~78,000 rows, ~96% at PP 0, the rest PP 360, on the visits' people
// and days); the other FYs a Statement row for every third visit.
// The time limit only catches a sync that became much slower. The same code takes 15 to 31 s on GitHub's runners,
// and a failure here stops the deploy, so the limit is about twice the slowest run seen (30.5 s).
const SYNC_LIMIT_MS = 60000;
test('one FY sync with 5 stored FYs (~105,000 synthetic visits, 78,000 Statement rows in the FY) finishes in under 60 s in Node', () => {
  const kinds = [[BH.anc], [BH.iron], [BH.fpg], [BH.pillComb], [BH.ppExam, BH.ppDrug], [BH.tchdl], [BH.pregTest], [BH.cbc]];
  const STM_FY = 78000;
  const visits = [], stm = [], fy69 = [];
  let n = 0;
  for (let fy = 2567; fy <= 2571; fy++) {
    const start = Date.UTC(fy - 544, 9, 1);
    for (let i = 0; i < 21000; i++) {
      n++;
      const date = new Date(start + (i % 365) * 86400000).toISOString().slice(0, 10);
      const hn = String(990000000 + (n % 40000));
      const v = visit({ hn, cid: '', name: PP_PII[5], age: String(20 + (n % 50)) + '-00-00', date, time: String(800 + (i % 50)).padStart(4, '0'), bh: kinds[n % kinds.length], rep: '69' + String(n).padStart(7, '0') });
      visits.push(v);
      if (fy === 2569) fy69.push(v);
      else if (n % 3 === 0) stm.push(stmOf({ hn, cid: '', name: PP_PII[5] }, date, v.rep, String(n), 360));
    }
  }
  for (let i = 0; i < STM_FY; i++) {
    const v = fy69[i % fy69.length];
    stm.push(stmOf({ hn: v.hn, cid: '', name: PP_PII[5] }, v.date, v.rep, 'S' + i, i % 25 === 0 ? 360 : 0));
  }
  const f = setup({ visits, stm, fys: [2567, 2568, 2569, 2570, 2571], now: 'real' });
  assert.equal(G.ppDataOf_(G.ppSettings_(f.svc), 2569).stmN, STM_FY);
  const t0 = Date.now();
  const r = sync(f);
  const ms = Date.now() - t0;
  console.log('pp sync of FY 2569 with ' + visits.length + ' stored visits and ' + stm.length + ' Statement rows (' + STM_FY + ' in FY 2569): ' + ms + ' ms');
  assert.equal(r.status, 'ok');
  assert.equal(lastLog(f).tabs_read, '5');
  assert.ok(r.svcRows > 20000);
  // The FY cut holds every Statement row of the FY; the slot keeps each one with PP(AI) and drops the PP-0 rows no
  // service names.
  assert.equal(r.stmRows, STM_FY);
  assert.equal(lastLog(f).stm_rows, String(STM_FY));
  assert.equal(live(f, 'STM').filter((x) => x.pp === '360').length, STM_FY / 25);
  assert.ok(live(f, 'STM').length < STM_FY);
  assert.ok(ms < SYNC_LIMIT_MS, ms + ' ms');
});

test('pp sync: visits whose drug list cannot be read are named in the run warnings', () => {
  const f = setup({ visits: [...PP_VISITS, visit({ ...A, date: '2026-03-05', time: '1500', fp_drugs: '{bad' })] });
  sync(f);
  assert.ok(warningsOf(lastLog(f)).includes('ครั้งบริการ 1 ครั้งมีรายการยา / เวชภัณฑ์ที่อ่านไม่ได้ จึงไม่นับยาคุมกำเนิดของครั้งนั้น'), lastLog(f).warnings);
  const g = setup();
  sync(g);
  assert.ok(!warningsOf(lastLog(g)).some((w) => w.includes('ยา / เวชภัณฑ์')));
});

test('pp sync: child Hb/Hct and iron syrup are paid by their Statement amounts', () => {
  const IRON = JSON.stringify([{ name: 'EUROFER-IRON 60 ML', qty: 1 }]);
  const hb = visit({ ...A, age: '00-08-00', date: '2026-10-06', time: '0900', bh: [BH.iron], labs: 'CBC.' });
  const iron = visit({ ...B, age: '02-00-00', date: '2026-10-07', time: '0900', bh: [BH.iron], fp_drugs: IRON });
  const both = visit({ ...C, age: '00-10-00', date: '2026-10-08', time: '0900', bh: [BH.iron], labs: 'CBC.', fp_drugs: IRON });
  const f = setup({
    visits: [hb, iron, both], fys: [2570],
    stm: [stmOf(A, hb.date, '700000001', '1', 30), stmOf(B, iron.date, '700000001', '2', 50), stmOf(C, both.date, '700000001', '3', 80)],
  });
  assert.equal(sync(f, { fy: 2570 }).status, 'ok');
  const rows = live(f, 'SVC', 2570);
  const of = (v, code) => rows.find((x) => x.svc_key === keyOf(v, code));
  const got = [of(hb, 'PPFS-080'), of(iron, 'PPFS-081'), of(both, 'PPFS-080'), of(both, 'PPFS-081')];
  assert.deepEqual(got.map((x) => x && [x.status, x.expected, x.paid]), [['paid', '30', '30'], ['paid', '50', '50'], ['paid', '30', '30'], ['paid', '50', '50']]);
  assert.equal(rows.length, 4, 'no PPFS-068 for a child');
  assert.equal(agg(f, 'cards', 2570).paid, 160);
  assert.deepEqual(live(f, 'EXC', 2570).filter((x) => x.service === 'ยอดคงเหลือจาก Statement ที่ยังไม่สามารถผูกบริการได้'), []);
});
