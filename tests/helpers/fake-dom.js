// A small DOM for page tests in Node (no dependencies), enough to mount an IRC page, drive it and read it back.
//
// Supports: innerHTML parse (well-formed markup as html`` writes it) and serialize; text nodes and textContent;
// querySelector(All), matches and closest with tag, *, #id, .class, [attr], [attr="v"], :checked and :disabled, in
// compounds, with descendant and child (>) combinators and comma lists; contains, after, append, remove, replaceWith
// and a <template>'s content; attributes, dataset and classList; id, className, name, type, value (a select's is its
// selected option's) and the boolean hidden, disabled, checked, selected and open, all kept in the attributes;
// addEventListener / dispatchEvent with bubbling; click() (a clerk's click: nothing when the element is disabled or
// not shown, i.e. it or an ancestor is hidden, or it is in a closed <details>; a checkbox toggles and fires input
// and change; a <summary> toggles its <details>); focus() / blur() and document.activeElement, which falls back to
// <body> for good, as a browser's does, when the focused element (or an ancestor) leaves the tree or the element is
// disabled. focus() does nothing on an element that cannot take focus or is not shown.
// Not supported: layout, CSS and style, capture listeners, focus/blur/toggle events, form submission (fire 'submit'
// on the form), labels, radio groups, HTML's implied end tags, <script>/<textarea> content rules.
//
// installDom({ api, caps, user, files }) puts on globalThis: document; sessionStorage with a signed-in session holding
// `caps` and, when given, `user` ({ username, role }) (caps: null, signed out); location; fetch, which answers api.js
// through `api(action, params)` (a throw becomes { ok: false, error: { code, message } }) and, when `files` is given,
// answers a fetch without a body from files[url] (an object or a string; a missing url rejects); XLSX, which reads
// xlsxFile() files; and setTimeout/clearTimeout that hold their timers until runTimers() (so a toast stays on the
// page). uninstall() puts the previous globals back.

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] !== '#') return Object.hasOwn(ENTITIES, e) ? ENTITIES[e] : m;
  return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
});
const escText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const kebab = (s) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

class FakeEvent {
  constructor(type, init) {
    Object.assign(this, { bubbles: false }, init, { type, target: null, currentTarget: null, defaultPrevented: false, stopped: false });
  }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.stopped = true; }
}

class FakeNode {
  constructor() { this.parentNode = null; this.listeners = new Map(); }
  get parentElement() { return this.parentNode instanceof FakeElement ? this.parentNode : null; }
  get isConnected() { return docOf(this) !== null; }
  remove() {
    const p = this.parentNode;
    if (p) { dropFocusIn(this); p.childNodes.splice(p.childNodes.indexOf(this), 1); this.parentNode = null; }
  }
  after(...nodes) {
    const p = this.parentNode;
    if (!p) return;
    let ref = this;
    for (const n of nodes.map(toNode)) {
      n.remove();
      p.childNodes.splice(p.childNodes.indexOf(ref) + 1, 0, n); n.parentNode = p; ref = n;
    }
  }
  replaceWith(...nodes) {
    if (!this.parentNode) return;
    this.after(...nodes);
    this.remove();
  }
  addEventListener(type, fn, opts) {
    if (opts === true || opts?.capture) throw new Error('fake-dom: capture listeners are not supported');
    const list = this.listeners.get(type) || [];
    if (!list.includes(fn)) list.push(fn);
    this.listeners.set(type, list);
  }
  removeEventListener(type, fn) {
    const list = this.listeners.get(type) || [];
    if (list.includes(fn)) list.splice(list.indexOf(fn), 1);
  }
  // Listeners run in order, target first, then each ancestor up to the document while the event bubbles. A listener's
  // throw is not caught: it fails the test that fired the event.
  dispatchEvent(ev) {
    ev.target = this;
    for (let n = this; n && !ev.stopped; n = ev.bubbles ? n.parentNode : null) {
      ev.currentTarget = n;
      for (const fn of [...(n.listeners.get(ev.type) || [])]) fn.call(n, ev);
    }
    ev.currentTarget = null;
    return !ev.defaultPrevented;
  }
}

class FakeText extends FakeNode {
  constructor(data) { super(); this.data = String(data); }
  get nodeType() { return 3; }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v ?? ''); }
}

const toNode = (n) => (typeof n === 'string' ? new FakeText(n) : n);
const docOf = (n) => { let x = n; while (x && !(x instanceof FakeDocument)) x = x.parentNode; return x || null; };
// A node leaving the tree takes the focus with it when the focused element is the node or inside it.
const dropFocusIn = (n) => {
  const doc = docOf(n);
  if (!doc?.focused) return;
  for (let x = doc.focused; x; x = x.parentNode) if (x === n) { doc.focused = null; return; }
};
const FOCUSABLE = new Set(['input', 'select', 'textarea', 'button', 'summary']);
// Shown: no hidden ancestor, and not in a closed <details> other than as its summary.
const shown = (e) => {
  for (let x = e; x; x = x.parentElement) {
    if (x.hidden) return false;
    const p = x.parentElement;
    if (p && p.localName === 'details' && !p.open && x.localName !== 'summary') return false;
  }
  return true;
};

class FakeElement extends FakeNode {
  constructor(tag) { super(); this.localName = String(tag).toLowerCase(); this.attrs = new Map(); this.childNodes = []; }
  get nodeType() { return 1; }
  get tagName() { return this.localName.toUpperCase(); }
  get children() { return this.childNodes.filter((n) => n instanceof FakeElement); }
  get firstElementChild() { return this.children[0] || null; }
  // A <template>'s content is its own parsed children here (icons.js reads content.firstElementChild).
  get content() { return this.localName === 'template' ? this : undefined; }
  get nextElementSibling() { const s = this.parentNode?.children ?? []; return s[s.indexOf(this) + 1] || null; }
  get previousElementSibling() { const s = this.parentNode?.children ?? []; return s[s.indexOf(this) - 1] || null; }

  getAttribute(n) { const v = this.attrs.get(String(n).toLowerCase()); return v === undefined ? null : v; }
  setAttribute(n, v) {
    const k = String(n).toLowerCase();
    this.attrs.set(k, String(v));
    if (k === 'disabled') { const doc = docOf(this); if (doc && doc.focused === this) doc.focused = null; } // a disabled control loses focus
  }
  removeAttribute(n) { this.attrs.delete(String(n).toLowerCase()); }
  hasAttribute(n) { return this.attrs.has(String(n).toLowerCase()); }

  get id() { return this.getAttribute('id') ?? ''; }
  set id(v) { this.setAttribute('id', v); }
  get className() { return this.getAttribute('class') ?? ''; }
  set className(v) { this.setAttribute('class', v); }
  get name() { return this.getAttribute('name') ?? ''; }
  set name(v) { this.setAttribute('name', v); }
  get type() { return this.getAttribute('type') ?? (this.localName === 'input' ? 'text' : this.localName === 'button' ? 'submit' : ''); }
  set type(v) { this.setAttribute('type', v); }
  get classList() {
    const list = () => this.className.split(/\s+/).filter(Boolean);
    const put = (l) => { this.className = l.join(' '); };
    return {
      contains: (c) => list().includes(c),
      add: (...cs) => put([...new Set([...list(), ...cs])]),
      remove: (...cs) => put(list().filter((c) => !cs.includes(c))),
      toggle: (c, force) => { const on = force ?? !list().includes(c); put(on ? [...new Set([...list(), c])] : list().filter((x) => x !== c)); return on; },
    };
  }
  get dataset() {
    return new Proxy({}, {
      get: (_, k) => (typeof k === 'string' ? this.getAttribute('data-' + kebab(k)) ?? undefined : undefined),
      set: (_, k, v) => { this.setAttribute('data-' + kebab(String(k)), v); return true; },
    });
  }
  get options() { return this.querySelectorAll('option'); }
  get value() {
    if (this.localName === 'select') { const o = this.options; return (o.find((x) => x.selected) || o[0])?.value ?? ''; }
    if (this.localName === 'option') return this.getAttribute('value') ?? this.textContent;
    if (this.localName === 'progress') return Number(this.getAttribute('value') ?? 0);
    return this.getAttribute('value') ?? '';
  }
  set value(v) {
    if (this.localName === 'select') { for (const o of this.options) o.selected = o.value === String(v); return; }
    this.setAttribute('value', v);
  }

  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.replaceChildren(); const s = String(v ?? ''); if (s) this.append(s); }
  get innerHTML() { return this.childNodes.map(serialize).join(''); }
  set innerHTML(s) { this.replaceChildren(); parseInto(this, String(s ?? '')); }
  get outerHTML() { return serialize(this); }
  append(...nodes) { for (const n of nodes.map(toNode)) { n.remove(); n.parentNode = this; this.childNodes.push(n); } }
  replaceChildren(...nodes) { for (const n of this.childNodes) { dropFocusIn(n); n.parentNode = null; } this.childNodes = []; this.append(...nodes); }

  matches(sel) { return parseSelector(sel).some((parts) => matchesComplex(this, parts)); }
  closest(sel) {
    const list = parseSelector(sel);
    for (let e = this; e; e = e.parentElement) if (list.some((parts) => matchesComplex(e, parts))) return e;
    return null;
  }
  // An array (spread, forEach, filter): the elements under this one, in document order.
  querySelectorAll(sel) { const list = parseSelector(sel); return descendants(this).filter((e) => list.some((parts) => matchesComplex(e, parts))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }

  focus() {
    const doc = docOf(this);
    const able = (FOCUSABLE.has(this.localName) && !this.disabled) || this.hasAttribute('tabindex') || (this.localName === 'a' && this.hasAttribute('href'));
    if (doc && able && shown(this)) doc.focused = this;
  }
  blur() { const doc = docOf(this); if (doc && doc.focused === this) doc.focused = null; }
  // A clerk's click: nothing on a control they cannot reach (disabled, or not shown).
  click() {
    if (this.disabled || !shown(this)) return;
    const box = this.localName === 'input' && this.type === 'checkbox', was = this.checked;
    if (box) this.checked = !was;
    if (fire(this, 'click').defaultPrevented) { if (box) this.checked = was; return; }
    if (box) { fire(this, 'input'); fire(this, 'change'); }
    const d = this.parentElement;
    if (this.localName === 'summary' && d && d.localName === 'details') d.open = !d.open;
  }
}
for (const name of ['hidden', 'disabled', 'checked', 'selected', 'open']) {
  Object.defineProperty(FakeElement.prototype, name, {
    get() { return this.hasAttribute(name); },
    set(v) { if (v) this.setAttribute(name, ''); else this.removeAttribute(name); },
  });
}

class FakeDocument extends FakeNode {
  constructor() {
    super();
    this.focused = null;
    this.documentElement = new FakeElement('html');
    this.documentElement.parentNode = this;
    this.childNodes = [this.documentElement];
    this.head = new FakeElement('head'); this.body = new FakeElement('body');
    this.documentElement.append(this.head, this.body);
  }
  get activeElement() { return this.focused && this.focused.isConnected ? this.focused : this.body; }
  createElement(tag) { return new FakeElement(tag); }
  createTextNode(s) { return new FakeText(s); }
  getElementById(id) { return descendants(this.documentElement).find((e) => e.id === id) || null; }
  querySelector(sel) { return this.documentElement.querySelector(sel); }
  querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); }
}

function descendants(n) {
  const out = [];
  const walk = (x) => { for (const c of x.childNodes) if (c instanceof FakeElement) { out.push(c); walk(c); } };
  walk(n);
  return out;
}

const startTag = (e) => `<${e.localName}${[...e.attrs].map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('')}>`;
function serialize(n) {
  if (n instanceof FakeText) return escText(n.data);
  return startTag(n) + (VOID.has(n.localName) ? '' : `${n.innerHTML}</${n.localName}>`);
}

const TOKEN = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
// An end tag closes the elements opened since its own start tag; a stray end tag is skipped.
function parseInto(parent, src) {
  const stack = [parent];
  const top = () => stack[stack.length - 1];
  const text = (s) => { if (s) top().append(new FakeText(decode(s))); };
  let last = 0;
  for (const m of src.matchAll(TOKEN)) {
    text(src.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1]) {
      const i = stack.findLastIndex((e, k) => k > 0 && e.localName === m[1].toLowerCase());
      if (i > 0) stack.length = i;
    } else if (m[2]) {
      const el = new FakeElement(m[2]);
      for (const a of (m[3] || '').matchAll(ATTR)) el.attrs.set(a[1].toLowerCase(), decode(a[2] ?? a[3] ?? a[4] ?? ''));
      top().append(el);
      if (!VOID.has(el.localName) && !m[4]) stack.push(el);
    }
  }
  text(src.slice(last));
}

// 'a b > c, d' -> [[compound, ' ', compound, '>', compound], [compound]]
function parseSelector(sel) {
  const list = [[]];
  let cur = '', quote = '', depth = 0, comb = ' ';
  const end = () => {
    if (!cur) return;
    const parts = list[list.length - 1];
    if (parts.length) parts.push(comb);
    parts.push(compound(cur));
    cur = ''; comb = ' ';
  };
  for (const ch of String(sel).trim()) {
    if (quote || depth) {
      cur += ch;
      if (quote && ch === quote) quote = ''; else if (!quote && (ch === '"' || ch === "'")) quote = ch; else if (!quote && ch === ']') depth--;
    } else if (ch === '[') { depth++; cur += ch; } else if (/\s/.test(ch)) end();
    else if (ch === '>') { end(); comb = '>'; } else if (ch === ',') { end(); list.push([]); } else cur += ch;
  }
  end();
  return list;
}
const PSEUDO = { checked: (e) => e.checked || e.selected, disabled: (e) => e.disabled };
function compound(s) {
  const c = { tag: null, ids: [], classes: [], attrs: [], pseudo: [] };
  const re = /\*|([#.]?)([\w-]+)|\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]|:([\w-]+)/y;
  while (re.lastIndex < s.length) {
    const m = re.exec(s);
    if (!m) throw new Error(`fake-dom: unsupported selector "${s}"`);
    if (m[2] !== undefined) {
      if (m[1] === '#') c.ids.push(m[2]); else if (m[1] === '.') c.classes.push(m[2]); else c.tag = m[2].toLowerCase();
    } else if (m[3] !== undefined) c.attrs.push([m[3].toLowerCase(), m[4] ?? m[5] ?? m[6]]);
    else if (m[7] !== undefined) {
      if (!Object.hasOwn(PSEUDO, m[7])) throw new Error(`fake-dom: unsupported pseudo-class ":${m[7]}"`);
      c.pseudo.push(PSEUDO[m[7]]);
    }
  }
  return c;
}
const matchesCompound = (e, c) => (!c.tag || e.localName === c.tag) && c.ids.every((id) => e.id === id)
  && c.classes.every((k) => e.classList.contains(k))
  && c.attrs.every(([n, v]) => (v === undefined ? e.hasAttribute(n) : e.getAttribute(n) === v))
  && c.pseudo.every((p) => p(e));
function matchesComplex(e, parts, i = parts.length - 1) {
  if (!matchesCompound(e, parts[i])) return false;
  if (i === 0) return true;
  for (let p = e.parentElement; p; p = p.parentElement) {
    if (matchesComplex(p, parts, i - 2)) return true;
    if (parts[i - 1] === '>') return false;
  }
  return false;
}

// Fires `type` at `el` (bubbling unless init.bubbles is false); init's other fields land on the event (key,
// dataTransfer...). Returns the event.
export function fire(el, type, init = {}) {
  const ev = new FakeEvent(type, { bubbles: true, ...init });
  el.dispatchEvent(ev);
  return ev;
}

// Lets the page's pending promise work run to the end (it never waits on the held timers).
export async function flush(turns = 20) {
  for (let i = 0; i < turns; i++) await new Promise((r) => setImmediate(r));
}

// A promise a fake backend call can wait on until the test calls release(): { p, release }.
export const later = () => { let release; const p = new Promise((r) => { release = r; }); return { p, release }; };

// Is the element shown: neither it nor an ancestor is hidden.
export const visible = (el) => { for (let n = el; n; n = n.parentElement) if (n.hidden) return false; return true; };

// A picked Excel file for the fake XLSX: rows (one sheet, Sheet1) or { [sheet]: rows }.
export function xlsxFile(name, sheets, { lastModified = 0, size = 1000 } = {}) {
  const fakeSheets = Array.isArray(sheets) ? { Sheet1: sheets } : sheets;
  return { name, lastModified, size, arrayBuffer: async () => ({ fakeSheets }) };
}

// The SheetJS calls workbookToModel makes; anything that is not an xlsxFile reads as a broken file.
const XLSX = {
  read(buf) {
    if (!buf || !buf.fakeSheets) throw new Error('not a workbook');
    const Sheets = {};
    for (const [name, rows] of Object.entries(buf.fakeSheets)) {
      const ws = {};
      if (rows.length) ws['!ref'] = `${rows.length - 1}:${Math.max(0, ...rows.map((r) => r.length - 1))}`;
      rows.forEach((r, ri) => r.forEach((v, ci) => { if (v !== null && v !== undefined) ws[`${ri}:${ci}`] = { t: typeof v === 'number' ? 'n' : 's', v }; }));
      Sheets[name] = ws;
    }
    return { SheetNames: Object.keys(Sheets), Sheets };
  },
  utils: {
    decode_range: (ref) => { const [r, c] = ref.split(':').map(Number); return { s: { r: 0, c: 0 }, e: { r, c } }; },
    encode_cell: ({ r, c }) => `${r}:${c}`,
  },
};

const GLOBALS = ['document', 'sessionStorage', 'location', 'fetch', 'XLSX', 'setTimeout', 'clearTimeout'];

// Returns { document, root (a <main> in the body to mount a page into), calls ([action, params] of every api call),
// toasts() (the toast texts on the page), runTimers() (runs the held timers, waiting on the page between them),
// uninstall() }.
export function installDom({ api = async (action) => { throw new Error(`fake api: no answer for ${action}`); }, caps = ['ar.import'], user = null, files = null } = {}) {
  const saved = GLOBALS.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  const document = new FakeDocument();
  const root = document.createElement('main');
  document.body.append(root);
  const store = new Map(caps ? [['irc.session', JSON.stringify({ token: 'test', caps, ...(user ? { user } : {}) })]] : []);
  const calls = [], timers = [];
  let seq = 0, now = 0;
  const values = {
    document,
    sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); } },
    location: { hash: '#/', hostname: 'example.org' },
    fetch: async (url, init = {}) => {
      if (files && init.body === undefined) {
        if (!Object.hasOwn(files, url)) throw new TypeError(`fake-dom: no file ${url}`);
        const body = files[url];
        const text = typeof body === 'string' ? body : JSON.stringify(body);
        return { ok: true, status: 200, json: async () => JSON.parse(text), text: async () => text };
      }
      const { action, token, ...params } = JSON.parse(init.body);
      calls.push([action, params]);
      let env;
      try { env = { ok: true, data: await api(action, params) }; } catch (e) { env = { ok: false, error: { code: e?.code || 'INTERNAL', message: e?.message || '' } }; }
      return { text: async () => JSON.stringify(env) };
    },
    XLSX,
    setTimeout: (fn, ms = 0, ...args) => { timers.push({ id: ++seq, due: now + Math.max(0, Number(ms) || 0), fn, args }); return seq; },
    clearTimeout: (id) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); },
  };
  for (const k of GLOBALS) Object.defineProperty(globalThis, k, { value: values[k], configurable: true, writable: true, enumerable: true });
  return {
    document, root, calls,
    toasts: () => document.querySelectorAll('.toast').map((e) => e.textContent),
    async runTimers() {
      for (let n = 0; timers.length; n++) {
        if (n > 1000) throw new Error('fake-dom: timers keep adding timers');
        timers.sort((a, b) => a.due - b.due || a.id - b.id);
        const t = timers.shift();
        now = t.due;
        t.fn(...t.args);
        await flush();
      }
    },
    uninstall() {
      for (const [k, d] of saved) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
    },
  };
}
