import { test } from 'node:test';
import assert from 'node:assert/strict';

// A minimal DOM: just enough for renderShell/refreshShell to run. Elements keep their listeners so a test can click.
function fakeEl(id = '') {
  const attrs = {};
  const classes = new Set();
  const children = [];
  return {
    id, innerHTML: '', textContent: '', hidden: false, dataset: {}, tagName: 'DIV', listeners: {}, children,
    classList: {
      toggle(c, on = !classes.has(c)) { if (on) classes.add(c); else classes.delete(c); return on; },
      contains: (c) => classes.has(c), add: (c) => classes.add(c), remove: (c) => classes.delete(c),
    },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute: (k) => attrs[k] ?? null,
    querySelector: () => fakeEl(),
    querySelectorAll: () => [],
    append(el) { children.push(el); },
    remove() {},
    focus() {},
    setSelectionRange() {},
  };
}

const byId = new Map();
const store = new Map();
const winListeners = {};
globalThis.location = { hash: '#/', hostname: 'example.org' };
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
// Node's own localStorage getter warns without --localstorage-file; the shell only remembers the collapsed flag there.
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem() {}, removeItem() {} }, configurable: true });
globalThis.document = {
  body: fakeEl('body'),
  title: '',
  getElementById(id) { if (!byId.has(id)) byId.set(id, fakeEl(id)); return byId.get(id); },
  createElement: () => fakeEl(),
  querySelectorAll: () => [],
  addEventListener() {},
};
globalThis.addEventListener = (type, fn) => { (winListeners[type] ||= []).push(fn); };
// The shell's countdown and the toast's auto-remove must not keep the test process alive.
const realSetInterval = globalThis.setInterval;
const realSetTimeout = globalThis.setTimeout;
globalThis.setInterval = (fn, ms) => realSetInterval(fn, ms).unref();
globalThis.setTimeout = (fn, ms) => realSetTimeout(fn, ms).unref();

const { renderShell, refreshShell } = await import('../../web/js/shell.js');

// What a browser does on a click inside the sidebar: every click listener on #menu runs once.
function clickInMenu(target) {
  const ev = { target, preventDefault() {} };
  for (const fn of document.getElementById('menu').listeners.click || []) fn(ev);
}
// What a browser does on navigation: every hashchange listener runs once.
function changePage(hash) {
  location.hash = hash;
  for (const fn of winListeners.hashchange || []) fn();
}

const app = fakeEl('app');
renderShell(app);
refreshShell(); // app.js refreshes once more after loading meta.config

test('the shell holds the IRIS host right after <main>', () => {
  assert.match(app.innerHTML, /<\/main><div id="iris"><\/div>$/);
});

test('a submenu head click flips the submenu exactly once, however often the menu was redrawn', () => {
  const sub = fakeEl();
  const items = { hidden: true };
  const head = fakeEl();
  head.dataset.sub = 'Claim Center';
  head.setAttribute('aria-expanded', 'false');
  head.parentElement = sub;
  head.nextElementSibling = items;
  head.closest = (sel) => (sel === 'button.sub-head' ? head : null);

  const seen = [];
  for (const hash of ['#/bill', '#/ar', '#/chart', '#/inst']) {
    changePage(hash);
    const before = head.getAttribute('aria-expanded');
    clickInMenu(head);
    const after = head.getAttribute('aria-expanded');
    seen.push(`${hash}: ${before}->${after}`);
  }
  assert.deepEqual(seen, ['#/bill: false->true', '#/ar: true->false', '#/chart: false->true', '#/inst: true->false']);
  assert.equal(items.hidden, true);
  assert.equal(sub.classList.contains('open'), false);
});

test('a click on a locked menu item shows one "no permission" toast', () => {
  sessionStorage.setItem('irc.session', JSON.stringify({ token: 't', user: { username: 'viewer', displayName: 'viewer', role: 'VIEWER' }, caps: ['view.summary'] }));
  for (const hash of ['#/bill', '#/ar', '#/chart']) changePage(hash);
  const link = fakeEl();
  link.dataset.locked = '1';
  link.setAttribute('href', '#/chart/patients');
  link.closest = (sel) => (sel === 'a.tab' ? link : null);
  const host = document.getElementById('toasts');
  const before = host.children.length;

  clickInMenu(link);

  const shown = host.children.slice(before).map((t) => t.textContent);
  assert.deepEqual(shown, ['บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้']);
  assert.equal(location.hash, '#/chart');
});

test('a page asking for a fiscal year the filter offers (bus fy-select) stores it, shows it in the filter and remounts unless told not to', async () => {
  const { bus, selectFy } = await import('../../web/js/bus.js');
  const changed = [];
  const onChange = (e) => changed.push(e.detail.fy);
  bus.addEventListener('fy-changed', onChange);
  try {
    // no meta.config here: the filter offers the years of the device's date, back to 2569
    const sel = document.getElementById('fy');
    selectFy(2569);
    assert.deepEqual([sessionStorage.getItem('irc.fy'), sel.value, changed], ['2569', '2569', [2569]]);
    // the caller is leaving for another page: no remount here
    selectFy(2569, { remount: false });
    assert.deepEqual(changed, [2569]);
    // a year the filter does not offer changes nothing
    selectFy(2500);
    selectFy('x');
    assert.deepEqual([sessionStorage.getItem('irc.fy'), sel.value, changed], ['2569', '2569', [2569]]);
  } finally { bus.removeEventListener('fy-changed', onChange); }
});
