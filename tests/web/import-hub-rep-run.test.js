import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planRepEntries, stageRepEntries, commitRepEntries, cancelRepEntries, heldRepIds, retryRepIds, REP_STATE_TEXT,
} from '../../web/js/import/hub-rep-run.js';
import { ApiError } from '../../web/js/api.js';
import { SPLIT_MONTH_HINT } from '../../web/js/ar/import-run.js';

const rep = (i) => ({ hn: '99' + String(i).padStart(5, '0'), ref: 'REP_1', comp: 1 });
const grp = (reg, payer, n = 1, fileNames = ['S1.xls']) => ({
  id: `${reg}|${payer}`, reg, payer, template: 'STM ' + payer, fileNames,
  rows: Array.from({ length: n }, (_, i) => rep(i + 1)), refs: Array.from({ length: n }, (_, i) => ({ file: fileNames[0], sheet: 'A', row: i + 2 })),
  dupInRound: { n: 0, refs: [] },
});
const gUcA = grp('OPD_UC', 'UC', 1, ['S1.xls', 'S2.xls']);
const gUcB = grp('OPD_UC', 'อื่น ๆ');
const gOfc = grp('OPD_OFC', 'จ่ายตรง');

function fakeApi({ failBegin = {}, failCommit = {}, failCancel = false } = {}) {
  const calls = [];
  const fn = async (action, p) => {
    calls.push([action, p]);
    if (action === 'ar.import.begin') { if (failBegin[p.reg]) throw failBegin[p.reg]; return { importId: 'I-' + p.reg + '-' + calls.length }; }
    if (action === 'ar.import.preview') return { total: 1, counts: {} };
    if (action === 'ar.import.commit') { if (failCommit[p.reg]) throw failCommit[p.reg]; return { created: 1 }; }
    if (action === 'ar.import.cancel' && failCancel) throw new Error('x');
    return {};
  };
  fn.calls = calls;
  fn.begun = () => calls.filter((c) => c[0] === 'ar.import.begin').map((c) => c[1].reg);
  return fn;
}

test('one REP import per group, with every file name and the payer and template', async () => {
  const api = fakeApi();
  const e = planRepEntries([gUcA]);
  const prog = [];
  await stageRepEntries(api, e, { onProgress: (p) => prog.push(p) });
  assert.deepEqual(api.calls.find((c) => c[0] === 'ar.import.begin')[1],
    { reg: 'OPD_UC', kind: 'REP', fileNames: ['S1.xls', 'S2.xls'], rowCount: 1, meta: { payer: 'UC', template: 'STM UC' } });
  assert.equal(e[0].state, 'ready');
  assert.ok(e[0].importId);
  assert.deepEqual(e[0].sent, { rows: gUcA.rows, refs: gUcA.refs });
  assert.deepEqual(prog.at(-1), { id: 'OPD_UC|UC', n: 1, of: 1, sent: 1, total: 1 });
  assert.equal(REP_STATE_TEXT.waiting, 'รอนำเข้าผู้จ่ายก่อนหน้า');
});

test('a second payer of the same register waits until the first is committed', async () => {
  const api = fakeApi();
  const e = planRepEntries([gUcA, gUcB, gOfc]);
  assert.deepEqual(e.map((x) => x.state), ['pending', 'waiting', 'pending']);
  await stageRepEntries(api, e);
  assert.deepEqual(api.begun(), ['OPD_UC', 'OPD_OFC']);
  const next = await commitRepEntries(api, e);
  assert.deepEqual(next.map((x) => x.id), ['OPD_UC|อื่น ๆ']);
  assert.deepEqual(e.map((x) => x.state), ['done', 'pending', 'done']);
  await stageRepEntries(api, e);
  assert.deepEqual(api.begun(), ['OPD_UC', 'OPD_OFC', 'OPD_UC']);
});

test('a register over the row cap fails alone; the others stage', async () => {
  const api = fakeApi({ failBegin: { OPD_UC: new ApiError('INVALID_INPUT', 'จำนวนแถวต้องอยู่ระหว่าง 1 ถึง 30000') } });
  const e = planRepEntries([grp('OPD_UC', 'UC', 30001), gOfc]);
  await stageRepEntries(api, e);
  assert.equal(e[0].state, 'failed');
  assert.ok(e[0].error.endsWith(SPLIT_MONTH_HINT));
  assert.equal(e[1].state, 'ready');
});
test('a register at the row cap or under that fails gets its error alone, without the split-by-month hint', async () => {
  const api = fakeApi({ failBegin: { OPD_UC: new ApiError('INVALID_INPUT', 'ข้อมูลไม่ถูกต้อง') } });
  const e = planRepEntries([grp('OPD_UC', 'UC', 30000)]);
  await stageRepEntries(api, e);
  assert.equal(e[0].state, 'failed');
  assert.ok(e[0].error.includes('ข้อมูลไม่ถูกต้อง'));
  assert.ok(!e[0].error.includes(SPLIT_MONTH_HINT));
});

test('a commit that fails leaves the others done; retry re-stages only the failed ones', async () => {
  const api = fakeApi({ failCommit: { OPD_OFC: new ApiError('INTERNAL', 'นำเข้าไม่ได้') } });
  const e = planRepEntries([gUcA, gOfc]);
  await stageRepEntries(api, e);
  await commitRepEntries(api, e);
  assert.deepEqual(e.map((x) => x.state), ['done', 'commit-failed']);
  assert.equal(e[1].error, 'นำเข้าไม่ได้');
  assert.deepEqual(retryRepIds(e), ['OPD_OFC|จ่ายตรง']);
  assert.equal(e[0].state, 'done');
  assert.equal(e[1].state, 'pending');
  assert.equal(e[1].importId, null);
});

test('an error that is not an ApiError shows the fixed line, never its text', async () => {
  const api = fakeApi({ failBegin: { OPD_UC: new Error('990001 secret') }, failCommit: { OPD_OFC: new Error('990001 secret') } });
  const e = planRepEntries([gUcA, gOfc]);
  await stageRepEntries(api, e);
  assert.equal(e[0].error, 'ตรวจไฟล์ไม่สำเร็จ');
  await commitRepEntries(api, e);
  assert.equal(e[1].error, 'นำเข้าไม่สำเร็จ');
});

test('cancelRepEntries cancels held stages only and leaves done entries alone', async () => {
  const api = fakeApi({ failCancel: true });
  const e = planRepEntries([gUcA, gUcB, gOfc]);
  await stageRepEntries(api, e);
  await commitRepEntries(api, e); // UC done, OFC done, UCB pending
  await stageRepEntries(api, e); // UCB ready
  e.push(...planRepEntries([grp('OPD_LGO', 'x')]));
  const before = api.calls.length;
  await cancelRepEntries(api, e); // failing cancel is swallowed
  const cancels = api.calls.slice(before).filter((c) => c[0] === 'ar.import.cancel');
  assert.equal(cancels.length, 1);
  assert.equal(cancels[0][1].reg, 'OPD_UC');
  assert.deepEqual(e.map((x) => x.state), ['done', 'pending', 'done', 'pending']);
  assert.equal(e[1].importId, null);
  assert.equal(e[1].preview, null);
  assert.equal(e[1].sent, null);
  assert.equal(e[0].result.created, 1);
});

test('a failed entry keeps its state and error when its stage is cancelled', async () => {
  const api = fakeApi();
  const e = planRepEntries([gUcA]);
  Object.assign(e[0], { state: 'failed', error: 'เสีย', importId: 'I-9' });
  assert.deepEqual(heldRepIds(e), ['OPD_UC|UC']);
  await cancelRepEntries(api, e, heldRepIds(e));
  assert.deepEqual(api.calls.at(-1), ['ar.import.cancel', { reg: 'OPD_UC', importId: 'I-9' }]);
  assert.equal(e[0].state, 'failed');
  assert.equal(e[0].error, 'เสีย');
  assert.equal(e[0].importId, null);
  assert.deepEqual(heldRepIds(e), []);
});

test('the page retry sequence re-stages only the failed and commit-failed entries', async () => {
  const failBegin = { OPD_LGO: new ApiError('CONFLICT', 'ติดงานอื่น') };
  const failCommit = { OPD_OFC: new ApiError('INTERNAL', 'x') };
  const api = fakeApi({ failBegin, failCommit });
  const e = planRepEntries([gUcA, gOfc, grp('OPD_LGO', 'อปท.')]);
  await stageRepEntries(api, e);
  await commitRepEntries(api, e);
  assert.deepEqual(e.map((x) => x.state), ['done', 'commit-failed', 'failed']);
  api.calls.length = 0;
  delete failBegin.OPD_LGO;
  delete failCommit.OPD_OFC;
  const ids = (async () => {
    await cancelRepEntries(api, e, heldRepIds(e));
    const r = retryRepIds(e);
    await stageRepEntries(api, e, { ids: r });
    return r;
  })();
  assert.deepEqual(await ids, ['OPD_OFC|จ่ายตรง', 'OPD_LGO|อปท.']);
  assert.deepEqual(api.calls.filter((c) => c[0] === 'ar.import.cancel').map((c) => c[1].reg), ['OPD_OFC']);
  assert.deepEqual(api.begun(), ['OPD_OFC', 'OPD_LGO']);
  assert.equal(e[0].state, 'done');
  assert.equal(e[0].result.created, 1);
  assert.deepEqual(e.map((x) => x.state), ['done', 'ready', 'ready']);
});

test('a progress callback that throws does not fail the stage', async () => {
  const fn = fakeApi();
  const entries = planRepEntries([grp('OPD_UC', 'UC', 2)]);
  await stageRepEntries(fn, entries, { onProgress: () => { throw new Error('display'); } });
  assert.equal(entries[0].state, 'ready');
});
