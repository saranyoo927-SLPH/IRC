import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installDom, fire, flush } from '../helpers/fake-dom.js';

const { mountIris, IRIS_NOKEY_TEXT } = await import('../../web/js/iris/controller.js');
const { IRIS_TEXT } = await import('../../web/js/iris/card.js');
const { buildIrisReport, reportPlainText, irisChart } = await import('../../web/js/iris/report.js');
const { pageHead } = await import('../../web/js/ui/page.js');
const { _resetDocxLoader } = await import('../../web/js/report/docx.js');
const { ApiError } = await import('../../web/js/api.js');

const NOKEY = 'ยังไม่ได้ตั้งค่า AI กรุณาติดต่อผู้ดูแลระบบ';
const result = (extra = {}) => ({ result: { summary: 'สรุปทดสอบ', status: 'green', statusText: 'ดี', findings: [], recommendations: ['ข้อเสนอ 1'], reportText: ['ย่อหน้า 1'], ...extra }, model: 'm-test', asOf: '2026-12-18T03:00:00.000Z' });
const PAGE_REPORT = (charts = []) => ({ title: 'หน้าทดสอบ', shortName: 'ทดสอบ', tiles: [{ label: 'ยอด', value: '100', sub: '' }], charts, tables: [{ title: 'ตาราง', columns: ['ก', 'ข'], rows: [['1', '2']], moreHref: '#/x' }] });
function adapter(over = {}) {
  const state = { params: { fy: 2570, month: '' }, charts: [] };
  const a = {
    state, page: 'testpage', href: '#/testpage',
    params: () => state.params, scopeLabel: () => 'ปีงบ 2570', asOfText: () => 'ข้อมูล ณ 18 ธ.ค. 2569', filterNote: () => '', report: () => PAGE_REPORT(state.charts),
    ...over,
  };
  return a;
}
const setup = (opts) => {
  const env = installDom(opts);
  env.root.innerHTML = pageHead({ title: 'หน้าทดสอบ' }).toString();
  return env;
};
const overlay = () => document.querySelector('.iris-report-overlay');
let env;
const saved = {};
afterEach(() => {
  if (globalThis.document) document.querySelectorAll('.iris-report-overlay').forEach((o) => o.remove());
  delete globalThis.Chart; delete globalThis.docx;
  if (saved.nav) { Object.defineProperty(globalThis, 'navigator', saved.nav); saved.nav = null; }
  _resetDocxLoader();
  env?.uninstall(); env = null;
});
const setClipboard = (clipboard) => {
  saved.nav ||= Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard }, configurable: true });
};
const gate = () => { let open; const p = new Promise((r) => { open = r; }); return { p, open }; };

test('logged out: login link and no buttons', async () => {
  env = setup({ caps: null });
  mountIris(env.root, adapter());
  const login = env.root.querySelector('.phead-actions a');
  assert.ok(login && login.getAttribute('href').startsWith('#/login') && login.textContent === IRIS_TEXT.login);
  assert.equal(env.root.querySelector('#iris-go'), null);
  assert.equal(env.root.querySelector('#iris-report'), null);
});

test('disabled until data', async () => {
  env = setup({});
  const a = adapter();
  a.state.params = null;
  const h = mountIris(env.root, a);
  assert.ok(env.root.querySelector('#iris-go').disabled && env.root.querySelector('#iris-report').disabled);
  a.state.params = { fy: 2570 };
  h.scopeChanged();
  assert.ok(!env.root.querySelector('#iris-go').disabled && !env.root.querySelector('#iris-report').disabled);
});

test('analyze: one call with kind/page/fy, busy status, then the card', async () => {
  const g = gate();
  env = setup({ api: async () => { await g.p; return result(); } });
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-go').click();
  await flush();
  assert.equal(env.root.querySelector('#iris-status').textContent, IRIS_TEXT.busy);
  g.open();
  await flush();
  assert.deepEqual(env.calls, [['erp.ai', { kind: 'dashAnalysis', page: 'testpage', fy: 2570, month: '' }]]);
  const card = env.root.querySelector('#iris-card');
  assert.ok(!card.hidden && card.textContent.includes('สรุปทดสอบ') && card.textContent.includes(IRIS_TEXT.done));
  assert.equal(env.root.querySelector('#iris-status').textContent, '');
});

test('double click while waiting calls the API once', async () => {
  const g = gate();
  env = setup({ api: async () => { await g.p; return result(); } });
  mountIris(env.root, adapter());
  const go = env.root.querySelector('#iris-go');
  go.click(); go.click();
  env.root.querySelector('#iris-report').click();
  await flush();
  g.open();
  await flush();
  assert.equal(env.calls.length, 1);
});

test('stale mount: a result that returns after a new mount is not written', async () => {
  const g = gate();
  env = setup({ api: async () => { await g.p; return result(); } });
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-go').click();
  await flush();
  mountIris(env.root, adapter());
  g.open();
  await flush();
  assert.equal(env.root.querySelectorAll('#iris-card').length, 1);
  assert.ok(!env.root.textContent.includes('สรุปทดสอบ'));
  assert.equal(env.root.querySelectorAll('#iris-go').length, 1);
});

test('stale result is never reused', async () => {
  env = setup({ api: async () => result() });
  const a = adapter();
  const h = mountIris(env.root, a);
  env.root.querySelector('#iris-go').click();
  await flush();
  assert.ok(!env.root.querySelector('#iris-card').hidden);
  a.state.params = { fy: 2570, month: '2026-11' };
  h.scopeChanged();
  assert.ok(env.root.querySelector('#iris-card').hidden);
  env.root.querySelector('#iris-report').click();
  await flush();
  assert.equal(env.calls.length, 2);
  assert.deepEqual(env.calls[1][1], { kind: 'dashAnalysis', page: 'testpage', fy: 2570, month: '2026-11' });
  assert.ok(overlay());
});

test('a change while waiting drops the old result', async () => {
  const g = gate();
  env = setup({ api: async () => { await g.p; return result(); } });
  const a = adapter();
  const h = mountIris(env.root, a);
  env.root.querySelector('#iris-go').click();
  await flush();
  a.state.params = { fy: 2570, month: '2026-11' };
  h.scopeChanged();
  g.open();
  await flush();
  assert.ok(env.root.querySelector('#iris-card').hidden);
  assert.ok(!env.root.textContent.includes('สรุปทดสอบ'));
  assert.ok(!env.root.querySelector('#iris-go').disabled);
});

test('report reuses the result of the same params', async () => {
  env = setup({ api: async () => result() });
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-go').click();
  await flush();
  env.root.querySelector('#iris-report').click();
  await flush();
  assert.equal(env.calls.length, 1);
  const o = overlay();
  assert.ok(o && o.getAttribute('role') === 'dialog' && o.getAttribute('aria-modal') === 'true');
  assert.equal(o.getAttribute('aria-label'), 'หน้าทดสอบ · ปีงบ 2570');
  assert.equal(o.querySelector('.iris-report h2').textContent, 'หน้าทดสอบ · ปีงบ 2570');
  assert.equal(o.parentNode, document.body);
  assert.ok(o.textContent.includes('ย่อหน้า 1') && o.textContent.includes('บันทึกเป็น PDF'));
  for (const id of ['iris-word', 'iris-pdf', 'iris-copy', 'iris-close']) assert.ok(o.querySelector('#' + id), id);
  assert.ok(document.activeElement.closest('.iris-report'));
});

test('report without IRIS: window still opens with the reason', async () => {
  env = setup({ api: async () => { throw new ApiError('UPSTREAM_FAILED', 'AI ไม่ว่างชั่วคราว กรุณาลองใหม่ภายหลัง'); } });
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-report').click();
  await flush();
  assert.ok(overlay());
  assert.ok(overlay().textContent.includes('ยังไม่มีคำบรรยายจาก IRIS: AI ไม่ว่างชั่วคราว กรุณาลองใหม่ภายหลัง'));
});

test('no Chart.js: report opens with a no-chart note', async () => {
  env = setup({ api: async () => result() });
  const a = adapter();
  a.state.charts = [irisChart({ id: 'c', title: 'กราฟ', type: 'bar', labels: ['a'], datasets: [{ label: 'x', data: [1] }] })];
  mountIris(env.root, a);
  env.root.querySelector('#iris-report').click();
  await flush();
  assert.ok(overlay());
  assert.ok(overlay().textContent.includes('ไม่มีกราฟ'));
});

test('docx load fails: Thai message and the button works again', async () => {
  env = setup({ api: async () => result() });
  document.head.appendChild = (s) => { queueMicrotask(() => s.onerror()); };
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-report').click();
  await flush();
  overlay().querySelector('#iris-word').click();
  await flush();
  assert.equal(overlay().querySelector('#iris-report-status').textContent, 'โหลดตัวสร้างไฟล์ Word ไม่สำเร็จ กรุณาตรวจการเชื่อมต่ออินเทอร์เน็ต');
  assert.ok(!overlay().querySelector('#iris-word').disabled);
});

test('word: builds a blob named by the report and downloads it', async () => {
  env = setup({ api: async () => result() });
  const made = [];
  globalThis.docx = {
    Packer: { toBlob: async () => ({ size: 1 }) },
    Document: class { constructor(o) { made.push(o); } },
    Paragraph: class { constructor(o) { this.o = o; } }, TextRun: class { constructor(o) { this.o = o; } },
    Table: class {}, TableRow: class {}, TableCell: class {}, ImageRun: class {},
    AlignmentType: {}, WidthType: {}, BorderStyle: {}, ShadingType: {},
  };
  let link = null;
  document.body.appendChild = () => {};
  globalThis.URL.createObjectURL = () => 'blob:x';
  globalThis.URL.revokeObjectURL = () => {};
  const origCreate = document.createElement.bind(document);
  document.createElement = (t) => { const e = origCreate(t); if (t === 'a') { link = e; e.click = () => { e.clicked = true; }; } return e; };
  try {
    mountIris(env.root, adapter());
    env.root.querySelector('#iris-report').click();
    await flush();
    overlay().querySelector('#iris-word').click();
    await flush(40);
    assert.equal(made.length, 1);
    assert.ok(link && link.clicked && link.download.includes('รายงาน_ทดสอบ'));
  } finally { document.createElement = origCreate; }
});

test('pdf: print called once with body class during the call only', async () => {
  env = setup({ api: async () => result() });
  const seen = [];
  const prev = globalThis.print;
  globalThis.print = () => { seen.push(document.body.classList.contains('iris-printing') && (document.head.querySelector('style')?.textContent || '').includes('size: A4 portrait')); };
  try {
    mountIris(env.root, adapter());
    env.root.querySelector('#iris-report').click();
    await flush();
    overlay().querySelector('#iris-pdf').click();
    await flush();
    assert.deepEqual(seen, [true]);
    assert.ok(!document.body.classList.contains('iris-printing'));
    assert.equal(document.head.querySelector('style'), null);
  } finally { if (prev) globalThis.print = prev; else delete globalThis.print; }
});

test('pdf: class is removed even if print throws', async () => {
  env = setup({ api: async () => result() });
  const prev = globalThis.print;
  globalThis.print = () => { throw new Error('x'); };
  try {
    mountIris(env.root, adapter());
    env.root.querySelector('#iris-report').click();
    await flush();
    overlay().querySelector('#iris-pdf').click();
    await flush();
    assert.ok(!document.body.classList.contains('iris-printing'));
  } finally { if (prev) globalThis.print = prev; else delete globalThis.print; }
});

test('copy: writes the plain text; no clipboard gives copyFail; card button shares the messages', async () => {
  env = setup({ api: async () => result() });
  const written = [];
  setClipboard({ writeText: async (t) => { written.push(t); } });
  const a = adapter();
  mountIris(env.root, a);
  env.root.querySelector('#iris-go').click();
  await flush();
  env.root.querySelector('[data-iris-copy]').click();
  await flush();
  const rm = buildIrisReport({ page: a.report(), scopeLabel: a.scopeLabel(), asOfText: a.asOfText(), nowIso: '2026-12-23T00:00:00.000Z', filterNote: '', iris: result(), irisError: '' });
  assert.equal(written.length, 1);
  assert.ok(written[0].includes('ย่อหน้า 1') && written[0].includes(rm.title) && !written[0].includes('<'));
  assert.equal(written[0].split('\n')[0], 'หน้าทดสอบ · ปีงบ 2570');
  assert.equal(written[0].split('\n').length, reportPlainText(rm).split('\n').length);
  assert.equal(env.root.querySelector('#iris-status').textContent, IRIS_TEXT.copyOk);
  env.root.querySelector('#iris-report').click();
  await flush();
  overlay().querySelector('#iris-copy').click();
  await flush();
  assert.equal(overlay().querySelector('#iris-report-status').textContent, IRIS_TEXT.copyOk);
  setClipboard(undefined);
  overlay().querySelector('#iris-copy').click();
  await flush();
  assert.equal(overlay().querySelector('#iris-report-status').textContent, IRIS_TEXT.copyFail);
  env.root.querySelector('[data-iris-copy]').click();
  await flush();
  assert.equal(env.root.querySelector('#iris-status').textContent, IRIS_TEXT.copyFail);
});

test('card close button hides the card', async () => {
  env = setup({ api: async () => result() });
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-go').click();
  await flush();
  env.root.querySelector('[data-iris-close]').click();
  assert.ok(env.root.querySelector('#iris-card').hidden);
});

test('nokey admin link: admin sees it, viewer does not', async () => {
  const api = async () => { throw new ApiError('UPSTREAM_FAILED', NOKEY); };
  env = setup({ api, caps: ['admin'] });
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-go').click();
  await flush();
  const link = env.root.querySelector('#iris-status a[href="#/admin/ai"]');
  assert.ok(link && link.textContent === IRIS_TEXT.settings);
  env.uninstall();
  env = setup({ api, caps: ['view.summary'] });
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-go').click();
  await flush();
  assert.ok(env.root.querySelector('#iris-status').textContent.includes(NOKEY));
  assert.equal(env.root.querySelector('#iris-status a'), null);
});

test('error text is escaped', async () => {
  env = setup({ api: async () => { throw new ApiError('UPSTREAM_FAILED', '<img src=x onerror=1>'); } });
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-go').click();
  await flush();
  assert.equal(env.root.querySelector('#iris-status img'), null);
});

test('esc closes only the overlay and returns focus', async () => {
  env = setup({ api: async () => result() });
  mountIris(env.root, adapter());
  const btn = env.root.querySelector('#iris-report');
  btn.focus();
  btn.click();
  await flush();
  assert.ok(overlay());
  fire(document, 'keydown', { key: 'Escape' });
  assert.equal(overlay(), null);
  assert.ok(env.root.querySelector('#iris-go'));
  assert.equal(document.activeElement, btn);
  overlay()?.remove();
  fire(document, 'keydown', { key: 'Escape' });
});

test('focus returns to the report button when the opener is gone or was <body>', async () => {
  env = setup({ api: async () => result() });
  mountIris(env.root, adapter());
  const btn = env.root.querySelector('#iris-report');
  btn.click(); // nothing focused: the opener is <body>
  await flush();
  assert.ok(overlay());
  fire(document, 'keydown', { key: 'Escape' });
  assert.equal(overlay(), null);
  assert.equal(document.activeElement, btn);
});

test('focus returns to the report button when the opener left the page while the window was open', async () => {
  env = setup({ api: async () => result() });
  mountIris(env.root, adapter());
  const other = document.createElement('button');
  other.textContent = 'ปุ่มอื่น';
  env.root.append(other);
  other.focus();
  assert.equal(document.activeElement, other);
  // the report is started from a key press while another control has focus: that control is the opener
  env.root.querySelector('#iris-report').click();
  await flush();
  assert.ok(overlay());
  other.remove();
  fire(document, 'keydown', { key: 'Escape' });
  assert.equal(overlay(), null);
  assert.equal(document.activeElement, env.root.querySelector('#iris-report'));
});

test('report waiting for a new IRIS call shows the busy line; it clears when the window opens', async () => {
  const g = gate();
  env = setup({ api: async () => { await g.p; return result(); } });
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-report').click();
  await flush();
  assert.equal(env.root.querySelector('#iris-status').textContent, IRIS_TEXT.busy);
  assert.ok(!env.root.querySelector('#iris-card').hidden);
  g.open();
  await flush();
  assert.ok(overlay());
  assert.equal(env.root.querySelector('#iris-status').textContent, '');
  assert.ok(env.root.querySelector('#iris-card').hidden);
});

test('report when IRIS fails: the busy line gives way to the reason line in the window', async () => {
  const g = gate();
  env = setup({ api: async () => { await g.p; throw new ApiError('UPSTREAM_FAILED', 'AI ไม่ว่างชั่วคราว กรุณาลองใหม่ภายหลัง'); } });
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-report').click();
  await flush();
  assert.equal(env.root.querySelector('#iris-status').textContent, IRIS_TEXT.busy);
  g.open();
  await flush();
  assert.ok(overlay().textContent.includes('ยังไม่มีคำบรรยายจาก IRIS'));
  assert.equal(env.root.querySelector('#iris-status').textContent, '');
});

test('report with the result already in hand: no busy line, the card stays', async () => {
  env = setup({ api: async () => result() });
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-go').click();
  await flush();
  const seen = [];
  const status = env.root.querySelector('#iris-status');
  env.root.querySelector('#iris-report').click();
  seen.push(status.textContent);
  await flush();
  assert.deepEqual(seen, ['']);
  assert.ok(overlay());
  assert.ok(!env.root.querySelector('#iris-card').hidden && env.root.querySelector('#iris-card').textContent.includes('สรุปทดสอบ'));
});

test('navigating away closes the report window; the hashchange listener goes with it', async () => {
  const L = new Set();
  const had = { add: Object.getOwnPropertyDescriptor(globalThis, 'addEventListener'), remove: Object.getOwnPropertyDescriptor(globalThis, 'removeEventListener') };
  globalThis.addEventListener = (t, fn) => { if (t === 'hashchange') L.add(fn); };
  globalThis.removeEventListener = (t, fn) => { if (t === 'hashchange') L.delete(fn); };
  try {
    env = setup({ api: async () => result() });
    mountIris(env.root, adapter());
    env.root.querySelector('#iris-report').click();
    await flush();
    assert.ok(overlay());
    assert.equal(L.size, 1);
    [...L].forEach((fn) => fn());
    assert.equal(overlay(), null);
    assert.equal(L.size, 0);
    env.root.querySelector('#iris-report').click();
    await flush();
    assert.equal(L.size, 1);
    overlay().querySelector('#iris-close').click();
    assert.equal(overlay(), null);
    assert.equal(L.size, 0);
  } finally {
    for (const [k, d] of [['addEventListener', had.add], ['removeEventListener', had.remove]]) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
  }
});

test('the no-key text is the one the hub sends', () => {
  const src = readFileSync(new URL('../../gas/src/Ai.js', import.meta.url), 'utf8');
  const m = src.match(/const AI_NOKEY = '([^']+)'/);
  assert.ok(m);
  assert.equal(IRIS_NOKEY_TEXT, m[1]);
});

test('no new user text says IRC', () => {
  const src = readFileSync(new URL('../../web/js/iris/controller.js', import.meta.url), 'utf8');
  assert.ok(!/['"`][^'"`\n]*\bIRC\b[^'"`\n]*['"`]/.test(src.replace(/\/\/.*$/gm, '')));
});

test('card shows the filter note only when the adapter has one', async () => {
  env = setup({ api: async () => result() });
  const a = adapter();
  mountIris(env.root, a);
  env.root.querySelector('#iris-go').click();
  await flush();
  assert.ok(!env.root.querySelector('#iris-card').textContent.includes(IRIS_TEXT.filterNote));
  a.filterNote = () => IRIS_TEXT.filterNote;
  env.root.querySelector('#iris-go').click();
  await flush();
  assert.ok(env.root.querySelector('#iris-card').textContent.includes(IRIS_TEXT.filterNote));
});

test('app.css has no global @page and the bar has a solid background', () => {
  const css = readFileSync(new URL('../../web/css/app.css', import.meta.url), 'utf8');
  assert.ok(!/@page/.test(css));
  assert.match(css, /\.iris-report-bar \{[^}]*background:var\(--ink\)/);
});

test('overlay buttons are labelled in Thai', async () => {
  env = setup({ api: async () => result() });
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-report').click();
  await flush();
  assert.equal(overlay().querySelector('#iris-word').textContent, 'ดาวน์โหลด Word');
  assert.equal(overlay().querySelector('#iris-pdf').textContent, 'บันทึก PDF');
});

test('report with no page data: Thai message, no overlay, no API call', async () => {
  env = setup({ api: async () => result() });
  mountIris(env.root, adapter({ report: () => null }));
  env.root.querySelector('#iris-report').click();
  await flush();
  assert.equal(overlay(), null);
  assert.equal(env.calls.length, 0);
  assert.ok(env.root.querySelector('#iris-status').textContent.includes('ยังโหลดไม่เสร็จ'));
  assert.ok(!env.root.querySelector('#iris-report').disabled);
});

test('report() throwing: Thai message, no overlay, buttons usable', async () => {
  env = setup({ api: async () => result() });
  mountIris(env.root, adapter({ report: () => { throw new Error('boom'); } }));
  env.root.querySelector('#iris-report').click();
  await flush();
  assert.equal(overlay(), null);
  assert.ok(env.root.querySelector('#iris-status').textContent.includes('สร้างรายงานไม่สำเร็จ'));
  assert.ok(!env.root.querySelector('#iris-report').disabled);
});

test('scope changed while the report waits: no half-built report', async () => {
  const g = gate();
  env = setup({ api: async () => { await g.p; return result(); } });
  const a = adapter();
  const h = mountIris(env.root, a);
  env.root.querySelector('#iris-report').click();
  await flush();
  a.state.params = { fy: 2570, month: '2026-11' };
  h.scopeChanged();
  g.open();
  await flush();
  assert.equal(overlay(), null);
  assert.ok(env.root.querySelector('#iris-status').textContent.endsWith('ค่ะ'));
});

test('stale mount: the old card stays empty and no overlay opens after a re-mount', async () => {
  const g = gate();
  env = setup({ api: async () => { await g.p; return result(); } });
  mountIris(env.root, adapter());
  const oldCard = env.root.querySelector('#iris-card');
  env.root.querySelector('#iris-go').click();
  await flush();
  mountIris(env.root, adapter());
  g.open();
  await flush();
  assert.equal(oldCard.querySelector('#iris-out').innerHTML, '');
  assert.ok(!oldCard.textContent.includes('สรุปทดสอบ'));
});

test('stale mount: a report started before a re-mount never opens', async () => {
  const g = gate();
  env = setup({ api: async () => { await g.p; return result(); } });
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-report').click();
  await flush();
  mountIris(env.root, adapter());
  g.open();
  await flush();
  assert.equal(overlay(), null);
});

test('re-mount closes an overlay of the old mount: no duplicate ids', async () => {
  env = setup({ api: async () => result() });
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-report').click();
  await flush();
  assert.ok(overlay());
  mountIris(env.root, adapter());
  assert.equal(overlay(), null);
  assert.equal(document.querySelectorAll('#iris-word').length, 0);
  assert.equal(document.querySelectorAll('#iris-card').length, 1);
});

test('scopeChanged hides an error card of the old scope', async () => {
  env = setup({ api: async () => { throw new ApiError('UPSTREAM_FAILED', 'AI ไม่ว่างชั่วคราว กรุณาลองใหม่ภายหลัง'); } });
  const a = adapter();
  const h = mountIris(env.root, a);
  env.root.querySelector('#iris-go').click();
  await flush();
  assert.ok(!env.root.querySelector('#iris-card').hidden);
  a.state.params = { fy: 2570, month: '2026-11' };
  h.scopeChanged();
  assert.ok(env.root.querySelector('#iris-card').hidden);
  assert.equal(env.root.querySelector('#iris-status').textContent, '');
});

// ---- PR #58 deferred items ----

test('report window keeps Tab inside: from the heading or the last button to the first, Shift+Tab from the first to the last', async () => {
  env = setup({ api: async () => result() });
  mountIris(env.root, adapter());
  const opener = env.root.querySelector('#iris-report');
  opener.focus();
  opener.click();
  await flush();
  const o = overlay();
  const first = o.querySelector('#iris-word'), last = o.querySelector('#iris-close');
  assert.equal(document.activeElement, o.querySelector('.iris-report h2'));
  let ev = fire(document, 'keydown', { key: 'Tab' });
  assert.equal(document.activeElement, first);
  assert.ok(ev.defaultPrevented);
  ev = fire(document, 'keydown', { key: 'Tab', shiftKey: true });
  assert.equal(document.activeElement, last);
  ev = fire(document, 'keydown', { key: 'Tab' });
  assert.equal(document.activeElement, first);
  // a Tab between two buttons is left to the browser
  o.querySelector('#iris-pdf').focus();
  ev = fire(document, 'keydown', { key: 'Tab' });
  assert.ok(!ev.defaultPrevented);
  // focus that got out (here: back on the page) is brought back in
  opener.focus();
  fire(document, 'keydown', { key: 'Tab' });
  assert.equal(document.activeElement, first);
  // a disabled Word button (a file being built) is skipped
  first.disabled = true;
  fire(document, 'keydown', { key: 'Tab', shiftKey: true });
  fire(document, 'keydown', { key: 'Tab' });
  assert.equal(document.activeElement, o.querySelector('#iris-pdf'));
  // once closed, Tab is no longer handled
  fire(document, 'keydown', { key: 'Escape' });
  assert.ok(!fire(document, 'keydown', { key: 'Tab' }).defaultPrevented);
});

test('Ctrl+P while the report is open prints the report: beforeprint/afterprint set and clear the class and A4 size', async () => {
  const L = { beforeprint: new Set(), afterprint: new Set() };
  const had = { add: Object.getOwnPropertyDescriptor(globalThis, 'addEventListener'), remove: Object.getOwnPropertyDescriptor(globalThis, 'removeEventListener') };
  globalThis.addEventListener = (t, fn) => { L[t]?.add(fn); };
  globalThis.removeEventListener = (t, fn) => { L[t]?.delete(fn); };
  const a4 = () => (document.head.querySelector('style')?.textContent || '').includes('size: A4 portrait');
  try {
    env = setup({ api: async () => result() });
    mountIris(env.root, adapter());
    env.root.querySelector('#iris-report').click();
    await flush();
    assert.equal(L.beforeprint.size, 1);
    [...L.beforeprint].forEach((fn) => fn());
    assert.ok(document.body.classList.contains('iris-printing') && a4());
    [...L.beforeprint].forEach((fn) => fn()); // a second beforeprint adds no second style
    assert.equal(document.head.querySelectorAll('style').length, 1);
    [...L.afterprint].forEach((fn) => fn());
    assert.ok(!document.body.classList.contains('iris-printing') && !a4());
    // closed mid-print: nothing is left behind and the listeners go
    [...L.beforeprint].forEach((fn) => fn());
    overlay().querySelector('#iris-close').click();
    assert.ok(!document.body.classList.contains('iris-printing') && !a4());
    assert.equal(L.beforeprint.size + L.afterprint.size, 0);
  } finally {
    for (const [k, d] of [['addEventListener', had.add], ['removeEventListener', had.remove]]) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
  }
});

test('app.css: a print while the report window is open hides the page without the button class (:has)', () => {
  const css = readFileSync(new URL('../../web/css/app.css', import.meta.url), 'utf8');
  assert.ok(css.includes('body:has(> .iris-report-overlay) > *:not(.iris-report-overlay) { display:none !important; }'));
});

test('status words reach screen readers: a live region in the page from the start, outside the hidden card', async () => {
  const g = gate();
  env = setup({ api: async () => { await g.p; return result(); } });
  mountIris(env.root, adapter());
  const live = env.root.querySelector('[data-iris-live]');
  assert.ok(live && live.getAttribute('role') === 'status' && live.getAttribute('aria-live') === 'polite');
  assert.ok(!env.root.querySelector('#iris-card').contains(live));
  assert.equal(env.root.querySelector('#iris-status').getAttribute('aria-live'), null); // one region, not two
  env.root.querySelector('#iris-go').click();
  await flush();
  assert.equal(live.textContent, IRIS_TEXT.busy);
  g.open();
  await flush();
  assert.equal(live.textContent, IRIS_TEXT.done);
  // a re-mount leaves one live region
  mountIris(env.root, adapter());
  assert.equal(env.root.querySelectorAll('[data-iris-live]').length, 1);
});

test('status words reach screen readers: an error is read out too', async () => {
  env = setup({ api: async () => { throw new ApiError('UPSTREAM_FAILED', 'AI ไม่ว่างชั่วคราว'); } });
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-go').click();
  await flush();
  assert.equal(env.root.querySelector('[data-iris-live]').textContent, 'AI ไม่ว่างชั่วคราว');
});

test('a filter changed after the card is shown: the card note follows it (the analysis itself is kept)', async () => {
  env = setup({ api: async () => result() });
  const a = adapter();
  const h = mountIris(env.root, a);
  env.root.querySelector('#iris-go').click();
  await flush();
  const note = () => env.root.querySelector('#iris-card [data-iris-note]').textContent;
  assert.equal(note(), '');
  a.filterNote = () => IRIS_TEXT.filterNote;
  h.scopeChanged();
  assert.equal(note(), IRIS_TEXT.filterNote);
  assert.equal(env.root.querySelector('#iris-card').hidden, false);
  a.filterNote = () => '';
  h.scopeChanged();
  assert.equal(note(), '');
  assert.equal(env.calls.length, 1);
});

test('word: an English error from the builder shows the Thai line', async () => {
  env = setup({ api: async () => result() });
  globalThis.docx = { Packer: { toBlob: async () => { throw new Error('Cannot read properties of undefined'); } } };
  mountIris(env.root, adapter());
  env.root.querySelector('#iris-report').click();
  await flush();
  overlay().querySelector('#iris-word').click();
  await flush(40);
  const { WORD_FAILED } = await import('../../web/js/report/docx.js');
  assert.equal(overlay().querySelector('#iris-report-status').textContent, WORD_FAILED);
});

test('report of a page with no "ข้อมูล ณ" line of its own: the subtitle takes the time of the analysed data', async () => {
  env = setup({ api: async () => result() });
  mountIris(env.root, adapter({ asOfText: () => '' }));
  env.root.querySelector('#iris-report').click();
  await flush();
  assert.ok(overlay().textContent.includes('ข้อมูล ณ 18/12/2569 10:00 น.'));
  env.root.querySelector('#iris-go').click();
  await flush();
  assert.ok(env.root.querySelector('#iris-card').textContent.includes('ข้อมูล ณ 18/12/2569 10:00 น.'));
});
