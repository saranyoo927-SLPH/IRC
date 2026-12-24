// mount() of the import hub (#/import) in the fake DOM (tests/helpers/fake-dom.js), with a fake backend: the file list,
// step 1 (the all-registers OPD setup) and step 2 (REP of every register) driven together as a clerk drives them, read
// back from what the page draws and what it sends. Fixtures are synthetic: HN starts with 99, no 13-digit numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installDom, fire, flush, xlsxFile } from '../helpers/fake-dom.js';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { ApiError } = await import('../../web/js/api.js');
const { mount, hubHistoryHtml, STEP2_GATE, STEP1_HELD, REP_HELD, SETUP_PICK_GATE, SETUP_UNREAD_GATE, HUB_MAX_FILE_BYTES } = await import('../../web/js/views/import-hub.js');
const { parseHash, matchRoute } = await import('../../web/js/router.js');
const { AR_REGS } = await import('../../web/js/ar/registers.js');
const { fmtDateTimeBE } = await import('../../web/js/format.js');
const { NO_ROWS_MSG } = await import('../../web/js/ar/view-util.js');

// A HOSxP OPD service export (VN, HN and names are synthetic) and an STM file with one detail sheet and a summary sheet.
const HOS_HEAD = ['วันที่รับบริการ', 'เวลา', 'Visit No.', 'HN', 'ชื่อ-สกุล', 'สิทธิหลัก', 'รวมค่ารักษา', 'ชำระเงินแล้ว'];
const HOS = [HOS_HEAD,
  ['05/11/2569', '08:30', 'V990001', '990001', 'ผู้ป่วยทดสอบ ก', 'UCS', 100, 0],
  ['05/11/2569', '09:30', 'V990002', '990002', 'ผู้ป่วยทดสอบ ข', 'OFC', 200, 0]];
const hos = (name = 'hos.xls') => xlsxFile(name, HOS);
const STM_HEAD = ['HN', 'วันที่', 'เวลา', 'REP', 'ยอดชดเชยทั้งสิ้น'];
const STM_SHEETS = {
  รายงานสรุป: [['สรุป']],
  ข้อมูลปกติ: [['รายงาน'], [], [], [], [], [], [], [], [], [], [], STM_HEAD, ['990001', '05/11/2569', '08:30', 'R1', 100]],
};
const stm = (name = 'stm.xls') => xlsxFile(name, STM_SHEETS);
const unknown = (name = 'more.xlsx') => xlsxFile(name, [['x', 'y'], [1, 2]]);
const SETUP_T = { name: 'ตั้งหนี้ HOSxP', payer: '', spec: { type: 'SETUP', key: { hn: 'HN', date: 'วันที่รับบริการ', time: 'เวลา' }, right: 'สิทธิหลัก', amount: { col: 'รวมค่ารักษา' } } };
const STM_T = { name: 'STM UC OP', payer: 'UC', spec: { type: 'REP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, ref: { col: 'REP' }, comp: ['ยอดชดเชยทั้งสิ้น'] } };
const cases = (n) => ({ counts: { cases: n, unmapped: 0 } });
const refused = (message) => new ApiError('INVALID_INPUT', message);
// A promise the test settles when it wants: an answer of the fake backend waits on it.
const later = () => { let release; const p = new Promise((r) => { release = r; }); return { p, release }; };
// One ar.imports.list row.
const H = (kind, day, file, state = 'done') => ({ kind, started_at: `2026-12-${day}T03:00:00Z`, username: 'ผู้ทดสอบ', file_names: file, row_count: 4, state });
const HISTORY_FAILED = 'โหลดประวัติการนำเข้าไม่สำเร็จ';
const HIST_HEAD = 'ประวัติการนำเข้า (ทุกงาน)';
// Shown: neither it nor an ancestor is hidden.
const visible = (el) => { for (let n = el; n; n = n.parentElement) if (n.hidden) return false; return true; };

// The fake backend `back` may change between steps: mappings (the ar.mappings answer, or an Error), metas ({ [reg]:
// ar.meta answer }), templates ({ [reg]: saved templates }), history ({ [reg]: imports | Error }), listHolds (promises
// the next ar.imports.list calls wait on, one per call, after reading the history), wait ({ [action]: a promise its
// answers wait on }), fail ({ [action]: { [reg]: the Error that register's call throws } }). Each begin gets its own
// importId and remembers its kind, so the SETUP and REP previews and commits answer as the backend does.
function openPage(t, b = {}) {
  const back = {
    mappings: { regs: { OPD_UC: ['UCS'], OPD_OFC: ['OFC'] } }, metas: { OPD_UC: cases(5), OPD_OFC: cases(3) },
    templates: { OPD_UC: [SETUP_T, STM_T] }, history: {}, listHolds: [], wait: {}, fail: {}, caps: ['ar.import'], ...b,
  };
  const staged = new Map();
  let begun = 0;
  const answer = (x) => { if (x instanceof Error) throw x; return x; };
  const dom = installDom({
    caps: back.caps,
    api: async (action, p) => {
      if (action === 'ar.imports.list') {
        const h = back.history[p.reg];
        const hold = back.listHolds.shift();
        if (hold) await hold;
        return { imports: answer(h || []) };
      }
      if (back.wait[action]) await back.wait[action];
      if (back.fail[action] && Object.hasOwn(back.fail[action], p?.reg)) throw back.fail[action][p.reg];
      switch (action) {
        case 'ar.mappings': return answer(back.mappings);
        case 'ar.meta': return answer(back.metas[p.reg] ?? new Error('ไม่มีคำตอบ'));
        case 'ar.templates.list': return { templates: back.templates[p.reg] || [] };
        case 'ar.import.begin': {
          const importId = `I-${p.reg}-${++begun}`;
          staged.set(importId, { reg: p.reg, kind: p.kind, rows: 0 });
          return { importId };
        }
        case 'ar.import.chunk': staged.get(p.importId).rows += p.rows.length; return {};
        case 'ar.import.preview': {
          const { kind, rows: n } = staged.get(p.importId);
          if (kind === 'REP') {
            return {
              kind: 'REP', total: n, merged: 0, refs: [{ ref: 'R1', rows: n, comp: 100 * n }], matched: { n, comp: 100 * n, cr: 0 },
              notFound: [], notFoundTotal: 0, dup: { n: 0, comp: 0 }, crMissing: { n: 0, amount: 0 }, crDup: { n: 0, amount: 0 },
              received: { refs: 0, cases: 0 }, ambiguous: { n: 0, rows: [] },
            };
          }
          return { total: n, counts: { new: n, same: 0, conflict: 0 }, byAccount: [], unmapped: [], conflictTotal: 0, conflicts: [] };
        }
        case 'ar.import.commit': {
          const { kind, rows: n } = staged.get(p.importId);
          return kind === 'REP' ? { results: n, cases: n, notFound: 0, ambiguous: 0, dup: 0, crMissing: 0 }
            : { created: n, crCreated: 0, same: 0, conflicts: 0, applied: 0 };
        }
        case 'ar.import.cancel': return {};
        case 'audit.export': return {};
        default: throw new Error(`unexpected ${action}`);
      }
    },
  });
  t.after(() => dom.uninstall());
  const $ = (s) => dom.root.querySelector(s);
  const rowOf = (name) => dom.root.querySelectorAll('#h-list tr.h-row').find((tr) => tr.firstElementChild.textContent === name);
  return {
    dom, back, $,
    open: async () => { await mount(dom.root); await flush(); },
    drop: async (...files) => { fire($('#h-drop'), 'drop', { dataTransfer: { files } }); await flush(); },
    click: async (s) => { $(s).click(); await flush(); },
    // the file names in the table "ไฟล์ที่เลือก"
    listed: () => dom.root.querySelectorAll('#h-list tr.h-row').map((tr) => tr.firstElementChild.textContent),
    // the line under a file's row (its warnings), '' when there is none
    under: (name) => {
      const next = rowOf(name)?.nextElementSibling;
      return next && !next.classList.contains('h-row') ? next.textContent.replace(/\s+/g, ' ') : '';
    },
    // "step KIND REG" for each ar.import.begin, commit and cancel from call `from` on (chunks and previews left out)
    imports: (from = 0) => dom.calls.slice(from).filter(([a]) => /^ar\.import\.(begin|commit|cancel)$/.test(a))
      .map(([a, p]) => `${a.slice('ar.import.'.length)} ${p.kind || staged.get(p.importId).kind} ${p.reg}`),
    // the registers an action was asked for, from call `from` on
    asked: (action, from = 0) => dom.calls.slice(from).filter(([a]) => a === action).map(([, p]) => p.reg),
    // the cells of each row of the history table
    hist: () => $('#h-hist table').querySelectorAll('tbody tr').map((tr) => tr.querySelectorAll('td').map((td) => td.textContent.trim())),
    removeButtons: () => dom.root.querySelectorAll('.h-remove'),
    hasFocus: (s) => { const a = dom.document.activeElement; assert.ok(a === $(s), `the focus is on ${a.outerHTML.slice(0, a.outerHTML.indexOf('>') + 1)}`); },
  };
}

test('without ar.import the page says so and calls nothing', async (t) => {
  const pg = openPage(t, { caps: ['view.summary'] });
  await pg.open();
  assert.equal(pg.dom.root.textContent.trim(), 'บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้');
  assert.equal(pg.$('#h-drop'), null);
  assert.deepEqual(pg.dom.calls, []);
});

test('signed out, the page asks for a login that comes back to #/import and calls nothing', async (t) => {
  const pg = openPage(t, { caps: null });
  await pg.open();
  assert.equal(pg.$('a.btn').getAttribute('href'), '#/login?returnTo=' + encodeURIComponent('#/import'));
  assert.equal(pg.$('#h-drop'), null);
  assert.deepEqual(pg.dom.calls, []);
});

test('the page head, its cards and the file cap; nothing dropped shows neither step', async (t) => {
  const pg = openPage(t);
  await pg.open();
  assert.equal(pg.$('.phead .eyebrow').textContent, 'นำเข้าข้อมูล');
  assert.equal(pg.$('.phead h1').textContent, 'ศูนย์นำเข้าไฟล์');
  assert.equal(pg.$('.phead p').textContent, 'วางไฟล์ HOSxP และ STM ครั้งเดียว ระบบส่งเข้าทุกงานที่ใช้');
  for (const id of ['h-files', 'h-msg', 's-load', 'ar-unmapped', 's-msg', 'h-s1-wait', 's-step', 'h-skip', 'h2-msg', 'h2-step', 'h-hist']) assert.ok(pg.$(`#${id}`), id);
  const heads = pg.dom.root.querySelectorAll('h2').map((h) => h.textContent);
  for (const h of ['ขั้นที่ 1 ตั้งหนี้ OPD', 'ขั้นที่ 2 REP / Statement']) assert.ok(heads.includes(h), h);
  assert.equal(pg.$('#h-skip').textContent, 'ข้ามขั้นที่ 1');
  assert.equal(visible(pg.$('#s-step')), false);
  assert.equal(visible(pg.$('#h2-step')), false);
  assert.equal(pg.$('#h-skip').hidden, true);
  assert.equal(HUB_MAX_FILE_BYTES, 50 * 1024 * 1024);
  assert.match(pg.$('#h-drop').textContent, /ไฟล์ละไม่เกิน 50 MB/);
  await pg.drop(xlsxFile('big.xls', HOS, { size: HUB_MAX_FILE_BYTES + 1 }));
  assert.deepEqual(pg.listed(), ['big.xls']);
  assert.match(pg.$('#h-list').textContent, /ไฟล์ใหญ่เกิน 50 MB/);
  const mid = openPage(t);
  await mid.open();
  await mid.drop(xlsxFile('mid.xls', HOS, { size: 30 * 1024 * 1024 }));
  assert.deepEqual(mid.listed(), ['mid.xls']);
  assert.doesNotMatch(mid.$('#h-list').textContent, /ไฟล์ใหญ่เกิน/, 'a 30 MB file on this page is read, not rejected');
  assert.ok(visible(mid.$('#s-check')), 'and it was read: the HOSxP file went to step 1');
  assert.equal(visible(pg.$('#s-step')), false, 'a file that could not be read goes nowhere');
  assert.equal(visible(pg.$('#h2-step')), false);
});

test('step 2 waits for step 1: gate text, then open after a commit', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(hos(), stm());
  assert.deepEqual(pg.listed(), ['hos.xls', 'stm.xls']);
  assert.ok(visible(pg.$('#s-check')));
  assert.ok(visible(pg.$('#h2-check')));
  assert.equal(pg.$('#h2-check').disabled, true);
  assert.equal(pg.$('#h2-gate').hidden, false);
  assert.equal(pg.$('#h2-gate').textContent, STEP2_GATE);
  assert.equal(STEP2_GATE, 'ตรวจ REP ได้หลังนำเข้าขั้นที่ 1 แล้ว หรือกด "ข้ามขั้นที่ 1"');
  assert.equal(pg.$('#h-skip').hidden, false);
  assert.equal(pg.$('#h-skip').disabled, false);
  await pg.click('#h2-check');
  assert.deepEqual(pg.imports(), [], 'the check is off');
  await pg.click('#s-check');
  assert.deepEqual(pg.imports(), ['begin SETUP OPD_UC', 'begin SETUP OPD_OFC']);
  assert.equal(pg.$('#h2-check').disabled, true, 'staged is not imported yet');
  assert.equal(pg.$('#h2-gate').textContent, STEP1_HELD);
  await pg.click('#s-go');
  assert.deepEqual(pg.imports().slice(2), ['commit SETUP OPD_UC', 'commit SETUP OPD_OFC']);
  // every register is in: the setup file goes, the STM file stays, and step 1's result is still shown
  assert.deepEqual(pg.listed(), ['stm.xls']);
  assert.ok(visible(pg.$('#s-sum')));
  assert.match(pg.$('#s-sum').textContent, /สรุปผลการนำเข้า/);
  assert.equal(pg.$('#h2-check').disabled, false);
  assert.equal(pg.$('#h2-gate').hidden, true);
  assert.equal(pg.$('#h-skip').hidden, true);
  await pg.click('#h2-check');
  assert.deepEqual(pg.imports().slice(4), ['begin REP OPD_UC']);
  // step 2 holds its check, but step 1 is over: nothing there waits for it
  assert.ok(visible(pg.$('#h-step1')));
  assert.equal(pg.$('#h-s1-wait').hidden, true);
});

test('a CR file picked with no setup file: step 1 says the CR file needs a setup file', async (t) => {
  const CR_T = { name: 'แถว CR', payer: '', spec: { type: 'CR', key: { hn: 'HN', date: 'วันที่รับบริการ', time: 'เวลา' }, amount: { col: 'ยอด CR', factor: 1 } } };
  const pg = openPage(t, { templates: { OPD_UC: [SETUP_T, CR_T, STM_T] } });
  await pg.open();
  const note = pg.$('#h-s1-cr');
  assert.equal(note.textContent, 'ไฟล์แถว CR ต้องใช้คู่กับไฟล์ตั้งหนี้');
  assert.equal(note.hidden, true);
  await pg.drop(xlsxFile('cr.xls', [['HN', 'วันที่รับบริการ', 'เวลา', 'ยอด CR'], ['990001', '05/11/2569', '08:30', 50]]));
  assert.equal(pg.$('#h-list tr.h-row').querySelectorAll('td')[1].textContent, 'ไฟล์แถว CR');
  assert.ok(visible(pg.$('#h-step1')));
  assert.equal(visible(pg.$('#s-check')), false, 'nothing to check without a setup file');
  assert.ok(visible(note));
  await pg.drop(hos());
  assert.equal(note.hidden, true);
  assert.ok(visible(pg.$('#s-check')));
});

test('a setup file waiting for its template keeps step 2 shut and step 1 shown, until it is picked or step 1 is skipped', async (t) => {
  // the 73-column export holds every column of the 55-column one: both setup templates fit, so the clerk picks
  const SETUP_73 = { ...SETUP_T, name: 'ตั้งหนี้ HOSxP 73 คอลัมน์' };
  const pg = openPage(t, { templates: { OPD_UC: [SETUP_T, SETUP_73, STM_T] } });
  await pg.open();
  await pg.drop(hos(), stm());
  assert.equal(pg.$('#h-list tr.h-row').querySelectorAll('td')[2].querySelector('select') !== null, true);
  // the way on names both: importing step 1 (with the template picked first) or the skip
  assert.equal(SETUP_PICK_GATE, 'ตรวจ REP ได้หลังนำเข้าขั้นที่ 1 แล้ว หรือกด "ข้ามขั้นที่ 1" (ไฟล์ตั้งหนี้ที่ยังไม่ได้เลือกแม่แบบจะไม่ถูกนำเข้า: เลือกแม่แบบในตาราง "ไฟล์ที่เลือก" ก่อน)');
  assert.equal(pg.$('#h2-check').disabled, true);
  assert.equal(pg.$('#h2-gate').textContent, SETUP_PICK_GATE);
  assert.ok(visible(pg.$('#h-step1')));
  assert.ok(visible(pg.$('#h-skip')));
  await pg.click('#h2-check');
  assert.deepEqual(pg.imports(), [], 'no REP before the setup file is placed');
  // skipped: step 2 opens
  await pg.click('#h-skip');
  assert.equal(pg.$('#h2-check').disabled, false);
  assert.equal(pg.$('#h2-gate').hidden, true);
  // picked (a change of the list, so the skip no longer holds): step 2 waits for step 1 as usual
  const sel = pg.$('.h-pick');
  sel.value = '0';
  fire(sel, 'change');
  await flush();
  assert.equal(pg.$('#h2-gate').textContent, STEP2_GATE);
  assert.equal(pg.$('#h2-check').disabled, true);
  assert.ok(visible(pg.$('#s-check')));
});

test('an STM file waiting for its template is named at the REP check as not used', async (t) => {
  const STM_B = { name: 'STM สุทธิ', payer: 'UC', spec: { ...STM_T.spec, comp: ['ชดเชยสุทธิ'] } };
  const pg = openPage(t, { templates: { OPD_UC: [STM_T, STM_B], OPD_OFC: [STM_T] } });
  await pg.open();
  const net = xlsxFile('net.xls', { ข้อมูลปกติ: [['รายงาน'], [], [], [], [], [], [], [], [], [], [], ['HN', 'วันที่', 'เวลา', 'REP', 'ชดเชยสุทธิ'], ['990001', '05/11/2569', '08:30', 'R1', 100]] });
  await pg.drop(stm(), net); // stm.xls fits OPD_UC and OPD_OFC: it waits; net.xls goes to OPD_UC
  await pg.click('#h2-check');
  assert.deepEqual(pg.imports(), ['begin REP OPD_UC']);
  assert.equal(pg.$('#h2-regs').firstElementChild.textContent, 'ไม่ได้ใช้ 1 ไฟล์ (ยังไม่ได้เลือกแม่แบบ)');
});

test('the only STM file waiting for its template: step 2 shows, and its check finds no rows and names the file as not used', async (t) => {
  const pg = openPage(t, { templates: { OPD_UC: [STM_T], OPD_OFC: [STM_T] } });
  await pg.open();
  await pg.drop(stm()); // fits OPD_UC and OPD_OFC: it waits for a pick
  assert.ok(visible(pg.$('#h2-check')));
  assert.equal(pg.$('#h2-check').disabled, false);
  await pg.click('#h2-check');
  assert.deepEqual(pg.imports(), []);
  assert.equal(pg.$('#h2-msg').textContent, NO_ROWS_MSG);
  assert.equal(pg.$('#h2-regs').textContent, 'ไม่ได้ใช้ 1 ไฟล์ (ยังไม่ได้เลือกแม่แบบ)');
  // picked: the line goes with the change, and the check reads the file
  const sel = pg.$('.h-pick');
  sel.value = '0';
  fire(sel, 'change');
  await flush();
  assert.equal(pg.$('#h2-regs').textContent, '');
  await pg.click('#h2-check');
  assert.deepEqual(pg.imports(), ['begin REP OPD_UC']);
});

test('templates are asked of the registers MAPPING lists as installed, once it answers; one not installed is not "failed"', async (t) => {
  const notInstalled = new ApiError('INTERNAL', 'ยังไม่ได้ติดตั้งทะเบียน');
  const fail = { 'ar.templates.list': { OPD_LGO: notInstalled, OPD_SSS: notInstalled, OPD_OTH: notInstalled } };
  const mapping = later();
  const pg = openPage(t, { templates: { OPD_UC: [SETUP_T, STM_T], OPD_OFC: [] }, fail, wait: { 'ar.mappings': mapping.p } });
  await pg.open();
  await pg.drop(stm());
  assert.deepEqual(pg.asked('ar.templates.list'), [], 'the drop waits for MAPPING');
  assert.deepEqual(pg.listed(), []);
  mapping.release(); await flush();
  assert.deepEqual(pg.asked('ar.templates.list'), ['OPD_UC', 'OPD_OFC']);
  assert.equal(pg.$('#h-tpl-warn'), null);
  assert.equal(pg.$('#h-list tr.h-row').querySelectorAll('td')[2].textContent, 'STM UC OP', 'picked by itself');
  assert.equal(pg.$('#h2-check').disabled, false);
  // MAPPING that cannot be read: every OPD register is asked, and those that cannot answer are named
  const off = openPage(t, { mappings: new Error('ติดต่อไม่ได้'), fail });
  await off.open();
  await off.drop(stm());
  assert.deepEqual(off.asked('ar.templates.list'), ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']);
  assert.match(off.$('#h-tpl-warn').textContent, /^โหลดแม่แบบของทะเบียน OPD อปท\., OPD ประกันสังคม, OPD อื่น ๆ ไม่สำเร็จ/);
});

test('skip step 1 cancels its stages and opens step 2; a changed file list closes the gate again', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(hos(), stm());
  await pg.click('#s-check');
  const from = pg.dom.calls.length;
  pg.$('#h-skip').focus();
  await pg.click('#h-skip');
  assert.deepEqual(pg.imports(from), ['cancel SETUP OPD_UC', 'cancel SETUP OPD_OFC']);
  assert.equal(pg.$('#s-regs').innerHTML, '', "step 1's plan is dropped");
  assert.ok(pg.dom.toasts().includes('ยกเลิกแล้ว'));
  assert.deepEqual(pg.listed(), ['hos.xls', 'stm.xls'], 'the files stay');
  assert.equal(pg.$('#h-skip').hidden, true);
  assert.equal(pg.$('#h2-gate').hidden, true);
  assert.equal(pg.$('#h2-check').disabled, false);
  pg.hasFocus('#h2-check');
  await pg.click('#h2-check');
  assert.deepEqual(pg.imports(from).slice(2), ['begin REP OPD_UC']);
  // a new file: step 2's stage is cancelled and the skip no longer holds
  const at = pg.dom.calls.length;
  await pg.drop(unknown());
  assert.deepEqual(pg.imports(at), ['cancel REP OPD_UC']);
  assert.equal(pg.$('#h-skip').hidden, false);
  assert.equal(pg.$('#h2-gate').textContent, STEP2_GATE);
  assert.equal(pg.$('#h2-check').disabled, true);
});

test('with STM files only, step 2 is open at once and step 1 is hidden', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(stm());
  assert.equal(visible(pg.$('#s-step')), false);
  assert.equal(pg.$('#h-skip').hidden, true);
  assert.ok(visible(pg.$('#h2-check')));
  assert.equal(pg.$('#h2-check').disabled, false);
  assert.equal(pg.$('#h2-gate').hidden, true);
  await pg.click('#h2-check');
  assert.deepEqual(pg.imports(), ['begin REP OPD_UC']);
  await pg.click('#h2-go');
  assert.deepEqual(pg.imports(), ['begin REP OPD_UC', 'commit REP OPD_UC']);
  assert.match(pg.$('#h2-sum').textContent, /สรุปผลการนำเข้า REP/);
  assert.deepEqual(pg.listed(), ['stm.xls'], 'step 2 leaves the files in the list');
});

test('a changed file list cancels what both steps staged', async (t) => {
  // OPD_OFC's commit is refused: its stage stays held while OPD_UC is in, which opens step 2
  const pg = openPage(t, { fail: { 'ar.import.commit': { OPD_OFC: refused('มีผู้อื่นกำลังนำเข้าทะเบียนนี้') } } });
  await pg.open();
  await pg.drop(hos(), stm());
  await pg.click('#s-check');
  await pg.click('#s-go');
  assert.deepEqual(pg.listed(), ['hos.xls', 'stm.xls'], 'not every register is in: the setup file stays');
  assert.match(pg.$('#s-sum').textContent, /นำเข้าไม่ครบ/);
  assert.equal(pg.$('#h-skip').hidden, true, 'a register imported: nothing to skip');
  assert.equal(pg.$('#h2-check').disabled, false, 'a register imported opens step 2');
  await pg.click('#h2-check');
  assert.deepEqual(pg.imports().slice(-1), ['begin REP OPD_UC']);
  const from = pg.dom.calls.length;
  await pg.drop(unknown());
  assert.deepEqual(pg.imports(from), ['cancel SETUP OPD_OFC', 'cancel REP OPD_UC']);
  assert.equal(pg.$('#s-regs').innerHTML, '');
  assert.equal(pg.$('#h2-regs').innerHTML, '');
  assert.deepEqual(pg.listed(), ['hos.xls', 'stm.xls', 'more.xlsx']);
  // step 1 has to be checked again, and step 2 waits for it once more
  assert.equal(pg.$('#h2-gate').textContent, STEP2_GATE);
  assert.equal(pg.$('#h2-check').disabled, true);
  assert.equal(pg.$('#h-skip').hidden, false);
});

test('one operation at a time: while step 1 stages, step 2 and the file list are locked, and back after', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(hos(), stm());
  // while files are read, neither step can start and the skip is off
  const reading = later();
  await pg.drop({ ...unknown('slow.xlsx'), arrayBuffer: async () => { await reading.p; return { fakeSheets: { Sheet1: [['x']] } }; } });
  assert.equal(pg.$('#s-check').disabled, true);
  assert.equal(pg.$('#h-skip').disabled, true);
  reading.release(); await flush();
  assert.equal(pg.$('#s-check').disabled, false);
  assert.equal(pg.$('#h-skip').disabled, false);
  await pg.click('#h-skip'); // step 2 opens while step 1 can still be checked
  const hold = later();
  pg.back.wait['ar.import.chunk'] = hold.p;
  await pg.click('#s-check');
  assert.deepEqual(pg.imports().slice(-1), ['begin SETUP OPD_UC'], 'step 1 waits on its first chunk');
  assert.equal(pg.$('#h2-check').disabled, true);
  assert.ok(pg.removeButtons().every((x) => x.disabled));
  assert.equal(pg.$('#h-file').disabled, true);
  hold.release(); await flush();
  delete pg.back.wait['ar.import.chunk'];
  // the stage is over: the file list is back; step 2 still waits for step 1's check to be imported or cancelled
  assert.ok(pg.removeButtons().every((x) => !x.disabled));
  assert.equal(pg.$('#h-file').disabled, false);
  assert.equal(pg.$('#h2-check').disabled, true);
  await pg.click('#s-cancel');
  assert.equal(pg.$('#h2-check').disabled, false);
  // and the other way: while step 2 stages, step 1 and the file list are locked
  const hold2 = later();
  pg.back.wait['ar.import.chunk'] = hold2.p;
  await pg.click('#h2-check');
  assert.deepEqual(pg.imports().slice(-1), ['begin REP OPD_UC']);
  assert.equal(pg.$('#s-check').disabled, true);
  assert.ok(pg.removeButtons().every((x) => x.disabled));
  assert.equal(pg.$('#h-file').disabled, true);
  hold2.release(); await flush();
  assert.ok(pg.removeButtons().every((x) => !x.disabled));
  assert.equal(pg.$('#h-file').disabled, false);
  assert.equal(pg.$('#s-check').disabled, true, 'step 1 waits for the REP check to be imported or cancelled');
  await pg.click('#h2-cancel');
  assert.equal(pg.$('#s-check').disabled, false);
});

test('step 2 cannot begin while step 1 holds a check: after a skip, a new check of step 1 shuts step 2 until it is imported or cancelled', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(hos(), stm());
  await pg.click('#h-skip');
  assert.equal(pg.$('#h2-check').disabled, false);
  await pg.click('#s-check');
  assert.equal(pg.$('#h2-check').disabled, true);
  assert.equal(pg.$('#h2-gate').hidden, false);
  assert.equal(pg.$('#h2-gate').textContent, STEP1_HELD);
  assert.equal(STEP1_HELD, 'นำเข้าหรือยกเลิกขั้นที่ 1 ที่ตรวจไว้ก่อน');
  const from = pg.dom.calls.length;
  await pg.click('#h2-check');
  assert.deepEqual(pg.imports(from), [], 'no REP begin while step 1 holds its stages');
  // cancelled: step 2 opens again (the skip still holds)
  await pg.click('#s-cancel');
  assert.equal(pg.$('#h2-check').disabled, false);
  assert.equal(pg.$('#h2-gate').hidden, true);
  // checked again and imported: step 2 opens
  await pg.click('#s-check');
  assert.equal(pg.$('#h2-check').disabled, true);
  await pg.click('#s-go');
  assert.equal(pg.$('#h2-check').disabled, false);
  assert.equal(pg.$('#h2-gate').hidden, true);
  await pg.click('#h2-check');
  assert.deepEqual(pg.imports(from).slice(-1), ['begin REP OPD_UC']);
});

test('step 1 waits while step 2 holds a check: its check is off and a line says why, until the REP is imported or cancelled', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(hos(), stm());
  assert.equal(pg.$('#h-s1-wait').hidden, true);
  await pg.click('#h-skip');
  await pg.click('#h2-check');
  assert.equal(pg.$('#s-check').disabled, true);
  assert.ok(visible(pg.$('#h-s1-wait')));
  assert.equal(pg.$('#h-s1-wait').textContent, REP_HELD);
  assert.equal(REP_HELD, 'นำเข้าหรือยกเลิก REP ที่ตรวจไว้ก่อน');
  await pg.click('#h2-cancel');
  assert.equal(pg.$('#s-check').disabled, false);
  assert.equal(pg.$('#h-s1-wait').hidden, true);
  await pg.click('#h2-check');
  assert.equal(pg.$('#s-check').disabled, true);
  assert.equal(pg.$('#h-s1-wait').hidden, false);
  await pg.click('#h2-go');
  assert.equal(pg.$('#s-check').disabled, false);
  assert.equal(pg.$('#h-s1-wait').hidden, true);
  const from = pg.dom.calls.length;
  await pg.click('#s-check');
  assert.deepEqual(pg.imports(from), ['begin SETUP OPD_UC', 'begin SETUP OPD_OFC']);
});

test("step 1's retry waits while step 2 holds a check, and step 2 waits while the retry's stage holds", async (t) => {
  const pg = openPage(t, { fail: { 'ar.import.commit': { OPD_OFC: refused('มีผู้อื่นกำลังนำเข้าทะเบียนนี้') } } });
  await pg.open();
  await pg.drop(hos(), stm());
  await pg.click('#s-check');
  await pg.click('#s-go'); // OPD_UC in, OPD_OFC refused: step 2 opens and step 1 offers a retry
  assert.ok(visible(pg.$('#s-again')));
  assert.equal(pg.$('#s-again').disabled, false);
  await pg.click('#h2-check');
  assert.equal(pg.$('#s-again').disabled, true);
  assert.ok(visible(pg.$('#h-s1-wait')));
  await pg.click('#h2-cancel');
  assert.equal(pg.$('#s-again').disabled, false);
  assert.equal(pg.$('#h-s1-wait').hidden, true);
  delete pg.back.fail['ar.import.commit'];
  const from = pg.dom.calls.length;
  await pg.click('#s-again');
  assert.deepEqual(pg.imports(from), ['cancel SETUP OPD_OFC', 'begin SETUP OPD_OFC']);
  assert.equal(pg.$('#h2-gate').textContent, STEP1_HELD);
  assert.equal(pg.$('#h2-check').disabled, true);
});

test('history lists SETUP and REP of every installed register, newest first, and warns on a file imported before', async (t) => {
  const pg = openPage(t, {
    history: {
      OPD_UC: [H('SETUP', '01', 'hos-1.xls'), H('REP', '03', 'stm.xls'), H('MIGRATE', '04', 'old.xlsx')],
      OPD_OFC: [H('SETUP', '02', 'hos-2.xls', 'cancelled')],
    },
  });
  await pg.open();
  assert.deepEqual(pg.asked('ar.imports.list'), ['OPD_UC', 'OPD_OFC'], 'each installed register, in register order');
  assert.equal(pg.$('#h-hist').getAttribute('aria-busy'), null);
  assert.equal(pg.$('#h-hist h2').textContent, 'ประวัติการนำเข้า (ทุกงาน)');
  assert.deepEqual(pg.$('#h-hist table').querySelectorAll('th').map((th) => th.textContent), ['เมื่อ', 'ทะเบียน', 'ชนิด', 'ผู้นำเข้า', 'ไฟล์', 'แถว', 'ผล']);
  assert.deepEqual(pg.hist(), [
    [fmtDateTimeBE('2026-12-03T03:00:00Z'), 'OPD UC', 'REP', 'ผู้ทดสอบ', 'stm.xls', '4', 'สำเร็จ'],
    [fmtDateTimeBE('2026-12-02T03:00:00Z'), 'OPD จ่ายตรง', 'ตั้งหนี้', 'ผู้ทดสอบ', 'hos-2.xls', '4', 'ยกเลิก'],
    [fmtDateTimeBE('2026-12-01T03:00:00Z'), 'OPD UC', 'ตั้งหนี้', 'ผู้ทดสอบ', 'hos-1.xls', '4', 'สำเร็จ'],
  ]);
  // the file list reads the history: a file imported before is warned about, and can still be imported
  await pg.drop(stm(), hos());
  assert.equal(pg.under('stm.xls'), `เคยนำเข้า REP ทะเบียน OPD UC แล้วเมื่อ ${fmtDateTimeBE('2026-12-03T03:00:00Z')}`);
  assert.equal(pg.under('hos.xls'), '', 'hos.xls was never imported (hos-2.xls was cancelled anyway)');
  // after step 1's commit the history is read again, for the registers of the MAPPING read at the check
  pg.back.mappings = { regs: { OPD_UC: ['UCS'], OPD_OFC: ['OFC'], OPD_SSS: ['SSS'] } };
  pg.back.metas.OPD_SSS = cases(2);
  pg.back.history.OPD_SSS = [H('SETUP', '05', 'sss.xls')];
  await pg.click('#s-check');
  const from = pg.dom.calls.length;
  await pg.click('#s-go');
  assert.deepEqual(pg.asked('ar.imports.list', from), ['OPD_UC', 'OPD_OFC', 'OPD_SSS']);
  assert.deepEqual(pg.hist()[0].slice(1, 5), [AR_REGS.OPD_SSS.short, 'ตั้งหนี้', 'ผู้ทดสอบ', 'sss.xls']);
  // and after step 2's commit, for the registers last known
  await pg.click('#h2-check');
  const at = pg.dom.calls.length;
  await pg.click('#h2-go');
  assert.deepEqual(pg.asked('ar.imports.list', at), ['OPD_UC', 'OPD_OFC', 'OPD_SSS']);
});

test('history that no register can answer says it could not be loaded; a register that fails is left out', async (t) => {
  const pg = openPage(t, { history: { OPD_UC: new Error('x'), OPD_OFC: new Error('x') } });
  await pg.open();
  assert.equal(pg.$('#h-hist h2').textContent, HIST_HEAD);
  assert.equal(pg.$('#h-hist p').textContent.trim(), HISTORY_FAILED);
  assert.equal(pg.$('#h-hist').getAttribute('aria-busy'), null);
  // one register answers: the other is left out
  pg.back.history.OPD_OFC = [H('SETUP', '02', 'hos-2.xls')];
  await pg.drop(stm());
  await pg.click('#h2-check');
  await pg.click('#h2-go');
  assert.deepEqual(pg.hist().map((r) => r[1]), ['OPD จ่ายตรง']);
});

test('history waits on MAPPING: when it cannot be read, the history says it could not be loaded', async (t) => {
  const pg = openPage(t, { mappings: new Error('ติดต่อไม่ได้') });
  await pg.open();
  assert.deepEqual(pg.asked('ar.imports.list'), []);
  assert.equal(pg.$('#h-hist h2').textContent, HIST_HEAD);
  assert.equal(pg.$('#h-hist p').textContent.trim(), HISTORY_FAILED);
  assert.equal(pg.$('#h-hist').getAttribute('aria-busy'), null);
});

test('an older history answer never overwrites a newer one', async (t) => {
  const first = later();
  const pg = openPage(t, { history: { OPD_UC: [H('SETUP', '01', 'old.xls')] }, listHolds: [first.p] });
  await pg.open(); // the page's first history load waits on OPD_UC's answer
  assert.equal(pg.$('#h-hist').getAttribute('aria-busy'), 'true');
  pg.back.history.OPD_UC = [H('REP', '04', 'stm.xls')];
  await pg.drop(stm());
  await pg.click('#h2-check');
  await pg.click('#h2-go'); // a second load, answered at once
  assert.deepEqual(pg.hist().map((r) => r[4]), ['stm.xls']);
  first.release(); await flush();
  assert.deepEqual(pg.hist().map((r) => r[4]), ['stm.xls'], 'the first load came back late and is dropped');
  assert.equal(pg.under('stm.xls'), `เคยนำเข้า REP ทะเบียน OPD UC แล้วเมื่อ ${fmtDateTimeBE('2026-12-04T03:00:00Z')}`, 'the file list keeps the newer history');
});

test('hubHistoryHtml: newest first, the first 30, escaped; empty says so', () => {
  const list = Array.from({ length: 31 }, (_, i) => ({ ...H(i % 2 ? 'REP' : 'SETUP', String(i % 28 + 1).padStart(2, '0'), `f${i}.xls`), reg: 'OPD_UC' }));
  const out = hubHistoryHtml(list);
  assert.match(out, /แสดง 30 รายการล่าสุด/);
  assert.equal((out.match(/<tr>/g) || []).length, 31, 'a head row and 30 rows');
  assert.ok(out.indexOf('f27.xls') < out.indexOf('f26.xls'), 'newest first');
  const odd = hubHistoryHtml([{ ...H('X', '01', '<b>a</b>.xls'), reg: 'IPD_X' }]);
  assert.ok(odd.includes('&lt;b&gt;a&lt;/b&gt;.xls'));
  assert.ok(!odd.includes('<b>'));
  assert.match(odd, /<td>-<\/td><td>-<\/td>/, 'an unknown register and kind read as -');
  assert.match(hubHistoryHtml([]), /ยังไม่มีข้อมูล/);
  assert.match(hubHistoryHtml(null), /ประวัติการนำเข้า \(ทุกงาน\)/);
});

test("the manual card tells what the page asks of the clerk: the period box, the next payer, files left out, a template-load warning", async () => {
  const { default: topic } = await import('../../web/js/help/topics/ar-opd.js');
  const card = topic.pages.find((p) => p.href === '#/import');
  const text = [...card.steps, ...card.notes].join('\n');
  for (const words of [
    'งวดของแม่แบบ', // the period box of a fixed-period template
    'กด "นำเข้า REP" อีกครั้ง', // the next payer of the same register
    'ไม่ได้ใช้', // files left out while their template is not picked
    'เลือกแม่แบบในตาราง "ไฟล์ที่เลือก" ก่อน',
    'ไฟล์ HOSxP จะขึ้นว่า "ไม่รู้จัก"', // the setup templates could not be loaded
    'ยังไม่ได้นำเข้า', // a next payer dropped by a cancel
    'แถวที่มีเวลา', // the repeat rule of a row without a time
    'โหลดแม่แบบของทะเบียน', // what to do after a template-load warning
    'วางไฟล์เดิมอีกครั้ง',
    'ไม่ตรงกับเวลาใน VN (ราว 0.1%)', // spec 6.11
  ]) assert.ok(text.includes(words), words);
});

test('the page is routed at #/import', () => {
  const app = readFileSync(new URL('../../web/js/app.js', import.meta.url), 'utf8');
  const routes = [...app.matchAll(/pattern: '([^']*)', view: \(\) => import\('([^']+)'\)/g)].map((m) => ({ pattern: m[1], view: m[2] }));
  assert.equal(matchRoute(routes, parseHash('#/import').path).route.view, './views/import-hub.js');
});

test('no HN, VN, name or 13-digit number in the page', async (t) => {
  const pg = openPage(t, { history: { OPD_UC: [H('REP', '03', 'stm.xls')] } });
  await pg.open();
  const pages = [];
  const snap = () => pages.push(pg.dom.document.body.innerHTML);
  await pg.drop(hos(), stm()); snap();
  await pg.click('#s-check'); snap();
  await pg.click('#s-go'); snap();
  await pg.click('#h2-check'); snap();
  await pg.click('#h2-go'); snap();
  for (const [i, h] of pages.entries()) {
    assert.ok(!h.includes('99000'), `an HN in page ${i}`);
    assert.ok(!h.includes('V9900'), `a VN in page ${i}`);
    assert.ok(!h.includes('ผู้ป่วยทดสอบ'), `a name in page ${i}`);
    assert.ok(!/\d{13}/.test(h), `a 13-digit number in page ${i}`);
  }
});

test("step 2's retry waits while step 1 holds a check", async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(hos(), stm());
  await pg.click('#h-skip');
  pg.back.fail = { 'ar.import.begin': { OPD_UC: refused('ติดงานอื่น') } };
  await pg.click('#h2-check'); // the REP begin is refused: step 2 offers a retry and holds nothing
  assert.ok(visible(pg.$('#h2-again')));
  assert.equal(pg.$('#h2-again').disabled, false);
  pg.back.fail = {};
  await pg.click('#s-check');
  assert.equal(pg.$('#h2-again').disabled, true, 'a REP begin now would cancel the stage step 1 holds');
  await pg.click('#s-cancel');
  assert.equal(pg.$('#h2-again').disabled, false);
});

test('the skip button sits at the top of step 1, above its check and plan', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(hos(), stm());
  const kids = pg.$('#h-step1').children;
  const at = (el) => kids.indexOf(kids.find((k) => k === el || k.contains(el)));
  assert.ok(at(pg.$('#h-skip')) < at(pg.$('#s-step')), 'the skip comes before step 1\'s check');
  assert.ok(at(pg.$('#h-skip')) > at(pg.$('#s-msg')), 'and after its message line');
});

test('the history card keeps its heading while it loads', async (t) => {
  const hold = later();
  const pg = openPage(t, { listHolds: [hold.p] });
  await pg.open();
  assert.equal(pg.$('#h-hist').getAttribute('aria-busy'), 'true');
  assert.equal(pg.$('#h-hist h2').textContent, HIST_HEAD);
  hold.release();
  await flush();
  assert.equal(pg.$('#h-hist h2').textContent, HIST_HEAD);
});

test('setup templates that failed to load keep step 2 shut while a file read then is unknown, until it is dropped again or step 1 is skipped', async (t) => {
  const STM_OFC = { ...STM_T, name: 'STM OFC', payer: 'จ่ายตรง' };
  const pg = openPage(t, { templates: { OPD_UC: [SETUP_T, STM_T], OPD_OFC: [STM_OFC] }, fail: { 'ar.templates.list': { OPD_UC: new Error('down') } } });
  await pg.open();
  await pg.drop(hos(), stm());
  assert.equal(pg.$('#h-list tr.h-row').querySelectorAll('td')[1].textContent, 'ไม่รู้จัก');
  assert.ok(visible(pg.$('#h-step2')));
  assert.equal(pg.$('#h2-check').disabled, true);
  assert.equal(pg.$('#h2-gate').textContent, SETUP_UNREAD_GATE);
  assert.equal(SETUP_UNREAD_GATE, 'ตรวจ REP ได้หลังนำเข้าขั้นที่ 1 แล้ว หรือกด "ข้ามขั้นที่ 1" (โหลดแม่แบบตั้งหนี้ไม่สำเร็จ ไฟล์ที่ขึ้นว่า "ไม่รู้จัก" อาจเป็นไฟล์ตั้งหนี้: วางไฟล์นั้นอีกครั้ง)');
  assert.ok(visible(pg.$('#h-skip')));
  // the templates load again: the HOSxP file dropped again is read in its row as a setup file
  delete pg.back.fail['ar.templates.list'];
  await pg.drop(hos());
  assert.deepEqual(pg.listed(), ['hos.xls', 'stm.xls']);
  assert.equal(pg.$('#h2-gate').textContent, STEP2_GATE);
  // or skipped, while the file is still unknown
  pg.back.fail['ar.templates.list'] = { OPD_UC: new Error('down') };
  await pg.drop(unknown('u2.xlsx'));
  assert.equal(pg.$('#h2-gate').textContent, SETUP_UNREAD_GATE);
  await pg.click('#h-skip');
  assert.equal(pg.$('#h2-gate').hidden, true);
});
