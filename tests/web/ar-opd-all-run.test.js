import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planEntries, stageEntries, commitEntries, cancelEntries, setInclude, retryRegs, missingEntries } from '../../web/js/ar/opd-all-run.js';

const err = (code, msg) => Object.assign(new Error(msg), { code });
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

test('stageEntries stages pending entries in order and leaves the rest alone', async () => {
  const api = fakeApi();
  const e = planEntries(split, data, { ...cases, OPD_OFC: 3 });
  const prog = [];
  await stageEntries(api, e, { fileNames: ['a.xls'], onProgress: (p) => prog.push(p) });
  assert.deepEqual(api.calls.filter((c) => c[0] === 'ar.import.begin').map((c) => c[1].reg), ['OPD_UC', 'OPD_OFC']);
  assert.equal(api.calls.find((c) => c[0] === 'ar.import.begin')[1].kind, 'SETUP');
  assert.deepEqual(prog.map((p) => [p.reg, p.n, p.of]), [['OPD_UC', 1, 2], ['OPD_OFC', 2, 2]]);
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
