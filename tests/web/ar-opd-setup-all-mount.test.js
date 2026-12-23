// mount() of the all-registers OPD setup page (#/ar/OPD/setup) in the fake DOM (tests/helpers/fake-dom.js), with a fake
// backend: the page driven as a clerk drives it, read back from what it draws and what it sends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush, xlsxFile } from '../helpers/fake-dom.js';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { ApiError } = await import('../../web/js/api.js');
const { STATE_TEXT, noOwnerHtml, mount } = await import('../../web/js/views/ar-opd-setup-all.js');
const { AR_REGS, OPD_REGS } = await import('../../web/js/ar/registers.js');
const { ownTemplatesFailed } = await import('../../web/js/ar/borrow.js');
const { NO_ROWS_MSG } = await import('../../web/js/ar/view-util.js');

const COUNT_UNKNOWN = 'อ่านจำนวนรายในทะเบียนไม่สำเร็จ จึงถือเป็นทะเบียนว่าง';

const SPEC = { type: 'SETUP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'สิทธิ', amount: { col: 'ภาระหนี้' } };
// One visit per right; HN starts with 99, no 13-digit numbers.
const visitsFile = (...rights) => xlsxFile('setup.xlsx', [['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ภาระหนี้'],
  ...rights.map((r, i) => [`99000${i + 1}`, '2026-11-05', `08:${10 + i}`, r, 100 + i])]);
const cases = (n, unmapped = 0) => ({ counts: { cases: n, unmapped } });
const previewOf = (n, conflicts) => ({
  total: n, counts: { new: n - conflicts, same: 0, conflict: conflicts }, byAccount: [], unmapped: [], conflictTotal: conflicts,
  conflicts: Array.from({ length: conflicts }, (_, i) => ({ i, an: `99xxx0${i + 1} 2026-11-05 08:10`, name: 'ผู้ป่วยทดสอบ',
    old: { setup: 100, cr: 0, right: 'UC' }, new: { setup: 120, cr: 0, right: 'UC' } })),
});
// A promise the test settles when it wants: an answer of the fake backend waits on it.
const later = () => { let release; const p = new Promise((r) => { release = r; }); return { p, release }; };
// An API error the backend sends for a call it turns down; its code is not one the stage retries.
const refused = (message) => new ApiError('INVALID_INPUT', message);
// No text form: drawing it throws a TypeError (an answer the page cannot use, not an API error).
const NO_TEXT = { toString: 0, valueOf: 0 };

// The rejections nobody handled while `fn` ran and the page settled.
async function unhandled(fn) {
  const seen = [];
  const on = (e) => seen.push(e);
  process.on('unhandledRejection', on);
  try { await fn(); await flush(); } finally { process.off('unhandledRejection', on); }
  return seen;
}

// The backend `back` may change between steps: mappings (the ar.mappings answer, or an Error), metas ({ [reg]: ar.meta
// answer | Error }), history ({ [reg]: imports }), conflicts ({ [reg]: n in its preview }), wait ({ [action]: a promise
// its answers wait on }), fail ({ [action]: { [reg]: the Error that register's call throws } }). Each begin gets its own
// importId; a commit creates the visits staged less the conflicts, and ar.meta counts them from then on, as the backend does.
function openPage(t, b) {
  const back = { metas: {}, history: {}, conflicts: {}, wait: {}, fail: {}, ...b };
  const sent = {}, made = {}, ids = {};
  let begun = 0;
  const answer = (x) => { if (x instanceof Error) throw x; return x; };
  const dom = installDom({
    api: async (action, p) => {
      if (back.wait[action]) await back.wait[action];
      if (back.fail[action] && Object.hasOwn(back.fail[action], p.reg)) throw back.fail[action][p.reg];
      switch (action) {
        case 'ar.mappings': return answer(back.mappings);
        case 'ar.meta': {
          const m = answer(back.metas[p.reg] ?? new Error('ไม่มีคำตอบ'));
          return made[p.reg] ? { ...m, counts: { ...m.counts, cases: m.counts.cases + made[p.reg] } } : m;
        }
        case 'ar.imports.list': return { imports: back.history[p.reg] || [] };
        case 'ar.templates.list': return { templates: p.reg === 'OPD_UC' ? [{ name: 'T', payer: '', spec: SPEC }] : [] };
        case 'ar.import.begin': {
          sent[p.reg] = p.rowCount;
          const importId = `I-${p.reg}-${++begun}`;
          (ids[p.reg] ||= []).push(importId);
          return { importId };
        }
        case 'ar.import.chunk': case 'ar.import.cancel': return {};
        case 'ar.import.preview': return previewOf(sent[p.reg], back.conflicts[p.reg] || 0);
        case 'ar.import.commit': {
          const conflicts = back.conflicts[p.reg] || 0, created = sent[p.reg] - conflicts;
          made[p.reg] = (made[p.reg] || 0) + created;
          return { created, crCreated: 0, same: 0, conflicts, applied: p.applyAll ? conflicts : p.applyRows.length };
        }
        default: throw new Error(`unexpected ${action}`);
      }
    },
  });
  t.after(() => dom.uninstall());
  const $ = (s) => dom.root.querySelector(s);
  const row = (reg) => dom.root.querySelectorAll('#s-regs tbody tr').find((tr) => tr.firstElementChild?.textContent === AR_REGS[reg].short) || null;
  return {
    dom, back, $,
    open: async () => { await mount(dom.root); await flush(); },
    pick: async (file) => { const input = $('#s-file'); input.files = [file]; fire(input, 'change'); await flush(); },
    click: async (el) => { (typeof el === 'string' ? $(el) : el).click(); await flush(); },
    // the element with the focus is `el` (named by its tag and attributes when it is not)
    hasFocus: (el) => {
      const a = dom.document.activeElement;
      assert.ok(el && a === el, `the focus is on ${a.outerHTML.slice(0, a.outerHTML.indexOf('>') + 1)}`);
    },
    // "REG:visits" for each ar.import.begin, from call `from` on
    begins: (from = 0) => dom.calls.slice(from).filter(([a]) => a === 'ar.import.begin').map(([, p]) => `${p.reg}:${p.rowCount}`),
    // "step REG" for each ar.import.* call (begin, chunk, preview, commit, cancel), from call `from` on
    imports: (from = 0) => dom.calls.slice(from).filter(([a]) => a.startsWith('ar.import.')).map(([a, p]) => `${a.slice('ar.import.'.length)} ${p.reg}`),
    // the importIds the backend gave a register's begins, oldest first
    issued: (reg) => ids[reg] || [],
    // a register's row in the summary table, its include box and its <details> (found by the register's name)
    row,
    box: (reg) => $(`#s-regs .ar-inc[data-reg="${reg}"]`),
    details: (reg) => dom.root.querySelectorAll('#s-regs details').find((d) => d.querySelector('summary')?.textContent === AR_REGS[reg].short) || null,
    // the text of a register's status cell (its state or error, then its include box when it has one)
    state: (reg) => row(reg).children.at(-1).textContent,
  };
}

test('each check reads MAPPING and the case counts again: the split of a second check uses the new MAPPING', async (t) => {
  const pg = openPage(t, { mappings: { regs: { OPD_UC: ['UC ใน จังหวัด'], OPD_OFC: ['ข้าราชการ'] } }, metas: { OPD_UC: cases(5), OPD_OFC: cases(0) } });
  await pg.open();
  await pg.pick(visitsFile('UC ใน จังหวัด', 'UC นอก จังหวัด', 'ข้าราชการ', 'ประกันสังคม'));
  await pg.click('#s-check');
  assert.deepEqual(pg.begins(), ['OPD_UC:1'], 'OPD_OFC has no cases yet: it waits for its tick');
  await pg.click('#s-cancel');
  // meanwhile an admin changed the MAPPING (OPD_UC takes a second right, OPD_SSS is installed) and the counts moved
  pg.back.mappings = { regs: { OPD_UC: ['UC ใน จังหวัด', 'UC นอก จังหวัด'], OPD_OFC: ['ข้าราชการ'], OPD_SSS: ['ประกันสังคม'] } };
  pg.back.metas = { OPD_UC: new Error('x'), OPD_OFC: cases(4, 2), OPD_SSS: new Error('x') };
  const hold = later();
  pg.back.wait['ar.mappings'] = hold.p;
  const from = pg.dom.calls.length;
  await pg.click('#s-check');
  assert.equal(pg.$('#s-msg').textContent, 'กำลังโหลด MAPPING ของทะเบียน OPD');
  assert.deepEqual(pg.begins(from), [], 'nothing is split before MAPPING is in');
  hold.release(); await flush();
  const asked = pg.dom.calls.slice(from).map(([a, p]) => (a === 'ar.meta' ? `meta ${p.reg}` : a));
  assert.deepEqual(asked.slice(0, 4), ['ar.mappings', 'meta OPD_UC', 'meta OPD_OFC', 'meta OPD_SSS']);
  // OPD_UC: both UC rights now, and its count, unread this time, stays 5; OPD_OFC: its fresh count 4 replaces 0
  assert.deepEqual(pg.begins(from), ['OPD_UC:2', 'OPD_OFC:1']);
  // OPD_SSS: installed since the page opened and its count never read: empty, and the row says why
  assert.ok(pg.row('OPD_SSS').textContent.includes(COUNT_UNKNOWN));
  assert.ok(pg.box('OPD_SSS') && !pg.box('OPD_SSS').checked);
  assert.match(pg.$('#ar-unmapped').textContent, /ทะเบียน OPD จ่ายตรง: มี 2 รายที่สิทธิยังไม่จับคู่/);
  assert.equal(pg.$('#s-msg').textContent, '');
});

test('MAPPING that cannot be read at a check: nothing is staged, the line says so and the check can be pressed again', async (t) => {
  const v1 = { regs: { OPD_UC: ['UC ใน จังหวัด'] } };
  const pg = openPage(t, { mappings: v1, metas: { OPD_UC: cases(5) } });
  await pg.open();
  await pg.pick(visitsFile('UC ใน จังหวัด'));
  pg.back.mappings = new Error('ติดต่อไม่ได้');
  assert.deepEqual(await unhandled(() => pg.click('#s-check')), []);
  assert.equal(pg.dom.calls.filter(([a]) => a === 'ar.mappings').length, 2, 'asked again at the check');
  assert.deepEqual(pg.begins(), []);
  assert.equal(pg.$('#s-msg').textContent, 'โหลด MAPPING ของทะเบียน OPD ไม่สำเร็จ กรุณากดตรวจสอบไฟล์อีกครั้ง');
  assert.equal(pg.$('#s-act').hidden, false);
  assert.equal(pg.$('#s-check').disabled, false);
  assert.equal(pg.$('#s-load').textContent, '', 'not the banner of a page that could not open');
  pg.back.mappings = v1;
  await pg.click('#s-check');
  assert.deepEqual(pg.begins(), ['OPD_UC:1']);
});

test('an error that is not an API error (a MAPPING answer the check cannot read) reads in Thai; nothing is staged and the check can be pressed again', async (t) => {
  const v1 = { regs: { OPD_UC: ['UC ใน จังหวัด'] } };
  const pg = openPage(t, { mappings: v1, metas: { OPD_UC: cases(5) } });
  await pg.open();
  await pg.pick(visitsFile('UC ใน จังหวัด'));
  pg.back.mappings = { regs: { OPD_UC: [NO_TEXT] } };
  assert.deepEqual(await unhandled(() => pg.click('#s-check')), []);
  assert.equal(pg.$('#s-msg').textContent, 'ทำรายการไม่สำเร็จ');
  assert.deepEqual(pg.begins(), []);
  assert.equal(pg.$('#s-act').hidden, false);
  assert.equal(pg.$('#s-check').disabled, false);
  pg.back.mappings = v1;
  await pg.click('#s-check');
  assert.deepEqual(pg.begins(), ['OPD_UC:1']);
});

test('a register whose ar.meta fails at a check keeps the unmapped-rights warning last read for it, as it keeps its count', async (t) => {
  const pg = openPage(t, {
    mappings: { regs: { OPD_UC: ['UC ใน จังหวัด'], OPD_OFC: ['ข้าราชการ'] } }, metas: { OPD_UC: cases(5, 1), OPD_OFC: cases(4, 2) },
  });
  await pg.open();
  const ofcWarn = /ทะเบียน OPD จ่ายตรง: มี 2 รายที่สิทธิยังไม่จับคู่/;
  assert.match(pg.$('#ar-unmapped').textContent, /ทะเบียน OPD UC: มี 1 ราย/);
  assert.match(pg.$('#ar-unmapped').textContent, ofcWarn);
  await pg.pick(visitsFile('UC ใน จังหวัด', 'ข้าราชการ'));
  pg.back.metas = { OPD_UC: cases(5, 3), OPD_OFC: new Error('ติดต่อไม่ได้') };
  await pg.click('#s-check');
  // OPD_UC answered: its new figure; OPD_OFC did not: its warning and its count (4: staged without a tick) stay
  assert.match(pg.$('#ar-unmapped').textContent, /ทะเบียน OPD UC: มี 3 ราย/);
  assert.match(pg.$('#ar-unmapped').textContent, ofcWarn);
  assert.deepEqual(pg.begins(), ['OPD_UC:1', 'OPD_OFC:1']);
  // once OPD_OFC answers again, its answer counts: no unmapped right, no line
  await pg.click('#s-cancel');
  pg.back.metas.OPD_OFC = cases(4, 0);
  await pg.click('#s-check');
  assert.doesNotMatch(pg.$('#ar-unmapped').textContent, /OPD จ่ายตรง/);
  assert.match(pg.$('#ar-unmapped').textContent, /ทะเบียน OPD UC: มี 3 ราย/);
});

// OPD_UC (conflicts: open by the rule) and OPD_OFC (none: closed, unless `b` gives it conflicts) are staged; OPD_SSS has
// no cases yet and waits for its tick. `b` changes the fake backend.
async function readyPage(t, b = {}) {
  const pg = openPage(t, {
    mappings: { regs: { OPD_UC: ['UC ใน จังหวัด'], OPD_OFC: ['ข้าราชการ'], OPD_SSS: ['ประกันสังคม'] } },
    metas: { OPD_UC: cases(5), OPD_OFC: cases(3), OPD_SSS: cases(0) },
    conflicts: { OPD_UC: 1, OPD_SSS: 1 }, ...b,
  });
  await pg.open();
  await pg.pick(visitsFile('UC ใน จังหวัด', 'ข้าราชการ', 'ประกันสังคม'));
  await pg.click('#s-check');
  assert.deepEqual(pg.begins(), ['OPD_UC:1', 'OPD_OFC:1']);
  assert.equal(pg.details('OPD_UC').open, true);
  assert.equal(pg.details('OPD_OFC').open, Boolean(pg.back.conflicts.OPD_OFC));
  return pg;
}

test('a redraw keeps the registers the user opened or closed and gives the focus back to the box ticked', async (t) => {
  const pg = await readyPage(t);
  await pg.click(pg.details('OPD_UC').querySelector('summary'));
  await pg.click(pg.details('OPD_OFC').querySelector('summary'));
  const box = pg.box('OPD_SSS');
  box.focus(); // a click focuses the box
  await pg.click(box);
  assert.deepEqual(pg.begins().slice(2), ['OPD_SSS:1']);
  assert.ok(pg.box('OPD_SSS') !== box, 'the table was drawn again');
  pg.hasFocus(pg.box('OPD_SSS'));
  assert.equal(pg.box('OPD_SSS').checked, true);
  assert.equal(pg.details('OPD_UC').open, false, 'closed by the user');
  assert.equal(pg.details('OPD_OFC').open, true, 'opened by the user');
  assert.equal(pg.details('OPD_SSS').open, true, 'never touched: open for its conflict');
  // a new plan starts from the rule again
  await pg.click('#s-cancel');
  await pg.click('#s-check');
  assert.equal(pg.details('OPD_UC').open, true);
  assert.equal(pg.details('OPD_OFC').open, false);
});

test('the focus moved to a summary in the table while a register stages comes back to that summary', async (t) => {
  const pg = await readyPage(t);
  const hold = later();
  pg.back.wait['ar.import.begin'] = hold.p;
  const box = pg.box('OPD_SSS');
  box.focus();
  await pg.click(box); // OPD_SSS is staging: the table was drawn once and waits for the second draw
  pg.hasFocus(pg.box('OPD_SSS'));
  const summary = pg.details('OPD_OFC').querySelector('summary');
  summary.focus();
  summary.click();
  hold.release(); await flush();
  assert.ok(pg.details('OPD_OFC').querySelector('summary') !== summary, 'the table was drawn again');
  pg.hasFocus(pg.details('OPD_OFC').querySelector('summary'));
  assert.equal(pg.details('OPD_OFC').open, true);
});

test('the focus on a conflict box while a register stages comes back to the same box of the same register', async (t) => {
  // OPD_UC and OPD_OFC both have two conflicts (both open by the rule): their boxes carry the same data-i 0 and 1
  const pg = await readyPage(t, { conflicts: { OPD_UC: 2, OPD_OFC: 2, OPD_SSS: 1 } });
  const hold = later();
  pg.back.wait['ar.import.begin'] = hold.p;
  await pg.click(pg.box('OPD_SSS')); // OPD_SSS is staging: the table waits for its second draw
  const conflictBox = () => pg.details('OPD_OFC').querySelectorAll('.cf-sel')[1];
  const was = conflictBox();
  assert.equal(was.dataset.i, '1');
  was.focus();
  pg.hasFocus(was);
  hold.release(); await flush();
  assert.ok(pg.details('OPD_SSS'), 'OPD_SSS is staged');
  assert.ok(conflictBox() !== was, 'the table was drawn again');
  // OPD_OFC's box, not the box of OPD_UC (first in the page) with the same data-i
  pg.hasFocus(conflictBox());
});

test('a redraw while the focus is outside the table leaves the focus where it is', async (t) => {
  const pg = await readyPage(t);
  // the drop box: never disabled (a button the run disables would lose the focus in a browser whatever the page does)
  const drop = pg.$('#s-drop');
  drop.focus();
  pg.hasFocus(drop);
  await pg.click(pg.box('OPD_SSS')); // ticked without taking the focus
  assert.deepEqual(pg.begins().slice(2), ['OPD_SSS:1']);
  pg.hasFocus(drop);
});

test('a history answer the page cannot draw (not an API error) does not leave the history loading', async (t) => {
  const pg = openPage(t, {
    mappings: { regs: { OPD_UC: ['UC ใน จังหวัด'] } }, metas: { OPD_UC: cases(5) },
    history: { OPD_UC: [{ kind: 'SETUP', started_at: '2026-12-01T03:00:00Z', username: NO_TEXT, file_names: 'a.xlsx', row_count: 1, state: 'done' }] },
  });
  assert.deepEqual(await unhandled(() => pg.open()), []);
  assert.equal(pg.$('#s-hist').hasAttribute('aria-busy'), false);
  assert.match(pg.$('#s-hist').textContent, /โหลดประวัติการนำเข้าไม่สำเร็จ/);
});

test('a MAPPING answer the page cannot read (not an API error) shows the MAPPING banner and does not leave the history loading', async (t) => {
  const pg = openPage(t, { mappings: { regs: { OPD_UC: [NO_TEXT] } } });
  assert.deepEqual(await unhandled(() => pg.open()), []);
  assert.match(pg.$('#s-load').textContent, /โหลด MAPPING ของทะเบียน OPD ไม่สำเร็จ กรุณารีเฟรชหน้า/);
  assert.equal(pg.$('#s-hist').hasAttribute('aria-busy'), false);
  assert.match(pg.$('#s-hist').textContent, /โหลดประวัติการนำเข้าไม่สำเร็จ/);
});

// ---- The flows of a check, a commit, a retry and a cancel ----

test('a check stages the registers with rows in register order; an empty register is not staged until ticked', async (t) => {
  const pg = openPage(t, {
    // OPD_LGO has no MAPPING yet and OPD_OTH is not installed
    mappings: { regs: { OPD_UC: ['UC ใน จังหวัด'], OPD_OFC: ['ข้าราชการ'], OPD_LGO: [], OPD_SSS: ['ประกันสังคม'] } },
    metas: { OPD_UC: cases(5), OPD_OFC: cases(0), OPD_LGO: cases(0), OPD_SSS: cases(2) },
  });
  await pg.open();
  // the file lists the rights out of register order
  await pg.pick(visitsFile('ประกันสังคม', 'ข้าราชการ', 'ประกันสังคม', 'UC ใน จังหวัด'));
  const from = pg.dom.calls.length;
  await pg.click('#s-check');
  // one register after another, OPD_REGS order; OPD_OFC (no cases yet) gets no call at all
  assert.deepEqual(pg.imports(from), ['begin OPD_UC', 'chunk OPD_UC', 'preview OPD_UC', 'begin OPD_SSS', 'chunk OPD_SSS', 'preview OPD_SSS']);
  assert.deepEqual(pg.begins(from), ['OPD_UC:1', 'OPD_SSS:2']);
  const rights = (reg) => pg.dom.calls.filter(([a, p]) => a === 'ar.import.chunk' && p.reg === reg).flatMap(([, p]) => p.rows.map((r) => r.right_name));
  assert.deepEqual(rights('OPD_UC'), ['UC ใน จังหวัด']);
  assert.deepEqual(rights('OPD_SSS'), ['ประกันสังคม', 'ประกันสังคม']);
  // one row per register, in register order, each with its state
  assert.deepEqual(pg.dom.root.querySelectorAll('#s-regs tbody tr').map((tr) => tr.firstElementChild.textContent), OPD_REGS.map((reg) => AR_REGS[reg].short));
  assert.equal(pg.state('OPD_UC'), STATE_TEXT.ready);
  assert.ok(pg.state('OPD_OFC').startsWith(STATE_TEXT.empty), pg.state('OPD_OFC'));
  assert.equal(pg.state('OPD_LGO'), STATE_TEXT['no-mapping']);
  assert.equal(pg.state('OPD_SSS'), STATE_TEXT.ready);
  assert.equal(pg.state('OPD_OTH'), STATE_TEXT['not-installed']);
  // only the empty register offers its box, unticked; only the staged registers have a preview
  assert.deepEqual(pg.dom.root.querySelectorAll('#s-regs .ar-inc').map((b) => [b.dataset.reg, b.checked]), [['OPD_OFC', false]]);
  assert.deepEqual(pg.dom.root.querySelectorAll('#s-regs details').map((d) => d.dataset.reg), ['OPD_UC', 'OPD_SSS']);
  assert.equal(pg.$('#s-commit').hidden, false);
  assert.equal(pg.$('#s-go').textContent, 'นำเข้า 2 ทะเบียน (ข้าม OPD จ่ายตรง)');
  assert.equal(pg.$('#s-act').hidden, true, 'no second check while registers are staged');
});

// OPD_UC has cases; OPD_OFC has none yet.
const ucAndEmptyOfc = (b = {}) => ({
  mappings: { regs: { OPD_UC: ['UC ใน จังหวัด'], OPD_OFC: ['ข้าราชการ'] } }, metas: { OPD_UC: cases(5), OPD_OFC: cases(0) }, ...b,
});

test('ticking an empty register stages it; unticking cancels that stage and it reads empty again', async (t) => {
  const pg = openPage(t, ucAndEmptyOfc());
  await pg.open();
  await pg.pick(visitsFile('UC ใน จังหวัด', 'ข้าราชการ'));
  await pg.click('#s-check');
  assert.deepEqual(pg.begins(), ['OPD_UC:1']);
  await pg.click(pg.box('OPD_OFC'));
  assert.deepEqual(pg.begins(), ['OPD_UC:1', 'OPD_OFC:1']);
  assert.ok(pg.state('OPD_OFC').startsWith(STATE_TEXT.ready), pg.state('OPD_OFC'));
  assert.equal(pg.box('OPD_OFC').checked, true);
  assert.ok(pg.details('OPD_OFC'));
  assert.equal(pg.$('#s-go').textContent, 'นำเข้า 2 ทะเบียน');
  const from = pg.dom.calls.length;
  await pg.click(pg.box('OPD_OFC'));
  // its own stage is cancelled, OPD_UC's is not
  assert.deepEqual(pg.dom.calls.slice(from), [['ar.import.cancel', { reg: 'OPD_OFC', importId: pg.issued('OPD_OFC')[0] }]]);
  assert.ok(pg.state('OPD_OFC').startsWith(STATE_TEXT.empty), pg.state('OPD_OFC'));
  assert.equal(pg.box('OPD_OFC').checked, false);
  assert.equal(pg.details('OPD_OFC'), null);
  assert.equal(pg.state('OPD_UC'), STATE_TEXT.ready);
  assert.equal(pg.$('#s-go').textContent, 'นำเข้า 1 ทะเบียน (ข้าม OPD จ่ายตรง)');
});

for (const step of ['chunk', 'preview']) {
  test(`unticking an empty register whose stage failed after its begin (at its ${step}) cancels that stage`, async (t) => {
    const pg = openPage(t, ucAndEmptyOfc({ fail: { [`ar.import.${step}`]: { OPD_OFC: refused('ส่งข้อมูลไม่สำเร็จ') } } }));
    await pg.open();
    await pg.pick(visitsFile('UC ใน จังหวัด', 'ข้าราชการ'));
    await pg.click('#s-check');
    await pg.click(pg.box('OPD_OFC'));
    assert.deepEqual(pg.begins(), ['OPD_UC:1', 'OPD_OFC:1']);
    assert.ok(pg.state('OPD_OFC').startsWith('ส่งข้อมูลไม่สำเร็จ'), pg.state('OPD_OFC'));
    assert.equal(pg.box('OPD_OFC').checked, true);
    assert.equal(pg.$('#s-retry').hidden, false);
    const from = pg.dom.calls.length;
    await pg.click(pg.box('OPD_OFC'));
    // the stage its begin left on the backend is dropped, by the importId of that begin
    assert.deepEqual(pg.dom.calls.slice(from), [['ar.import.cancel', { reg: 'OPD_OFC', importId: pg.issued('OPD_OFC')[0] }]]);
    assert.ok(pg.state('OPD_OFC').startsWith(STATE_TEXT.empty), pg.state('OPD_OFC'));
    assert.equal(pg.box('OPD_OFC').checked, false);
    assert.equal(pg.$('#s-retry').hidden, true);
  });
}

// OPD_UC, OPD_OFC and OPD_SSS have cases: a check stages the three. A fourth right, no register's, gets the no-owner box.
async function threeStaged(t, b = {}) {
  const pg = openPage(t, {
    mappings: { regs: { OPD_UC: ['UC ใน จังหวัด'], OPD_OFC: ['ข้าราชการ'], OPD_SSS: ['ประกันสังคม'] } },
    metas: { OPD_UC: cases(5), OPD_OFC: cases(3), OPD_SSS: cases(2) }, ...b,
  });
  await pg.open();
  await pg.pick(visitsFile('UC ใน จังหวัด', 'ข้าราชการ', 'ประกันสังคม', 'ต่างด้าว'));
  await pg.click('#s-check');
  assert.deepEqual(pg.begins(), ['OPD_UC:1', 'OPD_OFC:1', 'OPD_SSS:1']);
  return pg;
}
const NOT_FOUND = 'ไม่พบการนำเข้านี้ กรุณานำเข้าใหม่';

test('a commit that fails for some registers says the import is not complete; a retry stages only those, and the imported registers are left alone', async (t) => {
  const pg = await threeStaged(t, { fail: { 'ar.import.commit': { OPD_OFC: refused(NOT_FOUND) } } });
  let from = pg.dom.calls.length;
  await pg.click('#s-go');
  assert.deepEqual(pg.imports(from), ['commit OPD_UC', 'commit OPD_OFC', 'commit OPD_SSS']);
  const sum = pg.$('#s-sum');
  assert.equal(sum.querySelector('[role="alert"]').textContent, 'นำเข้าไม่ครบ: OPD จ่ายตรง');
  assert.ok(sum.textContent.includes(NOT_FOUND));
  assert.equal(pg.state('OPD_UC'), STATE_TEXT.done);
  assert.equal(pg.state('OPD_OFC'), NOT_FOUND);
  assert.equal(pg.state('OPD_SSS'), STATE_TEXT.done);
  assert.equal(pg.$('#s-retry').hidden, false);
  assert.equal(pg.$('#s-commit').hidden, true);
  assert.deepEqual(pg.dom.toasts(), []);
  pg.back.fail = {};
  from = pg.dom.calls.length;
  await pg.click('#s-again');
  assert.deepEqual(pg.imports(from), ['cancel OPD_OFC', 'begin OPD_OFC', 'chunk OPD_OFC', 'preview OPD_OFC']);
  assert.equal(pg.state('OPD_UC'), STATE_TEXT.done);
  assert.equal(pg.state('OPD_OFC'), STATE_TEXT.ready);
  assert.equal(pg.state('OPD_SSS'), STATE_TEXT.done);
  assert.equal(pg.$('#s-go').textContent, 'นำเข้า 1 ทะเบียน');
  await pg.click('#s-go');
  // the commit sends the new stage of OPD_OFC only; the imported registers get no call from the retry on
  assert.deepEqual(pg.imports(from), ['cancel OPD_OFC', 'begin OPD_OFC', 'chunk OPD_OFC', 'preview OPD_OFC', 'commit OPD_OFC']);
  const commit = pg.dom.calls.filter(([a]) => a === 'ar.import.commit').at(-1)[1];
  assert.equal(commit.importId, pg.issued('OPD_OFC').at(-1));
  // every register is in now: the result lists the three, the plan and the files go
  assert.ok(!sum.textContent.includes('นำเข้าไม่ครบ'));
  assert.deepEqual(sum.querySelectorAll('tbody tr').map((tr) => tr.firstElementChild.textContent), ['OPD UC', 'OPD จ่ายตรง', 'OPD ประกันสังคม']);
  assert.deepEqual(pg.dom.toasts(), ['นำเข้าแล้ว']);
  assert.equal(pg.$('#s-regs').innerHTML, '');
});

test('a retry cancels the stage of each failed register first, and no stage of an imported register', async (t) => {
  const pg = await threeStaged(t, { fail: { 'ar.import.commit': { OPD_OFC: refused(NOT_FOUND) } } });
  await pg.click('#s-go');
  pg.back.fail = {};
  const from = pg.dom.calls.length;
  await pg.click('#s-again');
  assert.deepEqual(pg.imports(from), ['cancel OPD_OFC', 'begin OPD_OFC', 'chunk OPD_OFC', 'preview OPD_OFC']);
  assert.equal(pg.dom.calls.slice(from).find(([a]) => a === 'ar.import.cancel')[1].importId, pg.issued('OPD_OFC')[0]);
});

test('a register that failed while staged, with others ready: a retry cancels only the failed one', async (t) => {
  const pg = await threeStaged(t, { fail: { 'ar.import.chunk': { OPD_OFC: refused('x') } } });
  assert.equal(pg.state('OPD_UC'), STATE_TEXT.ready);
  assert.equal(pg.state('OPD_OFC'), 'x');
  assert.equal(pg.$('#s-retry').hidden, false);
  pg.back.fail = {};
  const from = pg.dom.calls.length;
  await pg.click('#s-again');
  assert.deepEqual(pg.imports(from), ['cancel OPD_OFC', 'begin OPD_OFC', 'chunk OPD_OFC', 'preview OPD_OFC']);
  assert.equal(pg.dom.calls.slice(from).find(([a]) => a === 'ar.import.cancel')[1].importId, pg.issued('OPD_OFC')[0]);
  assert.equal(pg.state('OPD_UC'), STATE_TEXT.ready);
  assert.equal(pg.state('OPD_OFC'), STATE_TEXT.ready);
});

test('a register whose begin failed (no importId): a retry cancels no ready register and stages only that one', async (t) => {
  const pg = openPage(t, {
    mappings: { regs: { OPD_UC: ['UC ใน จังหวัด'], OPD_OFC: ['ข้าราชการ'], OPD_SSS: ['ประกันสังคม'] } },
    metas: { OPD_UC: cases(5), OPD_OFC: cases(3), OPD_SSS: cases(2) },
    fail: { 'ar.import.begin': { OPD_OFC: refused('เริ่มนำเข้าไม่สำเร็จ') } },
  });
  await pg.open();
  await pg.pick(visitsFile('UC ใน จังหวัด', 'ข้าราชการ', 'ประกันสังคม', 'ต่างด้าว'));
  await pg.click('#s-check');
  assert.equal(pg.state('OPD_UC'), STATE_TEXT.ready);
  assert.equal(pg.state('OPD_OFC'), 'เริ่มนำเข้าไม่สำเร็จ');
  assert.equal(pg.state('OPD_SSS'), STATE_TEXT.ready);
  assert.equal(pg.$('#s-retry').hidden, false);
  pg.back.fail = {};
  const from = pg.dom.calls.length;
  await pg.click('#s-again');
  assert.deepEqual(pg.imports(from), ['begin OPD_OFC', 'chunk OPD_OFC', 'preview OPD_OFC']);
  assert.equal(pg.state('OPD_UC'), STATE_TEXT.ready);
  assert.equal(pg.state('OPD_OFC'), STATE_TEXT.ready);
  assert.equal(pg.state('OPD_SSS'), STATE_TEXT.ready);
});

test('cancel after a retry keeps the result of the round, which already imported some registers', async (t) => {
  const pg = await threeStaged(t, { fail: { 'ar.import.commit': { OPD_OFC: refused(NOT_FOUND) } } });
  await pg.click('#s-go');
  pg.back.fail = {};
  await pg.click('#s-again');
  const result = pg.$('#s-sum').innerHTML;
  assert.match(pg.$('#s-sum').textContent, /สรุปผลการนำเข้า[\s\S]*นำเข้าไม่ครบ: OPD จ่ายตรง/);
  const from = pg.dom.calls.length;
  await pg.click('#s-cancel');
  assert.deepEqual(pg.imports(from), ['cancel OPD_OFC']);
  assert.equal(pg.dom.calls.slice(from).find(([a]) => a === 'ar.import.cancel')[1].importId, pg.issued('OPD_OFC').at(-1));
  // the plan and its warnings go, the files stay to check again, and the result of the round stays as it was
  assert.equal(pg.$('#s-regs').innerHTML, '');
  assert.equal(pg.$('#s-combine').innerHTML, '');
  assert.equal(pg.$('#s-commit').hidden, true);
  assert.equal(pg.$('#s-retry').hidden, true);
  assert.equal(pg.$('#s-act').hidden, false);
  assert.equal(pg.$('#s-sum').innerHTML, result);
  assert.deepEqual(pg.dom.toasts(), ['ยกเลิกแล้ว']);
});

test('two checks pressed while MAPPING is still loading read it once and stage each register once', async (t) => {
  const pg = openPage(t, { mappings: { regs: { OPD_UC: ['UC ใน จังหวัด'], OPD_OFC: ['ข้าราชการ'] } }, metas: { OPD_UC: cases(5), OPD_OFC: cases(3) } });
  await pg.open();
  await pg.pick(visitsFile('UC ใน จังหวัด', 'ข้าราชการ'));
  const hold = later();
  pg.back.wait['ar.mappings'] = hold.p;
  const from = pg.dom.calls.length;
  await pg.click('#s-check');
  await pg.click('#s-check');
  hold.release(); await flush();
  assert.equal(pg.dom.calls.slice(from).filter(([a]) => a === 'ar.mappings').length, 1);
  assert.deepEqual(pg.begins(from), ['OPD_UC:1', 'OPD_OFC:1']);
});

test('the focus on a register\'s own control with an id comes back to that id when the table is drawn again', async (t) => {
  const pg = await readyPage(t);
  const hold = later();
  pg.back.wait['ar.import.begin'] = hold.p;
  await pg.click(pg.box('OPD_SSS')); // OPD_SSS is staging: the table waits for its second draw
  const all = () => pg.$('#s-OPD_UC-all');
  const was = all();
  assert.ok(was && was.id === 's-OPD_UC-all');
  was.focus();
  pg.hasFocus(was);
  hold.release(); await flush();
  assert.ok(pg.details('OPD_SSS'), 'OPD_SSS is staged');
  assert.ok(all() !== was, 'the table was drawn again');
  pg.hasFocus(all());
});

test('a register the user opened or closed keeps that after a retry, which is not a new plan', async (t) => {
  const pg = await readyPage(t, { fail: { 'ar.import.commit': { OPD_OFC: refused(NOT_FOUND) } } });
  await pg.click(pg.details('OPD_UC').querySelector('summary'));
  await pg.click(pg.details('OPD_OFC').querySelector('summary'));
  assert.deepEqual([pg.details('OPD_UC').open, pg.details('OPD_OFC').open], [false, true]);
  await pg.click('#s-go');
  assert.equal(pg.state('OPD_OFC'), NOT_FOUND);
  pg.back.fail = {};
  await pg.click('#s-again');
  assert.equal(pg.state('OPD_OFC'), STATE_TEXT.ready);
  assert.equal(pg.details('OPD_OFC').open, true, 'opened by the user, by the rule closed');
});

test('a retry whose cancel of the old stage throws still stages the failed register, and nothing is left unhandled', async (t) => {
  const pg = await threeStaged(t, { fail: { 'ar.import.commit': { OPD_OFC: refused(NOT_FOUND) } } });
  await pg.click('#s-go');
  pg.back.fail = { 'ar.import.cancel': { OPD_OFC: refused('ยกเลิกไม่สำเร็จ') } };
  const from = pg.dom.calls.length;
  assert.deepEqual(await unhandled(() => pg.click('#s-again')), []);
  assert.deepEqual(pg.imports(from), ['cancel OPD_OFC', 'begin OPD_OFC', 'chunk OPD_OFC', 'preview OPD_OFC']);
  assert.equal(pg.state('OPD_OFC'), STATE_TEXT.ready);
});

test('a check after a partial import draws the registers open or closed by the rule again, not as the user left them', async (t) => {
  const pg = await readyPage(t, { fail: { 'ar.import.commit': { OPD_OFC: refused(NOT_FOUND) } } });
  // the user closes OPD_UC (open for its conflict) and opens OPD_OFC
  await pg.click(pg.details('OPD_UC').querySelector('summary'));
  await pg.click(pg.details('OPD_OFC').querySelector('summary'));
  assert.deepEqual([pg.details('OPD_UC').open, pg.details('OPD_OFC').open], [false, true]);
  await pg.click('#s-go');
  assert.equal(pg.state('OPD_UC'), STATE_TEXT.done);
  assert.equal(pg.state('OPD_OFC'), NOT_FOUND);
  // no register is ready: the page offers the check, not the cancel
  assert.equal(pg.$('#s-commit').hidden, true);
  assert.equal(pg.$('#s-act').hidden, false);
  pg.back.fail = {};
  await pg.click('#s-check');
  assert.deepEqual(pg.begins().slice(2), ['OPD_UC:1', 'OPD_OFC:1']);
  assert.equal(pg.details('OPD_UC').open, true, 'open for its conflict');
  assert.equal(pg.details('OPD_OFC').open, false, 'no conflict: closed');
});

test('cancel when no register was imported this round clears the result', async (t) => {
  const pg = await threeStaged(t, {
    fail: { 'ar.import.commit': { OPD_UC: refused(NOT_FOUND), OPD_OFC: refused(NOT_FOUND), OPD_SSS: refused(NOT_FOUND) } },
  });
  await pg.click('#s-go');
  assert.equal(pg.$('#s-sum [role="alert"]').textContent, 'นำเข้าไม่ครบ: OPD UC, OPD จ่ายตรง, OPD ประกันสังคม');
  pg.back.fail = {};
  let from = pg.dom.calls.length;
  await pg.click('#s-again');
  assert.deepEqual(pg.begins(from), ['OPD_UC:1', 'OPD_OFC:1', 'OPD_SSS:1']);
  from = pg.dom.calls.length;
  await pg.click('#s-cancel');
  assert.deepEqual(pg.imports(from), ['cancel OPD_UC', 'cancel OPD_OFC', 'cancel OPD_SSS']);
  assert.equal(pg.$('#s-sum').innerHTML, '');
  assert.equal(pg.$('#s-regs').innerHTML, '');
  assert.equal(pg.$('#s-act').hidden, false);
});

// OPD_OFC, empty, is ticked; its stage fails after its begin (at `step`) and OPD_UC is imported: no register is ready,
// and the stage of OPD_OFC is still held on the backend.
async function ofcLeftStaged(t, step) {
  const pg = openPage(t, ucAndEmptyOfc({ fail: { [`ar.import.${step}`]: { OPD_OFC: refused(NOT_FOUND) } } }));
  await pg.open();
  await pg.pick(visitsFile('UC ใน จังหวัด', 'ข้าราชการ'));
  await pg.click('#s-check');
  await pg.click(pg.box('OPD_OFC'));
  await pg.click('#s-go');
  assert.deepEqual(pg.imports().filter((s) => s.startsWith('commit')), step === 'commit' ? ['commit OPD_UC', 'commit OPD_OFC'] : ['commit OPD_UC']);
  assert.equal(pg.state('OPD_UC'), STATE_TEXT.done);
  assert.ok(pg.state('OPD_OFC').startsWith(NOT_FOUND), pg.state('OPD_OFC'));
  assert.equal(pg.box('OPD_OFC').checked, true);
  assert.equal(pg.$('#s-act').hidden, false, 'the check is offered again');
  pg.back.fail = {};
  return pg;
}

for (const step of ['preview', 'commit']) {
  test(`a check after a stage that failed at its ${step} first cancels that stage, before any begin of the new plan`, async (t) => {
    const pg = await ofcLeftStaged(t, step);
    // MAPPING that cannot be read: nothing changes, and the stage waits for the next check
    pg.back.mappings = new Error('ติดต่อไม่ได้');
    let from = pg.dom.calls.length;
    await pg.click('#s-check');
    assert.deepEqual(pg.imports(from), []);
    assert.ok(pg.state('OPD_OFC').startsWith(NOT_FOUND), pg.state('OPD_OFC'));
    pg.back.mappings = ucAndEmptyOfc().mappings;
    from = pg.dom.calls.length;
    await pg.click('#s-check');
    // OPD_OFC is planned unticked again and gets no begin: without the cancel its stage would hold the register
    assert.deepEqual(pg.imports(from), ['cancel OPD_OFC', 'begin OPD_UC', 'chunk OPD_UC', 'preview OPD_UC']);
    assert.equal(pg.dom.calls.slice(from).find(([a]) => a === 'ar.import.cancel')[1].importId, pg.issued('OPD_OFC')[0]);
    assert.ok(pg.state('OPD_OFC').startsWith(STATE_TEXT.empty), pg.state('OPD_OFC'));
    assert.equal(pg.box('OPD_OFC').checked, false);
  });
}

test('unticking an empty register whose commit failed cancels its stage and it reads empty again', async (t) => {
  const pg = await ofcLeftStaged(t, 'commit');
  assert.equal(pg.$('#s-retry').hidden, false);
  const from = pg.dom.calls.length;
  await pg.click(pg.box('OPD_OFC'));
  assert.deepEqual(pg.dom.calls.slice(from), [['ar.import.cancel', { reg: 'OPD_OFC', importId: pg.issued('OPD_OFC')[0] }]]);
  assert.ok(pg.state('OPD_OFC').startsWith(STATE_TEXT.empty), pg.state('OPD_OFC'));
  assert.equal(pg.box('OPD_OFC').checked, false);
  assert.equal(pg.$('#s-retry').hidden, true);
});

test('new files while registers are staged cancel every stage, a failed one too, and drop the plan', async (t) => {
  // OPD_SSS's preview fails after its begin: its stage is held on the backend all the same
  const pg = await threeStaged(t, { fail: { 'ar.import.preview': { OPD_SSS: refused('อ่านตัวอย่างไม่สำเร็จ') } } });
  assert.equal(pg.state('OPD_SSS'), 'อ่านตัวอย่างไม่สำเร็จ');
  assert.ok(pg.$('#s-combine').textContent.includes('ต่างด้าว'), 'the no-owner box of the check');
  const ids = ['OPD_UC', 'OPD_OFC', 'OPD_SSS'].map((reg) => pg.issued(reg)[0]);
  let from = pg.dom.calls.length;
  await pg.pick(visitsFile('UC ใน จังหวัด'));
  // every stage goes before the new files are read
  assert.deepEqual(pg.dom.calls.slice(from).map(([a, p]) => (a === 'ar.import.cancel' ? p.importId : a)), [...ids, 'ar.templates.list']);
  assert.equal(pg.$('#s-regs').innerHTML, '');
  assert.equal(pg.$('#s-combine').innerHTML, '');
  assert.equal(pg.$('#s-commit').hidden, true);
  assert.equal(pg.$('#s-retry').hidden, true);
  assert.equal(pg.$('#s-act').hidden, false);
  assert.equal(pg.$('#s-check').disabled, false);
  // the next check plans the new files only
  from = pg.dom.calls.length;
  await pg.click('#s-check');
  assert.deepEqual(pg.begins(from), ['OPD_UC:1']);
});

test('a file with no visit of any OPD register stages nothing and says so', async (t) => {
  const pg = openPage(t, ucAndEmptyOfc());
  await pg.open();
  await pg.pick(visitsFile('ต่างด้าว', 'ชำระเงินเอง'));
  const from = pg.dom.calls.length;
  await pg.click('#s-check');
  assert.deepEqual(pg.imports(from), []);
  assert.equal(pg.$('#s-msg').textContent, NO_ROWS_MSG);
  assert.equal(pg.$('#s-regs').innerHTML, '');
  assert.equal(pg.$('#s-commit').hidden, true);
  assert.equal(pg.$('#s-act').hidden, false);
  assert.equal(pg.$('#s-check').disabled, false);
});

test('rights no OPD register has are listed in the no-owner box: its own title and hint, and no register named', async (t) => {
  const pg = openPage(t, ucAndEmptyOfc());
  await pg.open();
  await pg.pick(visitsFile('ต่างด้าว', 'UC ใน จังหวัด', 'ชำระเงินเอง', 'ต่างด้าว'));
  await pg.click('#s-check');
  assert.deepEqual(pg.begins(), ['OPD_UC:1']);
  const box = pg.$('#s-combine').firstElementChild;
  // the box noOwnerHtml draws: its own tag, class and role, the title in the first <strong>, one list and one hint
  assert.equal(box.tagName, 'DIV');
  assert.equal(box.className, 'imp-warn');
  assert.equal(box.getAttribute('role'), 'status');
  assert.equal(box.firstElementChild.tagName, 'STRONG');
  assert.equal(box.querySelector('strong').textContent, 'สิทธิไม่อยู่ในทะเบียน OPD ใดเลย (ไม่นำเข้า)');
  // each right with its visits, no tail naming a register (or none)
  assert.deepEqual(box.querySelectorAll('li').map((li) => li.textContent), ['ต่างด้าว · 2 ครั้ง', 'ชำระเงินเอง · 1 ครั้ง']);
  assert.equal(box.querySelectorAll('strong').length, 1);
  assert.equal(box.children.at(-1).textContent,
    'ครั้งบริการของสิทธิเหล่านี้จะไม่ถูกตั้งหนี้ในทะเบียนใด ถ้าเป็นสิทธิที่ต้องตั้งหนี้ ให้เพิ่มเข้า MAPPING ของทะเบียนที่ถูกต้องที่หน้าตั้งค่าลูกหนี้ แล้วตรวจไฟล์ใหม่');
  assert.ok(!box.textContent.includes('ทะเบียนนี้'));
});

// OPD_OFC, empty, is ticked and imported while the commit of OPD_UC fails: the files stay for a second check.
async function importedAfterTick(t) {
  const pg = openPage(t, ucAndEmptyOfc({ fail: { 'ar.import.commit': { OPD_UC: refused(NOT_FOUND) } } }));
  await pg.open();
  await pg.pick(visitsFile('UC ใน จังหวัด', 'ข้าราชการ', 'ข้าราชการ'));
  await pg.click('#s-check');
  await pg.click(pg.box('OPD_OFC'));
  await pg.click('#s-go');
  assert.deepEqual(pg.imports().filter((s) => s.startsWith('commit')), ['commit OPD_UC', 'commit OPD_OFC']);
  assert.ok(pg.state('OPD_OFC').startsWith(STATE_TEXT.done), pg.state('OPD_OFC'));
  assert.equal(pg.$('#s-act').hidden, false);
  pg.back.fail = {};
  return pg;
}
// At that check the register is staged without a tick, as any register with cases.
async function checkedAgain(pg) {
  const from = pg.dom.calls.length;
  await pg.click('#s-check');
  assert.deepEqual(pg.begins(from), ['OPD_UC:1', 'OPD_OFC:2']);
  assert.equal(pg.state('OPD_OFC'), STATE_TEXT.ready);
  assert.equal(pg.box('OPD_OFC'), null);
}

test('a register imported after its tick is not empty at the next check: ar.meta now counts its cases', async (t) => {
  const pg = await importedAfterTick(t);
  await checkedAgain(pg);
});

test('a register imported after its tick is not empty at the next check, even when ar.meta cannot answer then', async (t) => {
  const pg = await importedAfterTick(t);
  // the count read at the first check was 0: what keeps the register from reading empty is the cases its commit created
  pg.back.metas.OPD_OFC = new Error('ติดต่อไม่ได้');
  await checkedAgain(pg);
});

test('the all-registers page names OPD UC when its template list fails to load', async (t) => {
  const pg = openPage(t, { mappings: { regs: {} }, metas: {}, fail: { 'ar.templates.list': { OPD_UC: new Error('down') } } });
  await pg.open();
  await pg.pick(visitsFile('UC'));
  assert.equal(pg.$('#s-msg').textContent, ownTemplatesFailed('OPD_UC'));
  assert.match(pg.$('#s-msg').textContent, /ทะเบียน OPD UC/);
});
