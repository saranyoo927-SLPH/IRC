// PP Claim on the import hub (#/import): the PP destinations in the file list, the PP step (check, import, sync) and how
// it sits beside the AR steps, in the fake DOM with a fake backend; plus the staged-import calls of pp-import-run.js.
// Fixtures are synthetic: HN starts with 99, 13-digit numbers are built at run time (cid13).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush, xlsxFile, later, visible } from '../helpers/fake-dom.js';
import { BH, cid13 } from '../helpers/pp-data.js';
import { loadGas } from '../helpers/gas.js';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { ApiError } = await import('../../web/js/api.js');
const { mount } = await import('../../web/js/views/import-hub.js');
const {
  runPpImport, commitPpImport, cancelPpImport, PP_BUSY_TEXT, PP_IMPORT_MAX_ROWS, ppTooManyText, PP_IMPORT_RANGES_MAX, PP_TOO_MANY_FILES_TEXT,
  ppFileNote, PP_READ_FAILED_TEXT,
} = await import('../../web/js/import/pp-import-run.js');
const { CHUNK_SIZE } = await import('../../web/js/dmis/import-run.js');

const PP = ['ar.import', 'pp.import'];
// A HOSxP OPD service export: the columns of the AR setup template and the ones PP reads by name.
const HOS_HEAD = ['วันที่รับบริการ', 'เวลา', 'Visit No.', 'HN', 'ชื่อ-สกุล', 'สิทธิหลัก', 'รวมค่ารักษา', 'ชำระเงินแล้ว', 'เลขบัตร ปปช.', 'PP Fee shedule'];
const hosRow = (n, { day = 5, bh = BH.anc } = {}) => [`${String(day).padStart(2, '0')}/11/2569`, '08:30', `V99${n}`, `99${String(n).padStart(5, '0')}`,
  'ผู้ป่วยทดสอบ', n % 2 ? 'UCS' : 'OFC', 100, 0, cid13('3', 990000 + n), bh];
// n PP visits (days 1–28 of Nov 2569) and one visit that is not PP, dated 30 Nov: the file's range is 1–30 Nov.
const hos = (name = 'hos.xls', n = 2, { from = 1, size = 1000 } = {}) => xlsxFile(name,
  [HOS_HEAD, ...Array.from({ length: n }, (_, i) => hosRow(from + i, { day: ((from + i - 1) % 28) + 1 })), hosRow(9000, { day: 30, bh: '' })], { size });
// The 55-column export: no "PP Fee shedule".
const hos55 = (name = 'hos55.xls') => xlsxFile(name, [HOS_HEAD.slice(0, 8), hosRow(1).slice(0, 8)]);
const STM_HEAD = ['HN', 'วันที่', 'เวลา', 'REP', 'ยอดชดเชยทั้งสิ้น', 'PID', 'วันเข้ารักษา', 'PP'];
const stmRows = () => [['990001', '05/11/2569', '08:30', 'R1', 100, cid13('3', 990001), '05/11/2569', 360], ['990002', '06/11/2569', '09:00', 'R1', 50, '', '', 120]];
const detail = (head, rows) => [['รายงาน'], [], [], [], [], [], [], [], [], [], [], head, ...rows];
const stm = (name = 'stm.xls') => xlsxFile(name, { รายงานสรุป: [['สรุป']], ข้อมูลปกติ: detail(STM_HEAD, stmRows()) });
// An STM file of another register (its own comp column, so only that register's template fits it).
const stmOfc = (name = 'ofc.xls') => xlsxFile(name, { ข้อมูลปกติ: detail(['HN', 'วันที่', 'เวลา', 'REP', 'ชดเชยสุทธิ', 'PID', 'วันเข้ารักษา', 'PP'], stmRows()) });
const SETUP_T = { name: 'ตั้งหนี้ HOSxP', payer: '', spec: { type: 'SETUP', key: { hn: 'HN', date: 'วันที่รับบริการ', time: 'เวลา' }, right: 'สิทธิหลัก', amount: { col: 'รวมค่ารักษา' } } };
const STM_T = { name: 'STM UC OP', payer: 'UC', spec: { type: 'REP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, ref: { col: 'REP' }, comp: ['ยอดชดเชยทั้งสิ้น'] } };
const STM_OFC = { name: 'STM จ่ายตรง', payer: 'OFC', spec: { ...STM_T.spec, comp: ['ชดเชยสุทธิ'] } };
const cases = (n) => ({ counts: { cases: n, unmapped: 0 } });
const SKIP = ' · ข้าม (ไม่มีสิทธิ์)';

// The previews and commit answers of the fake backend (shapes of gas/src/PpImport.js).
const PV_VISITS = {
  kind: 'visits', rows: 2, byFy: [{ fy: 2570, rows: 2, from: '2026-11-01', to: '2026-11-30', oldInRange: 3, oldKept: 10 }],
  kinds: [{ kind: 'anc', label: 'ฝากครรภ์', count: 2 }], unknown: [{ label: 'ป้าย <b>แปลก</b>', count: 1 }],
};
const PV_STM = { kind: 'statement', rows: 2, byFy: [{ fy: 2570, newRows: 1, dupRows: 0, ppNew: 360 }], undated: { rows: 1, pp: 120 }, skipped: 0 };
const C_VISITS = { fys: [{ fy: 2570, rows: 2, added: 2, replaced: 3, dup: 0, pp: 0 }] };
const C_STM = { fys: [{ fy: 2569, rows: 1, added: 1, replaced: 0, dup: 0, pp: 360 }, { fy: 2571, rows: 1, added: 0, replaced: 0, dup: 1, pp: 0 }] };

// The page with a fake backend for the AR actions (as tests/web/import-hub-mount.test.js) and the PP actions.
// back.answers[action]: answers given once each, in order, before the usual one (an Error is thrown). back.wait[action]:
// a promise its calls wait on.
function openPage(t, b = {}) {
  const back = {
    mappings: { regs: { OPD_UC: ['UCS'], OPD_OFC: ['OFC'] } }, metas: { OPD_UC: cases(5), OPD_OFC: cases(3) },
    templates: { OPD_UC: [SETUP_T, STM_T], OPD_OFC: [STM_OFC] }, caps: PP, wait: {}, answers: {},
    previews: { visits: PV_VISITS, statement: PV_STM }, commits: { visits: C_VISITS, statement: C_STM }, ppImports: { rows: [] }, ...b,
  };
  const staged = new Map();
  let begun = 0;
  const answer = (x) => { if (x instanceof Error) throw x; return x; };
  const dom = installDom({
    caps: back.caps,
    api: async (action, p) => {
      if (back.wait[action]) await back.wait[action];
      if (back.answers[action]?.length) return answer(back.answers[action].shift());
      switch (action) {
        case 'ar.imports.list': return { imports: [] };
        case 'ar.mappings': return back.mappings;
        case 'ar.meta': return back.metas[p.reg];
        case 'ar.templates.list': return { templates: back.templates[p.reg] || [] };
        case 'ar.import.begin': { const importId = `I-${p.reg}-${++begun}`; staged.set(importId, { kind: p.kind }); return { importId }; }
        case 'ar.import.chunk': return {};
        case 'ar.import.preview': return staged.get(p.importId).kind === 'REP'
          ? { kind: 'REP', total: 1, merged: 0, refs: [], matched: { n: 1, comp: 100, cr: 0 }, notFound: [], notFoundTotal: 0, dup: { n: 0, comp: 0 },
            crMissing: { n: 0, amount: 0 }, crDup: { n: 0, amount: 0 }, received: { refs: 0, cases: 0 }, ambiguous: { n: 0, rows: [] } }
          : { total: 1, counts: { new: 1, same: 0, conflict: 0 }, byAccount: [], unmapped: [], conflictTotal: 0, conflicts: [] };
        case 'ar.import.commit': return staged.get(p.importId).kind === 'REP' ? { results: 1, cases: 1, notFound: 0, ambiguous: 0, dup: 0, crMissing: 0 }
          : { created: 1, crCreated: 0, same: 0, conflicts: 0, applied: 0 };
        case 'ar.import.cancel': return {};
        case 'pp.import.begin': { const importId = `P-${p.kind}-${++begun}`; staged.set(importId, { kind: p.kind }); return { importId }; }
        case 'pp.import.chunk': return { received: p.seq + 1 };
        case 'pp.import.preview': return back.previews[staged.get(p.importId).kind];
        case 'pp.import.commit': return back.commits[staged.get(p.importId).kind];
        case 'pp.import.cancel': return { cancelled: true };
        case 'pp.sync.run': return { runId: 'r', status: 'ok', svcRows: 1, stmRows: 1, ms: 5 };
        case 'pp.imports.list': return answer(back.ppImports);
        default: throw new Error(`unexpected ${action}`);
      }
    },
  });
  t.after(() => dom.uninstall());
  const $ = (s) => dom.root.querySelector(s);
  const rowOf = (name) => dom.root.querySelectorAll('#h-list tr.h-row').find((tr) => tr.firstElementChild.textContent === name);
  const kindOf = (id) => staged.get(id)?.kind;
  return {
    dom, back, $,
    open: async () => { await mount(dom.root); await flush(); },
    drop: async (...files) => { fire($('#h-drop'), 'drop', { dataTransfer: { files } }); await flush(); },
    click: async (s) => { $(s).click(); await flush(); },
    listed: () => dom.root.querySelectorAll('#h-list tr.h-row').map((tr) => tr.firstElementChild.textContent),
    // the "ส่งเข้า" cell of a file's row
    dest: (name) => rowOf(name).querySelectorAll('td')[3].textContent.trim().replace(/\s+/g, ' '),
    under: (name) => {
      const next = rowOf(name)?.nextElementSibling;
      return next && !next.classList.contains('h-row') ? next.textContent.replace(/\s+/g, ' ') : '';
    },
    // the PP import calls from call `from` on, short: "begin visits 3", "chunk 0 500", "preview", "commit visits", "sync 2569"
    // (the history's pp.imports.list is not one of them)
    pp: (from = 0) => dom.calls.slice(from).filter(([a]) => a.startsWith('pp.') && a !== 'pp.imports.list').map(([a, p]) => {
      if (a === 'pp.import.begin') return `begin ${p.kind} ${p.rowCount}`;
      if (a === 'pp.import.chunk') return `chunk ${p.seq} ${p.rows.length}`;
      if (a === 'pp.import.preview') return 'preview';
      if (a === 'pp.sync.run') return `sync ${p.fy}`;
      return `${a.slice('pp.import.'.length)} ${kindOf(p.importId)}`;
    }),
    params: (action, from = 0) => dom.calls.slice(from).filter(([a]) => a === action).map(([, p]) => p),
    imports: (from = 0) => dom.calls.slice(from).filter(([a]) => /^ar\.import\.(begin|commit|cancel)$/.test(a))
      .map(([a, p]) => `${a.slice('ar.import.'.length)} ${p.kind || kindOf(p.importId)} ${p.reg}`),
    text: (s) => ($(s)?.textContent || '').replace(/\s+/g, ' ').trim(),
    lines: (s) => dom.root.querySelectorAll(`${s} li`).map((li) => li.textContent.replace(/\s+/g, ' ').trim()),
  };
}

test('user without pp.import sees "PP Claim: ทะเบียนบริการ · ข้าม (ไม่มีสิทธิ์)" and no PP step', async (t) => {
  const pg = openPage(t, { caps: ['ar.import'] });
  await pg.open();
  await pg.drop(hos(), stm(), hos55());
  assert.equal(pg.dest('hos.xls'), `ตั้งหนี้ OPD ทุกกลุ่ม, PP Claim: ทะเบียนบริการ${SKIP}`);
  assert.equal(pg.dest('stm.xls'), `REP ทะเบียน OPD UC, PP Claim: Statement${SKIP}`);
  assert.doesNotMatch(pg.under('hos55.xls'), /PP/, 'without pp.import the PP columns are not read');
  assert.equal(pg.$('#h-pp'), null);
  assert.equal(pg.$('#hp-check'), null);
  // the AR steps run as before
  await pg.click('#s-check');
  assert.deepEqual(pg.imports(), ['begin SETUP OPD_UC', 'begin SETUP OPD_OFC']);
  assert.deepEqual(pg.pp(), []);
});

test('55-column HOSxP file: "ไม่มีคอลัมน์ PP Fee shedule จึงไม่ส่งเข้า PP"; the AR setup destination still listed', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(hos55());
  assert.equal(pg.dest('hos55.xls'), 'ตั้งหนี้ OPD ทุกกลุ่ม');
  assert.match(pg.under('hos55.xls'), /ไม่มีคอลัมน์ PP Fee shedule จึงไม่ส่งเข้า PP/);
  assert.ok(visible(pg.$('#s-check')), 'step 1 takes the file');
  assert.equal(visible(pg.$('#hp-check')), false, 'nothing to send to PP: no PP card');
  // a file with every PP column goes to both
  await pg.drop(hos());
  assert.equal(pg.dest('hos.xls'), 'ตั้งหนี้ OPD ทุกกลุ่ม, PP Claim: ทะเบียนบริการ');
  assert.equal(pg.under('hos.xls'), '');
  assert.ok(visible(pg.$('#hp-check')));
  assert.equal(pg.text('#hp-files'), 'ไฟล์ที่ส่งเข้า PP — ทะเบียนบริการ: hos.xls');
});

test('only the OP UC STM goes to PP: another register\'s REP file lists no PP destination at all', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(stm(), stmOfc());
  assert.equal(pg.dest('stm.xls'), 'REP ทะเบียน OPD UC, PP Claim: Statement');
  assert.equal(pg.dest('ofc.xls'), 'REP ทะเบียน OPD จ่ายตรง');
  assert.equal(pg.text('#hp-files'), 'ไฟล์ที่ส่งเข้า PP — Statement: stm.xls');
  await pg.click('#hp-check');
  assert.deepEqual(pg.params('pp.import.begin').map((p) => [p.kind, p.fileNames, p.rowCount]), [['statement', ['stm.xls'], 2]]);
});

test('an OP UC STM file without a PP column is not sent to PP, and its row says so', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(xlsxFile('nopp.xls', { ข้อมูลปกติ: detail(STM_HEAD.slice(0, 6), stmRows().map((r) => r.slice(0, 6))) }));
  assert.equal(pg.dest('nopp.xls'), 'REP ทะเบียน OPD UC');
  assert.match(pg.under('nopp.xls'), /ไม่พบชีต Statement ที่มีคอลัมน์ PP จึงไม่ส่งเข้า PP/);
  assert.ok(visible(pg.$('#h2-check')), 'step 2 takes the file');
  assert.equal(pg.$('#h-pp').hidden, true);
});

test('ตรวจ PP: begin → chunks of 500 → preview, summary per FY and the undated line', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(hos('hos.xls', 1201), stm());
  assert.equal(pg.$('#h-pp').hidden, false);
  assert.equal(pg.$('#h-pp').querySelector('h2').textContent, 'PP Claim');
  assert.equal(pg.$('#hp-check').textContent, 'ตรวจ PP');
  assert.equal(pg.$('#hp-check').disabled, false, 'PP does not wait for step 1');
  await pg.click('#hp-check');
  assert.deepEqual(pg.pp(), ['begin visits 1201', 'chunk 0 500', 'chunk 1 500', 'chunk 2 201', 'preview', 'begin statement 2', 'chunk 0 2', 'preview']);
  const [bv, bs] = pg.params('pp.import.begin');
  assert.deepEqual(bv, { kind: 'visits', fileNames: ['hos.xls'], rowCount: 1201, ranges: [{ from: '2026-11-01', to: '2026-11-30' }] });
  assert.deepEqual(bs, { kind: 'statement', fileNames: ['stm.xls'], rowCount: 2 });
  const [first] = pg.params('pp.import.chunk');
  assert.deepEqual(Object.keys(first.rows[0]).slice(0, 3), ['vn', 'hn', 'cid']);
  assert.equal(pg.params('pp.import.chunk')[3].rows[0].file, 'stm.xls');
  // the summary
  const sum = pg.$('#hp-sum');
  assert.deepEqual(sum.querySelectorAll('#hp-fy thead th').map((th) => th.textContent),
    ['ปีงบ', 'ครั้งบริการที่จะเก็บ', 'ช่วงวันที่ที่แทนที่', 'ครั้งบริการเดิมในช่วง', 'แถว Statement ใหม่', 'แถว Statement ซ้ำ', 'ยอด PP แถวใหม่']);
  assert.deepEqual(sum.querySelectorAll('#hp-fy tbody tr').map((tr) => tr.querySelectorAll('td').map((td) => td.textContent.trim())),
    [['2570', '2', '01/11/2569 – 30/11/2569', '3', '1', '0', '฿360']]);
  const text = pg.text('#hp-sum');
  assert.ok(text.includes('ปีงบ 2570: ครั้งบริการเดิมในช่วงวันที่ 3 ครั้ง มากกว่าที่จะเก็บ 2 ครั้ง'), text);
  assert.deepEqual(sum.querySelectorAll('#hp-kinds tbody tr').map((tr) => tr.querySelectorAll('td').map((td) => td.textContent.trim())), [['ฝากครรภ์', '2']]);
  assert.ok(text.includes('ป้าย BH ที่ไม่รู้จัก: ป้าย <b>แปลก</b> (1)'), 'a label from the file is shown as text');
  assert.equal(sum.querySelector('b'), null);
  assert.ok(text.includes('แถว Statement ไม่มีวันที่ 1 แถว ยอด PP 120 บาท ไม่ถูกเก็บ'), text);
  assert.equal(visible(pg.$('#hp-check')), false);
  assert.ok(visible(pg.$('#hp-go')));
  assert.equal(pg.$('#hp-go').textContent, 'นำเข้า PP');
  assert.ok(visible(pg.$('#hp-cancel')));
  // no HN, name or ID number on the page
  const page = pg.dom.root.innerHTML;
  for (const s of ['990001', 'ผู้ป่วยทดสอบ', cid13('3', 990001)]) assert.ok(!page.includes(s), s);
});

// A PP visit the browser cannot read (here its time) is not sent; the range still replaces the stored visits in it.
const SKIPPED_LINE = 'ครั้งบริการ PP ที่อ่านไม่ได้ 1 ครั้ง ไม่ส่งเข้า PP (ข้อมูลเดิมในช่วงวันที่นี้จะถูกแทนที่)';

test('a PP visit whose time cannot be read: the file row and the PP check say it is not sent; none skipped, no line', async (t) => {
  const pg = openPage(t);
  await pg.open();
  const bad = hosRow(7, { day: 9 });
  bad[1] = 'ไม่ทราบ';
  await pg.drop(xlsxFile('bad.xls', [HOS_HEAD, hosRow(1), bad, hosRow(9000, { day: 30, bh: '' })]));
  assert.equal(pg.dest('bad.xls'), 'ตั้งหนี้ OPD ทุกกลุ่ม, PP Claim: ทะเบียนบริการ');
  assert.ok(pg.under('bad.xls').includes(SKIPPED_LINE), pg.under('bad.xls'));
  await pg.click('#hp-check');
  assert.deepEqual(pg.params('pp.import.begin').map((p) => [p.rowCount, p.ranges]), [[1, [{ from: '2026-11-05', to: '2026-11-30' }]]]);
  assert.ok(pg.text('#hp-sum').includes(SKIPPED_LINE), pg.text('#hp-sum'));
  // every PP visit read: neither place has the line
  const ok = openPage(t);
  await ok.open();
  await ok.drop(hos());
  assert.ok(!ok.under('hos.xls').includes('อ่านไม่ได้'), ok.under('hos.xls'));
  await ok.click('#hp-check');
  assert.ok(!ok.text('#hp-sum').includes('อ่านไม่ได้'), ok.text('#hp-sum'));
});

test('the check lists the unknown labels the backend sends and "และอีก n แบบ" for the rest', async (t) => {
  const pg = openPage(t, { previews: { visits: { ...PV_VISITS, unknown: [{ label: 'ก', count: 3 }, { label: 'ข', count: 1 }], unknownMore: 1234 }, statement: PV_STM } });
  await pg.open();
  await pg.drop(hos());
  await pg.click('#hp-check');
  assert.ok(pg.text('#hp-sum').includes('ป้าย BH ที่ไม่รู้จัก: ก (3), ข (1) และอีก 1,234 แบบ'), pg.text('#hp-sum'));
  // nothing more: no "และอีก"
  const one = openPage(t);
  await one.open();
  await one.drop(hos());
  await one.click('#hp-check');
  assert.ok(!one.text('#hp-sum').includes('และอีก'), one.text('#hp-sum'));
});

test('นำเข้า PP: commit visits then statement, then pp.sync.run per changed FY ascending', async (t) => {
  // the statement commit was a retry of one already done: its stored result is replayed
  const pg = openPage(t, { commits: { visits: C_VISITS, statement: { ...C_STM, replay: true } } });
  await pg.open();
  await pg.drop(hos(), stm());
  await pg.click('#hp-check');
  const from = pg.dom.calls.length;
  await pg.click('#hp-go');
  // 2571 had only repeated Statement rows: nothing changed there
  assert.deepEqual(pg.pp(from), ['commit visits', 'commit statement', 'sync 2569', 'sync 2570']);
  assert.deepEqual(pg.lines('#hp-res'), [
    'ทะเบียนบริการ ปีงบ 2570: เก็บ 2 ครั้ง · แทนที่ครั้งเดิม 3 ครั้ง',
    'Statement ปีงบ 2569: แถวใหม่ 1 · ซ้ำ 0 · ยอด PP ฿360',
    'Statement ปีงบ 2571: แถวใหม่ 0 · ซ้ำ 1 · ยอด PP ฿0',
    'ซิงก์ปีงบ 2569: สำเร็จ', 'ซิงก์ปีงบ 2570: สำเร็จ']);
  assert.equal(visible(pg.$('#hp-again')), false);
  assert.ok(visible(pg.$('#hp-check')), 'the step can check again');
  assert.equal(visible(pg.$('#hp-go')), false);
  assert.ok(pg.dom.toasts().includes('นำเข้า PP แล้ว'));
});

test('a failed sync shows "ซิงก์ใหม่"; the imported data stays and only the failed FY is synced again', async (t) => {
  const pg = openPage(t, { commits: { visits: { fys: [{ fy: 2569, rows: 1, added: 1, replaced: 0, dup: 0, pp: 0 }, { fy: 2570, rows: 1, added: 1, replaced: 0, dup: 0, pp: 0 }] }, statement: C_STM } });
  pg.back.answers['pp.sync.run'] = [{ runId: 'a', status: 'ok', svcRows: 1, stmRows: 1, ms: 1 }, new ApiError('INVALID_INPUT', 'ยังไม่มีตารางราคาของปีงบนี้')];
  await pg.open();
  await pg.drop(hos());
  await pg.click('#hp-check');
  await pg.click('#hp-go');
  assert.deepEqual(pg.pp().filter((c) => c.startsWith('sync')), ['sync 2569', 'sync 2570']);
  assert.deepEqual(pg.lines('#hp-res').slice(-2), ['ซิงก์ปีงบ 2569: สำเร็จ', 'ซิงก์ปีงบ 2570: ล้ม — ยังไม่มีตารางราคาของปีงบนี้']);
  assert.ok(visible(pg.$('#hp-again')));
  assert.equal(pg.$('#hp-again').textContent, 'ซิงก์ใหม่');
  const from = pg.dom.calls.length;
  await pg.click('#hp-again');
  assert.deepEqual(pg.pp(from), ['sync 2570'], 'no import again, only the FY that failed');
  assert.deepEqual(pg.lines('#hp-res').slice(-2), ['ซิงก์ปีงบ 2569: สำเร็จ', 'ซิงก์ปีงบ 2570: สำเร็จ']);
  assert.equal(visible(pg.$('#hp-again')), false);
  // a sync that finds another one running is shown as skipped, and can be pressed again
  const busy = openPage(t);
  busy.back.answers['pp.sync.run'] = [new ApiError('CONFLICT', 'กำลังซิงก์อยู่')];
  await busy.open();
  await busy.drop(hos());
  await busy.click('#hp-check');
  await busy.click('#hp-go');
  assert.deepEqual(busy.lines('#hp-res').slice(-1), ['ซิงก์ปีงบ 2570: ข้าม — มีการซิงก์อื่นทำงานอยู่']);
  assert.ok(visible(busy.$('#hp-again')));
});

// The waiting line of a FY that holds Statement rows but no visits yet (pp.sync.run refuses it, gas/src/PpSync.js:114).
const WAITING = 'ยังไม่ซิงก์ เพราะยังไม่มีข้อมูลรับบริการของปีงบนี้ (เก็บแถว Statement แล้ว)';

test('a Statement-only FY waits for its visits: not a failure, and no "ซิงก์ใหม่" when it is the only FY not synced', async (t) => {
  const pg = openPage(t, { commits: { visits: C_VISITS, statement: { fys: [{ fy: 2569, rows: 1, added: 1, replaced: 0, dup: 0, pp: 360 }] } } });
  pg.back.answers['pp.sync.run'] = [new ApiError('INVALID_INPUT', 'ยังไม่มีข้อมูลนำเข้าของปีงบ 2569')];
  await pg.open();
  await pg.drop(hos(), stm());
  await pg.click('#hp-check');
  await pg.click('#hp-go');
  assert.deepEqual(pg.pp().filter((c) => c.startsWith('sync')), ['sync 2569', 'sync 2570']);
  assert.deepEqual(pg.lines('#hp-res').slice(-2), [`ซิงก์ปีงบ 2569: ${WAITING}`, 'ซิงก์ปีงบ 2570: สำเร็จ']);
  assert.equal(visible(pg.$('#hp-again')), false);
});

test('a FY waiting for its visits with no Statement rows added says only that it waits', async (t) => {
  // a HOSxP file with no PP visit still sends its range: the visits stored there go, and the FY has none left
  const pg = openPage(t, { commits: { visits: { fys: [{ fy: 2569, rows: 0, added: 0, replaced: 3, dup: 0, pp: 0 }] }, statement: C_STM } });
  pg.back.answers['pp.sync.run'] = [new ApiError('INVALID_INPUT', 'ยังไม่มีข้อมูลนำเข้าของปีงบ 2569')];
  await pg.open();
  await pg.drop(hos('h.xls', 0));
  await pg.click('#hp-check');
  assert.deepEqual(pg.pp().slice(0, 2), ['begin visits 0', 'preview']);
  await pg.click('#hp-go');
  assert.deepEqual(pg.lines('#hp-res').slice(-1), ['ซิงก์ปีงบ 2569: ยังไม่ซิงก์ เพราะยังไม่มีข้อมูลรับบริการของปีงบนี้']);
  assert.equal(visible(pg.$('#hp-again')), false);
});

test('a mixed run: one FY synced, one waiting for its visits, one failing for another reason; "ซิงก์ใหม่" is for the failing one only', async (t) => {
  const pg = openPage(t, { commits: { visits: C_VISITS, statement: { fys: [{ fy: 2569, rows: 1, added: 1, replaced: 0, dup: 0, pp: 360 }, { fy: 2571, rows: 1, added: 1, replaced: 0, dup: 0, pp: 90 }] } } });
  pg.back.answers['pp.sync.run'] = [
    new ApiError('INVALID_INPUT', 'ยังไม่มีข้อมูลนำเข้าของปีงบ 2569'),
    { runId: 'b', status: 'ok', svcRows: 1, stmRows: 1, ms: 1 },
    // the same words with another code is a failure, and so is another refusal
    new ApiError('INTERNAL', 'ยังไม่มีข้อมูลนำเข้าของปีงบ 2571'),
  ];
  await pg.open();
  await pg.drop(hos(), stm());
  await pg.click('#hp-check');
  await pg.click('#hp-go');
  assert.deepEqual(pg.lines('#hp-res').slice(-3), [
    `ซิงก์ปีงบ 2569: ${WAITING}`, 'ซิงก์ปีงบ 2570: สำเร็จ', 'ซิงก์ปีงบ 2571: ล้ม — ยังไม่มีข้อมูลนำเข้าของปีงบ 2571']);
  assert.ok(visible(pg.$('#hp-again')));
  const from = pg.dom.calls.length;
  pg.back.answers['pp.sync.run'] = [new ApiError('INVALID_INPUT', 'ยังไม่มีตารางราคาของปีงบนี้')];
  await pg.click('#hp-again');
  assert.deepEqual(pg.pp(from), ['sync 2571'], 'only the FY that failed, not the one waiting for its visits');
  assert.deepEqual(pg.lines('#hp-res').slice(-1), ['ซิงก์ปีงบ 2571: ล้ม — ยังไม่มีตารางราคาของปีงบนี้']);
  assert.ok(visible(pg.$('#hp-again')), 'another refusal stays a failure with its retry');
});

test('commit CONFLICT shows the busy text and keeps the check result for retry', async (t) => {
  const pg = openPage(t);
  assert.equal(PP_BUSY_TEXT, 'PP กำลังซิงก์หรือนำเข้าอยู่ ลองใหม่อีกครั้งภายหลัง');
  pg.back.answers['pp.import.commit'] = [new ApiError('CONFLICT', PP_BUSY_TEXT)];
  await pg.open();
  await pg.drop(hos(), stm());
  await pg.click('#hp-check');
  const sum = pg.text('#hp-sum');
  let from = pg.dom.calls.length;
  await pg.click('#hp-go');
  assert.deepEqual(pg.pp(from), ['commit visits'], 'never retried by itself, and nothing after it');
  assert.equal(pg.$('#hp-msg').textContent, PP_BUSY_TEXT);
  assert.equal(pg.text('#hp-sum'), sum, 'the check result stays');
  assert.ok(visible(pg.$('#hp-go')));
  assert.equal(pg.$('#hp-go').disabled, false);
  // the storage is nearly full on the statement: its own words, and the visits are not committed twice
  pg.back.answers['pp.import.commit'] = [C_VISITS, new ApiError('CONFLICT', 'ที่เก็บข้อมูล PP ใกล้เต็ม แจ้งผู้ดูแลระบบ')];
  from = pg.dom.calls.length;
  await pg.click('#hp-go');
  assert.deepEqual(pg.pp(from), ['commit visits', 'commit statement']);
  assert.equal(pg.$('#hp-msg').textContent, 'ที่เก็บข้อมูล PP ใกล้เต็ม แจ้งผู้ดูแลระบบ');
  assert.ok(visible(pg.$('#hp-go')));
  from = pg.dom.calls.length;
  await pg.click('#hp-go');
  assert.deepEqual(pg.pp(from), ['commit statement', 'sync 2569', 'sync 2570']);
  assert.equal(pg.$('#hp-msg').textContent, '');
});

test('"ยกเลิก" after the visits went in: the Statement stage is cancelled, the visits stay and their FY waits for "ซิงก์ใหม่"', async (t) => {
  const pg = openPage(t);
  pg.back.answers['pp.import.commit'] = [C_VISITS, new ApiError('CONFLICT', PP_BUSY_TEXT)];
  await pg.open();
  await pg.drop(hos(), stm());
  await pg.click('#hp-check');
  await pg.click('#hp-go');
  const from = pg.dom.calls.length;
  await pg.click('#hp-cancel');
  assert.deepEqual(pg.pp(from), ['cancel statement']);
  assert.equal(pg.$('#hp-msg').textContent, '');
  assert.deepEqual(pg.lines('#hp-res'), ['ทะเบียนบริการ ปีงบ 2570: เก็บ 2 ครั้ง · แทนที่ครั้งเดิม 3 ครั้ง']);
  assert.ok(visible(pg.$('#hp-again')));
  await pg.click('#hp-again');
  assert.deepEqual(pg.pp(from).slice(1), ['sync 2570']);
  assert.deepEqual(pg.lines('#hp-res').slice(-1), ['ซิงก์ปีงบ 2570: สำเร็จ']);
  assert.equal(visible(pg.$('#hp-again')), false);
});

test('a PP part over 30,000 rows is refused before pp.import.begin with words that say how to split the file', async (t) => {
  const STM_OVER = 'นำเข้า Statement ได้ครั้งละไม่เกิน 30,000 แถว ให้แบ่งไฟล์ STM เป็นหลายรอบ (ประมาณ 3 เดือนต่อรอบ)';
  const VISITS_OVER = 'นำเข้าครั้งบริการได้ครั้งละไม่เกิน 30,000 แถว ให้แบ่งไฟล์ HOSxP เป็นหลายรอบ';
  const big = (name, n) => xlsxFile(name, { ข้อมูลปกติ: detail(STM_HEAD, Array.from({ length: n }, (_, i) =>
    [`99${String(i + 1).padStart(5, '0')}`, '05/11/2569', '08:30', 'R1', 100, '', '05/11/2569', 0])) });
  const pg = openPage(t);
  await pg.open();
  await pg.drop(hos(), big('stm-big.xls', 30001));
  await pg.click('#hp-check');
  assert.equal(pg.$('#hp-msg').textContent, STM_OVER);
  assert.deepEqual(pg.pp(), [], 'no part of the check reaches the backend, the visits included');
  assert.ok(visible(pg.$('#hp-check')), 'the PP check can be pressed again');

  const pg2 = openPage(t);
  await pg2.open();
  await pg2.drop(hos('hos-big.xls', 30001));
  await pg2.click('#hp-check');
  assert.equal(pg2.$('#hp-msg').textContent, VISITS_OVER);
  assert.deepEqual(pg2.pp(), []);

  // 30,000 Statement rows go through
  const pg3 = openPage(t);
  await pg3.open();
  await pg3.drop(big('stm-30k.xls', 30000));
  await pg3.click('#hp-check');
  assert.equal(pg3.pp()[0], 'begin statement 30000');
});

test('more than 20 HOSxP files for PP are refused before pp.import.begin; 20 go through', async (t) => {
  assert.equal(PP_TOO_MANY_FILES_TEXT, 'ส่งไฟล์ HOSxP เข้า PP ได้ครั้งละไม่เกิน 20 ไฟล์ ให้แบ่งนำเข้าเป็นหลายรอบ');
  const files = (n) => Array.from({ length: n }, (_, i) => hos(`h${i + 1}.xls`, 1, { from: i + 1, size: 1000 + i }));
  const pg = openPage(t);
  await pg.open();
  await pg.drop(...files(21));
  await pg.click('#hp-check');
  assert.equal(pg.$('#hp-msg').textContent, PP_TOO_MANY_FILES_TEXT);
  assert.deepEqual(pg.pp(), []);
  const ok = openPage(t);
  await ok.open();
  await ok.drop(...files(20));
  await ok.click('#hp-check');
  assert.equal(ok.params('pp.import.begin')[0].ranges.length, 20);
});

test('runPpImport refuses more than 30,000 rows without calling the backend', async () => {
  const calls = [];
  const api = async (a) => { calls.push(a); return { importId: 'P1' }; };
  const rows = Array.from({ length: 30001 }, () => ({}));
  await assert.rejects(runPpImport(api, { kind: 'statement', fileNames: ['s.xls'], rows }),
    (e) => e instanceof ApiError && e.code === 'INVALID_INPUT' && e.message === 'นำเข้า Statement ได้ครั้งละไม่เกิน 30,000 แถว ให้แบ่งไฟล์ STM เป็นหลายรอบ (ประมาณ 3 เดือนต่อรอบ)');
  await assert.rejects(runPpImport(api, { kind: 'visits', fileNames: ['h.xls'], rows, ranges: [{ from: '2026-11-01', to: '2026-11-30' }] }),
    (e) => e.message === 'นำเข้าครั้งบริการได้ครั้งละไม่เกิน 30,000 แถว ให้แบ่งไฟล์ HOSxP เป็นหลายรอบ');
  // and a visits import of more than 20 ranges (one per HOSxP file)
  const ranges = Array.from({ length: 21 }, () => ({ from: '2026-11-01', to: '2026-11-30' }));
  await assert.rejects(runPpImport(api, { kind: 'visits', fileNames: ['h.xls'], rows: [{}], ranges }),
    (e) => e instanceof ApiError && e.code === 'INVALID_INPUT' && e.message === PP_TOO_MANY_FILES_TEXT);
  assert.deepEqual(calls, []);
});

test('the PP limits and words of the page are the backend\'s', () => {
  const g = loadGas();
  assert.equal(PP_IMPORT_MAX_ROWS, g.ev('CONFIG.PP_IMPORT_MAX_ROWS'));
  for (const kind of ['visits', 'statement']) assert.equal(ppTooManyText(kind), g.ev('ppImportTooManyText_')(kind), kind);
  assert.equal(PP_BUSY_TEXT, g.ev('PP_IMPORT_BUSY'));
  assert.equal(PP_IMPORT_RANGES_MAX, g.ev('PP_IMPORT_RANGES_MAX'));
  assert.equal(PP_TOO_MANY_FILES_TEXT, g.ev('ppImportTooManyFilesText_()'));
  assert.ok(CHUNK_SIZE <= g.ev('CONFIG.PP_IMPORT_CHUNK_MAX'), 'a chunk the page sends is never refused for its size');
});

test('a file whose PP data could not be read says so under its row, when PP would take its type', () => {
  assert.equal(PP_READ_FAILED_TEXT, 'อ่านข้อมูล PP ของไฟล์นี้ไม่ได้ จึงไม่ส่งเข้า PP');
  assert.equal(ppFileNote(null, { type: 'SETUP' }, PP), PP_READ_FAILED_TEXT);
  assert.equal(ppFileNote(null, { type: 'REP', reg: 'OPD_UC' }, PP), PP_READ_FAILED_TEXT);
  // no PP destination for the type, or no pp.import (then the PP columns are not read: undefined)
  assert.equal(ppFileNote(null, { type: 'REP', reg: 'OPD_OFC' }, PP), '');
  assert.equal(ppFileNote(null, { type: 'SETUP' }, ['ar.import']), '');
  assert.equal(ppFileNote(undefined, { type: 'SETUP' }, PP), '');
});

test('a failing PP step leaves the AR steps working', async (t) => {
  const pg = openPage(t);
  pg.back.answers['pp.import.begin'] = [new ApiError('INVALID_INPUT', 'ช่วงวันที่ของไฟล์ยาวเกิน 366 วัน')];
  await pg.open();
  await pg.drop(hos(), stm());
  await pg.click('#hp-check');
  assert.equal(pg.$('#hp-msg').textContent, 'ทะเบียนบริการ: ช่วงวันที่ของไฟล์ยาวเกิน 366 วัน');
  assert.ok(visible(pg.$('#hp-check')), 'the PP check can be pressed again');
  // step 1 and step 2 run as they do without PP
  await pg.click('#s-check');
  await pg.click('#s-go');
  assert.deepEqual(pg.imports(), ['begin SETUP OPD_UC', 'begin SETUP OPD_OFC', 'commit SETUP OPD_UC', 'commit SETUP OPD_OFC']);
  assert.deepEqual(pg.listed(), ['stm.xls']);
  await pg.click('#h2-check');
  await pg.click('#h2-go');
  assert.deepEqual(pg.imports().slice(4), ['begin REP OPD_UC', 'commit REP OPD_UC']);
  assert.match(pg.$('#h2-sum').textContent, /สรุปผลการนำเข้า REP/);
  // a chunk refused after the begin: the stage is cancelled, and the row is named by its file
  const two = openPage(t);
  two.back.answers['pp.import.chunk'] = [new ApiError('INVALID_INPUT', 'แถวที่ 3: HN ไม่ถูกต้อง')];
  await two.open();
  await two.drop(hos('a.xls', 2), hos('b.xls', 2, { from: 10 }));
  await two.click('#hp-check');
  assert.deepEqual(two.pp(), ['begin visits 4', 'chunk 0 4', 'cancel visits']);
  assert.equal(two.$('#hp-msg').textContent, 'ทะเบียนบริการ: ไฟล์ b.xls ครั้งบริการที่ส่งเข้า PP ลำดับที่ 1: HN ไม่ถูกต้อง');
  assert.equal(visible(two.$('#hp-go')), false);
});

test('one operation at a time: while PP checks, the AR steps and the file list are locked, and the other way', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(hos(), stm());
  await pg.click('#h-skip');
  assert.equal(pg.$('#h2-check').disabled, false);
  const hold = later();
  pg.back.wait['pp.import.chunk'] = hold.p;
  await pg.click('#hp-check');
  assert.deepEqual(pg.pp(), ['begin visits 2', 'chunk 0 2'], 'the first chunk waits for its answer');
  assert.equal(pg.$('#s-check').disabled, true);
  assert.equal(pg.$('#h2-check').disabled, true);
  assert.equal(pg.$('#h-file').disabled, true);
  assert.ok(pg.dom.root.querySelectorAll('.h-remove').every((b) => b.disabled));
  hold.release(); await flush();
  delete pg.back.wait['pp.import.chunk'];
  assert.equal(pg.$('#s-check').disabled, false);
  assert.equal(pg.$('#h2-check').disabled, false, 'a PP check held does not shut step 2');
  assert.equal(pg.$('#h-file').disabled, false);
  // while step 2 stages, PP is locked
  const hold2 = later();
  pg.back.wait['ar.import.chunk'] = hold2.p;
  await pg.click('#h2-check');
  assert.equal(pg.$('#hp-go').disabled, true);
  assert.equal(pg.$('#hp-cancel').disabled, true);
  hold2.release(); await flush();
  assert.equal(pg.$('#hp-go').disabled, false);
});

test('while the FYs sync the page is free: the file list and the AR steps work, the PP buttons stay off', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(hos(), stm());
  await pg.click('#h-skip');
  await pg.click('#hp-check');
  const hold = later();
  pg.back.wait['pp.sync.run'] = hold.p;
  await pg.click('#hp-go');
  assert.deepEqual(pg.pp().slice(-3), ['commit visits', 'commit statement', 'sync 2569'], 'the first sync waits for its answer');
  assert.equal(pg.$('#h-file').disabled, false);
  assert.ok(pg.dom.root.querySelectorAll('.h-remove').every((b) => !b.disabled));
  assert.equal(pg.$('#s-check').disabled, false);
  assert.equal(pg.$('#h2-check').disabled, false);
  assert.equal(pg.$('#hp-check').disabled, true);
  assert.equal(pg.$('#hp-again').disabled, true);
  // a drop is listed at once (there is no PP check left to cancel), and step 1 can check
  const from = pg.dom.calls.length;
  await pg.drop(xlsxFile('more.xlsx', [['x'], [1]]));
  assert.ok(pg.listed().includes('more.xlsx'));
  assert.deepEqual(pg.pp(from), []);
  await pg.click('#s-check');
  assert.deepEqual(pg.imports(), ['begin SETUP OPD_UC', 'begin SETUP OPD_OFC']);
  hold.release(); await flush();
  delete pg.back.wait['pp.sync.run'];
  assert.deepEqual(pg.lines('#hp-sync'), ['ซิงก์ปีงบ 2569: สำเร็จ', 'ซิงก์ปีงบ 2570: สำเร็จ']);
  assert.equal(pg.$('#hp-check').disabled, false);
  assert.ok(visible(pg.$('#s-go')), 'the end of the sync leaves step 1 and its check alone');
  assert.equal(pg.$('#s-go').disabled, false);
  // "ซิงก์ใหม่" lets the page go too
  const again = openPage(t);
  again.back.answers['pp.sync.run'] = [new ApiError('INTERNAL', 'x')];
  await again.open();
  await again.drop(hos());
  await again.click('#hp-check');
  await again.click('#hp-go');
  const hold2 = later();
  again.back.wait['pp.sync.run'] = hold2.p;
  await again.click('#hp-again');
  assert.equal(again.$('#h-file').disabled, false);
  assert.equal(again.$('#s-check').disabled, false);
  assert.equal(again.$('#hp-check').disabled, true);
  hold2.release(); await flush();
  assert.deepEqual(again.lines('#hp-sync'), ['ซิงก์ปีงบ 2570: สำเร็จ']);
});

test('a changed file list cancels the PP check; "ยกเลิก" cancels it too', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(hos(), stm());
  await pg.click('#hp-check');
  let from = pg.dom.calls.length;
  await pg.drop(xlsxFile('more.xlsx', [['x'], [1]]));
  assert.deepEqual(pg.pp(from), ['cancel visits', 'cancel statement']);
  assert.equal(pg.$('#hp-sum').innerHTML, '');
  assert.ok(visible(pg.$('#hp-check')));
  await pg.click('#hp-check');
  from = pg.dom.calls.length;
  await pg.click('#hp-cancel');
  assert.deepEqual(pg.pp(from), ['cancel visits', 'cancel statement']);
  assert.ok(pg.dom.toasts().includes('ยกเลิกแล้ว'));
  assert.ok(visible(pg.$('#hp-check')));
});

test('step 1 clears the HOSxP file, then "ตรวจ PP" still sends its visits', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(hos('hos.xls', 3), stm());
  await pg.click('#s-check');
  await pg.click('#s-go');
  assert.deepEqual(pg.listed(), ['stm.xls'], 'step 1 took the setup file out of the list, as before');
  assert.equal(pg.text('#hp-files'), 'ไฟล์ที่ส่งเข้า PP — ทะเบียนบริการ: hos.xls (นำเข้าขั้นที่ 1 แล้ว) · Statement: stm.xls');
  await pg.click('#hp-check');
  assert.deepEqual(pg.params('pp.import.begin').map((p) => [p.kind, p.fileNames, p.rowCount]), [['visits', ['hos.xls'], 3], ['statement', ['stm.xls'], 2]]);
});

test('a later STM drop keeps the kept HOSxP data; a dropped file of the same name replaces it', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(hos('hos.xls', 3));
  await pg.click('#s-check');
  await pg.click('#s-go');
  assert.deepEqual(pg.listed(), []);
  await pg.drop(stm());
  assert.equal(pg.text('#hp-files'), 'ไฟล์ที่ส่งเข้า PP — ทะเบียนบริการ: hos.xls (นำเข้าขั้นที่ 1 แล้ว) · Statement: stm.xls');
  await pg.click('#hp-check');
  assert.deepEqual(pg.params('pp.import.begin').map((p) => p.rowCount), [3, 2]);
  // hos.xls again, with 5 visits: the new file replaces the kept one (and the check made before is cancelled)
  let from = pg.dom.calls.length;
  await pg.drop(hos('hos.xls', 5, { size: 2000 }));
  assert.deepEqual(pg.pp(from), ['cancel visits', 'cancel statement']);
  assert.equal(pg.text('#hp-files'), 'ไฟล์ที่ส่งเข้า PP — ทะเบียนบริการ: hos.xls · Statement: stm.xls');
  from = pg.dom.calls.length;
  await pg.click('#hp-check');
  assert.deepEqual(pg.params('pp.import.begin', from).map((p) => [p.fileNames, p.rowCount]), [[['hos.xls'], 5], [['stm.xls'], 2]]);
  // removing that file leaves no HOSxP file for PP: the kept one is gone for good
  await pg.click('#hp-cancel');
  pg.dom.root.querySelectorAll('.h-remove')[1].click(); await flush();
  assert.deepEqual(pg.listed(), ['stm.xls']);
  assert.equal(pg.text('#hp-files'), 'ไฟล์ที่ส่งเข้า PP — Statement: stm.xls');
});

test('a commit drops the kept files; so does "ยกเลิก"', async (t) => {
  const pg = openPage(t);
  await pg.open();
  await pg.drop(hos(), stm());
  await pg.click('#s-check');
  await pg.click('#s-go');
  await pg.click('#hp-check');
  await pg.click('#hp-go');
  assert.equal(pg.text('#hp-files'), 'ไฟล์ที่ส่งเข้า PP — Statement: stm.xls');
  const from = pg.dom.calls.length;
  await pg.click('#hp-check');
  assert.deepEqual(pg.pp(from).filter((c) => c.startsWith('begin')), ['begin statement 2']);
  // cancelled: the kept file goes as well
  const c = openPage(t);
  await c.open();
  await c.drop(hos());
  await c.click('#s-check');
  await c.click('#s-go');
  await c.click('#hp-check');
  await c.click('#hp-cancel');
  assert.equal(c.text('#hp-files'), 'ยังไม่มีไฟล์ที่ส่งเข้า PP');
  assert.equal(c.$('#hp-check').disabled, true);
});

test('the kept file goes once the visits are in, even when the Statement commit is refused', async (t) => {
  const pg = openPage(t);
  pg.back.answers['pp.import.commit'] = [C_VISITS, new ApiError('CONFLICT', PP_BUSY_TEXT)];
  await pg.open();
  await pg.drop(hos(), stm());
  await pg.click('#s-check');
  await pg.click('#s-go');
  await pg.click('#hp-check');
  await pg.click('#hp-go');
  assert.equal(pg.$('#hp-msg').textContent, PP_BUSY_TEXT);
  assert.equal(pg.text('#hp-files'), 'ไฟล์ที่ส่งเข้า PP — Statement: stm.xls');
  // a new check (after the list changed) sends the Statement only: the visits are not imported twice
  await pg.drop(xlsxFile('more.xlsx', [['x'], [1]]));
  const from = pg.dom.calls.length;
  await pg.click('#hp-check');
  assert.deepEqual(pg.pp(from).filter((c) => c.startsWith('begin')), ['begin statement 2']);
});

test('runPpImport: begin is not retried; a retryable chunk error is, up to `retries`; the error carries the importId', async () => {
  const calls = [];
  let chunkFails = 2;
  const api = async (action, p) => {
    calls.push(action);
    if (action === 'pp.import.begin') return { importId: 'P1' };
    if (action === 'pp.import.chunk' && chunkFails-- > 0) throw new ApiError('NETWORK', 'เครือข่ายขัดข้อง');
    if (action === 'pp.import.preview') return { kind: p.importId };
    return {};
  };
  const sleeps = [];
  const progress = [];
  const out = await runPpImport(api, { kind: 'statement', fileNames: ['s.xls'], rows: Array(501).fill({}) },
    { retries: 3, sleep: async (ms) => { sleeps.push(ms); }, onProgress: (p) => progress.push(p) });
  assert.deepEqual(out, { importId: 'P1', preview: { kind: 'P1' } });
  assert.deepEqual(calls, ['pp.import.begin', 'pp.import.chunk', 'pp.import.chunk', 'pp.import.chunk', 'pp.import.chunk', 'pp.import.preview']);
  assert.deepEqual(sleeps, [1000, 2000]);
  assert.deepEqual(progress, [{ sent: 500, total: 501 }, { sent: 501, total: 501 }]);
  // a begin refused is thrown at once
  let n = 0;
  await assert.rejects(runPpImport(async () => { n++; throw new ApiError('CONFLICT', 'x'); }, { kind: 'statement', fileNames: ['s'], rows: [{}] }, { sleep: async () => {} }), /x/);
  assert.equal(n, 1);
  // past the retries the error goes out with the importId; a visits import of 0 rows sends no chunk
  const err = await runPpImport(async (a) => { if (a === 'pp.import.begin') return { importId: 'P2' }; throw new ApiError('INTERNAL', 'y'); },
    { kind: 'statement', fileNames: ['s'], rows: [{}] }, { retries: 1, sleep: async () => {} }).catch((e) => e);
  assert.equal(err.importId, 'P2');
  const seen = [];
  await runPpImport(async (a, p) => { seen.push([a, p]); return a === 'pp.import.begin' ? { importId: 'P3' } : {}; },
    { kind: 'visits', fileNames: ['h'], rows: [], ranges: [{ from: '2026-11-01', to: '2026-11-30' }] });
  assert.deepEqual(seen.map(([a]) => a), ['pp.import.begin', 'pp.import.preview']);
  assert.deepEqual(seen[0][1], { kind: 'visits', fileNames: ['h'], rowCount: 0, ranges: [{ from: '2026-11-01', to: '2026-11-30' }] });
});

test('commitPpImport sends one commit; cancelPpImport swallows a refusal', async () => {
  const calls = [];
  const r = await commitPpImport(async (a, p) => { calls.push([a, p]); return { fys: [] }; }, 'P1');
  assert.deepEqual(r, { fys: [] });
  assert.deepEqual(calls, [['pp.import.commit', { importId: 'P1' }]]);
  await assert.rejects(commitPpImport(async () => { throw new ApiError('CONFLICT', 'z'); }, 'P1'), /z/);
  await cancelPpImport(async () => { throw new ApiError('INVALID_INPUT', 'gone'); }, 'P1');
});

const { bus } = await import('../../web/js/bus.js');
const { fmtDateTimeBE } = await import('../../web/js/format.js');

// The result's dashboard links: [fy, text, href] of each.
const dashLinks = (pg) => pg.dom.root.querySelectorAll('#hp-res a[data-pp-fy]').map((a) => [a.dataset.ppFy, a.textContent.trim(), a.getAttribute('href')]);

test('after the import, each FY synced has a link to its PP dashboard that sets the year filter without a remount', async (t) => {
  const pg = openPage(t, { commits: { visits: { fys: [{ fy: 2569, rows: 1, added: 1, replaced: 0, dup: 0, pp: 0 }, { fy: 2570, rows: 1, added: 1, replaced: 0, dup: 0, pp: 0 }] }, statement: C_STM } });
  // 2569 synced; 2570 fails, so it has no link until it syncs
  pg.back.answers['pp.sync.run'] = [{ runId: 'a', status: 'ok', svcRows: 1, stmRows: 1, ms: 1 }, new ApiError('INVALID_INPUT', 'ยังไม่มีตารางราคาของปีงบนี้')];
  await pg.open();
  await pg.drop(hos());
  await pg.click('#hp-check');
  await pg.click('#hp-go');
  assert.deepEqual(dashLinks(pg), [['2569', 'เปิดแดชบอร์ด PP ปีงบ 2569', '#/pp']]);
  // the sync lines stay as they were (the links are not list items)
  assert.deepEqual(pg.lines('#hp-res').slice(-2), ['ซิงก์ปีงบ 2569: สำเร็จ', 'ซิงก์ปีงบ 2570: ล้ม — ยังไม่มีตารางราคาของปีงบนี้']);
  await pg.click('#hp-again');
  assert.deepEqual(dashLinks(pg).map((l) => l[0]), ['2569', '2570']);
  const asked = [];
  const onAsk = (e) => asked.push(e.detail);
  bus.addEventListener('fy-select', onAsk);
  try {
    pg.dom.root.querySelector('#hp-res a[data-pp-fy="2570"]').click();
    await flush();
    assert.deepEqual(asked, [{ fy: 2570, remount: false }]);
  } finally { bus.removeEventListener('fy-select', onAsk); }
});

test('a FY waiting for its visits has no dashboard link', async (t) => {
  const pg = openPage(t, { commits: { visits: { fys: [] }, statement: { fys: [{ fy: 2569, rows: 1, added: 1, replaced: 0, dup: 0, pp: 360 }] } } });
  pg.back.answers['pp.sync.run'] = [new ApiError('INVALID_INPUT', 'ยังไม่มีข้อมูลรับบริการของปีงบ 2569')];
  await pg.open();
  await pg.drop(stm());
  await pg.click('#hp-check');
  await pg.click('#hp-go');
  assert.deepEqual(dashLinks(pg), []);
});

// pp.imports.list rows (gas/src/PpImport.js ppImportsRows_).
const PPI = (kind, at, files, added, fys = [2570]) => ({ importId: 'P' + at, kind, fys, fileNames: files, from: '', to: '', added, replaced: 0, pp: 0, by: 'clerk', at });

test('the history lists the PP imports with the AR ones, newest first, naming the FYs; it is read again after a PP import', async (t) => {
  const pg = openPage(t, { ppImports: { rows: [PPI('statement', '2026-12-24T07:20:00Z', ['stm.xls'], 594), PPI('visits', '2026-12-24T07:13:00Z', ['a.xls', 'b.xls'], 5947, [2569, 2570])] } });
  pg.back.answers['ar.imports.list'] = [{ imports: [{ import_id: 'A1', kind: 'REP', username: 'ผู้ทดสอบ', started_at: '2026-12-24T07:15:00Z', file_names: 'stm.xls', row_count: 4, state: 'done' }] }];
  await pg.open();
  assert.deepEqual(pg.params('pp.imports.list'), [{ limit: 30 }]);
  const hist = pg.dom.root.querySelectorAll('#h-hist table tbody tr').map((tr) => tr.querySelectorAll('td').map((td) => td.textContent.trim()));
  assert.deepEqual(hist, [
    [fmtDateTimeBE('2026-12-24T07:20:00Z'), 'PP Claim · ปีงบ 2570', 'Statement', 'clerk', 'stm.xls', '594', 'สำเร็จ'],
    [fmtDateTimeBE('2026-12-24T07:15:00Z'), 'OPD UC', 'REP', 'ผู้ทดสอบ', 'stm.xls', '4', 'สำเร็จ'],
    [fmtDateTimeBE('2026-12-24T07:13:00Z'), 'PP Claim · ปีงบ 2569, 2570', 'ทะเบียนบริการ', 'clerk', 'a.xls, b.xls', '5,947', 'สำเร็จ'],
  ]);
  // the file list warns only from the AR history: a file PP took before is not "imported before" into a register
  await pg.drop(xlsxFile('a.xls', [HOS_HEAD, hosRow(1)]));
  assert.ok(!pg.under('a.xls').includes('เคยนำเข้า'));
  await pg.drop(hos());
  await pg.click('#hp-check');
  const from = pg.dom.calls.length;
  await pg.click('#hp-go');
  assert.equal(pg.params('pp.imports.list', from).length, 1, 'read again after the PP commit');
});

test('a PP history that cannot be read leaves the AR history and says so; an account without pp.import never asks', async (t) => {
  const pg = openPage(t, { ppImports: new Error('x') });
  pg.back.answers['ar.imports.list'] = [{ imports: [{ import_id: 'A1', kind: 'SETUP', username: 'ผู้ทดสอบ', started_at: '2026-12-24T07:15:00Z', file_names: 'hos.xls', row_count: 4, state: 'done' }] }];
  await pg.open();
  assert.equal(pg.dom.root.querySelectorAll('#h-hist table tbody tr').length, 1);
  assert.ok(pg.text('#h-hist').includes('โหลดประวัติ PP Claim ไม่สำเร็จ'));
  const ar = openPage(t, { caps: ['ar.import'] });
  await ar.open();
  assert.deepEqual(ar.params('pp.imports.list'), []);
  assert.ok(!ar.text('#h-hist').includes('PP Claim'));
});
