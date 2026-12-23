import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../../web/js/api.js';
import { runArImport, commitArImport, AR_MAX_ROWS, SPLIT_MONTH_HINT, withRowCapHint } from '../../web/js/ar/import-run.js';
import { readWorkbookModel } from '../../web/js/ar/view-util.js';
import { installDom, xlsxFile } from '../helpers/fake-dom.js';

const rows = Array.from({ length: 1001 }, (_, i) => ({ an: '99' + String(i).padStart(5, '0'), ref: 'REP_1', comp: 1, cr: null }));
const err = (code) => Object.assign(new Error(code), { code });

test('runArImport: begin, 3 chunks seq 0..2 (retry CONFLICT), preview', async () => {
  const calls = [];
  let failed = false;
  const apiFn = async (action, params) => {
    calls.push([action, params]);
    if (action === 'ar.import.begin') return { importId: 'I1' };
    if (action === 'ar.import.chunk' && params.seq === 1 && !failed) { failed = true; throw err('CONFLICT'); }
    if (action === 'ar.import.preview') return { total: 1001 };
    return {};
  };
  const progress = [];
  const out = await runArImport(apiFn, { reg: 'IPD', kind: 'REP', fileNames: ['a.xls'], rows, meta: { payer: 'UC' } },
    { onProgress: (p) => progress.push(p.sent), sleep: async () => {} });
  assert.deepEqual(out, { importId: 'I1', preview: { total: 1001 } });
  assert.deepEqual(calls[0], ['ar.import.begin', { reg: 'IPD', kind: 'REP', fileNames: ['a.xls'], rowCount: 1001, meta: { payer: 'UC' } }]);
  const chunks = calls.filter((c) => c[0] === 'ar.import.chunk');
  assert.deepEqual(chunks.map((c) => c[1].seq), [0, 1, 1, 2]);
  assert.deepEqual(chunks.map((c) => c[1].rows.length), [500, 500, 500, 1]);
  assert.equal(chunks[0][1].importId, 'I1');
  assert.deepEqual(progress, [500, 1000, 1001]);
  assert.deepEqual(calls.at(-1), ['ar.import.preview', { reg: 'IPD', importId: 'I1' }]);
});

test('runArImport: non-retryable error is thrown at once', async () => {
  let n = 0;
  const apiFn = async (action) => {
    if (action === 'ar.import.begin') return { importId: 'I1' };
    n++;
    throw err('INVALID_INPUT');
  };
  await assert.rejects(runArImport(apiFn, { reg: 'IPD', kind: 'REP', fileNames: [], rows, meta: {} }, { sleep: async () => {} }), { code: 'INVALID_INPUT' });
  assert.equal(n, 1);
});

test('runArImport: a failure after begin carries the importId on the same error; a failing begin has none', async () => {
  const boom = err('INVALID_INPUT');
  const apiFn = async (action) => { if (action === 'ar.import.begin') return { importId: 'IMP1' }; throw boom; };
  await assert.rejects(runArImport(apiFn, { reg: 'IPD', kind: 'REP', fileNames: [], rows, meta: {} }, { sleep: async () => {} }),
    (e) => e === boom && e.code === 'INVALID_INPUT' && e.importId === 'IMP1');
  const failBegin = err('CONFLICT');
  await assert.rejects(runArImport(async () => { throw failBegin; }, { reg: 'IPD', kind: 'REP', fileNames: [], rows, meta: {} }, { sleep: async () => {} }),
    (e) => e === failBegin && !('importId' in e));
});

test('commitArImport passes the choices through', async () => {
  let seen;
  const res = await commitArImport(async (a, p) => { seen = [a, p]; return { ok: 1 }; }, { reg: 'IPD', importId: 'I1', applyRows: [2], applyAll: false });
  assert.deepEqual(res, { ok: 1 });
  assert.deepEqual(seen, ['ar.import.commit', { reg: 'IPD', importId: 'I1', applyRows: [2], applyAll: false }]);
});

test('runArImport: an error that cannot take an importId goes out as it is', async () => {
  const frozen = Object.freeze(new ApiError('INVALID_INPUT', 'x'));
  const apiFn = async (action) => { if (action === 'ar.import.begin') return { importId: 'IMP1' }; throw frozen; };
  await assert.rejects(runArImport(apiFn, { reg: 'IPD', kind: 'REP', fileNames: [], rows, meta: {} }, { sleep: async () => {} }),
    (e) => e === frozen && !('importId' in e));
});

test('withRowCapHint adds the month hint only past AR_MAX_ROWS', () => {
  assert.equal(AR_MAX_ROWS, 30000);
  assert.equal(withRowCapHint('จำนวนแถวต้องอยู่ระหว่าง 1 ถึง 30000', 30001), `จำนวนแถวต้องอยู่ระหว่าง 1 ถึง 30000 — ${SPLIT_MONTH_HINT}`);
  assert.equal(withRowCapHint('ตรวจไฟล์ไม่สำเร็จ', 30000), 'ตรวจไฟล์ไม่สำเร็จ');
});

test('readWorkbookModel: the size cap is a parameter, 25 MB by default', async () => {
  const dom = installDom();
  try {
    const big = xlsxFile('a.xlsx', { S: [['HN']] }, { size: 25 * 1024 * 1024 + 1 });
    await assert.rejects(readWorkbookModel(big), { message: 'ไฟล์ใหญ่เกิน 25 MB' });
    await assert.rejects(readWorkbookModel({ ...big, size: 50 * 1024 * 1024 + 1 }, { maxBytes: 50 * 1024 * 1024 }), { message: 'ไฟล์ใหญ่เกิน 50 MB' });
    assert.deepEqual((await readWorkbookModel(big, { maxBytes: 50 * 1024 * 1024 })).sheetNames, ['S']);
  } finally { dom.uninstall(); }
});
