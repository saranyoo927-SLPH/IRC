import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs } from '../helpers/dmis.js';
import { REPS } from '../fixtures/dmis/reps.js';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { chunkRows, runImport, checkRows, checkFiles, RETRYABLE } = await import('../../web/js/dmis/import-run.js');

const err = (code, message = 'x') => Object.assign(new Error(message), { code });
const parsedOf = (def) => ({ ok: true, rep: def.rep, items: def.items, denyCodes: def.denyCodes, checks: {}, warnings: [] });

test('chunkRows', () => {
  assert.deepEqual(chunkRows([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunkRows([], 500), []);
  assert.equal(chunkRows(new Array(1001).fill(0)).length, 3);
  assert.deepEqual(RETRYABLE, ['NETWORK', 'INTERNAL', 'CONFLICT', 'UPSTREAM_FAILED']);
});

function fakeApi(behave = {}) {
  const calls = [];
  const fn = async (action, params) => {
    calls.push({ action, params });
    if (behave[action]) return behave[action](params, calls);
    if (action === 'dmis.importBegin') return { importId: 'imp1' };
    if (action === 'dmis.importChunk') return { received: 0, duplicate: false };
    if (action === 'dmis.importCommit') return { repNo: 'DMTB69103100902', fund: 'DMTB', rowCount: 1001, cases: { total: 1, opened: 1, paid: 0, changed: 1 }, capacityWarn: false };
    throw new Error('unexpected ' + action);
  };
  return { fn, calls };
}

const bigParsed = () => ({ ok: true, rep: { rep_no: 'DMTB69103100902', fund: 'DMTB' }, items: Array.from({ length: 1001 }, (_, i) => ({ i })), denyCodes: [], checks: {}, warnings: [] });

test('runImport: retries CONFLICT then succeeds, progress, sequential seq', async () => {
  let fails = 0;
  const { fn, calls } = fakeApi({ 'dmis.importChunk': (p) => { if (p.seq === 1 && fails++ < 2) throw err('CONFLICT'); return { received: 0, duplicate: false }; } });
  const sleeps = [], progress = [];
  const res = await runImport(fn, bigParsed(), { fileName: 'a.xlsx', onProgress: (p) => progress.push(p), sleep: async (ms) => { sleeps.push(ms); } });
  assert.deepEqual(sleeps, [1000, 2000]);
  const chunks = calls.filter((c) => c.action === 'dmis.importChunk');
  assert.deepEqual(chunks.map((c) => c.params.seq), [0, 1, 1, 1, 2]);
  assert.deepEqual(chunks.map((c) => c.params.rows.length), [500, 500, 500, 500, 1]);
  assert.deepEqual(progress, [{ sent: 500, total: 1001 }, { sent: 1000, total: 1001 }, { sent: 1001, total: 1001 }]);
  assert.equal(calls[0].action, 'dmis.importBegin');
  assert.equal(calls[0].params.rowCount, 1001);
  assert.equal(calls.at(-1).action, 'dmis.importCommit');
  assert.equal(res.repNo, 'DMTB69103100902');
});

test('runImport: INVALID_INPUT rejects immediately without commit; retries exhausted rejects', async () => {
  const a = fakeApi({ 'dmis.importChunk': () => { throw err('INVALID_INPUT', 'ข้อมูลไม่ถูกต้อง'); } });
  const sleeps = [];
  await assert.rejects(runImport(a.fn, bigParsed(), { fileName: 'a.xlsx', sleep: async (ms) => { sleeps.push(ms); } }), (e) => e.code === 'INVALID_INPUT');
  assert.ok(!a.calls.some((c) => c.action === 'dmis.importCommit'));
  assert.equal(a.calls.filter((c) => c.action === 'dmis.importChunk').length, 1);
  assert.deepEqual(sleeps, []);
  const b = fakeApi({ 'dmis.importChunk': () => { throw err('NETWORK'); } });
  await assert.rejects(runImport(b.fn, bigParsed(), { fileName: 'a.xlsx', sleep: async (ms) => { sleeps.push(ms); } }), (e) => e.code === 'NETWORK');
  assert.deepEqual(sleeps, [1000, 2000, 4000]);
  assert.equal(b.calls.filter((c) => c.action === 'dmis.importChunk').length, 4);
});

test('runImport: lost commit reply recovers through precheck, else rethrows', async () => {
  let n = 0;
  const commit = () => { if (n++ === 0) throw err('NETWORK'); throw err('INVALID_INPUT', 'ไม่พบการนำเข้านี้ กรุณานำเข้าใหม่'); };
  const ok = fakeApi({ 'dmis.importCommit': commit, 'dmis.precheck': (p) => ({ results: { [p.repNos[0]]: 'duplicate' }, hcode: '11069' }) });
  const res = await runImport(ok.fn, parsedOf(REPS.C), { fileName: 'c.xlsx', sleep: async () => {} });
  assert.deepEqual(res, { repNo: REPS.C.rep.rep_no, fund: 'DMTB', rowCount: 3, cases: null, capacityWarn: false, recovered: true });
  assert.deepEqual(ok.calls.find((c) => c.action === 'dmis.precheck').params, { repNos: [REPS.C.rep.rep_no] });
  n = 0;
  const no = fakeApi({ 'dmis.importCommit': commit, 'dmis.precheck': (p) => ({ results: { [p.repNos[0]]: 'stale' }, hcode: '11069' }) });
  await assert.rejects(runImport(no.fn, parsedOf(REPS.C), { fileName: 'c.xlsx', sleep: async () => {} }), (e) => e.code === 'INVALID_INPUT');
  // a first-attempt non-retryable commit failure never consults precheck
  const direct = fakeApi({ 'dmis.importCommit': () => { throw err('INVALID_INPUT'); } });
  await assert.rejects(runImport(direct.fn, parsedOf(REPS.C), { fileName: 'c.xlsx', sleep: async () => {} }));
  assert.ok(!direct.calls.some((c) => c.action === 'dmis.precheck'));
});

test('checkRows verdicts', () => {
  const ok = (def) => ({ ok: true, rep: def.rep, items: def.items, denyCodes: def.denyCodes, checks: {}, warnings: [] });
  const MB = 1024 * 1024;
  const files = [
    { name: 'a.xlsx', size: 1000, result: ok(REPS.A) },
    { name: 'b.xlsx', size: 1000, result: ok(REPS.B) },
    { name: 'c.xlsx', size: 1000, result: ok(REPS.C) },
    { name: 'bad.xlsx', size: 1000, result: { ok: false, error: 'ไม่มีชีต Individual กรุณาดาวน์โหลดแบบเต็ม' } },
    { name: 'big.xlsx', size: 26 * MB, result: null },
    { name: 'a2.xlsx', size: 1000, result: ok(REPS.A) },
  ];
  const pre = { [REPS.A.rep.rep_no]: 'new', [REPS.B.rep.rep_no]: 'duplicate', [REPS.C.rep.rep_no]: 'stale' };
  const rows = checkRows(files, pre);
  assert.deepEqual(rows.map((r) => r.verdict), ['ใหม่', 'ซ้ำ', 'ค้างจากการนำเข้าที่ล้มเหลว', 'ผิดรูปแบบ', 'ผิดรูปแบบ', 'ซ้ำ']);
  assert.deepEqual(rows.map((r) => r.importable), [true, false, true, false, false, false]);
  assert.equal(rows[4].message, 'ไฟล์ใหญ่เกิน 25 MB');
  assert.equal(rows[3].message, 'ไม่มีชีต Individual กรุณาดาวน์โหลดแบบเต็ม');
  assert.equal(rows[0].repNo, REPS.A.rep.rep_no);
  assert.equal(rows[0].fund, 'DMTB');
  assert.equal(rows[0].rows, 4);
  assert.equal(rows[0].claim, 540);
  assert.equal(rows[0].pay, 20);
  assert.equal(rows[0].deny, 520);
  assert.deepEqual(rows[0].warnings, []);
});

test('runImport against the real backend (fake svc) imports REP C', async () => {
  const G = loadGas().ctx;
  const f = makeFakeSvc();
  const token = loginAs(f, G, 'CLAIM_STAFF');
  const apiFn = async (action, params) => {
    const r = plain(G.handle_({ action, token, ...(params || {}) }, f.svc));
    if (!r.ok) throw Object.assign(new Error(r.error.message), { code: r.error.code });
    return r.data;
  };
  const pre = await apiFn('dmis.precheck', { repNos: [REPS.C.rep.rep_no] });
  assert.equal(pre.results[REPS.C.rep.rep_no], 'new');
  const progress = [];
  const res = await runImport(apiFn, parsedOf(REPS.C), { fileName: 'C.xlsx', onProgress: (p) => progress.push(p) });
  assert.equal(res.repNo, REPS.C.rep.rep_no);
  assert.equal(res.rowCount, 3);
  assert.equal(res.cases.total, 1); // only the TB332 denial of P1 opens a case; the two paid rows do not
  assert.deepEqual(progress, [{ sent: 3, total: 3 }]);
  assert.equal(f.sheets.dmis.ITEMS_DMTB.length, 3);
  assert.equal((await apiFn('dmis.precheck', { repNos: [REPS.C.rep.rep_no] })).results[REPS.C.rep.rep_no], 'duplicate');
});

test('checkFiles learns the configured hcode from one precheck', async () => {
  const mk = (def, hcode) => ({ ok: true, rep: { ...def.rep, hcode }, items: def.items, denyCodes: def.denyCodes, checks: {}, warnings: [] });
  const calls = [];
  const apiFn = async (action, params) => { calls.push({ action, params }); return { results: { [REPS.A.rep.rep_no]: 'new', [REPS.B.rep.rep_no]: 'new' }, hcode: '11070' }; };
  const out = await checkFiles(apiFn, [
    { name: 'a.xlsx', size: 10, result: mk(REPS.A, '11070') },
    { name: 'b.xlsx', size: 10, result: mk(REPS.B, '11069') },
  ]);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].params.repNos, [REPS.A.rep.rep_no, REPS.B.rep.rep_no]);
  assert.deepEqual(out.rows.map((r) => r.importable), [true, false]);
  assert.equal(out.rows[1].verdict, 'ผิดรูปแบบ');
  assert.ok(out.rows[1].message.includes('11070'));
  // no valid file: precheck is not called (backend rejects an empty list)
  const none = await checkFiles(apiFn, [{ name: 'x.xlsx', size: 10, result: { ok: false, error: 'e' } }]);
  assert.equal(calls.length, 1);
  assert.equal(none.rows[0].importable, false);
  // precheck failure: nothing importable, error surfaced
  const failing = await checkFiles(async () => { throw err('NETWORK', 'ติดต่อเซิร์ฟเวอร์ไม่ได้'); }, [{ name: 'a.xlsx', size: 10, result: mk(REPS.A, '11069') }]);
  assert.equal(failing.error, 'ติดต่อเซิร์ฟเวอร์ไม่ได้');
  assert.equal(failing.rows[0].importable, false);
});

test('checkRows shows the totals of Summary, not the sums of the rows', () => {
  const rep = { ...REPS.A.rep, normal_claim: 700, normal_pay: 160, normal_deny: 540 };
  const [row] = checkRows([{ name: 'f', size: 1, result: { ok: true, rep, items: REPS.A.items, denyCodes: [], checks: {}, warnings: [] } }], { [rep.rep_no]: 'new' });
  assert.deepEqual([row.claim, row.pay, row.deny], [700, 160, 540]);
});

test('checkRows: only a sum mismatch needs confirmation', () => {
  const mk = (checks, warnings) => ({ name: 'f', size: 1, result: { ok: true, rep: REPS.A.rep, items: REPS.A.items, denyCodes: [], checks, warnings } });
  const pre = { [REPS.A.rep.rep_no]: 'new' };
  const w = ['แถวที่ 5: ไม่มีเลขลำดับ จึงข้ามแถวนี้'];
  assert.equal(checkRows([mk({ sumPayOk: true, sumDenyOk: true }, w)], pre)[0].needsConfirm, false);
  assert.equal(checkRows([mk({ sumPayOk: false, sumDenyOk: true }, ['x'])], pre)[0].needsConfirm, true);
  assert.equal(checkRows([mk({ sumPayOk: true, sumDenyOk: false }, ['x'])], pre)[0].needsConfirm, true);
  assert.deepEqual(checkRows([mk({ sumPayOk: true, sumDenyOk: true }, w)], pre)[0].warnings, w);
});
