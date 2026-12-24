import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { hash: '#/', hostname: 'example.org' };
const { dash, monthName, setFacet, emptyStateHtml, emptyCaps } = await import('../../web/js/pp/view-util.js');
const { emptyHref } = await import('../../web/js/pp/model.js');

test('pp view-util: dash and monthName fall back to a dash or the raw key', () => {
  assert.equal(dash(null), '—');
  assert.equal(dash(''), '—');
  assert.equal(dash(0), 0);
  assert.equal(dash('x'), 'x');
  assert.equal(monthName(''), '—');
  assert.equal(monthName('bad'), 'bad');
  assert.notEqual(monthName('2025-11'), '2025-11');
});

test('pp view-util: setFacet keeps the current selection and escapes values', () => {
  const el = { value: 'gone', innerHTML: '' };
  setFacet(el, ['a', '<b>'], (v) => v);
  assert.ok(el.innerHTML.includes('value="gone"'));
  assert.ok(el.innerHTML.includes('&lt;b&gt;') && !el.innerHTML.includes('<b>'));
  assert.equal(el.value, 'gone');
});

test('pp view-util: no-data empty state links #/import for pp.import users only; not-synced links an admin to the settings', async () => {
  const { readFileSync } = await import('node:fs');
  assert.equal(emptyHref('no-data', ['pp.import']), '#/import');
  assert.equal(emptyHref('no-data', ['admin']), '');
  assert.equal(emptyHref('no-data', ['view.individual']), '');
  assert.equal(emptyHref('no-data'), '');
  assert.equal(emptyHref('not-synced', ['admin']), '#/pp/settings');
  assert.equal(emptyHref('not-synced', ['pp.import']), '');
  assert.equal(emptyHref('not-configured', ['admin', 'pp.import']), '');
  const imp = emptyStateHtml('no-data', 2570, ['pp.import']);
  assert.ok(imp.includes('ยังไม่มีข้อมูลนำเข้าของปีงบ 2570') && imp.includes('href="#/import"') && imp.includes('>ไปศูนย์นำเข้าไฟล์</a>'));
  assert.ok(!emptyStateHtml('no-data', 2570, ['admin']).includes('href='));
  const ns = emptyStateHtml('not-synced', 2570, ['admin']);
  assert.ok(ns.includes('ยังไม่ได้ซิงก์ข้อมูลของปีงบ 2570') && ns.includes('href="#/pp/settings"') && ns.includes('>ตั้งค่า PP Claim</a>'));
  assert.ok(!emptyStateHtml('not-synced', 2570, []).includes('href='));
  // the caps come from the signed-in session
  const store = new Map();
  globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  try {
    assert.deepEqual(emptyCaps(), []);
    store.set('irc.session', JSON.stringify({ token: 't', caps: ['view.individual', 'pp.import'] }));
    assert.deepEqual(emptyCaps(), ['pp.import']);
    store.set('irc.session', JSON.stringify({ token: 't', caps: ['admin', 'pp.import', 'view.individual'] }));
    assert.deepEqual(emptyCaps(), ['admin', 'pp.import']);
  } finally { delete globalThis.sessionStorage; }
  for (const page of ['pp-work.js', 'pp-audit.js']) {
    const src = readFileSync(new URL('../../web/js/views/' + page, import.meta.url), 'utf8');
    assert.match(src, /emptyStateHtml\(data\.empty, fy, emptyCaps\(\), data\.dataFys\)/, page);
    assert.match(src, /bindFyHints\(/, page);
    assert.doesNotMatch(src, /hasCap\('admin'\) \? \['admin'\]/, page);
  }
});

const { bindFyHints } = await import('../../web/js/pp/view-util.js');
const { bus } = await import('../../web/js/bus.js');

test('pp view-util: an empty FY names the other FYs that hold data, each with a button that asks the shell for it', () => {
  const two = emptyStateHtml('no-data', 2569, ['pp.import'], [2571, 2570]);
  assert.ok(two.includes('ยังไม่มีข้อมูลนำเข้าของปีงบ 2569') && two.includes('href="#/import"'));
  assert.ok(two.includes('มีข้อมูลนำเข้าในปีงบ 2571, 2570'));
  assert.ok(two.includes('<button type="button" class="btn" data-pp-fy="2571">ดูปีงบ 2571</button>'));
  assert.ok(two.includes('<button type="button" class="btn" data-pp-fy="2570">ดูปีงบ 2570</button>'));
  // the not-synced FY too; none named, or only the FY itself or junk: no line and no button
  assert.ok(emptyStateHtml('not-synced', 2569, [], [2570]).includes('data-pp-fy="2570"'));
  for (const fys of [undefined, null, [], [2569], ['x', 2570.5, -1]]) {
    const out = emptyStateHtml('no-data', 2569, [], fys);
    assert.ok(!out.includes('data-pp-fy') && !out.includes('มีข้อมูลนำเข้าในปีงบ'), String(fys));
  }
  // one click listener on the page's root: a button press dispatches fy-select for its year, other clicks nothing
  const listeners = [];
  const root = { addEventListener: (type, fn) => listeners.push([type, fn]) };
  bindFyHints(root);
  assert.deepEqual(listeners.map(([t]) => t), ['click']);
  const asked = [];
  const onAsk = (e) => asked.push(e.detail);
  bus.addEventListener('fy-select', onAsk);
  try {
    const btn = { dataset: { ppFy: '2570' } };
    listeners[0][1]({ target: { closest: (sel) => (sel === 'button[data-pp-fy]' ? btn : null) } });
    listeners[0][1]({ target: { closest: () => null } });
    listeners[0][1]({ target: null });
    assert.deepEqual(asked, [{ fy: 2570, remount: true }]);
  } finally { bus.removeEventListener('fy-select', onAsk); }
});
