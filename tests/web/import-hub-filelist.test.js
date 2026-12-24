import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush, xlsxFile } from '../helpers/fake-dom.js';

const { mountHubFiles } = await import('../../web/js/import/hub-filelist.js');
const { packSetupFiles } = await import('../../web/js/ar/setup-files.js');
const { combineRepFiles } = await import('../../web/js/import/hub-rep.js');
const { fmtDateTimeBE } = await import('../../web/js/format.js');

// Synthetic visits only: HN starts with 99, no 13-digit numbers.
const HOS_HEAD = ['วันที่รับบริการ', 'เวลา', 'Visit No.', 'HN', 'ชื่อ-สกุล', 'สิทธิหลัก', 'รวมค่ารักษา', 'ชำระเงินแล้ว'];
const HOS = [HOS_HEAD, ['05/11/2569', '08:30', 'V1', '990001', 'ผู้ป่วย ก', 'UCS', 100, 0], ['05/11/2569', '09:30', 'V2', '990002', 'ผู้ป่วย ข', 'OFC', 200, 0]];
const SETUP_T = { name: 'ตั้งหนี้ HOSxP', payer: '', spec: { type: 'SETUP', key: { hn: 'HN', date: 'วันที่รับบริการ', time: 'เวลา' }, right: 'สิทธิหลัก', amount: { col: 'รวมค่ารักษา' } } };
const CR_KEY_ONLY = { name: 'CR คงที่', payer: '', spec: { type: 'CR', key: { hn: 'HN', date: 'วันที่รับบริการ', time: 'เวลา' }, amount: { fixed: 50 } } };
const STM_T = { name: 'STM UC OP', payer: 'UC', spec: { type: 'REP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, ref: { col: 'REP' }, comp: ['ยอดชดเชยทั้งสิ้น'] } };
const FIXED_T = { name: 'ราย', payer: 'UC', spec: { ...STM_T.spec, ref: { fixed: true } } };
const CR_ROWS = [['HN', 'วันที่รับบริการ', 'เวลา'], ['990001', '05/11/2569', '08:30']];
const STM_HEAD = ['HN', 'วันที่', 'เวลา', 'REP', 'ยอดชดเชยทั้งสิ้น'];
const detail = (rows = [['990001', '05/11/2569', '08:30', 'R1', 100]]) => [['รายงาน'], [], [], [], [], [], [], [], [], [], [], STM_HEAD, ...rows];
const stm = (name, o) => xlsxFile(name, { รายงานสรุป: [['สรุป']], ข้อมูลปกติ: detail(), ข้อมูลอุทธรณ์: detail(), 'ผู้พิการ D1': detail() }, o);
const unknown = (name = 'xxx.xlsx') => xlsxFile(name, [['x', 'y'], [1, 2]]);
const MB25 = 25 * 1024 * 1024;
const FAILED = 'ทำรายการไม่สำเร็จ';
const WAIT_DROP = 'รอให้งานที่ทำอยู่เสร็จก่อน แล้ววางไฟล์อีกครั้ง';

// The hub file list mounted in a page. `templates` are the saved templates of each OPD register; a register in
// `s.down` fails its ar.templates.list; `regs` (when given) is the list's regs option, the registers installed;
// s.asked records the register of each ar.templates.list. beforeChange records its kind and waits while `s.hold` is a
// promise; it rejects while `s.fail` is set. onChange records busy() each time it runs.
function mountList(t, { templates = { OPD_UC: [SETUP_T, STM_T] }, regs } = {}) {
  const dom = installDom();
  t.after(() => dom.uninstall());
  dom.root.innerHTML = '<div id="h-files"></div><p id="h-msg"></p>';
  const s = { dom, templates, down: new Set(), hold: null, fail: false, log: [], changes: [], lists: 0, asked: [] };
  const api = async (action, p) => {
    if (action !== 'ar.templates.list') throw new Error(`unexpected ${action}`);
    s.lists++;
    s.asked.push(p.reg);
    if (s.down.has(p.reg)) throw new Error('down');
    return { templates: s.templates[p.reg] || [] };
  };
  s.box = dom.root.querySelector('#h-files');
  s.msgEl = dom.root.querySelector('#h-msg');
  s.files = mountHubFiles(s.box, {
    api, msgEl: s.msgEl, maxBytes: MB25, ...(regs ? { regs } : {}),
    onChange: () => { s.changes.push(s.files ? s.files.busy() : null); s.log.push('change'); },
    beforeChange: async (kind) => {
      s.log.push(`before:${kind}`);
      if (s.hold) await s.hold;
      if (s.fail) throw new Error('ยกเลิกไม่สำเร็จ');
    },
  });
  s.drop = (...files) => { fire(s.box.querySelector('#h-drop'), 'drop', { dataTransfer: { files } }); return flush(); };
  // [file, kind, template, destination] of each file row; a select reads as its selected option, or the placeholder
  s.rows = () => s.box.querySelectorAll('#h-list tr.h-row').map((tr) => tr.querySelectorAll('td').slice(0, 4).map((td) => {
    const sel = td.querySelector('select');
    return sel ? `[${sel.options.find((o) => o.selected)?.textContent ?? sel.options[0].textContent}]` : td.textContent.trim().replace(/\s+/g, ' ');
  }));
  s.under = (i) => {
    const tr = s.box.querySelectorAll('#h-list tr.h-row')[i];
    const next = tr?.nextElementSibling;
    return next && !next.classList.contains('h-row') ? next.textContent.replace(/\s+/g, ' ') : '';
  };
  s.pick = (i, value) => {
    const sel = s.box.querySelectorAll('#h-list tr.h-row')[i].querySelector('.h-pick');
    sel.value = String(value);
    fire(sel, 'change');
    return flush();
  };
  s.remove = (i) => { s.box.querySelectorAll('#h-list tr.h-row')[i].querySelector('.h-remove').click(); return flush(); };
  return s;
}

// A promise and the function that settles it.
function gate() {
  let open;
  const p = new Promise((r) => { open = r; });
  return { p, open };
}

test('the drop box takes many Excel files and states the cap', (t) => {
  const s = mountList(t);
  const input = s.box.querySelector('#h-file');
  assert.equal(input.getAttribute('type'), 'file');
  assert.equal(input.getAttribute('accept'), '.xlsx,.xls');
  assert.ok(input.hasAttribute('multiple'));
  assert.ok(input.classList.contains('sr-only'));
  const drop = s.box.querySelector('#h-drop');
  assert.match(drop.textContent, /ลากไฟล์มาวางที่นี่ ได้หลายไฟล์พร้อมกัน/);
  assert.match(drop.textContent, /เลือกไฟล์/);
  assert.match(drop.textContent, /ไฟล์ละไม่เกิน 25 MB ระบบอ่านไฟล์ในเบราว์เซอร์ ไม่เก็บไฟล์ไว้ที่ไหน/);
  let opened = 0;
  input.addEventListener('click', () => opened++);
  fire(drop, 'keydown', { key: 'Enter' });
  fire(drop, 'keydown', { key: ' ' });
  fire(drop, 'keydown', { key: 'a' });
  assert.equal(opened, 2);
  assert.equal(s.box.querySelector('#h-list'), null);
});

test('HOSxP, STM and an unknown file: kind, template and destination per row', async (t) => {
  const s = mountList(t);
  await s.drop(xlsxFile('hos.xls', HOS, { lastModified: 7 }), stm('stm.xls'), unknown());
  assert.deepEqual(s.box.querySelectorAll('#h-list thead th').map((th) => th.textContent.trim()), ['ไฟล์', 'ชนิด', 'แม่แบบ', 'ส่งเข้า', 'เอาออก']);
  const rows = s.rows();
  // the PP destinations need pp.import, which this account lacks
  assert.deepEqual(rows[0], ['hos.xls', 'ไฟล์ตั้งหนี้', 'ตั้งหนี้ HOSxP', 'ตั้งหนี้ OPD ทุกกลุ่ม, PP Claim: ทะเบียนบริการ · ข้าม (ไม่มีสิทธิ์)']);
  assert.deepEqual(rows[1], ['stm.xls', 'REP/Statement (3 ชีต)', 'STM UC OP', 'REP ทะเบียน OPD UC, PP Claim: Statement · ข้าม (ไม่มีสิทธิ์)']);
  assert.deepEqual(rows[2].slice(0, 3), ['xxx.xlsx', 'ไม่รู้จัก', '—']);
  assert.match(rows[2][3], /ตั้งแม่แบบที่หน้านำเข้าของงานนั้นก่อน/);
  const links = s.box.querySelectorAll('#h-list tr.h-row')[2].querySelectorAll('a');
  assert.deepEqual(links.map((a) => [a.getAttribute('href'), a.textContent]), [['#/ar/OPD/setup', 'นำเข้าตั้งหนี้ OPD'], ['#/ar/OPD_UC/rep', 'นำเข้า REP OPD']]);
  assert.equal(s.box.querySelectorAll('.h-remove').length, 3);
  assert.equal(s.files.hasSetup(), true);
  assert.equal(s.files.hasRep(), true);
  const ready = s.files.setupSource.ready();
  assert.equal(ready.length, 1);
  assert.equal(ready[0].use.type, 'SETUP');
  assert.deepEqual([ready[0].name, ready[0].lastModified, ready[0].use.name, ready[0].use.sheet, ready[0].use.headerRow], ['hos.xls', 7, 'ตั้งหนี้ HOSxP', 'Sheet1', 0]);
  assert.deepEqual(ready[0].use.spec, SETUP_T.spec);
  assert.equal(packSetupFiles(ready).setupFiles[0].rows.length, 2);
  assert.equal(s.files.setupSource.idle(), 0);
  const rep = s.files.repFiles();
  assert.deepEqual(rep.map((f) => [f.name, f.option.reg, f.option.name, f.ref]), [['stm.xls', 'OPD_UC', 'STM UC OP', undefined]]);
  const g = combineRepFiles(rep).groups[0]; // the same visit in three sheets: the first sheet keeps it
  assert.deepEqual([g.reg, g.fileNames, g.rows.length, g.dupInRound.n], ['OPD_UC', ['stm.xls'], 1, 2]);
  assert.equal(s.files.busy(), false);
  assert.equal(s.msgEl.textContent, '');
});

test('templates are loaded once per drop and the files are read one by one with a progress bar', async (t) => {
  const s = mountList(t);
  const held = gate();
  const slow = { ...xlsxFile('b.xls', HOS), arrayBuffer: async () => { await held.p; return { fakeSheets: { Sheet1: HOS } }; } };
  fire(s.box.querySelector('#h-drop'), 'drop', { dataTransfer: { files: [xlsxFile('a.xls', HOS), slow] } });
  await flush();
  assert.equal(s.lists, 5);
  assert.equal(s.msgEl.textContent, 'กำลังอ่านไฟล์ 2/2: b.xls');
  assert.equal(s.box.querySelector('#h-read').hidden, false);
  assert.ok(s.box.querySelector('#h-read-bar'));
  assert.equal(s.files.busy(), true);
  assert.deepEqual(s.changes, [true]);
  held.open();
  await flush();
  assert.equal(s.box.querySelector('#h-read').hidden, true);
  assert.equal(s.files.busy(), false);
  assert.equal(s.changes.at(-1), false);
  assert.equal(s.msgEl.textContent, '');
  assert.deepEqual(s.rows().map((r) => r[0]), ['a.xls', 'b.xls']);
  await s.drop(stm('c.xls'));
  assert.equal(s.lists, 10);
});

test('the same file dropped twice is listed once and the message names it', async (t) => {
  const s = mountList(t);
  await s.drop(stm('a.xls'));
  await s.drop(stm('a.xls'), stm('b.xls'), stm('b.xls'));
  assert.deepEqual(s.rows().map((r) => r[0]), ['a.xls', 'b.xls']);
  assert.equal(s.msgEl.textContent, 'ข้ามไฟล์ซ้ำ: a.xls, b.xls');
  assert.equal(s.files.repFiles().length, 2);
  // only repeats: nothing is read and nothing changes, so nothing is cancelled
  const before = s.log.filter((x) => x.startsWith('before')).length;
  const lists = s.lists;
  await s.drop(stm('b.xls'));
  assert.equal(s.log.filter((x) => x.startsWith('before')).length, before);
  assert.equal(s.lists, lists);
  assert.equal(s.msgEl.textContent, 'ข้ามไฟล์ซ้ำ: b.xls');
  // the same name with another size is another file
  await s.drop(stm('a.xls', { size: 2000 }));
  assert.deepEqual(s.rows().map((r) => r[0]), ['a.xls', 'b.xls', 'a.xls']);
  assert.equal(s.msgEl.textContent, '');
});

test('a file over the cap is rejected with its message and nothing else is read from it', async (t) => {
  const s = mountList(t);
  let read = 0;
  const big = { ...xlsxFile('big.xls', HOS, { size: MB25 + 1 }), arrayBuffer: async () => { read++; return { fakeSheets: { Sheet1: HOS } }; } };
  await s.drop(big, xlsxFile('hos.xls', HOS));
  assert.equal(read, 0);
  const rows = s.rows();
  assert.equal(rows[0][0], 'big.xls');
  assert.match(rows[0][1], /อ่านไม่ได้/);
  assert.match(rows[0][1], /ไฟล์ใหญ่เกิน 25 MB/);
  assert.ok(s.box.querySelectorAll('#h-list tr.h-row')[0].querySelector('.badge-error'));
  assert.equal(rows[0][2], '—');
  assert.equal(rows[1][2], 'ตั้งหนี้ HOSxP');
  assert.equal(s.files.setupSource.ready().length, 1);
  assert.equal(s.files.setupSource.idle(), 0);
  // a broken file is shown the same way
  await s.drop({ name: 'broken.xls', size: 10, lastModified: 0, arrayBuffer: async () => 'not a workbook' });
  assert.match(s.rows()[2][1], /อ่านไม่ได้ อ่านไฟล์ไม่ได้ ไฟล์อาจเสียหรือไม่ใช่ไฟล์ Excel/);
});

test('one pick serves every file with the same templates', async (t) => {
  const s = mountList(t, { templates: { OPD_UC: [STM_T], OPD_OFC: [STM_T] } });
  await s.drop(stm('s1.xls'), stm('s2.xls'));
  assert.deepEqual(s.rows().map((r) => r[2]), ['[เลือกแม่แบบ]', '[เลือกแม่แบบ]']);
  const sel = s.box.querySelector('.h-pick');
  assert.deepEqual(sel.options.map((o) => o.textContent), ['เลือกแม่แบบ', 'STM UC OP (REP/Statement · OPD UC)', 'STM UC OP (REP/Statement · OPD จ่ายตรง)']);
  assert.equal(sel.dataset.f, '0');
  assert.equal(s.files.hasRep(), false);
  assert.deepEqual(s.files.repFiles(), []);
  assert.equal(s.files.idleRep(), 2, 'both wait for a pick');
  assert.equal(s.files.setupSource.idle(), 0);
  assert.equal(s.rows()[0][3], '—');
  s.log.length = 0;
  await s.pick(0, 1); // the OPD_OFC option
  assert.deepEqual(s.log, ['change', 'before:template', 'change']);
  assert.deepEqual(s.files.repFiles().map((f) => [f.name, f.option.reg]), [['s1.xls', 'OPD_OFC'], ['s2.xls', 'OPD_OFC']]);
  // the select stays to change the pick, with the pick selected and no placeholder
  assert.deepEqual(s.rows().map((r) => [r[2], r[3]]), [['[STM UC OP (REP/Statement · OPD จ่ายตรง)]', 'REP ทะเบียน OPD จ่ายตรง'], ['[STM UC OP (REP/Statement · OPD จ่ายตรง)]', 'REP ทะเบียน OPD จ่ายตรง']]);
  assert.deepEqual(s.box.querySelector('.h-pick').options.map((o) => o.textContent), ['STM UC OP (REP/Statement · OPD UC)', 'STM UC OP (REP/Statement · OPD จ่ายตรง)']);
  // a file dropped later with the same templates takes the pick
  await s.drop(stm('s3.xls'));
  assert.deepEqual(s.files.repFiles().map((f) => f.option.reg), ['OPD_OFC', 'OPD_OFC', 'OPD_OFC']);
  // a pick in another row changes them all
  await s.pick(2, 0);
  assert.deepEqual(s.files.repFiles().map((f) => f.option.reg), ['OPD_UC', 'OPD_UC', 'OPD_UC']);
  assert.equal(s.files.hasRep(), true);
  assert.equal(s.files.idleRep(), 0);
});

test('idleRep counts the files that could go to REP and wait for a pick; a file that fits a setup and a REP template counts on both sides', async (t) => {
  const repInHos = { name: 'REP ใน HOS', payer: 'UC', spec: { type: 'REP', key: { hn: 'HN', date: 'วันที่รับบริการ', time: 'เวลา' }, ref: { col: 'Visit No.' }, comp: ['รวมค่ารักษา'] } };
  const s = mountList(t, { templates: { OPD_UC: [SETUP_T, STM_T, repInHos] } });
  await s.drop(xlsxFile('hos.xls', HOS), stm('stm.xls'), unknown());
  assert.equal(s.rows()[0][2], '[เลือกแม่แบบ]');
  assert.equal(s.files.idleRep(), 1);
  assert.equal(s.files.setupSource.idle(), 1);
  await s.pick(0, 0); // the setup template
  assert.equal(s.files.idleRep(), 0);
  assert.equal(s.files.setupSource.idle(), 0);
});

test('a template change that is refused changes nothing and the line says so', async (t) => {
  const s = mountList(t, { templates: { OPD_UC: [STM_T], OPD_OFC: [STM_T] } });
  await s.drop(stm('s1.xls'));
  await s.pick(0, 1);
  s.fail = true;
  await s.pick(0, 0);
  assert.equal(s.msgEl.textContent, FAILED);
  assert.deepEqual(s.files.repFiles().map((f) => f.option.reg), ['OPD_OFC']);
  assert.equal(s.rows()[0][2], '[STM UC OP (REP/Statement · OPD จ่ายตรง)]');
  assert.equal(s.files.busy(), false);
});

test('a setup template that is never picked by itself waits in a select and counts as idle', async (t) => {
  const s = mountList(t, { templates: { OPD_UC: [CR_KEY_ONLY] } });
  await s.drop(xlsxFile('cr.xls', HOS));
  assert.equal(s.rows()[0][2], '[เลือกแม่แบบ]');
  assert.deepEqual(s.box.querySelector('.h-pick').options.map((o) => o.textContent), ['เลือกแม่แบบ', 'CR คงที่ (ไฟล์แถว CR · ชีต Sheet1)']);
  assert.equal(s.files.setupSource.idle(), 1);
  assert.equal(s.files.hasSetup(), false);
  await s.pick(0, 0);
  assert.equal(s.files.setupSource.idle(), 0);
  assert.equal(s.files.setupSource.ready()[0].use.type, 'CR');
  assert.deepEqual(s.rows()[0].slice(1), ['ไฟล์แถว CR', 'CR คงที่', 'ตั้งหนี้ OPD ทุกกลุ่ม']);
  assert.equal(s.box.querySelector('.h-pick'), null);
});

test('a fixed-period template asks for the period once; repFiles carries it', async (t) => {
  const s = mountList(t, { templates: { OPD_UC: [FIXED_T] } });
  await s.drop(stm('s1.xls'), stm('s2.xls'));
  const refs = s.box.querySelectorAll('.h-ref');
  assert.equal(refs.length, 1);
  assert.equal(refs[0].dataset.k, 'REP|OPD_UC|ราย|');
  assert.equal(s.box.querySelector(`label[for="${refs[0].id}"]`).textContent, 'งวดของแม่แบบ "ราย" (OPD UC)');
  assert.deepEqual(s.files.repFiles().map((f) => f.ref), ['', '']);
  assert.deepEqual(combineRepFiles(s.files.repFiles()).missingRef, ['ราย']);
  s.log.length = 0;
  refs[0].value = '6901';
  fire(refs[0], 'input');
  assert.deepEqual(s.log, ['change']);
  assert.deepEqual(s.files.repFiles().map((f) => f.ref), ['6901', '6901']);
  const c = combineRepFiles(s.files.repFiles());
  assert.deepEqual(c.missingRef, []);
  assert.ok(c.groups[0].rows.every((r) => r.ref === '6901'));
  // the period stays when the list is drawn again
  await s.drop(stm('s3.xls'));
  assert.equal(s.box.querySelector('.h-ref').value, '6901');
  assert.deepEqual(s.files.repFiles().map((f) => f.ref), ['6901', '6901', '6901']);
});

test('removing or adding a file awaits beforeChange first', async (t) => {
  const s = mountList(t);
  await s.drop(stm('a.xls'), stm('b.xls'));
  s.log.length = 0;
  let held = gate();
  s.hold = held.p;
  await s.remove(0);
  assert.deepEqual(s.log, ['change', 'before:files']);
  assert.deepEqual(s.rows().map((r) => r[0]), ['a.xls', 'b.xls']);
  assert.equal(s.files.busy(), true);
  assert.ok(s.box.querySelectorAll('.h-remove').every((b) => b.disabled));
  // a second click while the first waits does nothing
  await s.remove(1);
  assert.deepEqual(s.log, ['change', 'before:files']);
  held.open(); s.hold = null;
  await flush();
  assert.deepEqual(s.rows().map((r) => r[0]), ['b.xls']);
  assert.deepEqual(s.log, ['change', 'before:files', 'change']);
  assert.equal(s.files.busy(), false);
  assert.ok(s.box.querySelectorAll('.h-remove').every((b) => !b.disabled));

  s.log.length = 0;
  held = gate();
  s.hold = held.p;
  const lists = s.lists;
  await s.drop(stm('c.xls'));
  assert.deepEqual(s.log, ['change', 'before:files']);
  assert.equal(s.lists, lists); // nothing is read before beforeChange settles
  assert.deepEqual(s.rows().map((r) => r[0]), ['b.xls']);
  held.open(); s.hold = null;
  await flush();
  assert.deepEqual(s.rows().map((r) => r[0]), ['b.xls', 'c.xls']);
  assert.equal(s.log.at(-1), 'change');

  // refused: nothing changes, the line says so
  s.fail = true;
  await s.remove(0);
  await s.drop(stm('d.xls'));
  assert.deepEqual(s.rows().map((r) => r[0]), ['b.xls', 'c.xls']);
  assert.equal(s.msgEl.textContent, FAILED);
  assert.equal(s.files.busy(), false);
});

test('lock(true) and setupSource.lock(true) turn off every control of the list until both are off', async (t) => {
  const s = mountList(t, { templates: { OPD_UC: [STM_T, FIXED_T], OPD_OFC: [STM_T] } });
  await s.drop(stm('s1.xls'));
  const controls = () => s.box.querySelectorAll('#h-file, .h-remove, .h-pick, .h-ref');
  await s.pick(0, 1); // the fixed-period template of OPD_UC
  assert.ok(s.box.querySelector('.h-ref'));
  assert.ok(controls().length >= 4);
  assert.ok(controls().every((e) => !e.disabled));
  s.files.lock(true);
  assert.ok(controls().every((e) => e.disabled));
  s.files.setupSource.lock(true);
  s.files.lock(false);
  assert.ok(controls().every((e) => e.disabled));
  s.log.length = 0;
  await s.drop(stm('s2.xls'));
  assert.equal(s.msgEl.textContent, WAIT_DROP, 'a drop while locked is refused with a word');
  await s.remove(0);
  assert.deepEqual(s.log, []);
  assert.deepEqual(s.rows().map((r) => r[0]), ['s1.xls']);
  s.files.setupSource.lock(false);
  assert.ok(controls().every((e) => !e.disabled));
});

test('a drop while files are read is refused, and the line still says so once the reading ends', async (t) => {
  const s = mountList(t);
  const held = gate();
  const slow = { ...xlsxFile('a.xls', HOS), arrayBuffer: async () => { await held.p; return { fakeSheets: { Sheet1: HOS } }; } };
  await s.drop(slow);
  await s.drop(stm('b.xls'));
  assert.equal(s.msgEl.textContent, WAIT_DROP);
  held.open();
  await flush();
  assert.deepEqual(s.rows().map((r) => r[0]), ['a.xls']);
  assert.equal(s.msgEl.textContent, WAIT_DROP);
  // dropped again: read, and the line clears
  await s.drop(stm('b.xls'));
  assert.deepEqual(s.rows().map((r) => r[0]), ['a.xls', 'b.xls']);
  assert.equal(s.msgEl.textContent, '');
  // a refused drop and repeats in the same reading are both named
  const held2 = gate();
  await s.drop({ ...xlsxFile('c.xls', HOS), arrayBuffer: async () => { await held2.p; return { fakeSheets: { Sheet1: HOS } }; } }, stm('b.xls'));
  await s.drop(stm('d.xls'));
  held2.open();
  await flush();
  assert.equal(s.msgEl.textContent, `ข้ามไฟล์ซ้ำ: b.xls · ${WAIT_DROP}`);
});

test('the period boxes of two registers whose fixed-period templates share a name tell the registers apart', async (t) => {
  const FIXED_NET = { name: 'ราย', payer: 'จ่ายตรง', spec: { ...FIXED_T.spec, comp: ['ชดเชยสุทธิ'] } };
  const s = mountList(t, { templates: { OPD_UC: [FIXED_T], OPD_OFC: [FIXED_NET] } });
  const net = xlsxFile('net.xls', { ข้อมูลปกติ: [['รายงาน'], [], [], [], [], [], [], [], [], [], [], ['HN', 'วันที่', 'เวลา', 'ชดเชยสุทธิ'], ['990001', '05/11/2569', '08:30', 100]] });
  await s.drop(stm('s1.xls'), net);
  const labels = s.box.querySelectorAll('.h-ref').map((r) => s.box.querySelector(`label[for="${r.id}"]`).textContent);
  assert.deepEqual(labels, ['งวดของแม่แบบ "ราย" (OPD UC)', 'งวดของแม่แบบ "ราย" (OPD จ่ายตรง)']);
});

test('setupSource.clear removes only the setup files, keeps the STM files and never calls beforeChange', async (t) => {
  const s = mountList(t, { templates: { OPD_UC: [SETUP_T, CR_KEY_ONLY, STM_T] } });
  await s.drop(xlsxFile('hos.xls', HOS), xlsxFile('cr.xls', CR_ROWS), stm('stm.xls'), unknown());
  // hos.xls fits the setup and the key-only CR template: the setup one is picked, the select stays to change it
  assert.equal(s.rows()[0][2], '[ตั้งหนี้ HOSxP (ไฟล์ตั้งหนี้ · ชีต Sheet1)]');
  assert.equal(s.files.setupSource.ready().length, 1);
  assert.equal(s.files.setupSource.idle(), 1); // cr.xls fits only the key-only template
  s.log.length = 0;
  s.files.setupSource.clear();
  assert.deepEqual(s.log, ['change']);
  assert.deepEqual(s.rows().map((r) => r[0]), ['cr.xls', 'stm.xls', 'xxx.xlsx']);
  assert.equal(s.files.setupSource.idle(), 1);
  assert.equal(s.files.hasSetup(), false);
  assert.equal(s.files.hasRep(), true);
  assert.deepEqual(s.files.setupSource.ready(), []);
  assert.equal(s.files.repFiles()[0].name, 'stm.xls');
  s.files.clear();
  assert.equal(s.box.querySelector('#h-list'), null);
  assert.equal(s.files.hasRep(), false);
  assert.deepEqual(s.log.filter((x) => x.startsWith('before')), []);
});

test('setHistory adds the warning of a file already imported to that destination', async (t) => {
  const s = mountList(t);
  await s.drop(xlsxFile('hos.xls', HOS), stm('stm.xls'));
  assert.doesNotMatch(s.under(0) + s.under(1), /เคยนำเข้า/);
  const at = '2026-12-01T03:00:00.000Z';
  s.log.length = 0;
  s.files.setHistory([
    { kind: 'REP', reg: 'OPD_UC', state: 'done', file_names: 'stm.xls', started_at: at },
    { kind: 'SETUP', reg: 'OPD_OFC', state: 'done', file_names: 'other.xls, hos.xls', started_at: at },
    { kind: 'REP', reg: 'OPD_OFC', state: 'done', file_names: 'hos.xls', started_at: at },
  ]);
  assert.equal(s.under(0), `เคยนำเข้า ตั้งหนี้ OPD แล้วเมื่อ ${fmtDateTimeBE(at)}`);
  assert.equal(s.under(1), `เคยนำเข้า REP ทะเบียน OPD UC แล้วเมื่อ ${fmtDateTimeBE(at)}`);
  assert.ok(s.box.querySelectorAll('#h-list .badge-warn').length === 2);
  assert.deepEqual(s.log, []); // the history is not a change of the list
  // a file dropped later is checked against the history too
  await s.drop(stm('stm2.xls'));
  assert.doesNotMatch(s.under(2), /เคยนำเข้า/);
});

test('row errors of what the chosen template read are listed under the row, by sheet for REP', async (t) => {
  const s = mountList(t);
  const bad = xlsxFile('bad.xls', { ข้อมูลปกติ: detail([['990001', '05/11/2569', '08:30', 'R1', 100], ['990003', '05/11/2569', 'xx', 'R1', 50]]), ข้อมูลอุทธรณ์: detail() });
  await s.drop(bad);
  assert.match(s.under(0), /แถวที่อ่านไม่ได้ 1 แถว/);
  assert.match(s.under(0), /ชีต ข้อมูลปกติ: เวลาอ่านไม่ได้ แถวที่ 14/);
});

const TPL_WARN = 'โหลดแม่แบบของทะเบียน OPD จ่ายตรง, OPD อปท. ไม่สำเร็จ ไฟล์ที่อ่านตอนนั้นอาจเข้ากับแม่แบบของทะเบียนนั้นด้วย ระบบจึงไม่เลือกแม่แบบให้ — เลือกไฟล์อีกครั้ง';

test('templates that failed to load are named while any file read then is listed, and no such file is picked by itself', async (t) => {
  // the same REP template is saved in OPD_UC and OPD_OFC; OPD_OFC (and OPD_LGO) cannot answer
  const s = mountList(t, { templates: { OPD_UC: [SETUP_T, STM_T], OPD_OFC: [STM_T] } });
  s.down.add('OPD_LGO'); s.down.add('OPD_OFC');
  await s.drop(stm('stm.xls'), xlsxFile('hos.xls', HOS));
  // each file has one way to read it now, but a select asks the clerk to confirm it
  assert.deepEqual(s.rows().map((r) => r.slice(0, 3)), [['stm.xls', 'REP/Statement (3 ชีต)', '[เลือกแม่แบบ]'], ['hos.xls', 'ไฟล์ตั้งหนี้', '[เลือกแม่แบบ]']]);
  assert.deepEqual(s.box.querySelector('.h-pick').options.map((o) => o.textContent), ['เลือกแม่แบบ', 'STM UC OP (REP/Statement · OPD UC)']);
  assert.deepEqual(s.files.repFiles(), []);
  assert.equal(s.files.hasSetup(), false);
  assert.equal(s.files.setupSource.idle(), 1);
  const warn = s.box.querySelector('#h-tpl-warn');
  assert.equal(warn.textContent, TPL_WARN);
  assert.equal(warn.getAttribute('role'), 'status');
  // drawn again with the same text: the same element stays (a live region is not announced again)
  s.files.setHistory([]);
  await s.drop(unknown('u.xlsx'));
  assert.equal(s.box.querySelector('#h-tpl-warn'), warn);
  // a pick by the clerk is taken; the warning stays while the file is listed
  await s.pick(0, 0);
  assert.deepEqual(s.files.repFiles().map((f) => [f.name, f.option.reg]), [['stm.xls', 'OPD_UC']]);
  assert.equal(s.box.querySelector('#h-tpl-warn').textContent, TPL_WARN);
  // dropped again once the templates load: each file is read again in its row, not listed twice
  s.down.clear();
  await s.drop(stm('stm.xls'), xlsxFile('hos.xls', HOS), unknown('u.xlsx'));
  assert.deepEqual(s.rows().map((r) => r[0]), ['stm.xls', 'hos.xls', 'u.xlsx']);
  assert.equal(s.msgEl.textContent, '');
  assert.equal(s.box.querySelector('#h-tpl-warn'), null);
  // the setup file is picked by itself again; the STM file fits two registers now, so it waits for the clerk
  assert.deepEqual(s.rows()[1].slice(2), ['ตั้งหนี้ HOSxP', 'ตั้งหนี้ OPD ทุกกลุ่ม, PP Claim: ทะเบียนบริการ · ข้าม (ไม่มีสิทธิ์)']);
  assert.equal(s.rows()[0][2], '[เลือกแม่แบบ]');
  assert.equal(s.box.querySelector('.h-pick').options.length, 3);
});

test('a file read while some templates failed does not take the pick of a file with the same templates', async (t) => {
  const s = mountList(t, { templates: { OPD_UC: [STM_T], OPD_OFC: [STM_T] } });
  await s.drop(stm('s1.xls'));
  await s.pick(0, 1); // OPD_OFC
  s.down.add('OPD_LGO');
  await s.drop(stm('s2.xls'));
  assert.deepEqual(s.files.repFiles().map((f) => [f.name, f.option.reg]), [['s1.xls', 'OPD_OFC']]);
  assert.equal(s.rows()[1][2], '[เลือกแม่แบบ]');
  assert.match(s.box.querySelector('#h-tpl-warn').textContent, /โหลดแม่แบบของทะเบียน OPD อปท\. ไม่สำเร็จ/);
});

test('only the registers installed are asked: one not installed is never asked, not failed, and files are picked as before', async (t) => {
  const s = mountList(t, { regs: () => ['OPD_OFC', 'OPD_UC'] });
  s.down.add('OPD_LGO'); s.down.add('OPD_SSS'); s.down.add('OPD_OTH'); // not installed: they would fail if asked
  await s.drop(xlsxFile('hos.xls', HOS), stm('stm.xls'));
  assert.deepEqual(s.asked, ['OPD_UC', 'OPD_OFC']);
  assert.equal(s.box.querySelector('#h-tpl-warn'), null);
  assert.deepEqual(s.rows().map((r) => r[2]), ['ตั้งหนี้ HOSxP', 'STM UC OP']);
  // the registers may come as a promise (the page's answer of MAPPING); one that cannot be had reads as unknown:
  // every OPD register is asked
  const p = mountList(t, { regs: async () => ['OPD_UC'] });
  await p.drop(stm('stm.xls'));
  assert.deepEqual(p.asked, ['OPD_UC']);
  const q = mountList(t, { regs: () => { throw new Error('page'); } });
  await q.drop(stm('stm.xls'));
  assert.equal(q.asked.length, 5);
  assert.equal(q.rows()[0][2], 'STM UC OP');
});

test('an unknown file read while every template loaded is a repeat when dropped again', async (t) => {
  const s = mountList(t);
  await s.drop(unknown('u.xlsx'));
  await s.drop(unknown('u.xlsx'));
  assert.deepEqual(s.rows().map((r) => r[0]), ['u.xlsx']);
  assert.equal(s.msgEl.textContent, 'ข้ามไฟล์ซ้ำ: u.xlsx');
  assert.equal(s.box.querySelector('#h-tpl-warn'), null);
});

test('no HN, VN or name of the files appears in the drawn HTML', async (t) => {
  const s = mountList(t, { templates: { OPD_UC: [SETUP_T, STM_T], OPD_OFC: [STM_T] } });
  const bad = xlsxFile('bad.xls', { ข้อมูลปกติ: detail([['990004', 'x', '08:30', 'R1', 100]]) });
  await s.drop(xlsxFile('hos.xls', HOS), stm('stm.xls'), bad, unknown());
  await s.pick(1, 0);
  s.files.setHistory([{ kind: 'REP', reg: 'OPD_UC', state: 'done', file_names: 'stm.xls', started_at: '2026-12-01T03:00:00.000Z' }]);
  const out = s.box.innerHTML + s.msgEl.textContent;
  assert.ok(!/99000\d/.test(out));
  assert.ok(!/ผู้ป่วย [กข]/.test(out));
  assert.ok(!/\bV[12]\b/.test(out));
  assert.ok(!/\d{13}/.test(out));
});

test('the names drawn are escaped', async (t) => {
  const s = mountList(t, { templates: { OPD_UC: [{ ...FIXED_T, name: '<b>x</b>' }], OPD_OFC: [{ ...FIXED_T, name: '<b>x</b>' }] } });
  await s.drop(stm('<i>a</i>.xls'));
  await s.pick(0, 0);
  assert.deepEqual(s.box.querySelectorAll('i, b'), []);
  assert.match(s.box.textContent, /<i>a<\/i>\.xls/);
  assert.match(s.box.textContent, /งวดของแม่แบบ "<b>x<\/b>" \(OPD UC\)/);
  assert.equal(s.box.querySelector('.h-ref').dataset.k, 'REP|OPD_UC|<b>x</b>|');
});

test('the select or period box in use keeps the focus when the list is drawn again', async (t) => {
  const s = mountList(t, { templates: { OPD_UC: [STM_T, FIXED_T], OPD_OFC: [STM_T] } });
  await s.drop(stm('s1.xls'), stm('s2.xls'));
  const second = () => s.box.querySelectorAll('#h-list tr.h-row')[1].querySelector('.h-pick');
  second().focus();
  await s.pick(1, 1); // the fixed-period template of OPD_UC
  assert.equal(s.dom.document.activeElement, second());
  const ref = s.box.querySelector('.h-ref');
  ref.focus();
  s.files.setHistory([]);
  assert.notEqual(s.box.querySelector('.h-ref'), ref);
  assert.equal(s.dom.document.activeElement, s.box.querySelector('.h-ref'));
});

test('one file is read with a bar that runs without a value (no stuck 0); the bar has a name', async (t) => {
  const s = mountList(t);
  const bar = () => s.box.querySelector('#h-read-bar');
  assert.equal(bar().getAttribute('aria-label'), 'ความคืบหน้าการอ่านไฟล์');
  const held = gate();
  await s.drop({ ...xlsxFile('a.xls', HOS), arrayBuffer: async () => { await held.p; return { fakeSheets: { Sheet1: HOS } }; } });
  assert.equal(s.box.querySelector('#h-read').hidden, false);
  assert.equal(bar().hasAttribute('value'), false);
  held.open();
  await flush();
  // two files: the bar counts the files read
  const held2 = gate();
  await s.drop(stm('b.xls'), { ...xlsxFile('c.xls', HOS), arrayBuffer: async () => { await held2.p; return { fakeSheets: { Sheet1: HOS } }; } });
  assert.equal(bar().getAttribute('value'), '50');
  held2.open();
  await flush();
});

test('a large file is read with a line that says the page may not answer for a while', async (t) => {
  const s = mountList(t);
  const held = gate();
  await s.drop({ ...xlsxFile('big.xls', HOS, { size: 12 * 1024 * 1024 }), arrayBuffer: async () => { await held.p; return { fakeSheets: { Sheet1: HOS } }; } });
  assert.equal(s.msgEl.textContent, 'กำลังอ่านไฟล์ 1/1: big.xls · ไฟล์ใหญ่ หน้าจออาจไม่ตอบสนองสักครู่ระหว่างอ่าน');
  held.open();
  await flush();
  const held2 = gate();
  await s.drop({ ...xlsxFile('small.xls', HOS, { size: 2 * 1024 * 1024 }), arrayBuffer: async () => { await held2.p; return { fakeSheets: { Sheet1: HOS } }; } });
  assert.equal(s.msgEl.textContent, 'กำลังอ่านไฟล์ 1/1: small.xls');
  held2.open();
  await flush();
});

test('after a remove the focus goes to the next row\'s remove button, else the one before, else the drop box', async (t) => {
  const s = mountList(t);
  await s.drop(xlsxFile('a.xls', HOS), stm('b.xls'), stm('c.xls'));
  const removeBtn = (i) => s.box.querySelectorAll('#h-list tr.h-row')[i].querySelector('.h-remove');
  removeBtn(1).focus();
  await s.remove(1);
  assert.deepEqual(s.rows().map((r) => r[0]), ['a.xls', 'c.xls']);
  assert.equal(s.dom.document.activeElement, removeBtn(1));
  await s.remove(1);
  assert.equal(s.dom.document.activeElement, removeBtn(0));
  await s.remove(0);
  assert.equal(s.dom.document.activeElement, s.box.querySelector('#h-drop'));
});

test('a pick that leaves no select in the row puts the focus on the row\'s remove button', async (t) => {
  const s = mountList(t, { templates: { OPD_UC: [STM_T], OPD_OFC: [STM_T] } });
  s.down.add('OPD_OFC');
  await s.drop(stm('s1.xls'));
  s.box.querySelector('.h-pick').focus();
  await s.pick(0, 0);
  assert.equal(s.box.querySelector('.h-pick'), null);
  assert.equal(s.dom.document.activeElement, s.box.querySelector('#h-list tr.h-row').querySelector('.h-remove'));
});

test('an onChange that throws leaves the list usable', async (t) => {
  const dom = installDom();
  t.after(() => dom.uninstall());
  dom.root.innerHTML = '<div id="h-files"></div><p id="h-msg"></p>';
  const box = dom.root.querySelector('#h-files');
  const files = mountHubFiles(box, {
    api: async () => ({ templates: [SETUP_T, STM_T] }), msgEl: dom.root.querySelector('#h-msg'), maxBytes: MB25,
    onChange: () => { throw new Error('page fault'); },
  });
  fire(box.querySelector('#h-drop'), 'drop', { dataTransfer: { files: [xlsxFile('a.xls', HOS)] } });
  await flush();
  assert.equal(files.busy(), false);
  assert.equal(files.hasSetup(), true);
  box.querySelector('.h-remove').click();
  await flush();
  assert.equal(files.busy(), false);
  assert.equal(files.hasSetup(), false);
});

test('while files are read, a remove click and clear() change nothing; the files read are all listed', async (t) => {
  const s = mountList(t);
  await s.drop(stm('a.xls'));
  const held = gate();
  await s.drop({ ...xlsxFile('b.xls', HOS), arrayBuffer: async () => { await held.p; return { fakeSheets: { Sheet1: HOS } }; } });
  const before = s.log.length;
  s.box.querySelector('.h-remove').click();
  s.files.clear();
  s.files.setupSource.clear();
  await flush();
  assert.equal(s.log.length, before);
  held.open();
  await flush();
  assert.deepEqual(s.rows().map((r) => r[0]), ['a.xls', 'b.xls']);
});

test('setupUnread counts the files read as unknown while OPD_UC\'s templates (the setup ones) failed', async (t) => {
  const s = mountList(t, { templates: { OPD_UC: [SETUP_T, STM_T], OPD_OFC: [STM_T] } });
  s.down.add('OPD_UC');
  await s.drop(xlsxFile('hos.xls', HOS), stm('s.xls'));
  assert.deepEqual(s.rows().map((r) => r.slice(0, 2)), [['hos.xls', 'ไม่รู้จัก'], ['s.xls', 'REP/Statement (3 ชีต)']]);
  assert.equal(s.files.setupUnread(), 1);
  s.down.clear();
  await s.drop(xlsxFile('hos.xls', HOS));
  assert.equal(s.files.setupUnread(), 0);
  assert.equal(s.files.hasSetup(), true);
  // another register down does not count: OPD_UC holds every setup template
  s.down.add('OPD_OFC');
  await s.drop(unknown('u.xlsx'));
  assert.equal(s.files.setupUnread(), 0);
});
