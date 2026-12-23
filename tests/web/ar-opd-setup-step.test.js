// mountOpdSetupStep (web/js/ar/opd-setup-step.js), the check and import of the all-registers OPD setup, in the fake DOM
// (tests/helpers/fake-dom.js) with a fake backend and a file source that is not mountSetupFiles, as a page that mounts
// the step beside other pieces drives it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush, xlsxFile } from '../helpers/fake-dom.js';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { api, ApiError } = await import('../../web/js/api.js');
const { mountOpdSetupStep } = await import('../../web/js/ar/opd-setup-step.js');
const { mount } = await import('../../web/js/views/ar-opd-setup-all.js');
const { applySetupTemplate } = await import('../../web/js/ar/opd-map.js');

const SPEC = { type: 'SETUP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'สิทธิ', amount: { col: 'ภาระหนี้' } };
// One visit per right; HN starts with 99, no 13-digit numbers.
const sheet = (...rights) => [['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ภาระหนี้'],
  ...rights.map((r, i) => [`99000${i + 1}`, '2026-11-05', `08:${10 + i}`, r, 100 + i])];
// A file in use as mountSetupFiles' ready() gives it and packSetupFiles takes it.
const setupFile = (...rights) => ({
  name: 'setup.xlsx', lastModified: 0, use: { type: 'SETUP', name: 'T', spec: SPEC, sheet: 'Sheet1', headerRow: 0 },
  read: applySetupTemplate(sheet(...rights), 0, SPEC),
});
const ALL = ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH'];
const MAPPINGS = { regs: { OPD_UC: ['UC ใน จังหวัด'], OPD_OFC: ['ข้าราชการ'], OPD_LGO: ['อปท.'], OPD_SSS: ['ประกันสังคม'], OPD_OTH: ['อื่น ๆ'] } };
const cases = (n, unmapped = 0) => ({ counts: { cases: n, unmapped } });
const previewOf = (n) => ({ total: n, counts: { new: n, same: 0, conflict: 0 }, byAccount: [], unmapped: [], conflictTotal: 0, conflicts: [] });
// A promise the test settles when it wants: an answer of the fake backend waits on it.
const later = () => { let release; const p = new Promise((r) => { release = r; }); return { p, release }; };
const refused = (message) => new ApiError('INVALID_INPUT', message);
// No text form: drawing it throws a TypeError (an answer the step cannot use, not an API error).
const NO_TEXT = { toString: 0, valueOf: 0 };

// A file source that is not mountSetupFiles: its files, its own busy state, and what the step asked of it.
function fakeSource(files) {
  const s = { files, busyNow: false, locks: [], cleared: 0 };
  Object.assign(s, {
    ready: () => s.files, idle: () => 0, busy: () => s.busyNow, lock: (on) => { s.locks.push(on); }, clear: () => { s.cleared++; s.files = []; },
  });
  return s;
}

// The fake backend as in ar-opd-setup-all-mount.test.js: mappings (an answer or an Error), metas ({ [reg]: answer }),
// history ({ [reg]: imports }), wait ({ [action]: a promise its answers wait on }), fail ({ [action]: { [reg]: Error } }).
function fakeBackend(b) {
  const back = { mappings: MAPPINGS, metas: { OPD_UC: cases(5), OPD_OFC: cases(3) }, history: {}, wait: {}, fail: {}, ...b };
  const sent = {};
  let begun = 0;
  const answer = (x) => { if (x instanceof Error) throw x; return x; };
  const fn = async (action, p) => {
    if (back.wait[action]) await back.wait[action];
    if (back.fail[action] && Object.hasOwn(back.fail[action], p.reg)) throw back.fail[action][p.reg];
    switch (action) {
      case 'ar.mappings': return answer(back.mappings);
      case 'ar.meta': return answer(back.metas[p.reg] ?? new Error('ไม่มีคำตอบ'));
      case 'ar.imports.list': return { imports: back.history[p.reg] || [] };
      case 'ar.templates.list': return { templates: p.reg === 'OPD_UC' ? [{ name: 'T', payer: '', spec: SPEC }] : [] };
      case 'ar.import.begin': sent[p.reg] = p.rowCount; return { importId: `I-${p.reg}-${++begun}` };
      case 'ar.import.chunk': case 'ar.import.cancel': return {};
      case 'ar.import.preview': return previewOf(sent[p.reg]);
      case 'ar.import.commit': return { created: sent[p.reg], crCreated: 0, same: 0, conflicts: 0, applied: 0 };
      default: throw new Error(`unexpected ${action}`);
    }
  };
  return { back, fn };
}

// "step REG" for each ar.import.* call from call `from` on
const importsOf = (calls, from = 0) => calls.slice(from).filter(([a]) => a.startsWith('ar.import.')).map(([a, p]) => `${a.slice('ar.import.'.length)} ${p.reg}`);

// The step mounted in a box of its own, its banner, warning and message line beside it, fed by a fake source of one
// setup file (an OPD_UC visit and an OPD_OFC visit). Records what the step told the page.
function openStep(t, b = {}) {
  const { back, fn } = fakeBackend(b);
  const dom = installDom({ api: fn });
  t.after(() => dom.uninstall());
  dom.root.innerHTML = '<div id="s-load"></div><div id="ar-unmapped"></div><p id="s-msg"></p><div id="s-step"></div>';
  const $ = (s) => dom.root.querySelector(s);
  const seen = { loaded: [], committed: [], changes: 0 };
  const source = fakeSource([setupFile('UC ใน จังหวัด', 'ข้าราชการ')]);
  const step = mountOpdSetupStep($('#s-step'), {
    api, source, msgEl: $('#s-msg'), loadEl: $('#s-load'), unmappedEl: $('#ar-unmapped'),
    onLoaded: (regs) => { seen.loaded.push(regs); },
    onCommitted: (regs) => { seen.committed.push(regs); },
    onChange: () => { seen.changes++; },
  });
  return {
    dom, back, $, source, step, seen,
    click: async (s) => { $(s).click(); await flush(); },
    imports: (from = 0) => importsOf(dom.calls, from),
  };
}

// Every HTML the step drew: no HN of the fixtures and no 13-digit number.
function assertSafe(dom) {
  const h = dom.root.innerHTML;
  assert.ok(!h.includes('99000'), 'an HN in the HTML');
  assert.ok(!/\d{13}/.test(h), 'a 13-digit number in the HTML');
}

test('the step runs from any source: check, stage, commit, then anyImported and onCommitted', async (t) => {
  const st = openStep(t);
  await flush();
  assert.deepEqual(st.seen.loaded, [['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']]); // onLoaded(installed)
  // the step drew its own controls into its box, with the ids and words of the setup page
  for (const id of ['s-act', 's-check', 's-combine', 's-prog', 's-regs', 's-commit', 's-go', 's-cancel', 's-sum', 's-retry', 's-again']) {
    assert.ok(st.$(`#s-step #${id}`), id);
  }
  assert.equal(st.$('#s-check').textContent, 'ตรวจสอบไฟล์');
  assert.equal(st.$('#s-act').hidden, false, 'the source has a setup file');
  assert.equal(st.step.anyImported(), false);
  await st.click('#s-check');
  assert.deepEqual(st.imports().filter((s) => s.startsWith('begin')), ['begin OPD_UC', 'begin OPD_OFC']);
  assert.equal(st.$('#s-go').textContent, 'นำเข้า 2 ทะเบียน');
  assertSafe(st.dom);
  const from = st.dom.calls.length;
  await st.click('#s-go');
  assert.deepEqual(st.imports(from), ['commit OPD_UC', 'commit OPD_OFC']);
  assert.equal(st.step.anyImported(), true);
  assert.equal(st.seen.committed.length, 1); // onCommitted ran once
  // every register is in: the source's files go and the plan is dropped; the result stays, and anyImported() with it
  assert.equal(st.source.cleared, 1);
  assert.equal(st.$('#s-regs').innerHTML, '');
  assert.match(st.$('#s-sum').textContent, /สรุปผลการนำเข้า/);
  assert.deepEqual(st.dom.toasts(), ['นำเข้าแล้ว']);
  // the source was locked through each operation (the check, the commit) and unlocked after it
  assert.deepEqual(st.source.locks, [true, false, true, false]);
  assert.deepEqual(st.seen.loaded, [['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']], 'onLoaded ran once');
  assertSafe(st.dom);
});

test('working() is the step alone: a busy source does not make it working, and refresh() never calls onChange', async (t) => {
  const st = openStep(t);
  await flush();
  assert.equal(st.seen.changes, 1, 'the load ended: onChange once');
  st.source.busyNow = true;
  assert.equal(st.step.working(), false);
  const before = st.seen.changes;
  st.step.refresh();
  assert.equal(st.seen.changes, before);
  assert.equal(st.$('#s-check').disabled, true); // a busy source still locks the button
  st.source.busyNow = false;
  st.step.refresh();
  assert.equal(st.$('#s-check').disabled, false);
  assert.equal(st.seen.changes, before);
  // while the step checks, it is working and the source is locked; once done, onChange runs once
  const hold = later();
  st.back.wait['ar.import.begin'] = hold.p;
  st.$('#s-check').click(); await flush();
  assert.equal(st.step.working(), true);
  assert.deepEqual(st.source.locks, [true]);
  assert.equal(st.$('#s-check').disabled, true);
  assert.equal(st.seen.changes, before);
  hold.release(); await flush();
  assert.equal(st.step.working(), false);
  assert.deepEqual(st.source.locks, [true, false]);
  assert.equal(st.seen.changes, before + 1);
});

test('cancelAll and reset cancel every held stage and drop the plan', async (t) => {
  const st = openStep(t, { fail: { 'ar.import.commit': { OPD_OFC: refused('ไม่พบการนำเข้านี้ กรุณานำเข้าใหม่') } } });
  await flush();
  await st.click('#s-check');
  let from = st.dom.calls.length;
  await st.step.cancelAll();
  assert.deepEqual(st.imports(from), ['cancel OPD_UC', 'cancel OPD_OFC']);
  assert.equal(st.$('#s-regs').innerHTML, '');
  assert.equal(st.$('#s-commit').hidden, true);
  assert.equal(st.$('#s-act').hidden, false);
  assert.equal(st.step.anyImported(), false);
  assert.deepEqual(st.dom.toasts(), ['ยกเลิกแล้ว']);
  // a round that imported OPD_UC and not OPD_OFC: cancelAll drops the stage OPD_OFC still holds, keeps the result
  await st.click('#s-check');
  await st.click('#s-go');
  assert.equal(st.step.anyImported(), true);
  assert.equal(st.source.cleared, 0, 'the files stay for the register still to import');
  const result = st.$('#s-sum').innerHTML;
  assert.match(st.$('#s-sum').textContent, /นำเข้าไม่ครบ: OPD จ่ายตรง/);
  from = st.dom.calls.length;
  await st.step.cancelAll();
  assert.deepEqual(st.imports(from), ['cancel OPD_OFC']);
  assert.equal(st.$('#s-regs').innerHTML, '');
  assert.equal(st.$('#s-sum').innerHTML, result);
  assert.equal(st.step.anyImported(), true, 'cancel keeps what the round imported');
  // reset: a new template keeps the result on screen, but anyImported() starts again
  await st.step.reset('template');
  assert.equal(st.step.anyImported(), false);
  assert.equal(st.$('#s-sum').innerHTML, result);
  // reset of a check: every stage is cancelled before it returns; new files clear the result too
  st.back.fail = {};
  await st.click('#s-check');
  from = st.dom.calls.length;
  const locks = st.source.locks.length;
  await st.step.reset('files');
  assert.deepEqual(st.imports(from), ['cancel OPD_UC', 'cancel OPD_OFC']);
  assert.equal(st.$('#s-regs').innerHTML, '');
  assert.equal(st.$('#s-sum').innerHTML, '');
  assert.equal(st.$('#s-commit').hidden, true);
  assert.deepEqual(st.source.locks.slice(locks), [true, false], 'locked while the cancels run');
  assert.equal(st.step.working(), false);
});

test('onLoaded(null) when ar.mappings fails', async (t) => {
  const st = openStep(t, { mappings: new Error('ติดต่อไม่ได้') });
  await flush();
  assert.deepEqual(st.seen.loaded, [null]);
  assert.equal(st.$('#s-load').textContent, 'โหลด MAPPING ของทะเบียน OPD ไม่สำเร็จ กรุณารีเฟรชหน้า');
  assert.equal(st.$('#s-check').disabled, true);
  assert.equal(st.seen.changes, 1, 'the load ended: onChange once');
});

test('onLoaded is told once: a failure after MAPPING answered shows the banner and tells nothing more', async (t) => {
  // OPD_UC's ar.meta answer cannot be read, after onLoaded(installed) ran
  const st = openStep(t, { metas: { OPD_UC: { counts: { cases: 5, unmapped: NO_TEXT } } } });
  await flush();
  assert.deepEqual(st.seen.loaded, [ALL]);
  assert.equal(st.$('#s-load').textContent, 'โหลด MAPPING ของทะเบียน OPD ไม่สำเร็จ กรุณารีเฟรชหน้า');
  assert.equal(st.$('#s-check').disabled, true);
});

test('onCommitted gets the registers installed at the last check, which may be more than when the step loaded', async (t) => {
  const st = openStep(t, { mappings: { regs: { OPD_UC: ['UC ใน จังหวัด'] } } });
  await flush();
  assert.deepEqual(st.seen.loaded, [['OPD_UC']]);
  st.back.mappings = { regs: { OPD_UC: ['UC ใน จังหวัด'], OPD_OFC: ['ข้าราชการ'] } };
  await st.click('#s-check');
  await st.click('#s-go');
  assert.deepEqual(st.seen.committed, [['OPD_UC', 'OPD_OFC']]);
});

test('the all-registers page asks the history of every register installed at the check once a commit lands', async (t) => {
  const { back, fn } = fakeBackend({ mappings: { regs: { OPD_UC: ['UC ใน จังหวัด'] } } });
  const dom = installDom({ api: fn });
  t.after(() => dom.uninstall());
  const $ = (s) => dom.root.querySelector(s);
  const asked = (from) => dom.calls.slice(from).filter(([a]) => a === 'ar.imports.list').map(([, p]) => p.reg);
  await mount(dom.root); await flush();
  assert.deepEqual(asked(0), ['OPD_UC']);
  const input = $('#s-file');
  input.files = [xlsxFile('setup.xlsx', sheet('UC ใน จังหวัด', 'ข้าราชการ'))];
  fire(input, 'change'); await flush();
  // an admin installed OPD_OFC since the page opened
  back.mappings = { regs: { OPD_UC: ['UC ใน จังหวัด'], OPD_OFC: ['ข้าราชการ'] } };
  $('#s-check').click(); await flush();
  assert.deepEqual(importsOf(dom.calls).filter((s) => s.startsWith('begin')), ['begin OPD_UC', 'begin OPD_OFC']);
  const from = dom.calls.length;
  $('#s-go').click(); await flush();
  assert.deepEqual(asked(from), ['OPD_UC', 'OPD_OFC']);
  assert.equal($('#s-hist').hasAttribute('aria-busy'), false);
});

test('holds() is true only while a register is staged and waits for its import: not before a check, not after a cancel or the import', async (t) => {
  const st = openStep(t);
  await flush();
  assert.equal(st.step.holds(), false, 'before a check');
  await st.click('#s-check');
  assert.equal(st.step.holds(), true, 'staged, waiting for the import');
  await st.click('#s-cancel');
  assert.equal(st.step.holds(), false, 'after a cancel');
  await st.click('#s-check');
  assert.equal(st.step.holds(), true);
  await st.click('#s-go');
  assert.equal(st.step.holds(), false, 'after the import');
  assert.equal(st.seen.committed.length, 1);
});

test('holds() leaves out a register whose commit failed (its stage is never imported without a retry); the retry stages it again', async (t) => {
  const st = openStep(t, { fail: { 'ar.import.commit': { OPD_OFC: refused('นำเข้าไม่ได้') } } });
  await flush();
  await st.click('#s-check');
  await st.click('#s-go');
  assert.equal(st.$('#s-retry').hidden, false, 'OPD_OFC failed and keeps its stage');
  assert.equal(st.step.holds(), false);
  st.back.fail = {};
  await st.click('#s-again');
  assert.equal(st.step.holds(), true, 'staged again, waiting for the import');
});
