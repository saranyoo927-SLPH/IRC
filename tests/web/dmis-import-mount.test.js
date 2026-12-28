// mount() of the REP import page (#/dmis/import) in the fake DOM with a fake backend: the status card of a running
// import, what stays after it, and the history.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush, later, visible, xlsxFile } from '../helpers/fake-dom.js';
import { REPS } from '../fixtures/dmis/reps.js';
import { makeRepModel } from '../fixtures/dmis/rep-model.js';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { mount } = await import('../../web/js/views/dmis-import.js');
const { statusRowsHtml } = await import('../../web/js/dmis/import-status.js');

const fileOf = (def) => {
  const m = makeRepModel(def);
  const f = xlsxFile(def.rep.rep_no + '.xlsx', Object.fromEntries(m.sheetNames.map((n) => [n, m.sheets[n].rows])));
  return { ...f, arrayBuffer: async () => ({ ...(await f.arrayBuffer()), merges: Object.fromEntries(m.sheetNames.map((n) => [n, m.sheets[n].merges])) }) };
};
const BAD = xlsxFile('bad.xlsx', { Sheet1: [['x']] });
const A = REPS.A.rep.rep_no, C = REPS.C.rep.rep_no;

async function openPage(t, behave = {}) {
  const dom = installDom({
    caps: ['dmis.import', 'admin'],
    api: async (action, p) => {
      if (behave[action]) return behave[action](p);
      if (action === 'dmis.imports.list') return { imports: [], stale: [] };
      if (action === 'dmis.precheck') return { results: Object.fromEntries(p.repNos.map((r) => [r, 'new'])), hcode: '11069' };
      if (action === 'dmis.importBegin') return { importId: p.rep.rep_no };
      if (action === 'dmis.importChunk') return { received: p.rows.length, duplicate: false };
      if (action === 'dmis.importCommit') return { repNo: p.importId, fund: 'DMTB', rowCount: 4, cases: { opened: 1, paid: 0 }, capacityWarn: false };
      throw new Error('no answer for ' + action);
    },
  });
  t.after(() => dom.uninstall());
  // The fake XLSX has no merged cells; the REP headers need them.
  const { read } = globalThis.XLSX;
  globalThis.XLSX = { ...globalThis.XLSX, read(buf) {
    const wb = read(buf);
    for (const [n, m] of Object.entries(buf.merges || {})) wb.Sheets[n]['!merges'] = m;
    return wb;
  } };
  await mount(dom.root, {});
  await flush();
  const $ = (s) => dom.root.querySelector(s);
  return {
    ...dom, $,
    async choose(...files) { fire($('#i-drop'), 'drop', { dataTransfer: { files } }); await flush(60); },
    async go() { $('#i-go').click(); await flush(60); },
    rows: () => dom.root.querySelectorAll('#i-stat li').map((li) => li.textContent.replace(/\s+/g, ' ').trim()),
  };
}

test('each file goes รอคิว → กำลังนำเข้า → กำลังบันทึก → สำเร็จ; all done closes the card and keeps the summary', async (t) => {
  const chunk = later(), commit = later();
  const pg = await openPage(t, {
    'dmis.importChunk': async (p) => { if (p.importId === A) await chunk.p; return {}; },
    'dmis.importCommit': async (p) => { if (p.importId === A) await commit.p; return { repNo: p.importId, rowCount: 4, cases: { opened: 1, paid: 0 } }; },
  });
  assert.equal(visible(pg.$('#i-stat')), false);
  await pg.choose(fileOf(REPS.A), fileOf(REPS.C));
  await pg.go();
  assert.equal(visible(pg.$('#i-stat')), true);
  assert.match(pg.$('#i-stat').textContent, /กำลังนำเข้า 1 จาก 2 ไฟล์/);
  assert.match(pg.rows()[0], new RegExp(`${A}.*กำลังนำเข้า 0%.*0 / 4 แถว`));
  assert.match(pg.rows()[1], new RegExp(`${C}.*รอคิว`));
  assert.equal(visible(pg.$('#i-stat-close')), false);
  chunk.release(); await flush(60);
  assert.match(pg.rows()[0], /กำลังบันทึก/);
  assert.doesNotMatch(pg.rows()[0], /สำเร็จ/);
  commit.release(); await flush(60);
  assert.equal(visible(pg.$('#i-stat')), false);
  assert.ok(pg.toasts().includes('นำเข้าสำเร็จครบ 2 ไฟล์'), pg.toasts().join());
  assert.match(pg.$('#i-sum').textContent, new RegExp(`${A}[^]*${C}`));
});

test('a file that cannot be imported keeps the card open with its reason until ปิด; the others still go in', async (t) => {
  let fail = true;
  const pg = await openPage(t, {
    'dmis.importCommit': async (p) => {
      if (p.importId === A && fail) throw Object.assign(new Error('ข้อมูลไม่ครบ'), { code: 'INVALID_INPUT' });
      return { repNo: p.importId, rowCount: 4, cases: { opened: 1, paid: 0 } };
    },
    // The guard of the failed import is still live in the backend.
    'dmis.imports.list': async () => ({ imports: [], stale: [{ rep_no: A, fund: 'DMTB', imported_at: '2026-12-28T10:00:00+07:00', imported_by: 'u', live: true }] }),
  });
  assert.match(pg.$('#i-hist').textContent, /กำลังนำเข้า/);
  await pg.choose(fileOf(REPS.A), BAD, fileOf(REPS.C));
  assert.ok(pg.toasts().includes('มี 1 ไฟล์ที่นำเข้าไม่ได้ ดูสาเหตุในตารางผลตรวจ'), pg.toasts().join());
  await pg.go();
  assert.equal(visible(pg.$('#i-stat')), true);
  assert.match(pg.$('#i-stat').textContent, /นำเข้าไม่ได้ 2 จาก 3 ไฟล์/);
  assert.match(pg.rows().find((r) => r.includes(A)), /นำเข้าไม่ได้.*ข้อมูลไม่ครบ/);
  assert.match(pg.rows().find((r) => r.includes('bad.xlsx')), /นำเข้าไม่ได้.*Individual/);
  assert.match(pg.rows().find((r) => r.includes(C)), /สำเร็จ/);
  assert.doesNotMatch(pg.$('#i-sum').textContent, new RegExp(A));
  // It stopped, so the history card calls it stale, not running.
  assert.match(pg.$('#i-hist').textContent, /หยุดกลางทาง/);
  assert.doesNotMatch(pg.$('#i-hist').textContent, /กำลังนำเข้า/);
  pg.$('#i-stat-close').click();
  assert.equal(visible(pg.$('#i-stat')), false);
  // The failed file can go again without choosing it again.
  fail = false;
  assert.equal(pg.$('#i-go').textContent, 'นำเข้า 1 REP');
  await pg.go();
  assert.match(pg.$('#i-sum').textContent, new RegExp(A));
});

test('history lists finished imports only (an older backend sends the others too); a stopped REP has its own table', async (t) => {
  const imp = (rep_no, result) => ({ import_id: rep_no, username: 'u', rep_no, fund: 'DMOR', files: rep_no + '.xlsx', started_at: '2026-12-28T10:00:00+07:00', finished_at: result && 'x', result, row_count: 5 });
  const pg = await openPage(t, {
    'dmis.imports.list': async () => ({ imports: [imp('R1', ''), imp('R2', 'ok')], stale: [{ rep_no: 'R1', fund: 'DMOR', imported_at: '', imported_by: 'u' }] }),
  });
  const [stale, hist] = pg.root.querySelectorAll('#i-hist table');
  assert.match(hist.textContent, /R2/);
  assert.doesNotMatch(hist.textContent, /R1|ยังไม่เสร็จ/);
  assert.match(stale.textContent, /R1[^]*หยุดกลางทาง/);
  assert.equal(stale.querySelectorAll('.imp-del').length, 1);
});

test('statusRowsHtml escapes names and reasons, and rounds the percentage down', () => {
  const out = statusRowsHtml([
    { name: '<b>.xlsx', repNo: '', rows: 0, state: 'failed', sent: 0, error: '<i>' },
    { name: 'a', repNo: 'R', rows: 2180, state: 'sending', sent: 2175, error: '' },
  ]);
  assert.doesNotMatch(out, /<b>|<i>/);
  assert.match(out, /99%/);
});
