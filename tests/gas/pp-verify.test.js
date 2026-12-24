import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { PP_PII, assertNoPpPii } from '../helpers/pp.js';
import { BH, visit as visitRow, seedPpData } from '../helpers/pp-data.js';
import { PP_VISIT, PP_STM, PP_PEOPLE, stmOf as stmRowOf } from '../fixtures/pp/visits.js';

const { ctx: G } = loadGas();

// The ambiguous visit of the fixture: a postpartum exam (150) and one pack of pills (80) the Statement pays 390 for.
const AMB = { visit: PP_VISIT.ambiguous, stm: PP_STM.ambiguous, who: PP_PEOPLE.B };
const PNC_CODE = 'PPFS-027', PILL_CODE = 'PPFS-031';

// The same visit for another synthetic patient (HN 99…, ID number ≤ 9 digits).
function visit(n, extra = {}) {
  const who = { hn: '99000500' + n, cid: '9900060' + n, name: 'ผู้ป่วยสมมติ ' + n };
  const rep = '69000030' + n;
  return {
    visits: [visitRow({ ...who, date: AMB.visit.date, time: '0900', bh: [BH.ppExam, BH.pillProg] })],
    stm: stmRowOf(who, AMB.stm.date, rep, '71003' + n, 390),
    who, ...extra,
  };
}

function setup({ visits = [AMB.visit], stm = [AMB.stm] } = {}) {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  f.svc.store('pp').append('PRICES', G.ppSeedPriceRows_(2569));
  seedPpData(f, G, { visits, stm });
  return f;
}
const sync = (f) => plain(G.ppSync_(f.svc, 2569, { trigger: 'manual', username: 'admin1' }));
const slot = (f, kind) => f.sheets.pp[kind + '_2569_' + G.ppActiveSlot_(f.svc, 2569).slot];
const stmOf = (f, tran) => slot(f, 'STM').find((r) => r.stm_key.includes('|' + tran + '|'));
const svcIdOf = (f, pred) => slot(f, 'SVC').find(pred).svc_id;
const pncId = (f, hn = AMB.who.hn) => svcIdOf(f, (r) => r.hn === hn && r.svc_key.endsWith('|' + PNC_CODE));
const pillId = (f, hn = AMB.who.hn) => svcIdOf(f, (r) => r.hn === hn && r.svc_key.endsWith('|' + PILL_CODE));
const save = (f, tok, p) => call(f, G, tok, 'pp.verify.save', { fy: 2569, ...p });
const good = (f, stmId, hn) => ({ stmId, alloc: [{ svcId: pncId(f, hn), qty: 1, amount: 150 }, { svcId: pillId(f, hn), qty: 3, amount: 240 }] });
const audits = (f, action) => f.sheets.core.AUDIT.filter((a) => a.action === action);
const cid13 = () => ['12345', '67890', '123'].join('');

function ambiguous() {
  const f = setup();
  assert.equal(sync(f).status, 'ok');
  return { f, claim: loginAs(f, G, 'CLAIM_STAFF'), stm: stmOf(f, '710010') };
}

test('pp verify: sum must equal PP to the satang', () => {
  const { f, claim, stm } = ambiguous();
  const p = good(f, stm.stm_id);
  const off = (a2) => save(f, claim, { ...p, alloc: [p.alloc[0], { ...p.alloc[1], amount: a2 }], note: 'ตรวจแล้ว' });
  for (const amt of [239.99, 240.01, 90]) {
    const r = off(amt);
    assert.equal(r.ok, false, String(amt));
    assert.equal(r.error.code, 'INVALID_INPUT');
    assert.equal(r.error.message, 'ยอดรวมไม่เท่ากับ PP(AI)');
  }
  // 150.1 + 239.9 = 390 although the floats do not add up exactly; compared in satang.
  const r = save(f, claim, { ...p, alloc: [{ ...p.alloc[0], amount: 150.1 }, { ...p.alloc[1], amount: 239.9 }], note: 'ตรวจเวชระเบียนแล้ว' });
  assert.equal(r.ok, true);
  assert.deepEqual(f.sheets.pp.VERIFY.length, 1);
  assert.equal(f.sheets.pp.VERIFY.some((v) => v.alloc_json.includes('150.1')), true);
});

test('pp verify: input checks are INVALID_INPUT and say nothing about keys or patients', () => {
  const other = visit(1);
  const far = visitRow({ ...AMB.who, date: '2026-08-01', time: '0900', bh: [BH.pillProg] }); // same patient, 172 days after the Statement
  const near = visitRow({ ...AMB.who, date: '2025-11-01', time: '0900', bh: [BH.pillProg] }); // 101 days before
  const f = setup({ visits: [AMB.visit, ...other.visits, far, near], stm: [AMB.stm, other.stm] });
  assert.equal(sync(f).status, 'ok');
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const stm = stmOf(f, '710010');
  const p = good(f, stm.stm_id);
  const farId = svcIdOf(f, (r) => r.date === '2026-08-01');
  const nearId = svcIdOf(f, (r) => r.date === '2025-11-01');
  const otherId = pncId(f, other.who.hn);
  const bad = (patch, label) => {
    const r = save(f, claim, { ...p, note: 'ตรวจแล้ว', ...patch });
    assert.equal(r.ok, false, label);
    assert.equal(r.error.code, 'INVALID_INPUT', label);
    const txt = JSON.stringify(r);
    [...PP_PII, ...f.sheets.pp.VERIFY.map((v) => v.stm_key), ...slot(f, 'SVC').map((s) => s.svc_key)].forEach((v) => assert.ok(!txt.includes(v), label));
    assert.equal(f.sheets.pp.VERIFY.length, 0, label);
  };
  bad({ stmId: 'nope' }, 'unknown stm');
  bad({ stmId: undefined }, 'no stm');
  bad({ alloc: [] }, 'empty alloc');
  bad({ alloc: undefined }, 'no alloc');
  bad({ alloc: [{ svcId: 'nope', qty: 1, amount: 390 }] }, 'unknown svc');
  bad({ alloc: [p.alloc[0], p.alloc[0]] }, 'duplicate svc');
  bad({ alloc: [{ ...p.alloc[0], qty: 0 }, p.alloc[1]] }, 'qty 0');
  bad({ alloc: [{ ...p.alloc[0], qty: 1.5 }, p.alloc[1]] }, 'qty fraction');
  bad({ alloc: [{ ...p.alloc[0], qty: '1' }, p.alloc[1]] }, 'qty text');
  bad({ alloc: [{ ...p.alloc[0], amount: 0 }, { ...p.alloc[1], amount: 390 }] }, 'amount 0');
  bad({ alloc: [{ ...p.alloc[0], amount: -10 }, { ...p.alloc[1], amount: 400 }] }, 'amount negative');
  bad({ alloc: [{ ...p.alloc[0], amount: null }, { ...p.alloc[1], amount: 390 }] }, 'amount null');
  bad({ alloc: [{ ...p.alloc[0], amount: NaN }, { ...p.alloc[1], amount: 390 }] }, 'amount NaN');
  bad({ alloc: [{ ...p.alloc[0], amount: '150' }, p.alloc[1]] }, 'amount text');
  bad({ alloc: [{ svcId: otherId, qty: 1, amount: 150 }, p.alloc[1]] }, 'service of another patient');
  bad({ alloc: [{ svcId: farId, qty: 1, amount: 390 }] }, 'outside 120 days');
  bad({ note: 5 }, 'note not text');
  bad({ note: 'ก'.repeat(501) }, 'note too long');
  // 101 days is inside the window.
  const r = save(f, claim, { stmId: stm.stm_id, alloc: [{ svcId: nearId, qty: 1, amount: 390 }], note: 'ตรวจแล้ว' });
  assert.equal(r.ok, true);
});

test('pp verify: the patient check is the engine\'s: an HN-only Statement row takes services that also carry an ID number', () => {
  const f = setup({ stm: [stmRowOf({ ...AMB.who, cid: '' }, AMB.stm.date, AMB.stm.rep, AMB.stm.tran, 390)] });
  assert.equal(sync(f).status, 'ok');
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const stm = stmOf(f, '710010');
  assert.ok(stm.stm_key.includes('|HN:'), 'the Statement row names its patient by HN');
  assert.ok(slot(f, 'SVC').every((r) => r.cid), 'the registry rows carry an ID number');
  const r = save(f, claim, good(f, stm.stm_id));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(f.sheets.pp.VERIFY.length, 1);
});

test('pp verify: mixed sides: a Statement row with an ID number takes HN-only services of the same HN, and refuses another HN', () => {
  const other = visitRow({ hn: '990000777', cid: '', name: 'ผู้ป่วยสมมติ 7', date: AMB.visit.date, time: '0900', bh: [BH.ppExam] });
  const f = setup({ visits: [visitRow({ ...AMB.who, cid: '', date: AMB.visit.date, time: '0900', bh: [BH.ppExam, BH.pillProg] }), other] });
  assert.equal(sync(f).status, 'ok');
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const stm = stmOf(f, '710010');
  assert.ok(stm.stm_key.includes('|CID:'), 'the Statement row names its patient by ID number');
  const bad = save(f, claim, { stmId: stm.stm_id, alloc: [{ svcId: pncId(f, other.hn), qty: 1, amount: 150 }, { svcId: pillId(f), qty: 3, amount: 240 }] });
  assert.deepEqual(bad.error, { code: 'INVALID_INPUT', message: 'บริการไม่ใช่ของผู้ป่วยคนเดียวกับ Statement' });
  const r = save(f, claim, good(f, stm.stm_id));
  assert.equal(r.ok, true, JSON.stringify(r));
  // The Statement rows' patient columns stay in the backend (the case before, the service after the verification syncs).
  const caseId = slot(f, 'EXC').find((x) => x.stm_ids.includes(stm.stm_id)).case_id;
  const work = call(f, G, claim, 'pp.work.get', { fy: 2569, id: caseId });
  assert.equal(sync(f).status, 'ok');
  assert.ok(slot(f, 'STM').every((x) => 'hn' in x && 'cid' in x));
  const svcGet = call(f, G, claim, 'pp.services.get', { fy: 2569, id: pncId(f) });
  assert.ok(work.data.statements.length > 0 && svcGet.data.statements.length > 0);
  work.data.statements.forEach((s) => assert.deepEqual(Object.keys(s).sort(), ['date', 'id', 'pp', 'rep', 'status']));
  svcGet.data.statements.forEach((s) => assert.deepEqual(Object.keys(s).sort(), ['amount', 'date', 'pp', 'rep']));
  // The service rows themselves show their (unmasked) HN; the Statement lines carry no patient value at all.
  assertNoPpPii([bad, work.data.statements, svcGet.data.statements, f.sheets.core.AUDIT]);
});

test('pp verify: AUDITOR is FORBIDDEN; CLAIM_STAFF saves; second save supersedes the first', () => {
  const { f, claim, stm } = ambiguous();
  const aud = loginAs(f, G, 'AUDITOR');
  const p = good(f, stm.stm_id);
  assert.equal(save(f, aud, p).error.code, 'FORBIDDEN');
  assert.equal(call(f, G, aud, 'pp.verify.revoke', { verifyId: 'x', note: 'x' }).error.code, 'FORBIDDEN');
  assert.equal(f.sheets.pp.VERIFY.length, 0);

  const r1 = save(f, claim, p);
  assert.equal(r1.ok, true);
  assert.deepEqual(Object.keys(r1.data).sort(), ['effective', 'verifyId']);
  assert.equal(r1.data.effective, 'next-sync');
  const [v1] = f.sheets.pp.VERIFY;
  assert.deepEqual([v1.verify_id, v1.fy, v1.status, v1.by, v1.stm_key], [r1.data.verifyId, '2569', 'active', 'claim1', stm.stm_key]);
  const keys = JSON.parse(v1.alloc_json);
  assert.deepEqual(keys.map((k) => [k.qty, k.amount]), [[1, 150], [3, 240]]);
  assert.deepEqual(keys.map((k) => k.svcKey), [pncId, pillId].map((fn) => slot(f, 'SVC').find((s) => s.svc_id === fn(f)).svc_key));
  assert.equal(v1.note, '');

  const r2 = save(f, claim, { ...p, note: 'ตรวจซ้ำ' });
  assert.equal(r2.ok, true);
  assert.notEqual(r2.data.verifyId, r1.data.verifyId);
  const rows = f.sheets.pp.VERIFY;
  assert.deepEqual(rows.map((v) => v.status), ['revoked', 'active']);
  assert.deepEqual([rows[0].revoked_by, rows[0].revoke_note], ['claim1', 'แทนที่ด้วยการยืนยันใหม่']);
  assert.ok(rows[0].revoked_at);
  assert.equal(rows[1].note, 'ตรวจซ้ำ');

  const a = audits(f, 'pp.verify');
  assert.deepEqual(a.map((x) => [x.target, JSON.parse(x.detail)]), [
    [r1.data.verifyId, { lines: 2, superseded: false }], [r2.data.verifyId, { lines: 2, superseded: true }],
  ]);
  const txt = JSON.stringify(f.sheets.core.AUDIT);
  [...PP_PII, v1.stm_key, ...keys.map((k) => k.svcKey)].forEach((v) => assert.ok(!txt.includes(v)));
});

test('pp verify: a service the engine does not match to Statements (route none or ktb) is refused; the active verification stays', () => {
  // The same patient's BRCA test on the visit day: switched off by default, so its SVC row has route 'none'.
  const brca = visitRow({ ...AMB.who, date: AMB.visit.date, time: '1000', bh: [BH.brca] });
  const f = setup({ visits: [AMB.visit, brca] });
  assert.equal(sync(f).status, 'ok');
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const stm = stmOf(f, '710010');
  const brcaRow = slot(f, 'SVC').find((r) => r.hn === AMB.who.hn && r.route === 'none');
  assert.ok(brcaRow, 'the excluded item is an SVC row');
  assert.equal(brcaRow.status, 'ineligible');
  const first = save(f, claim, good(f, stm.stm_id));
  assert.equal(first.ok, true);
  const before = JSON.stringify(f.sheets.pp.VERIFY), auditN = f.sheets.core.AUDIT.length;
  const refused = (alloc) => {
    const r = save(f, claim, { stmId: stm.stm_id, alloc, note: 'ตรวจแล้ว' });
    assert.deepEqual(r.error, { code: 'INVALID_INPUT', message: 'บริการนี้ไม่ได้จับคู่กับ Statement จึงยืนยันไม่ได้' });
    assert.equal(JSON.stringify(f.sheets.pp.VERIFY), before, 'the earlier verification is untouched');
    assert.equal(f.sheets.core.AUDIT.length, auditN);
    assertNoPpPii(r);
  };
  refused([{ svcId: brcaRow.svc_id, qty: 1, amount: 390 }]);
  refused([{ svcId: pncId(f), qty: 1, amount: 150 }, { svcId: brcaRow.svc_id, qty: 1, amount: 240 }]);
  // Slot rows edited in place; the cached copy of the SVC slot goes with the edit (the session stays cached).
  const setRoute = (ids, route) => {
    slot(f, 'SVC').forEach((r) => { if (ids.includes(r.svc_id)) r.route = route; });
    [...f.cacheMap.keys()].filter((k) => k.includes('pp:SVC:')).forEach((k) => f.cacheMap.delete(k));
  };
  // A KTB row (Task 9) is not matched to Statements either.
  setRoute([pillId(f)], 'ktb');
  refused(good(f, stm.stm_id).alloc);
  assert.deepEqual(f.sheets.pp.VERIFY.map((v) => v.status), ['active']);
  // A row of a slot written before routes existed (no route) counts as 'stm'.
  setRoute([pncId(f), pillId(f)], '');
  assert.equal(save(f, claim, { ...good(f, stm.stm_id), note: 'ตรวจซ้ำ' }).ok, true);
  assert.deepEqual(f.sheets.pp.VERIFY.map((v) => v.status), ['revoked', 'active']);
  assertNoPpPii(f.sheets.core.AUDIT);
});

test('pp verify: note required unless every line is SVC.expected × qty; notes are masked and capped', () => {
  const { f, claim, stm } = ambiguous();
  const p = good(f, stm.stm_id);
  assert.equal(Number(slot(f, 'SVC').find((s) => s.svc_id === p.alloc[1].svcId).expected), 80);
  // 150 × 1 and 80 × 3: no note needed.
  assert.equal(save(f, claim, p).ok, true);
  // 150 + 240 as 2 packs at 120 each is not 80 × 2: a note is needed.
  const odd = { ...p, alloc: [p.alloc[0], { ...p.alloc[1], qty: 2 }] };
  const r = save(f, claim, odd);
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'INVALID_INPUT');
  assert.equal(save(f, claim, { ...odd, note: '   ' }).ok, false);
  const id13 = cid13();
  const ok = save(f, claim, { ...odd, note: ' เลขบัตร ' + id13 + ' ตรวจแล้ว ' });
  assert.equal(ok.ok, true);
  const last = f.sheets.pp.VERIFY[f.sheets.pp.VERIFY.length - 1];
  assert.ok(last.note.startsWith('เลขบัตร ') && !last.note.includes(id13));
  assert.equal(save(f, claim, { ...p, note: 'x'.repeat(500) }).ok, true);
});

test('pp verify: revoke needs a note, finds the id and only revokes an active or stale verification', () => {
  const { f, claim, stm } = ambiguous();
  const { verifyId } = save(f, claim, good(f, stm.stm_id)).data;
  const rev = (p) => call(f, G, claim, 'pp.verify.revoke', p);
  assert.equal(rev({ verifyId }).error.code, 'INVALID_INPUT');
  assert.equal(rev({ verifyId, note: '  ' }).error.code, 'INVALID_INPUT');
  assert.equal(rev({ verifyId, note: 'ก'.repeat(501) }).error.code, 'INVALID_INPUT');
  assert.equal(rev({ verifyId: 'nope', note: 'x' }).error.code, 'INVALID_INPUT');
  assert.equal(f.sheets.pp.VERIFY[0].status, 'active');
  const id13 = cid13();
  const r = rev({ verifyId, note: 'ยกเลิก ' + id13 });
  assert.deepEqual(r, { ok: true, data: { verifyId, status: 'revoked' }, meta: r.meta });
  const v = f.sheets.pp.VERIFY[0];
  assert.deepEqual([v.status, v.revoked_by], ['revoked', 'claim1']);
  assert.ok(v.revoked_at && v.note === '' && !v.revoke_note.includes(id13) && v.revoke_note.startsWith('ยกเลิก '));
  assert.equal(rev({ verifyId, note: 'อีกครั้ง' }).error.code, 'CONFLICT');
  const a = audits(f, 'pp.verify.revoke');
  assert.deepEqual(a.map((x) => x.target), [verifyId]);
  assert.ok(!JSON.stringify(a).includes(id13));
});

test('pp verify: a stale verification can be revoked with a note, a revoked one cannot', () => {
  const { f, claim, stm } = ambiguous();
  const { verifyId } = save(f, claim, good(f, stm.stm_id)).data;
  f.sheets.pp.VERIFY[0].status = 'stale';
  const rev = (p) => call(f, G, claim, 'pp.verify.revoke', p);
  const r = rev({ verifyId, note: 'ตรวจแล้ว' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const v = f.sheets.pp.VERIFY[0];
  assert.deepEqual([v.status, v.revoked_by, v.revoke_note], ['revoked', 'claim1', 'ตรวจแล้ว']);
  assert.ok(v.revoked_at);
  assert.equal(rev({ verifyId, note: 'อีกครั้ง' }).error.code, 'CONFLICT');
  assert.equal(audits(f, 'pp.verify.revoke').length, 1);
});

test('pp verify: after the next sync the ambiguous scenario becomes paid', () => {
  const { f, claim, stm } = ambiguous();
  assert.deepEqual(slot(f, 'SVC').map((s) => s.status), ['ambiguous', 'ambiguous']);
  const r = save(f, claim, good(f, stm.stm_id));
  assert.equal(r.ok, true);
  // Nothing changes before the sync.
  assert.deepEqual(slot(f, 'SVC').map((s) => s.status), ['ambiguous', 'ambiguous']);
  assert.equal(sync(f).status, 'ok');
  const svcs = slot(f, 'SVC');
  assert.deepEqual(svcs.map((s) => [s.status, s.rule, Number(s.paid)]), [['paid', 'human-verified', 150], ['paid', 'human-verified', 240]]);
  assert.equal(stmOf(f, '710010').status, 'allocated');
  assert.equal(f.sheets.pp.VERIFY[0].status, 'active');
  // Revoked: the next sync matches by rules again.
  assert.equal(call(f, G, claim, 'pp.verify.revoke', { verifyId: r.data.verifyId, note: 'ผิดราย' }).ok, true);
  assert.equal(sync(f).status, 'ok');
  assert.deepEqual(slot(f, 'SVC').map((s) => s.status), ['ambiguous', 'ambiguous']);
});

// Three patients with the same ambiguous visit, each verified the same way.
function three() {
  const v = [1, 2, 3].map((n) => visit(n));
  const f = setup({ visits: [AMB.visit, ...v.flatMap((x) => x.visits)], stm: [AMB.stm, ...v.map((x) => x.stm)] });
  assert.equal(sync(f).status, 'ok');
  const claim = loginAs(f, G, 'CLAIM_STAFF'), admin = loginAs(f, G, 'ADMIN');
  const verifyAll = (list) => list.forEach((x) => {
    const r = save(f, claim, good(f, stmOf(f, x.tran).stm_id, x.hn));
    assert.equal(r.ok, true, JSON.stringify(r));
  });
  const ids = [{ tran: '710010', hn: AMB.who.hn }, ...v.map((x) => ({ tran: x.stm.tran, hn: x.who.hn }))];
  return { f, claim, admin, ids, verifyAll };
}
const candidates = (f) => plain(G.ppPatternCandidates_(f.svc, 2569));

test('pp patterns: candidates are empty before any sync, need two confirmations, and carry no service keys, labels or patient data', () => {
  const f = setup();
  assert.deepEqual(candidates(f), []);
  const { f: g, claim, stm } = ambiguous();
  assert.deepEqual(candidates(g), []);
  save(g, claim, good(g, stm.stm_id));
  assert.equal(sync(g).status, 'ok');
  assert.deepEqual(candidates(g), [], 'a pattern confirmed once is not a candidate');
  const { f: h, ids, verifyAll } = three();
  verifyAll(ids.slice(0, 2));
  assert.equal(sync(h).status, 'ok');
  const c = candidates(h);
  assert.equal(c.length, 1);
  assert.match(c[0].patternId, /^PAT-/);
  assert.deepEqual([c[0].count, c[0].total], [2, 390]);
  assert.deepEqual(c[0].components.map((x) => [x.qty, x.amount]).sort(), [[1, 150], [3, 240]]);
  assert.ok(c[0].components.every((x) => x.rule && Object.keys(x).sort().join() === 'amount,qty,rule'));
  const agg = JSON.stringify(slot(h, 'AGG'));
  assert.ok(!agg.includes('SVC-') && !h.sheets.pp.VERIFY.some((v) => agg.includes(v.stm_key)));
  PP_PII.forEach((v) => assert.ok(!agg.includes(v)));
});

test('pp patterns: a verification the engine cannot use does not count', () => {
  const { f, claim, stm } = ambiguous();
  save(f, claim, good(f, stm.stm_id));
  // Edited by hand after saving: the lines no longer add up to PP(AI), so the engine falls back to its rules.
  const v = f.sheets.pp.VERIFY[0];
  v.alloc_json = JSON.stringify(JSON.parse(v.alloc_json).map((a) => ({ ...a, amount: 10 })));
  assert.equal(sync(f).status, 'ok');
  assert.deepEqual(candidates(f), []);
});

test('pp patterns: promote needs 3 confirmations; setActive toggles', () => {
  const { f, claim, admin, ids, verifyAll } = three();
  verifyAll(ids.slice(0, 2));
  assert.equal(sync(f).status, 'ok');
  const [cand] = candidates(f);
  assert.equal(cand.count, 2);
  const promote = (tok, p = {}) => call(f, G, tok, 'pp.patterns.promote', { fy: 2569, patternId: cand.patternId, ...p });
  const settings = () => call(f, G, admin, 'pp.settings.get', { fy: 2569 }).data;
  assert.deepEqual(settings().promotable, []);
  // Two are not enough; CLAIM_STAFF is not an admin; an unknown pattern is a conflict.
  assert.equal(promote(admin).error.code, 'CONFLICT');
  assert.equal(promote(claim).error.code, 'FORBIDDEN');
  assert.equal(promote(admin, { patternId: 'PAT-nope' }).error.code, 'CONFLICT');
  assert.equal(promote(admin, { patternId: 'bad' }).error.code, 'INVALID_INPUT');
  assert.equal(f.sheets.pp.PATTERNS.length, 0);

  verifyAll(ids.slice(2));
  assert.equal(sync(f).status, 'ok');
  assert.deepEqual(candidates(f).map((c) => [c.patternId, c.count]), [[cand.patternId, 4]]);
  assert.deepEqual(settings().promotable, [{ patternId: cand.patternId, count: 4 }]);
  const r = promote(admin);
  assert.equal(r.ok, true);
  assert.equal(f.sheets.pp.PATTERNS.length, 1);
  const row = f.sheets.pp.PATTERNS[0];
  assert.deepEqual([row.pattern_id, row.fy, row.total, row.cases_n, row.active, row.promoted_by], [cand.patternId, '2569', '390', '4', 'TRUE', 'admin1']);
  assert.ok(row.promoted_at);
  assert.deepEqual(JSON.parse(row.components_json).map((c) => Object.keys(c).sort().join()), ['qty,rule', 'qty,rule']);
  assert.deepEqual(settings().promotable, []);
  assert.equal(settings().patterns.length, 1);
  assert.equal(promote(admin).error.code, 'CONFLICT');
  assert.deepEqual(audits(f, 'pp.patterns.promote').map((a) => a.target), [cand.patternId]);

  // The next sync hands the engine the active pattern.
  let input = null;
  const run = G.ppRunEngine_;
  G.ppRunEngine_ = (x) => { input = plain(x); return run(x); };
  try { sync(f); } finally { G.ppRunEngine_ = run; }
  assert.deepEqual(input.patterns.map((x) => [x.patternId, x.total]), [[cand.patternId, 390]]);

  const set = (tok, p) => call(f, G, tok, 'pp.patterns.setActive', p);
  assert.equal(set(claim, { patternId: cand.patternId, active: false }).error.code, 'FORBIDDEN');
  assert.equal(set(admin, { patternId: 'PAT-nope', active: false }).error.code, 'INVALID_INPUT');
  assert.equal(set(admin, { patternId: cand.patternId, active: 'no' }).error.code, 'INVALID_INPUT');
  assert.equal(set(admin, { patternId: cand.patternId, active: false }).ok, true);
  assert.equal(f.sheets.pp.PATTERNS[0].active, 'FALSE');
  assert.equal(set(admin, { patternId: cand.patternId, active: true }).ok, true);
  assert.equal(f.sheets.pp.PATTERNS[0].active, 'TRUE');
  assert.deepEqual(audits(f, 'pp.patterns.setActive').map((a) => [a.target, JSON.parse(a.detail).active]), [[cand.patternId, false], [cand.patternId, true]]);
});

test('pp patterns: an inactive pattern is not handed to the engine, and the candidate stays out of promotable', () => {
  const { f, admin, ids, verifyAll } = three();
  verifyAll(ids.slice(0, 3));
  assert.equal(sync(f).status, 'ok');
  const [cand] = candidates(f);
  assert.equal(call(f, G, admin, 'pp.patterns.promote', { fy: 2569, patternId: cand.patternId }).ok, true);
  assert.equal(call(f, G, admin, 'pp.patterns.setActive', { patternId: cand.patternId, active: false }).ok, true);
  assert.deepEqual(call(f, G, admin, 'pp.settings.get', { fy: 2569 }).data.promotable, []);
  let input = null;
  const run = G.ppRunEngine_;
  G.ppRunEngine_ = (x) => { input = plain(x); return run(x); };
  try { sync(f); } finally { G.ppRunEngine_ = run; }
  assert.deepEqual(input.patterns, []);
});
