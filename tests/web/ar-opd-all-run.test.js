import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planEntries, stageEntries, commitEntries, cancelEntries, setInclude, retryRegs, missingEntries, countsAfterCommit,
  anyImported,
  heldRegs,
} from '../../web/js/ar/opd-all-run.js';
import { ApiError } from '../../web/js/api.js';
import { SPLIT_MONTH_HINT } from '../../web/js/ar/import-run.js';

const err = (code, msg) => new ApiError(code, msg);
const row = (i) => ({ an: '99' + String(i).padStart(5, '0'), ref: 'REP_1', comp: 1, cr: null });
const split = { byReg: { OPD_UC: [row(1)], OPD_OFC: [row(2)] } };
const splitSss = { byReg: { ...split.byReg, OPD_SSS: [row(3)] } };
const data = { regs: { OPD_UC: ['UC'], OPD_OFC: ['OFC'], OPD_LGO: [], OPD_SSS: ['SSS'] } };
const cases = { OPD_UC: 10, OPD_OFC: null, OPD_LGO: 5, OPD_SSS: 4 };

function fakeApi({ failBegin = {}, failCommit = {}, failCancel = false } = {}) {
  const calls = [];
  const fn = async (action, p) => {
    calls.push([action, p]);
    if (action === 'ar.import.begin') { if (failBegin[p.reg]) throw failBegin[p.reg]; return { importId: 'I-' + p.reg }; }
    if (action === 'ar.import.preview') return { total: 1, counts: {} };
    if (action === 'ar.import.commit') { if (failCommit[p.reg]) throw failCommit[p.reg]; return { created: 1 }; }
    if (action === 'ar.import.cancel' && failCancel) throw new Error('x');
    return {};
  };
  fn.calls = calls;
  return fn;
}

test('planEntries gives one entry per OPD register in order, with its first state', () => {
  const e = planEntries(split, data, cases);
  assert.deepEqual(e.map((x) => x.reg), ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']);
  assert.deepEqual(e.map((x) => x.state), ['pending', 'empty', 'no-mapping', 'no-rows', 'not-installed']);
  assert.equal(e[1].empty, true);
  assert.equal(e[0].empty, false);
  assert.deepEqual(planEntries(split, null, {}).map((x) => x.state), Array(5).fill('not-installed'));
  assert.equal(planEntries(split, { regs: { __proto__: null } }, {})[0].state, 'not-installed');
});

test('planEntries marks a register whose case count could not be read: still empty, its count unknown', () => {
  const e = planEntries(split, data, cases); // OPD_OFC: null, its ar.meta failed
  assert.equal(e[1].state, 'empty');
  assert.equal(e[1].empty, true);
  assert.deepEqual(e.map((x) => x.countUnknown), [false, true, false, false, false]);
  // a count that was read, 0 included, is known; so is a register with no count at all (not installed)
  const read = planEntries(split, data, { ...cases, OPD_OFC: 0 });
  assert.equal(read[1].state, 'empty');
  assert.equal(read[1].countUnknown, false);
  assert.ok(planEntries(split, null, null).every((x) => x.countUnknown === false));
});

test('stageEntries stages pending entries in order and leaves the rest alone', async () => {
  const api = fakeApi();
  const e = planEntries(split, data, { ...cases, OPD_OFC: 3 });
  const prog = [];
  await stageEntries(api, e, { fileNames: ['a.xls'], onProgress: (p) => prog.push(p) });
  assert.deepEqual(api.calls.filter((c) => c[0] === 'ar.import.begin').map((c) => c[1].reg), ['OPD_UC', 'OPD_OFC']);
  assert.equal(api.calls.find((c) => c[0] === 'ar.import.begin')[1].kind, 'SETUP');
  assert.deepEqual(prog.map((p) => [p.reg, p.n, p.of, p.sent, p.total]), [['OPD_UC', 1, 2, 1, 1], ['OPD_OFC', 2, 2, 1, 1]]);
  assert.deepEqual(e.map((x) => x.state), ['ready', 'ready', 'no-mapping', 'no-rows', 'not-installed']);
  assert.equal(e[0].importId, 'I-OPD_UC');
  const e2 = planEntries(split, data, cases);
  const api2 = fakeApi();
  await stageEntries(api2, e2, { fileNames: [] });
  assert.equal(e2[1].state, 'empty');
  assert.equal(api2.calls.some((c) => c[1].reg === 'OPD_OFC'), false);
});

test('a register whose stage fails does not stop the others', async () => {
  const api = fakeApi({ failBegin: { OPD_OFC: err('CONFLICT', 'มีผู้อื่นกำลังนำเข้าทะเบียนนี้อยู่') } });
  const e = planEntries(splitSss, data, { ...cases, OPD_OFC: 3 });
  await stageEntries(api, e, { fileNames: [] });
  assert.equal(e[1].state, 'failed');
  assert.equal(e[1].error, 'มีผู้อื่นกำลังนำเข้าทะเบียนนี้อยู่');
  assert.equal(e[3].state, 'ready');
});

test('a stage that fails after begin keeps its importId and cancelEntries drops it', async () => {
  const api = fakeApi();
  const inner = async (a, p) => { if (a === 'ar.import.chunk' && p.reg === 'OPD_UC') throw err('INVALID_INPUT', 'chunk'); return api(a, p); };
  const e = planEntries(split, data, { ...cases, OPD_OFC: 3 });
  await stageEntries(inner, e, { fileNames: [] });
  assert.equal(e[0].state, 'failed');
  assert.equal(e[0].importId, 'I-OPD_UC');
  assert.equal(e[1].state, 'ready');
  await cancelEntries(api, e, ['OPD_UC']);
  assert.deepEqual(api.calls.filter((c) => c[0] === 'ar.import.cancel'), [['ar.import.cancel', { reg: 'OPD_UC', importId: 'I-OPD_UC' }]]);
  assert.equal(e[0].importId, null);
  assert.equal(e[0].state, 'failed');
  assert.equal(e[1].state, 'ready');
});

test('cancelEntries with an empty register list cancels nothing: a ready entry stays ready', async () => {
  const api = fakeApi();
  const e = planEntries(split, data, { ...cases, OPD_OFC: 3 });
  await stageEntries(api, e, { fileNames: [] });
  await cancelEntries(api, e, []);
  assert.deepEqual(api.calls.filter((c) => c[0] === 'ar.import.cancel'), []);
  assert.deepEqual(e.slice(0, 2).map((x) => x.state), ['ready', 'ready']);
  assert.equal(e[0].importId, 'I-OPD_UC');
});

test('a failed entry without an importId (begin failed) is not cancelled', async () => {
  const api = fakeApi({ failBegin: { OPD_UC: err('CONFLICT', 'busy') } });
  const e = planEntries(split, data, cases);
  await stageEntries(api, e, { fileNames: [] });
  assert.equal(e[0].state, 'failed');
  assert.equal(e[0].importId, null);
  await cancelEntries(api, e);
  assert.equal(api.calls.some((c) => c[0] === 'ar.import.cancel'), false);
  assert.equal(e[0].state, 'failed');
});

test('a commit that fails leaves its stage: cancelEntries drops it by its importId and the entry keeps its state', async () => {
  const { api, e } = await staged({ OPD_OFC: err('INVALID_INPUT', 'gone') });
  await commitEntries(api, e);
  assert.equal(e[1].state, 'commit-failed');
  assert.equal(e[1].importId, 'I-OPD_OFC');
  const before = api.calls.length;
  await cancelEntries(api, e);
  // the imported registers get no call; the one whose commit failed is cancelled by its own importId
  assert.deepEqual(api.calls.slice(before), [['ar.import.cancel', { reg: 'OPD_OFC', importId: 'I-OPD_OFC' }]]);
  assert.equal(e[1].importId, null);
  assert.deepEqual([e[1].state, e[1].error], ['commit-failed', 'gone']);
  assert.deepEqual(e.map((x) => x.state), ['done', 'commit-failed', 'no-mapping', 'done', 'not-installed']);
  // its importId is gone: a second cancel sends nothing
  await cancelEntries(api, e);
  assert.equal(api.calls.length, before + 1);
  // a cancel the backend refuses (the commit landed but its answer was lost) is swallowed all the same
  const s2 = await staged({ OPD_OFC: err('NETWORK', 'ติดต่อเซิร์ฟเวอร์ไม่ได้') });
  await commitEntries(s2.api, s2.e);
  const refusing = async (a) => { if (a === 'ar.import.cancel') throw err('INVALID_INPUT', 'ไม่พบการนำเข้านี้ กรุณานำเข้าใหม่'); return {}; };
  await cancelEntries(refusing, s2.e);
  assert.deepEqual([s2.e[1].state, s2.e[1].importId], ['commit-failed', null]);
});

test('no rows anywhere: no begin call at all', async () => {
  const api = fakeApi();
  const e = planEntries({ byReg: {} }, data, cases);
  assert.ok(e.every((x) => ['no-rows', 'no-mapping', 'not-installed'].includes(x.state)));
  await stageEntries(api, e, { fileNames: [] });
  assert.equal(api.calls.length, 0);
});

async function staged(failCommit) {
  const api = fakeApi({ failCommit });
  const e = planEntries(splitSss, data, { ...cases, OPD_OFC: 3 });
  await stageEntries(api, e, { fileNames: [] });
  return { api, e };
}

test('commitEntries commits ready entries with their own ticks and goes on after a failure', async () => {
  const { api, e } = await staged({ OPD_OFC: err('INVALID_INPUT', 'ไม่พบการนำเข้านี้ กรุณานำเข้าใหม่') });
  e[0].selected = new Set([2, 0]);
  e[1].all = true;
  await commitEntries(api, e);
  const c = Object.fromEntries(api.calls.filter((x) => x[0] === 'ar.import.commit').map((x) => [x[1].reg, x[1]]));
  assert.deepEqual(c.OPD_UC.applyRows, [0, 2]);
  assert.equal(c.OPD_OFC.applyAll, true);
  assert.equal(e[0].state, 'done');
  assert.deepEqual(e[0].result, { created: 1 });
  assert.equal(e[1].state, 'commit-failed');
  assert.equal(e[1].error, 'ไม่พบการนำเข้านี้ กรุณานำเข้าใหม่');
  assert.equal(e[3].state, 'done');
  assert.deepEqual(retryRegs(e), ['OPD_OFC']);
  assert.equal(e[1].state, 'pending');
  assert.equal(e[1].importId, null);
  const before = api.calls.length;
  await stageEntries(api, e, { fileNames: [], regs: ['OPD_OFC'] });
  assert.deepEqual(api.calls.slice(before).filter((x) => x[0] === 'ar.import.begin').map((x) => x[1].reg), ['OPD_OFC']);
  assert.deepEqual([e[0].state, e[1].state, e[3].state], ['done', 'ready', 'done']);
});

test('setInclude and cancelEntries move an empty register in and out', async () => {
  const api = fakeApi({ failCancel: true });
  const e = planEntries(split, data, cases);
  const ofc = e[1];
  setInclude(ofc, true);
  assert.equal(ofc.state, 'pending');
  await stageEntries(api, e, { fileNames: [], regs: ['OPD_OFC'] });
  assert.equal(ofc.state, 'ready');
  setInclude(ofc, false);
  assert.equal(ofc.state, 'ready');
  await cancelEntries(api, e, ['OPD_OFC']);
  assert.deepEqual(api.calls.at(-1), ['ar.import.cancel', { reg: 'OPD_OFC', importId: 'I-OPD_OFC' }]);
  assert.equal(ofc.state, 'empty');
  assert.equal(ofc.importId, null);
  setInclude(ofc, true); setInclude(ofc, false);
  assert.equal(ofc.state, 'empty');
});

test('missingEntries lists registers with rows that were not imported', async () => {
  const { api, e } = await staged({ OPD_SSS: err('INVALID_INPUT', 'x') });
  await commitEntries(api, e);
  assert.deepEqual(missingEntries(e).map((x) => x.reg), ['OPD_SSS']);
  const f = planEntries(split, data, cases);
  assert.deepEqual(missingEntries(f).map((x) => x.reg), ['OPD_UC', 'OPD_OFC']);
});

test('commitPayload moved and still re-exported by the IPD setup view', async () => {
  globalThis.location ??= { hash: '' };
  const a = await import('../../web/js/views/ar-setup.js');
  const b = await import('../../web/js/ar/import-run.js');
  assert.equal(a.commitPayload, b.commitPayload);
});

for (const [label, opts, first] of [
  ['stage fails', { failBegin: { OPD_OFC: err('CONFLICT', 'busy') } }, 'failed'],
  ['commit fails', { failCommit: { OPD_OFC: err('INVALID_INPUT', 'gone') } }, 'commit-failed'],
]) {
  test(`unticking an empty register after ${label} returns it to empty and it is never retried`, async () => {
    const api = fakeApi(opts);
    const e = planEntries(split, data, cases);
    const ofc = e[1];
    setInclude(ofc, true);
    await stageEntries(api, e, { fileNames: [], regs: ['OPD_OFC'] });
    if (first === 'commit-failed') await commitEntries(api, e);
    assert.equal(ofc.state, first);
    setInclude(ofc, false);
    assert.equal(ofc.state, 'empty');
    assert.equal(ofc.error, '');
    assert.equal(ofc.importId, null);
    assert.deepEqual(retryRegs(e), []);
    const before = api.calls.length;
    await stageEntries(api, e, { fileNames: [], regs: ['OPD_OFC'] });
    assert.equal(api.calls.slice(before).some((c) => c[0] === 'ar.import.begin'), false);
  });
}

test('countsAfterCommit: a register that received cases is no longer empty; nothing weaker counts', () => {
  const counts = { OPD_UC: 10, OPD_OFC: 0, OPD_LGO: null, OPD_SSS: 0, OPD_OTH: 3 };
  const frozen = JSON.stringify(counts);
  const ent = (reg, state, result = null) => ({ reg, state, result, rows: [row(1)] });
  const out = countsAfterCommit(counts, [
    ent('OPD_UC', 'done', { created: 2 }), // non-empty: keeps the larger value
    ent('OPD_OFC', 'done', { created: 5 }), // empty, imported: 5
    ent('OPD_LGO', 'done', { created: 0 }), // done but no case created: stays null
    ent('OPD_SSS', 'commit-failed', null), // failed: stays 0
    ent('OPD_OTH', 'done', { created: '7' }), // a smaller count grows to what was created
  ]);
  assert.deepEqual(out, { OPD_UC: 10, OPD_OFC: 5, OPD_LGO: null, OPD_SSS: 0, OPD_OTH: 7 });
  assert.equal(JSON.stringify(counts), frozen, 'the input is not changed');
  assert.notEqual(out, counts);
  // done with created 0 keeps 0; failed states and ready entries keep theirs; a missing or bad result counts as nothing
  assert.deepEqual(countsAfterCommit({ OPD_OFC: 0 }, [ent('OPD_OFC', 'done', { created: 0 })]), { OPD_OFC: 0 });
  for (const e of [ent('OPD_OFC', 'commit-failed', { created: 4 }), ent('OPD_OFC', 'failed'), ent('OPD_OFC', 'ready'),
    ent('OPD_OFC', 'done'), ent('OPD_OFC', 'done', { created: 'x' }), ent('OPD_OFC', 'done', { created: -2 })]) {
    assert.deepEqual(countsAfterCommit({ OPD_OFC: 0 }, [e]), { OPD_OFC: 0 }, `${e.state} ${JSON.stringify(e.result)}`);
  }
  assert.deepEqual(countsAfterCommit({ OPD_UC: null }, []), { OPD_UC: null });
});

test('after an empty register is imported, the next check plans it as pending, not empty', async () => {
  const api = fakeApi();
  const e = planEntries(split, data, cases);
  assert.equal(e[1].state, 'empty');
  setInclude(e[1], true);
  await stageEntries(api, e, { fileNames: [] });
  await commitEntries(api, e);
  assert.equal(e[1].state, 'done');
  const next = planEntries(split, data, countsAfterCommit(cases, e));
  assert.equal(next[1].state, 'pending');
  assert.equal(next[1].empty, false);
  assert.equal(next[0].state, 'pending');
  assert.equal(cases.OPD_OFC, null, 'the page counts object is not changed');
});

test('commitEntries tells each register before its commit, in order, and goes on after a failure', async () => {
  const { api, e } = await staged({ OPD_OFC: err('INVALID_INPUT', 'gone') });
  const seen = [];
  const commitOf = (fn) => async (action, p) => { if (action === 'ar.import.commit') seen.push(['commit', p.reg]); return fn(action, p); };
  await commitEntries(commitOf(api), e, { onProgress: (p) => seen.push(['progress', p.reg, p.n, p.of]) });
  assert.deepEqual(seen, [
    ['progress', 'OPD_UC', 1, 3], ['commit', 'OPD_UC'],
    ['progress', 'OPD_OFC', 2, 3], ['commit', 'OPD_OFC'],
    ['progress', 'OPD_SSS', 3, 3], ['commit', 'OPD_SSS'],
  ]);
  assert.deepEqual(e.map((x) => x.state), ['done', 'commit-failed', 'no-mapping', 'done', 'not-installed']);
  // a progress callback that throws changes nothing that is committed
  const s2 = await staged({});
  await commitEntries(s2.api, s2.e, { onProgress: () => { throw new Error('display'); } });
  assert.deepEqual(s2.e.map((x) => x.state), ['done', 'done', 'no-mapping', 'done', 'not-installed']);
  // no ready entry: no call at all
  const calls = [];
  await commitEntries(api, planEntries({ byReg: {} }, data, cases), { onProgress: (p) => calls.push(p) });
  assert.deepEqual(calls, []);
});

test('anyImported: true once a register of this round is done, whatever the others are', () => {
  const e = (reg, state) => ({ reg, state });
  assert.equal(anyImported([]), false);
  assert.equal(anyImported([e('OPD_UC', 'ready'), e('OPD_OFC', 'pending'), e('OPD_LGO', 'failed'), e('OPD_SSS', 'commit-failed'), e('OPD_OTH', 'empty')]), false);
  assert.equal(anyImported([e('OPD_UC', 'done'), e('OPD_OFC', 'ready')]), true);
  assert.equal(anyImported([e('OPD_OFC', 'commit-failed'), e('OPD_UC', 'done')]), true);
});

test('an error cell says an API error in its own words, and any other error as a fixed Thai line', async () => {
  const stage = async (failBegin) => (await stageEntries(fakeApi({ failBegin }), planEntries(split, data, { ...cases, OPD_OFC: 3 }), { fileNames: ['a'] }));
  const odd = await stage({ OPD_UC: new TypeError('x is not a function') });
  assert.equal(odd[0].error, 'ตรวจไฟล์ไม่สำเร็จ');
  const api = await stage({ OPD_UC: new ApiError('LOCKED', 'มีผู้อื่นกำลังนำเข้าทะเบียนนี้อยู่') });
  assert.equal(api[0].error, 'มีผู้อื่นกำลังนำเข้าทะเบียนนี้อยู่');
  const commit = async (failCommit) => commitEntries(fakeApi({ failCommit }), await stage({}), {});
  assert.equal((await commit({ OPD_UC: new TypeError('x is not a function') }))[0].error, 'นำเข้าไม่สำเร็จ');
  assert.equal((await commit({ OPD_UC: new ApiError('LOCKED', 'มีผู้อื่นกำลังนำเข้าทะเบียนนี้อยู่') }))[0].error, 'มีผู้อื่นกำลังนำเข้าทะเบียนนี้อยู่');
});

test('heldRegs lists the failed and commit-failed registers that still hold an importId, in order', () => {
  const mk = (reg, state, importId) => ({ reg, state, importId });
  assert.deepEqual(heldRegs([mk('OPD_UC', 'ready', 'A'), mk('OPD_OFC', 'failed', 'B'), mk('OPD_LGO', 'failed', null),
    mk('OPD_SSS', 'commit-failed', 'C'), mk('OPD_OTH', 'done', 'D')]), ['OPD_OFC', 'OPD_SSS']);
});

test('stageEntries: a register over the row cap fails with the month hint, the others stay ready', async () => {
  const big = Array.from({ length: 30001 }, (_, i) => row(i));
  const api = fakeApi({ failBegin: { OPD_UC: err('INVALID_INPUT', 'จำนวนแถวต้องอยู่ระหว่าง 1 ถึง 30000') } });
  const entries = planEntries({ byReg: { OPD_UC: big, OPD_SSS: [row(3)] } }, data, cases);
  await stageEntries(api, entries, { fileNames: ['a.xls'] });
  assert.equal(entries[0].state, 'failed');
  assert.ok(entries[0].error.endsWith(SPLIT_MONTH_HINT));
  assert.equal(entries.find((x) => x.reg === 'OPD_SSS').state, 'ready');
});
