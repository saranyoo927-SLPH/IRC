// mountRepStep (web/js/import/hub-rep-step.js), step 2 of the import hub: the REP rows of every STM file checked and
// imported in one go, one import per register and payer, in the fake DOM (tests/helpers/fake-dom.js) with a fake
// backend and the callbacks a page gives it. Fixtures are synthetic: HN starts with 99, no 13-digit numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, flush } from '../helpers/fake-dom.js';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { api, ApiError } = await import('../../web/js/api.js');
const { mountRepStep, repEntriesHtml, repResultHtml, STALE_PLAN_MSG } = await import('../../web/js/import/hub-rep-step.js');
const { HUB_NOT_FOUND_HEADER } = await import('../../web/js/import/hub-rep.js');
const { NO_ROWS_MSG } = await import('../../web/js/ar/view-util.js');
const { visitLabelBE } = await import('../../web/js/ar/opd-forms.js');
const { fmtBaht } = await import('../../web/js/format.js');

// A row read by an OPD REP template (the visit as HN + date + time) and a REP option as hub-files.js gives it:
// sheets [[name, rows]], the rows from sheet row 13 on.
const row = (hn, ref = 'REP1', comp = 100) => ({ key: `${hn}|2026-10-05|0830`, ref, comp, cr: null });
const opt = (sheets, o = {}) => ({
  id: o.name || 'STM UC', type: 'REP', reg: 'OPD_UC', name: 'STM UC', payer: 'UC', spec: {}, needsRef: false,
  sheets: sheets.map(([sheet, rows]) => ({ sheet, headerRow: 12, read: { rows, rowNos: rows.map((_, i) => 13 + i), skipped: 0, errors: [] } })),
  ...o,
});
// A file as repFiles() of the file list gives it.
const file = (name, option, ref) => ({ name, option, ref: option.needsRef ? ref : undefined });
const UC_B = { payer: 'อื่น ๆ', name: 'STM UC อื่น' };
const OFC = { reg: 'OPD_OFC', payer: 'จ่ายตรง', name: 'STM OFC' };
const LGO = { reg: 'OPD_LGO', payer: 'อปท.', name: 'STM LGO' };
const GATE = 'ตรวจ REP ได้หลังนำเข้าขั้นที่ 1 แล้ว หรือกด "ข้ามขั้นที่ 1"';
// After a commit, the next payer of a register is staged and waits for the next click of "นำเข้า REP".
const NEXT_PAYER_LINE = 'ผู้จ่ายถัดไปของทะเบียนเดียวกันพร้อมนำเข้าแล้ว: OPD UC · ผู้จ่าย อื่น ๆ กด "นำเข้า REP" อีกครั้ง (ทะเบียนหนึ่งนำเข้าได้ทีละผู้จ่าย)';
const refused = (message) => new ApiError('INVALID_INPUT', message);
// After a reset or a cancel drops a register's next payer staged behind a payer imported, the result names it.
const LEFT_LINE = 'ยังไม่ได้นำเข้า: OPD UC · ผู้จ่าย อื่น ๆ (ยกเลิกแล้ว) กด "ตรวจ REP" อีกครั้งเพื่อนำเข้า';
// A promise the test settles when it wants: an answer of the fake backend waits on it.
const later = () => { let release; const p = new Promise((r) => { release = r; }); return { p, release }; };

// What the backend's REP preview says of the rows staged: every row matched.
function previewOf(rows) {
  const comp = rows.reduce((s, r) => s + r.comp, 0);
  return {
    kind: 'REP', total: rows.length, merged: 0, refs: [{ ref: 'REP1', rows: rows.length, comp }], matched: { n: rows.length, comp, cr: 0 },
    notFound: [], notFoundTotal: 0, dup: { n: 0, comp: 0 }, crMissing: { n: 0, amount: 0 }, crDup: { n: 0, amount: 0 },
    received: { refs: 0, cases: 0 }, ambiguous: { n: 0, rows: [] },
  };
}

// The fake backend: preview ({ [reg]: fields laid over previewOf }), wait ({ [action]: a promise its answers wait on }),
// fail ({ [action]: { [reg]: Error } }), onAudit (runs when audit.export is asked).
function fakeBackend(b) {
  const back = { preview: {}, wait: {}, fail: {}, onAudit: () => {}, ...b };
  const staged = new Map();
  let begun = 0;
  const fn = async (action, p) => {
    if (back.wait[action]) await back.wait[action];
    if (back.fail[action] && Object.hasOwn(back.fail[action], p.reg)) throw back.fail[action][p.reg];
    switch (action) {
      case 'ar.import.begin': { const id = `I-${p.reg}-${++begun}`; staged.set(id, { reg: p.reg, rows: [] }); return { importId: id }; }
      case 'ar.import.chunk': staged.get(p.importId).rows.push(...p.rows); return {};
      case 'ar.import.preview': { const s = staged.get(p.importId); return { ...previewOf(s.rows), ...(back.preview[s.reg] || {}) }; }
      case 'ar.import.commit': { const n = staged.get(p.importId).rows.length; return { results: n, cases: n, notFound: 0, ambiguous: 0, dup: 0, crMissing: 0 }; }
      case 'ar.import.cancel': return {};
      case 'audit.export': back.onAudit(p); return {};
      default: throw new Error(`unexpected ${action}`);
    }
  };
  return { back, fn };
}

// "step REG" for each ar.import.* call from call `from` on (chunks and previews left out)
const importsOf = (calls, from = 0) => calls.slice(from).filter(([a]) => a.startsWith('ar.import.') && !/chunk|preview/.test(a))
  .map(([a, p]) => `${a.slice('ar.import.'.length)} ${p.reg}`);

// The step mounted in a box of its own beside its message line, with the page's callbacks: files (what repFiles()
// gives), gate and busy read from `page`; `cb` replaces any callback. Records what the step told the page.
function openStep(t, { files = [], gate = '', caps = ['ar.import'], cb = {}, ...b } = {}) {
  const { back, fn } = fakeBackend(b);
  const dom = installDom({ api: fn, caps });
  t.after(() => dom.uninstall());
  dom.root.innerHTML = '<p id="h2-msg"></p><div id="h2-step"></div>';
  const $ = (s) => dom.root.querySelector(s);
  const page = { files, gate, busy: false };
  const seen = { changes: 0, committed: 0, locks: [] };
  const step = mountRepStep($('#h2-step'), {
    api, msgEl: $('#h2-msg'), getFiles: () => page.files, gate: () => page.gate, pageBusy: () => page.busy,
    lock: (on) => { seen.locks.push(on); }, onChange: () => { seen.changes++; }, onCommitted: () => { seen.committed++; },
    ...cb,
  });
  return {
    dom, back, $, page, seen, step,
    text: (s) => $(s).textContent,
    click: async (s) => { $(s).click(); await flush(); },
    imports: (from = 0) => importsOf(dom.calls, from),
    begins: () => dom.calls.filter(([a]) => a === 'ar.import.begin').map(([, p]) => p),
    // the cells of each row of the register table
    table: () => $('#h2-regs table').querySelectorAll('tbody tr').map((tr) => tr.querySelectorAll('td').map((td) => td.textContent.trim())),
  };
}

const BUTTONS = ['#h2-check', '#h2-go', '#h2-cancel', '#h2-again'];

// Every HTML the step drew: no HN of the fixtures and no 13-digit number.
function assertSafe(dom) {
  const h = dom.root.innerHTML;
  assert.ok(!h.includes('99000'), 'an HN in the HTML');
  assert.ok(!/\d{13}/.test(h), 'a 13-digit number in the HTML');
}

test('the check is off with the gate text until the gate opens', async (t) => {
  const st = openStep(t, { files: [file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]]))], gate: GATE });
  for (const id of ['h2-gate', 'h2-check', 'h2-prog', 'h2-regs', 'h2-go', 'h2-cancel', 'h2-again', 'h2-sum']) assert.ok(st.$(`#h2-step #${id}`), id);
  assert.equal(st.text('#h2-check'), 'ตรวจ REP');
  assert.equal(st.text('#h2-go'), 'นำเข้า REP');
  assert.equal(st.text('#h2-cancel'), 'ยกเลิก');
  assert.equal(st.text('#h2-again'), 'ตรวจทะเบียนที่ยังไม่สำเร็จอีกครั้ง');
  assert.equal(st.$('#h2-check').disabled, true);
  assert.equal(st.$('#h2-gate').hidden, false);
  assert.equal(st.text('#h2-gate'), GATE);
  await st.click('#h2-check');
  assert.deepEqual(st.dom.calls, []);
  st.page.gate = '';
  st.step.refresh();
  assert.equal(st.$('#h2-check').disabled, false);
  assert.equal(st.$('#h2-gate').hidden, true);
  st.page.busy = true; // another part of the page works
  st.step.refresh();
  assert.equal(st.$('#h2-check').disabled, true);
  await st.click('#h2-check');
  assert.deepEqual(st.dom.calls, []);
  st.page.busy = false;
  st.step.refresh();
  assert.equal(st.$('#h2-check').disabled, false);
  assert.equal(st.seen.changes, 0, 'refresh never calls onChange');
  assert.equal(st.step.working(), false);
});

test('rows from two files and three sheets go in one import; the table shows each register', async (t) => {
  const files = [
    file('S1.xls', opt([['ข้อมูลปกติ', [row('990001'), row('990002')]], ['ข้อมูลอุทธรณ์', [row('990003')]]])),
    file('S2.xls', opt([['ข้อมูลปกติ', [row('990004', 'REP2', 50)]]])),
    file('O1.xls', opt([['ข้อมูลปกติ', [row('990005')]]], OFC)),
  ];
  const wait = later();
  const st = openStep(t, { files, wait: { 'ar.import.preview': wait.p } });
  await st.click('#h2-check');
  // while it stages: one operation at a time, the file list locked, the progress names the register
  assert.equal(st.step.working(), true);
  assert.deepEqual(st.seen.locks, [true]);
  for (const b of BUTTONS) assert.equal(st.$(b).disabled, true, b);
  assert.equal(st.$('#h2-prog').hidden, false);
  assert.equal(st.text('#h2-prog-t'), 'ทะเบียน OPD UC (1/2) · 4 / 4 แถว');
  wait.release();
  await flush();
  assert.equal(st.step.working(), false);
  assert.deepEqual(st.seen.locks, [true, false]);
  assert.equal(st.seen.changes, 1);
  assert.equal(st.$('#h2-prog').hidden, true);
  assert.deepEqual(st.begins(), [
    { reg: 'OPD_UC', kind: 'REP', fileNames: ['S1.xls', 'S2.xls'], rowCount: 4, meta: { payer: 'UC', template: 'STM UC' } },
    { reg: 'OPD_OFC', kind: 'REP', fileNames: ['O1.xls'], rowCount: 1, meta: { payer: 'จ่ายตรง', template: 'STM OFC' } },
  ]);
  assert.equal(st.$('#h2-regs h2').textContent, 'ตรวจก่อนนำเข้า REP');
  assert.deepEqual(st.$('#h2-regs table').querySelectorAll('th').map((th) => th.textContent),
    ['ทะเบียน', 'ผู้จ่าย', 'แถว', 'จับคู่ได้', 'ไม่พบ', 'กำกวม', 'ซ้ำ', 'ซ้ำในรอบนี้', 'ยอดชดเชย (จับคู่ได้)', 'สถานะ']);
  assert.deepEqual(st.table(), [
    ['OPD UC', 'UC', '4', '4', '0', '0', '0', '0', fmtBaht(350), 'พร้อมนำเข้า'],
    ['OPD จ่ายตรง', 'จ่ายตรง', '1', '1', '0', '0', '0', '0', fmtBaht(100), 'พร้อมนำเข้า'],
  ]);
  // each register's REP preview under its own <details>
  assert.deepEqual(st.$('#h2-regs').querySelectorAll('details > summary').map((s) => s.textContent), ['OPD UC · ผู้จ่าย UC', 'OPD จ่ายตรง · ผู้จ่าย จ่ายตรง']);
  assert.equal(st.$('#h2-act').hidden, true, 'nothing to check while registers wait for the import');
  assert.equal(st.$('#h2-commit').hidden, false);
  assert.equal(st.$('#h2-retry').hidden, true);
  assertSafe(st.dom);
});

test('the ambiguous and repeated rows are named by file, sheet and row', async (t) => {
  const files = [
    file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]], ['ข้อมูลอุทธรณ์', [row('990002')]]])),
    file('S2.xls', opt([['ข้อมูลปกติ', [row('990001')]]])), // the visit and period of S1's first row: not sent
  ];
  const st = openStep(t, { files, preview: { OPD_UC: { ambiguous: { n: 1, rows: [2] } } } });
  await st.click('#h2-check');
  assert.equal(st.begins()[0].rowCount, 2);
  assert.deepEqual(st.begins()[0].fileNames, ['S1.xls']);
  const [uc] = st.table();
  assert.equal(uc[5], '1'); // กำกวม
  assert.equal(uc[7], '1'); // ซ้ำในรอบนี้
  const text = st.text('#h2-regs');
  assert.ok(text.includes('กำกวม 1 แถว ไม่ลงผล: S1.xls ชีต ข้อมูลอุทธรณ์ แถวที่ 13'), text);
  assert.ok(text.includes('ซ้ำในรอบนี้ 1 แถว (ไม่ส่ง): S2.xls ชีต ข้อมูลปกติ แถวที่ 13'), text);
  assert.ok(!text.includes('แถวแรก'));
  assertSafe(st.dom);
  // the backend names the first rows only: the line says so
  st.back.preview.OPD_UC = { ambiguous: { n: 150, rows: [2] } };
  await st.click('#h2-cancel');
  await st.click('#h2-check');
  assert.ok(st.text('#h2-regs').includes('กำกวม 150 แถว ไม่ลงผล: S1.xls ชีต ข้อมูลอุทธรณ์ แถวที่ 13 (แสดง 1 แถวแรก)'));
});

test('files that wait for a template pick are named above the plan as not used', async (t) => {
  const files = [file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]]))];
  const page = { idle: 2 };
  const st = openStep(t, { files, cb: { idleFiles: () => page.idle } });
  await st.click('#h2-check');
  const first = st.$('#h2-regs').firstElementChild;
  assert.ok(first.classList.contains('imp-warn'), 'above the plan');
  assert.equal(first.textContent, 'ไม่ได้ใช้ 2 ไฟล์ (ยังไม่ได้เลือกแม่แบบ)');
  assert.ok(st.$('#h2-regs table'));
  // the line is the check's: it stays as the plan is drawn again, and goes with the plan
  page.idle = 0;
  st.step.refresh();
  await st.click('#h2-go');
  assert.match(st.text('#h2-regs'), /^ไม่ได้ใช้ 2 ไฟล์/);
  await st.click('#h2-check');
  assert.doesNotMatch(st.text('#h2-regs'), /ไม่ได้ใช้/);
  // an idleFiles that throws counts none
  const st2 = openStep(t, { files, cb: { idleFiles: () => { throw new Error('page'); } } });
  await st2.click('#h2-check');
  assert.doesNotMatch(st2.text('#h2-regs'), /ไม่ได้ใช้/);
  assert.ok(st2.$('#h2-regs table'));
});

test('files that wait for a template pick are named when the check finds no rows or a missing period too', async (t) => {
  const page = { idle: 1 };
  // the only STM file waits for its pick: nothing picked to read
  const st = openStep(t, { files: [], cb: { idleFiles: () => page.idle } });
  await st.click('#h2-check');
  assert.equal(st.text('#h2-msg'), NO_ROWS_MSG);
  const first = st.$('#h2-regs').firstElementChild;
  assert.ok(first && first.classList.contains('imp-warn'), st.$('#h2-regs').innerHTML);
  assert.equal(first.textContent, 'ไม่ได้ใช้ 1 ไฟล์ (ยังไม่ได้เลือกแม่แบบ)');
  assert.equal(st.$('#h2-regs table'), null);
  assert.deepEqual(st.dom.calls, []);
  // every picked file has 0 rows
  st.page.files = [file('S1.xls', opt([['ข้อมูลปกติ', []]]))];
  page.idle = 2;
  await st.click('#h2-check');
  assert.equal(st.text('#h2-msg'), NO_ROWS_MSG);
  assert.equal(st.text('#h2-regs'), 'ไม่ได้ใช้ 2 ไฟล์ (ยังไม่ได้เลือกแม่แบบ)');
  // a period not typed
  st.page.files = [file('S1.xls', opt([['ข้อมูลปกติ', [row('990001', 'ชั่วคราว')]]], { name: 'รายเดือน', needsRef: true }), '')];
  page.idle = 1;
  await st.click('#h2-check');
  assert.equal(st.text('#h2-msg'), 'กรุณาพิมพ์เลขงวด (รายเดือน)');
  assert.equal(st.text('#h2-regs'), 'ไม่ได้ใช้ 1 ไฟล์ (ยังไม่ได้เลือกแม่แบบ)');
  assert.deepEqual(st.dom.calls, []);
  // the line is the check's: a reset (new files or a pick) drops it; no file waiting, no line
  await st.step.reset();
  assert.equal(st.$('#h2-regs').innerHTML, '');
  page.idle = 0;
  st.page.files = [];
  await st.click('#h2-check');
  assert.equal(st.$('#h2-regs').innerHTML, '');
});

test('a payer whose rows all repeat is not staged, and its repeats are named like every other repeat', async (t) => {
  const files = [
    file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]])),
    file('S3.xls', opt([['ข้อมูลปกติ', [row('990001')]], ['ข้อมูลอุทธรณ์', [row('990001')]]], UC_B)), // the visit and period of S1
  ];
  const st = openStep(t, { files });
  await st.click('#h2-check');
  assert.deepEqual(st.imports(), ['begin OPD_UC']);
  assert.equal(st.table().length, 1);
  const lines = st.$('#h2-regs').querySelectorAll('.imp-warn').map((d) => d.textContent);
  assert.ok(lines.includes('ซ้ำในรอบนี้ 2 แถว (ไม่ส่ง) ของ OPD UC · ผู้จ่าย อื่น ๆ: S3.xls ชีต ข้อมูลปกติ แถวที่ 13 · S3.xls ชีต ข้อมูลอุทธรณ์ แถวที่ 13'), lines.join('\n'));
  assertSafe(st.dom);
  // the line goes with the plan
  await st.click('#h2-cancel');
  assert.equal(st.$('#h2-regs').innerHTML, '');
});

test('a missing period stops the check before any backend call', async (t) => {
  const fixed = opt([['ข้อมูลปกติ', [row('990001', 'ชั่วคราว')]]], { name: 'รายเดือน', needsRef: true });
  const st = openStep(t, { files: [file('S1.xls', fixed, '')] });
  await st.click('#h2-check');
  assert.equal(st.text('#h2-msg'), 'กรุณาพิมพ์เลขงวด (รายเดือน)');
  assert.deepEqual(st.dom.calls, []);
  assert.equal(st.$('#h2-regs').innerHTML, '');
  assert.equal(st.step.working(), false);
  // no REP rows at all: the REP page's line, and still no backend call
  st.page.files = [];
  await st.click('#h2-check');
  assert.equal(st.text('#h2-msg'), NO_ROWS_MSG);
  assert.deepEqual(st.dom.calls, []);
  // the period typed: every row goes with it
  st.page.files = [file('S1.xls', fixed, '2569-10')];
  await st.click('#h2-check');
  assert.equal(st.text('#h2-msg'), '');
  const chunk = st.dom.calls.find(([a]) => a === 'ar.import.chunk');
  assert.deepEqual(chunk[1].rows.map((r) => r.ref), ['2569-10']);
});

test('export of not-found rows writes the audit first, then the file with file, sheet and row', async (t) => {
  const files = [file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]], ['ข้อมูลอุทธรณ์', [row('990002', 'REP1', 75)]]]))];
  const label = 'xx0002 2026-10-05 08:30'; // the backend's label: HN masked
  const st = openStep(t, { files, preview: { OPD_UC: { notFoundTotal: 1, notFound: [{ i: 1, an: label }] } } });
  await st.click('#h2-check');
  st.$('#h2-regs details > summary').click(); // the preview sits in a closed <details>
  assert.equal(st.text('#h2-export-0'), 'ส่งออก "ไม่พบรายใน IRIS"');
  // no export library: a toast, no audit, no file
  globalThis.XLSX = undefined;
  await st.click('#h2-export-0');
  assert.ok(st.dom.toasts().includes('ไม่พบไลบรารีส่งออก Excel'));
  assert.equal(st.dom.calls.filter(([a]) => a === 'audit.export').length, 0);
  // with it: the audit is written before the file
  const files2 = [];
  globalThis.XLSX = {
    utils: { aoa_to_sheet: (a) => a, book_new: () => ({ sheets: [] }), book_append_sheet: (wb, ws) => { wb.sheets.push(ws); } },
    writeFile: (wb, name) => { files2.push({ name, aoa: wb.sheets[0] }); },
  };
  let filesAtAudit = null;
  st.back.onAudit = () => { filesAtAudit = files2.length; };
  await st.click('#h2-export-0');
  assert.deepEqual(st.dom.calls.filter(([a]) => a === 'audit.export').map(([, p]) => p), [{ module: 'ar.rep', rowCount: 1, masked: true }]);
  assert.equal(filesAtAudit, 0, 'the audit comes first');
  assert.equal(files2.length, 1);
  assert.equal(files2[0].name, 'ar-opd-rep-not-found-OPD_UC-UC.xlsx');
  assert.deepEqual(files2[0].aoa, [HUB_NOT_FOUND_HEADER, ['S1.xls', 'ข้อมูลอุทธรณ์', 13, visitLabelBE(label), 'REP1', 75]]);
  assertSafe(st.dom);
});

test('a double click on the export writes one audit and one file; the step is busy meanwhile and the focus stays on the button', async (t) => {
  const files = [file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]]))];
  const st = openStep(t, { files, preview: { OPD_UC: { notFoundTotal: 1, notFound: [{ i: 0, an: 'xx0001 2026-10-05 08:30' }] } } });
  await st.click('#h2-check');
  st.$('#h2-regs details > summary').click();
  const written = [];
  globalThis.XLSX = {
    utils: { aoa_to_sheet: (a) => a, book_new: () => ({ sheets: [] }), book_append_sheet: (wb, ws) => { wb.sheets.push(ws); } },
    writeFile: (wb, name) => { written.push(name); },
  };
  const audit = later();
  st.back.wait['audit.export'] = audit.p;
  st.$('#h2-export-0').focus();
  st.$('#h2-export-0').click();
  st.$('#h2-export-0').click();
  await flush();
  assert.equal(st.step.working(), true, 'one operation at a time');
  assert.equal(st.$('#h2-go').disabled, true);
  audit.release(); await flush();
  assert.equal(st.dom.calls.filter(([a]) => a === 'audit.export').length, 1);
  assert.equal(written.length, 1);
  assert.equal(st.step.working(), false);
  assert.equal(st.dom.document.activeElement, st.$('#h2-export-0'));
});

test('commit imports every ready register, stages the next payer, and calls onCommitted', async (t) => {
  const files = [
    file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]])),
    file('S3.xls', opt([['ข้อมูลปกติ', [row('990003')]]], UC_B)),
    file('O1.xls', opt([['ข้อมูลปกติ', [row('990005')]]], OFC)),
  ];
  const st = openStep(t, { files });
  await st.click('#h2-check');
  assert.deepEqual(st.imports(), ['begin OPD_UC', 'begin OPD_OFC']);
  assert.deepEqual(st.table().map((r) => [r[1], r.at(-1)]), [['UC', 'พร้อมนำเข้า'], ['อื่น ๆ', 'รอนำเข้าผู้จ่ายก่อนหน้า'], ['จ่ายตรง', 'พร้อมนำเข้า']]);
  st.$('#h2-regs details > summary').click(); // UC's payer UC opened: it stays open when the step is drawn again
  let from = st.dom.calls.length;
  await st.click('#h2-go');
  assert.deepEqual(st.$('#h2-regs').querySelectorAll('details').map((d) => d.open), [true, false, false]);
  // both ready registers are committed; UC's next payer is staged at once, and waits for the next click
  assert.deepEqual(st.imports(from), ['commit OPD_UC', 'commit OPD_OFC', 'begin OPD_UC']);
  assert.equal(st.begins().at(-1).meta.payer, 'อื่น ๆ');
  assert.equal(st.seen.committed, 1);
  assert.deepEqual(st.table().map((r) => r.at(-1)), ['นำเข้าแล้ว', 'พร้อมนำเข้า', 'นำเข้าแล้ว']);
  const sum = st.text('#h2-sum');
  assert.ok(sum.includes('สรุปผลการนำเข้า REP'));
  assert.ok(sum.includes('OPD UC · ผู้จ่าย UC: บันทึกผล 1 รายการ · ปรับยอดทะเบียน 1 รายการ · ไม่พบใน IRIS 0 · กำกวม (ไม่ลง) 0 · ซ้ำ (ข้าม) 0'), sum);
  assert.ok(sum.includes('OPD จ่ายตรง · ผู้จ่าย จ่ายตรง: บันทึกผล 1 รายการ'), sum);
  // UC's next payer staged and waiting is not a failure: no "นำเข้าไม่ครบ" for it, the line says what to do next
  assert.ok(!sum.includes('นำเข้าไม่ครบ'), sum);
  assert.equal(st.$('#h2-sum [role="alert"]'), null);
  assert.ok(!st.dom.toasts().includes('นำเข้าแล้ว'));
  assert.equal(st.$('#h2-commit').hidden, false);
  assert.equal(st.text('#h2-msg'), NEXT_PAYER_LINE);
  from = st.dom.calls.length;
  await st.click('#h2-go');
  assert.deepEqual(st.imports(from), ['commit OPD_UC']);
  assert.equal(st.text('#h2-msg'), '');
  assert.ok(st.dom.toasts().includes('นำเข้าแล้ว'));
  assert.equal(st.seen.committed, 2);
  const sum2 = st.text('#h2-sum');
  assert.ok(!sum2.includes('นำเข้าไม่ครบ'), sum2);
  assert.ok(sum2.includes('OPD UC · ผู้จ่าย อื่น ๆ: บันทึกผล 1 รายการ'), sum2);
  assert.equal(st.$('#h2-commit').hidden, true);
  assert.equal(st.$('#h2-act').hidden, false);
  assertSafe(st.dom);
});

test('after a commit, "นำเข้าไม่ครบ" names only a stage or commit that failed', async (t) => {
  const files = [
    file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]])),
    file('S3.xls', opt([['ข้อมูลปกติ', [row('990003')]]], UC_B)),
    file('O1.xls', opt([['ข้อมูลปกติ', [row('990005')]]], OFC)),
  ];
  // the commit of UC's first payer fails: UC is not imported, its next payer still waits behind it
  const st = openStep(t, { files, fail: { 'ar.import.commit': { OPD_UC: refused('นำเข้าไม่ได้') } } });
  await st.click('#h2-check');
  await st.click('#h2-go');
  assert.deepEqual(st.table().map((r) => r.at(-1)), ['นำเข้าไม่ได้', 'รอนำเข้าผู้จ่ายก่อนหน้า', 'นำเข้าแล้ว']);
  assert.equal(st.$('#h2-sum [role="alert"]').textContent, 'นำเข้าไม่ครบ: OPD UC');
  assert.equal(st.text('#h2-msg'), '');
  // UC's first payer goes in, but its next payer's stage fails: that is a failure too
  const st2 = openStep(t, { files });
  await st2.click('#h2-check');
  st2.back.fail['ar.import.begin'] = { OPD_UC: refused('ติดงานอื่น') };
  await st2.click('#h2-go');
  assert.deepEqual(st2.table().map((r) => r.at(-1)), ['นำเข้าแล้ว', 'ติดงานอื่น', 'นำเข้าแล้ว']);
  assert.equal(st2.$('#h2-sum [role="alert"]').textContent, 'นำเข้าไม่ครบ: OPD UC');
  assert.equal(st2.text('#h2-msg'), '', 'no next payer waits for a click');
  assert.equal(st2.$('#h2-retry').hidden, false);
  // the pure result: a staged next payer is not missing, a failed one is
  const e = (o) => ({ id: o.reg + '|' + o.payer, rows: [{}], dupInRound: { n: 0, refs: [] }, preview: null, error: '', result: { results: 1, cases: 1, notFound: 0, ambiguous: 0, dup: 0 }, ...o });
  const ucDone = e({ reg: 'OPD_UC', payer: 'UC', state: 'done' });
  assert.ok(!repResultHtml([ucDone, e({ reg: 'OPD_UC', payer: 'อื่น ๆ', state: 'ready', result: null })]).includes('นำเข้าไม่ครบ'));
  assert.ok(repResultHtml([ucDone, e({ reg: 'OPD_OFC', payer: 'จ่ายตรง', state: 'commit-failed', result: null })]).includes('นำเข้าไม่ครบ: OPD จ่ายตรง'));
});

test('a register that fails can be retried alone; done registers are not touched', async (t) => {
  const files = [
    file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]])),
    file('O1.xls', opt([['ข้อมูลปกติ', [row('990005')]]], OFC)),
    file('L1.xls', opt([['ข้อมูลปกติ', [row('990007')]]], LGO)),
  ];
  const fail = { 'ar.import.begin': { OPD_LGO: refused('ติดงานอื่น') }, 'ar.import.commit': { OPD_OFC: refused('นำเข้าไม่ได้') } };
  const st = openStep(t, { files, fail });
  await st.click('#h2-check');
  assert.equal(st.table()[2].at(-1), 'ติดงานอื่น');
  assert.equal(st.$('#h2-retry').hidden, false);
  await st.click('#h2-go');
  assert.deepEqual(st.table().map((r) => r.at(-1)), ['นำเข้าแล้ว', 'นำเข้าไม่ได้', 'ติดงานอื่น']);
  assert.ok(st.text('#h2-sum').includes('นำเข้าไม่ครบ: OPD จ่ายตรง, OPD อปท.'));
  assert.equal(st.seen.committed, 1);
  const ofcStage = st.dom.calls.find(([a, p]) => a === 'ar.import.commit' && p.reg === 'OPD_OFC')[1].importId;
  delete fail['ar.import.begin'].OPD_LGO;
  delete fail['ar.import.commit'].OPD_OFC;
  const from = st.dom.calls.length;
  await st.click('#h2-again');
  // the stage OFC still holds is cancelled first; UC, done, is never touched
  assert.deepEqual(st.imports(from), ['cancel OPD_OFC', 'begin OPD_OFC', 'begin OPD_LGO']);
  assert.equal(st.dom.calls.find(([a], k) => k >= from && a === 'ar.import.cancel')[1].importId, ofcStage);
  assert.deepEqual(st.table().map((r) => r.at(-1)), ['นำเข้าแล้ว', 'พร้อมนำเข้า', 'พร้อมนำเข้า']);
  assert.equal(st.$('#h2-retry').hidden, true);
  await st.click('#h2-go');
  assert.deepEqual(st.imports(from).slice(3), ['commit OPD_OFC', 'commit OPD_LGO']);
  assert.ok(st.dom.toasts().includes('นำเข้าแล้ว'));
  const sum = st.text('#h2-sum');
  for (const line of ['OPD UC · ผู้จ่าย UC: บันทึกผล 1', 'OPD จ่ายตรง · ผู้จ่าย จ่ายตรง: บันทึกผล 1', 'OPD อปท. · ผู้จ่าย อปท.: บันทึกผล 1']) assert.ok(sum.includes(line), line);
  assertSafe(st.dom);
});

test('a failed first payer keeps the next payer of its register waiting; the retry is the way on', async (t) => {
  const files = [file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]])), file('S3.xls', opt([['ข้อมูลปกติ', [row('990003')]]], UC_B))];
  const fail = { 'ar.import.begin': { OPD_UC: refused('ติดงานอื่น') } };
  const st = openStep(t, { files, fail });
  await st.click('#h2-check');
  assert.deepEqual(st.table().map((r) => r.at(-1)), ['ติดงานอื่น', 'รอนำเข้าผู้จ่ายก่อนหน้า']);
  assert.equal(st.$('#h2-commit').hidden, true);
  assert.equal(st.$('#h2-retry').hidden, false);
  delete fail['ar.import.begin'].OPD_UC;
  await st.click('#h2-again');
  assert.deepEqual(st.table().map((r) => r.at(-1)), ['พร้อมนำเข้า', 'รอนำเข้าผู้จ่ายก่อนหน้า']);
  await st.click('#h2-go');
  assert.deepEqual(st.table().map((r) => r.at(-1)), ['นำเข้าแล้ว', 'พร้อมนำเข้า']);
  await st.click('#h2-go');
  assert.deepEqual(st.begins().map((p) => p.meta.payer), ['UC', 'UC', 'อื่น ๆ']);
  assert.ok(st.dom.toasts().includes('นำเข้าแล้ว'));
});

test('reset cancels the held stages and keeps the result of what was imported', async (t) => {
  const files = [
    file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]])),
    file('S3.xls', opt([['ข้อมูลปกติ', [row('990003')]]], UC_B)),
    file('O1.xls', opt([['ข้อมูลปกติ', [row('990005')]]], OFC)),
  ];
  const st = openStep(t, { files });
  await st.click('#h2-check');
  await st.click('#h2-go'); // UC's payer UC and OFC in; UC's payer อื่น ๆ staged
  const held = st.begins().length;
  const sum = st.$('#h2-sum').innerHTML;
  assert.ok(sum.includes('OPD UC · ผู้จ่าย UC'));
  assert.equal(st.text('#h2-msg'), NEXT_PAYER_LINE);
  const from = st.dom.calls.length, locks = st.seen.locks.length, changes = st.seen.changes;
  await st.step.reset();
  assert.deepEqual(st.imports(from), ['cancel OPD_UC']);
  assert.equal(st.dom.calls.at(-1)[1].importId, `I-OPD_UC-${held}`);
  assert.equal(st.text('#h2-msg'), '', 'nothing waits for the next click now');
  assert.equal(st.$('#h2-regs').innerHTML, '');
  assert.equal(st.$('#h2-commit').hidden, true);
  assert.equal(st.$('#h2-retry').hidden, true);
  assert.equal(st.$('#h2-act').hidden, false);
  assert.ok(st.$('#h2-sum').innerHTML.startsWith(sum), 'the result stays');
  assert.equal(st.text('#h2-left'), LEFT_LINE);
  assert.deepEqual(st.seen.locks.slice(locks), [true, false]);
  assert.equal(st.seen.changes, changes, 'the page asked for the reset: it is not told');
  assert.equal(st.step.working(), false);
  // nothing held: nothing is asked, and it still resolves
  const from2 = st.dom.calls.length;
  await st.step.reset();
  assert.equal(st.dom.calls.length, from2);
});

test('a period typed again after the check drops the plan instead of importing it', async (t) => {
  const plain = file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]]));
  const fixed = opt([['ข้อมูลปกติ', [row('990003', 'ชั่วคราว')]]], { ...UC_B, needsRef: true });
  const st = openStep(t, { files: [plain, file('S3.xls', fixed, '2569-10')] });
  await st.click('#h2-check');
  await st.click('#h2-go'); // UC's payer UC in; UC's payer อื่น ๆ staged with the period 2569-10
  const sum = st.$('#h2-sum').innerHTML;
  const staged = `I-OPD_UC-${st.begins().length}`;
  // the period box typed again: the file list only calls onChange, the step is not reset
  st.page.files = [plain, file('S3.xls', fixed, '2569-11')];
  const from = st.dom.calls.length;
  await st.click('#h2-go');
  assert.deepEqual(st.imports(from), ['cancel OPD_UC'], 'no commit of the old period');
  assert.equal(st.dom.calls.at(-1)[1].importId, staged);
  assert.equal(st.text('#h2-msg'), STALE_PLAN_MSG);
  assert.equal(st.$('#h2-regs').innerHTML, '');
  assert.equal(st.$('#h2-commit').hidden, true);
  assert.equal(st.$('#h2-act').hidden, false);
  assert.ok(st.$('#h2-sum').innerHTML.startsWith(sum), 'what went in stays in the result');
  assert.equal(st.text('#h2-left'), LEFT_LINE, 'the payer dropped with the plan is named');
  assert.equal(st.seen.committed, 1);
  assert.equal(st.step.working(), false);
  await st.click('#h2-check');
  assert.equal(st.text('#h2-msg'), '');
});

test('the retry drops the plan when the files changed after the check', async (t) => {
  const plain = file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]]));
  const fixed = opt([['ข้อมูลปกติ', [row('990005', 'ชั่วคราว')]]], { ...OFC, needsRef: true });
  const fail = { 'ar.import.begin': { OPD_OFC: refused('ติดงานอื่น') } };
  const st = openStep(t, { files: [plain, file('O1.xls', fixed, '2569-10')], fail });
  await st.click('#h2-check');
  assert.equal(st.$('#h2-retry').hidden, false);
  delete fail['ar.import.begin'].OPD_OFC;
  st.page.files = [plain, file('O1.xls', fixed, '2569-11')];
  let from = st.dom.calls.length;
  await st.click('#h2-again');
  assert.deepEqual(st.imports(from), ['cancel OPD_UC'], 'no new begin from the old rows');
  assert.equal(st.text('#h2-msg'), STALE_PLAN_MSG);
  assert.equal(st.$('#h2-regs').innerHTML, '');
  assert.equal(st.$('#h2-retry').hidden, true);
  // a file taken out of the list after the check is a change too
  await st.click('#h2-check');
  st.page.files = [plain];
  from = st.dom.calls.length;
  await st.click('#h2-go');
  assert.deepEqual(st.imports(from), ['cancel OPD_UC', 'cancel OPD_OFC']);
  assert.equal(st.text('#h2-msg'), STALE_PLAN_MSG);
});

test('the same files and periods, read again, import as checked', async (t) => {
  const fixed = opt([['ข้อมูลปกติ', [row('990001', 'ชั่วคราว')]]], { name: 'รายเดือน', needsRef: true });
  const st = openStep(t, { files: [file('S1.xls', fixed, '2569-10')] });
  await st.click('#h2-check');
  st.page.files = [file('S1.xls', fixed, ' 2569-10 ')]; // new objects; only the spaces around the period differ
  const from = st.dom.calls.length;
  await st.click('#h2-go');
  assert.deepEqual(st.imports(from), ['commit OPD_UC']);
  assert.equal(st.text('#h2-msg'), '');
  assert.ok(st.dom.toasts().includes('นำเข้าแล้ว'));
});

test('a reset asked while a check stages waits for it, then cancels what it staged', async (t) => {
  const files = [file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]])), file('O1.xls', opt([['ข้อมูลปกติ', [row('990005')]]], OFC))];
  const wait = later();
  const st = openStep(t, { files, wait: { 'ar.import.preview': wait.p } });
  await st.click('#h2-check');
  let settled = false;
  const done = st.step.reset().then(() => { settled = true; });
  await flush();
  assert.equal(settled, false);
  assert.ok(!st.imports().some((s) => s.startsWith('cancel')), 'nothing is cancelled while the check stages');
  wait.release();
  await done;
  assert.deepEqual(st.imports(), ['begin OPD_UC', 'begin OPD_OFC', 'cancel OPD_UC', 'cancel OPD_OFC']);
  assert.equal(st.$('#h2-regs').innerHTML, '');
  assert.equal(st.step.working(), false);
  assert.deepEqual(st.seen.locks, [true, false, true, false]);
});

test('a gate or pageBusy that throws reads as closed', async (t) => {
  const boom = () => { throw new Error('page'); };
  const files = [file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]]))];
  const st = openStep(t, { files, cb: { gate: boom } });
  assert.equal(st.$('#h2-check').disabled, true);
  assert.equal(st.$('#h2-gate').hidden, true);
  const st2 = openStep(t, { files, cb: { pageBusy: boom } });
  for (const b of BUTTONS) assert.equal(st2.$(b).disabled, true, b);
  await st2.click('#h2-check');
  assert.deepEqual(st2.dom.calls, []);
});

test('cancel drops the plan and the stages, and keeps the result', async (t) => {
  const files = [
    file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]])),
    file('S3.xls', opt([['ข้อมูลปกติ', [row('990003')]]], UC_B)),
    file('O1.xls', opt([['ข้อมูลปกติ', [row('990005')]]], OFC)),
  ];
  const st = openStep(t, { files, fail: { 'ar.import.cancel': { OPD_OFC: new Error('x') } } });
  await st.click('#h2-check');
  // a plan with nothing imported yet: both stages are cancelled, a refused cancel is let go
  let from = st.dom.calls.length;
  await st.click('#h2-cancel');
  assert.deepEqual(st.imports(from), ['cancel OPD_UC', 'cancel OPD_OFC']);
  assert.equal(st.$('#h2-regs').innerHTML, '');
  assert.equal(st.$('#h2-commit').hidden, true);
  assert.equal(st.$('#h2-act').hidden, false);
  assert.ok(st.dom.toasts().includes('ยกเลิกแล้ว'));
  assert.equal(st.$('#h2-left'), null, 'nothing was imported: nothing is left behind an import');
  // after a commit that left UC's next payer staged: its stage goes, what went in stays in the result
  await st.click('#h2-check');
  await st.click('#h2-go');
  const sum = st.$('#h2-sum').innerHTML;
  assert.ok(sum.includes('OPD UC · ผู้จ่าย UC'));
  assert.equal(st.text('#h2-msg'), NEXT_PAYER_LINE);
  from = st.dom.calls.length;
  const changes = st.seen.changes;
  await st.click('#h2-cancel');
  assert.deepEqual(st.imports(from), ['cancel OPD_UC']);
  assert.equal(st.text('#h2-msg'), '');
  assert.equal(st.$('#h2-regs').innerHTML, '');
  assert.ok(st.$('#h2-sum').innerHTML.startsWith(sum), 'the result stays');
  assert.equal(st.text('#h2-left'), LEFT_LINE);
  assert.equal(st.$('#h2-left').getAttribute('role'), 'status');
  assert.equal(st.seen.changes, changes + 1);
  assert.equal(st.step.working(), false);
});

test('a page callback that throws never leaves the step busy', async (t) => {
  const boom = () => { throw new Error('page'); };
  const files = [file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]]))];
  const st = openStep(t, { files, cb: { lock: boom, onChange: boom, onCommitted: boom } });
  await st.click('#h2-check');
  assert.equal(st.step.working(), false);
  assert.equal(st.$('#h2-go').disabled, false);
  assert.equal(st.text('#h2-msg'), '');
  await st.click('#h2-go');
  assert.equal(st.step.working(), false);
  assert.ok(st.dom.toasts().includes('นำเข้าแล้ว'));
  assert.equal(st.text('#h2-msg'), '');
  assert.equal(st.$('#h2-check').disabled, false);
  await st.step.reset();
  assert.equal(st.step.working(), false);
});

test('repEntriesHtml and repResultHtml escape what they draw and name each register once', () => {
  const e = (o) => ({ id: o.reg + '|' + o.payer, rows: [{}], dupInRound: { n: 0, refs: [] }, preview: null, result: null, error: '', ...o });
  const entries = [
    e({ reg: 'OPD_UC', payer: '<b>', state: 'done', result: { results: 2, cases: 1, notFound: 0, ambiguous: 0, dup: 1, capacityWarn: true } }),
    e({ reg: 'OPD_UC', payer: 'อื่น ๆ', state: 'failed', error: '<i>' }),
    e({ reg: 'OPD_UC', payer: 'ชำระเงิน', state: 'waiting' }),
  ];
  const table = repEntriesHtml(entries);
  assert.ok(table.includes('&lt;b&gt;') && table.includes('&lt;i&gt;') && !table.includes('<b>') && !table.includes('<i>'));
  assert.ok(table.includes('รอนำเข้าผู้จ่ายก่อนหน้า'));
  const res = repResultHtml(entries);
  assert.ok(res.includes('OPD UC · ผู้จ่าย &lt;b&gt;: บันทึกผล 2 รายการ · ปรับยอดทะเบียน 1 รายการ · ไม่พบใน IRIS 0 · กำกวม (ไม่ลง) 0 · ซ้ำ (ข้าม) 1'), res);
  assert.ok(res.includes('นำเข้าไม่ครบ: OPD UC<'), res);
  assert.ok(res.includes('พื้นที่เก็บข้อมูลของทะเบียน OPD UC ใกล้เต็ม ควรแยกข้อมูลไปไฟล์อื่น'));
});

test('two payers of one register export their not-found rows to two files, named by payer', async (t) => {
  const files = [file('S1.xls', opt([['ก', [row('990001')]]])), file('S3.xls', opt([['ก', [row('990003')]]], UC_B))];
  const nf = { notFoundTotal: 1, notFound: [{ i: 0, an: 'xx0001 2026-10-05 08:30' }] };
  const st = openStep(t, { files, preview: { OPD_UC: nf } });
  const names = [];
  globalThis.XLSX = {
    utils: { aoa_to_sheet: (a) => a, book_new: () => ({ sheets: [] }), book_append_sheet: (wb, ws) => { wb.sheets.push(ws); } },
    writeFile: (wb, name) => { names.push(name); },
  };
  // each preview sits in a closed <details>
  const open = (id) => st.$(`#h2-regs details[data-id="${id}"] > summary`).click();
  await st.click('#h2-check');
  open('OPD_UC|UC');
  await st.click('#h2-export-0');
  await st.click('#h2-go'); // UC in; อื่น ๆ staged
  open('OPD_UC|อื่น ๆ');
  await st.click('#h2-export-1');
  assert.deepEqual(names, ['ar-opd-rep-not-found-OPD_UC-UC.xlsx', 'ar-opd-rep-not-found-OPD_UC-อื่นๆ.xlsx']);
});

test('an entry\'s preview inside its <details> has no heading of its own; the table above is the step\'s heading', async (t) => {
  const files = [file('S1.xls', opt([['ก', [row('990001')]]]))];
  const st = openStep(t, { files });
  await st.click('#h2-check');
  assert.equal(st.$('#h2-regs').querySelectorAll('h2').length, 1);
  assert.equal(st.$('#h2-regs details h2'), null);
  assert.ok(st.$('#h2-regs details').textContent.includes('จับคู่ได้ 1 ราย'));
});

test('holds() is true only while an entry is staged and waits for its import: not before a check, not after a cancel or the import', async (t) => {
  const st = openStep(t, { files: [file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]]))] });
  assert.equal(st.step.holds(), false, 'before a check');
  await st.click('#h2-check');
  assert.equal(st.step.holds(), true, 'staged, waiting for the import');
  await st.click('#h2-cancel');
  assert.equal(st.step.holds(), false, 'after a cancel');
  await st.click('#h2-check');
  assert.equal(st.step.holds(), true);
  await st.click('#h2-go');
  assert.equal(st.step.holds(), false, 'after the import');
  assert.equal(st.seen.committed, 1);
});

test('holds() counts the next payer staged after a commit and leaves out an entry whose commit failed', async (t) => {
  const files = [
    file('S1.xls', opt([['ข้อมูลปกติ', [row('990001')]]])),
    file('S3.xls', opt([['ข้อมูลปกติ', [row('990003')]]], UC_B)),
    file('O1.xls', opt([['ข้อมูลปกติ', [row('990005')]]], OFC)),
  ];
  const st = openStep(t, { files, fail: { 'ar.import.commit': { OPD_OFC: refused('นำเข้าไม่ได้') } } });
  await st.click('#h2-check');
  assert.equal(st.step.holds(), true);
  await st.click('#h2-go');
  assert.deepEqual(st.table().map((r) => r.at(-1)), ['นำเข้าแล้ว', 'พร้อมนำเข้า', 'นำเข้าไม่ได้']);
  assert.equal(st.step.holds(), true, "UC's next payer is staged and waits for the next click");
  await st.click('#h2-go');
  assert.deepEqual(st.table().map((r) => r.at(-1)), ['นำเข้าแล้ว', 'นำเข้าแล้ว', 'นำเข้าไม่ได้']);
  assert.equal(st.step.holds(), false, 'OFC keeps its stage but waits for a retry, not for the import');
});
