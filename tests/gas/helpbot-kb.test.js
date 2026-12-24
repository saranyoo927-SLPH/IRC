import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { KB_FILES, KB } from '../fixtures/helpbot-kb.js';
const { ctx: G } = loadGas();

const NOT_READY = 'IRIS ยังไม่พร้อมค่ะ กรุณาลองใหม่ภายหลัง';
const BASE = 'https://x/kb/';
let files;
const fetch = (url) => {
  const name = String(url).split('/').pop();
  if (!Object.prototype.hasOwnProperty.call(files, name)) return { status: 404, text: '' };
  return { status: 200, text: files[name] };
};
const mk = (props) => makeFakeSvc({ props: { PIN_PEPPER: 'pep', ...props }, fetch: (u) => fetch(u) });
let h;
beforeEach(() => { files = { ...KB_FILES }; h = mk({ HELPBOT_KB_URL: 'https://x/kb' }); });
const msg = (e) => e.apiCode === 'UPSTREAM_FAILED' && e.apiMessage === NOT_READY;

test('helpbotKb_ loads index, manual and docs, then serves from cache', () => {
  const r = G.helpbotKb_(h.svc);
  assert.deepEqual(plain(r.labels), ['หลักเกณฑ์ทดสอบ']);
  assert.deepEqual(plain(r.manual), plain(KB.manual));
  assert.deepEqual(plain(r.docs), plain(KB.docs));
  assert.equal(r.version, G.aiHash_(KB.manual.version + KB.docs[0].version));
  assert.equal(h.fetchCalls.length, 3);
  assert.deepEqual(h.fetchCalls.slice(), [BASE + 'index.json', BASE + 'manual.json', BASE + 'criteria-t.json']);
  G.helpbotKb_(h.svc); assert.equal(h.fetchCalls.length, 3);
});

test('helpbotKb_ refuses odd file names and a missing URL with the not-ready message', () => {
  files['index.json'] = JSON.stringify({ manual: 'manual.json', docs: [{ file: '../x.json', id: 'a', label: 'ก', fy: 2569 }] });
  assert.throws(() => G.helpbotKb_(h.svc), msg);
  files['index.json'] = JSON.stringify({ manual: 'Manual.JSON', docs: [] });
  assert.throws(() => G.helpbotKb_(mk({ HELPBOT_KB_URL: 'https://x/kb/' }).svc), msg);
  assert.throws(() => G.helpbotKb_(mk({}).svc), msg);
  const none = mk({});
  assert.throws(() => G.helpbotKb_(none.svc), msg);
  assert.equal(none.fetchCalls.length, 0);
});

test('a bad status, bad JSON or a throwing fetch means not-ready', () => {
  files['manual.json'] = '{not json';
  assert.throws(() => G.helpbotKb_(mk({ HELPBOT_KB_URL: 'https://x/kb/' }).svc), msg);
  delete files['criteria-t.json'];
  files['manual.json'] = KB_FILES['manual.json'];
  assert.throws(() => G.helpbotKb_(mk({ HELPBOT_KB_URL: 'https://x/kb/' }).svc), msg);
  const t = makeFakeSvc({ props: { HELPBOT_KB_URL: 'https://x/kb/' }, fetch: () => { throw new Error('net'); } });
  assert.throws(() => G.helpbotKb_(t.svc), msg);
});

test('a failed refetch after the cache expires still throws not-ready, and a cached copy is used while valid', () => {
  h.setNow('2026-12-23T00:00:00Z');
  G.helpbotKb_(h.svc);
  files = {};
  h.setNow('2026-12-23T00:59:00Z');
  assert.equal(G.helpbotKb_(h.svc).labels[0], 'หลักเกณฑ์ทดสอบ');
  assert.equal(h.fetchCalls.length, 3);
  h.setNow('2026-12-23T01:00:01Z');
  assert.throws(() => G.helpbotKb_(h.svc), msg);
});

test('roles, key, model and public config', () => {
  const svcWith = (p) => mk(p).svc;
  assert.deepEqual(plain(G.helpbotRoles_(svcWith({ HELPBOT_ROLES: ' claim_staff, ADMIN ,nope' }))), ['CLAIM_STAFF', 'ADMIN']);
  assert.deepEqual(plain(G.helpbotRoles_(svcWith({}))), ['ADMIN']);
  assert.deepEqual(plain(G.helpbotRoles_(svcWith({ HELPBOT_ROLES: 'nope, ,' }))), ['ADMIN']);
  assert.equal(G.helpbotKey_(svcWith({ GEMINI_API_KEY: 'K1', HELPBOT_GEMINI_API_KEY: 'K2' })), 'K2');
  assert.equal(G.helpbotKey_(svcWith({ GEMINI_API_KEY: 'K1' })), 'K1');
  assert.throws(() => G.helpbotKey_(svcWith({})), (e) => e.apiMessage === 'ยังไม่ได้ตั้งค่า AI กรุณาติดต่อผู้ดูแลระบบ');
  assert.equal(G.helpbotModel_(svcWith({ HELPBOT_MODEL: 'bad model!' })), 'gemini-2.5-flash');
  assert.equal(G.helpbotModel_(svcWith({ HELPBOT_MODEL: 'gemini-2.5-pro' })), 'gemini-2.5-pro');
  assert.equal(G.helpbotPublicConfig_(svcWith({ GEMINI_API_KEY: 'K1' })), null);
  assert.equal(G.helpbotPublicConfig_(svcWith({ HELPBOT_KB_URL: 'https://x/kb' })), null);
  assert.deepEqual(plain(G.helpbotPublicConfig_(svcWith({ GEMINI_API_KEY: 'K1', HELPBOT_KB_URL: 'https://x/kb' }))), { roles: ['ADMIN'] });
});

test('meta.config carries helpbot and never fetches the knowledge base', () => {
  const on = mk({ GEMINI_API_KEY: 'K1', HELPBOT_KB_URL: 'https://x/kb' });
  const r = G.handle_({ action: 'meta.config' }, on.svc);
  assert.equal(r.ok, true);
  assert.deepEqual(plain(r.data.helpbot), { roles: ['ADMIN'] });
  assert.equal(on.fetchCalls.length, 0);
  assert.equal(G.handle_({ action: 'meta.config' }, mk({}).svc).data.helpbot, null);
});

test('geminiCall_ uses opt.key in the header and opt.model in the URL', () => {
  const a = mk({ GEMINI_API_KEY: 'K1' });
  G.geminiCall_(a.svc, 'q', {}, { key: 'K9', model: 'gemini-2.5-pro' });
  assert.match(a.aiCalls[0].url, /models\/gemini-2\.5-pro:generateContent/);
  assert.deepEqual(a.aiCalls[0].headerNames, ['x-goog-api-key']);
  assert.equal('thinkingConfig' in a.aiCalls[0].body.generationConfig, false);
  G.geminiCall_(a.svc, 'q', {}, { key: 'K9', model: 'gemini-2.5-flash-lite' });
  assert.deepEqual(plain(a.aiCalls[1].body.generationConfig.thinkingConfig), { thinkingBudget: 0 });
  const b = mk({});
  G.geminiCall_(b.svc, 'q', {}, { key: 'K9' });
  assert.match(b.aiCalls[0].url, /models\/gemini-2\.5-flash:/);
  assert.throws(() => G.geminiCall_(b.svc, 'q', {}), (e) => e.apiMessage === 'ยังไม่ได้ตั้งค่า AI กรุณาติดต่อผู้ดูแลระบบ');
});

// PR #53 deferred items
test('the KB cache is per URL: a new HELPBOT_KB_URL loads the new KB at once, the key holds only a hash', () => {
  G.helpbotKb_(h.svc);
  const other = { ...KB_FILES, 'index.json': JSON.stringify({ ...JSON.parse(KB_FILES['index.json']), docs: [{ ...JSON.parse(KB_FILES['index.json']).docs[0], label: 'หลักเกณฑ์ใหม่' }] }) };
  files = other;
  h.svc.props.set('HELPBOT_KB_URL', 'https://y/kb2');
  assert.deepEqual(plain(G.helpbotKb_(h.svc).labels), ['หลักเกณฑ์ใหม่']);
  assert.equal(h.fetchCalls.at(-1), 'https://y/kb2/criteria-t.json');
  const keys = Array.from(h.cacheMap.keys()).filter((k) => k.startsWith('hb:kb'));
  assert.ok(keys.length && keys.every((k) => k.length < 250 && !k.includes('https') && !k.includes('kb2')), keys.join(' '));
  h.svc.props.set('HELPBOT_KB_URL', 'https://x/kb');
  const n = h.fetchCalls.length;
  assert.deepEqual(plain(G.helpbotKb_(h.svc).labels), ['หลักเกณฑ์ทดสอบ']);
  assert.equal(h.fetchCalls.length, n, 'the first URL is still cached under its own key');
});
test('a document without a label, a non-200 index or a doc without pages or sections means not-ready', () => {
  const idx = JSON.parse(KB_FILES['index.json']);
  files['index.json'] = JSON.stringify({ ...idx, docs: [{ ...idx.docs[0], label: undefined }] });
  assert.throws(() => G.helpbotKb_(mk({ HELPBOT_KB_URL: 'https://x/kb/' }).svc), msg);
  files['index.json'] = JSON.stringify({ ...idx, docs: [{ ...idx.docs[0], label: '  ' }] });
  assert.throws(() => G.helpbotKb_(mk({ HELPBOT_KB_URL: 'https://x/kb/' }).svc), msg);
  files = { ...KB_FILES }; delete files['index.json'];
  assert.throws(() => G.helpbotKb_(mk({ HELPBOT_KB_URL: 'https://x/kb/' }).svc), msg);
  const doc = JSON.parse(KB_FILES['criteria-t.json']);
  for (const bad of [{ ...doc, pages: undefined }, { ...doc, sections: undefined }, { ...doc, sections: [null] },
    { ...doc, sections: [{ ...doc.sections[0], pages: [1] }] }, { ...doc, sections: [{ ...doc.sections[0], pages: [1, 2.5] }] },
    { ...doc, sections: [{ ...doc.sections[0], id: 7 }] }]) {
    files = { ...KB_FILES, 'criteria-t.json': JSON.stringify(bad) };
    assert.throws(() => G.helpbotKb_(mk({ HELPBOT_KB_URL: 'https://x/kb/' }).svc), msg, JSON.stringify(bad.sections));
  }
});
test('the shipped web/kb loads through helpbotKb_ (index, manual and every document pass its checks)', async () => {
  const { readFileSync } = await import('node:fs');
  const dir = new URL('../../web/kb/', import.meta.url);
  const t = makeFakeSvc({ props: { HELPBOT_KB_URL: 'https://site/kb' }, fetch: (u) => {
    const name = String(u).split('/').pop();
    try { return { status: 200, text: readFileSync(new URL(name, dir), 'utf8') }; } catch (e) { return { status: 404, text: '' }; }
  } });
  const kb = G.helpbotKb_(t.svc);
  const index = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8'));
  assert.deepEqual(plain(kb.labels), index.docs.map((d) => d.label));
  assert.equal(kb.manual.version, JSON.parse(readFileSync(new URL('manual.json', dir), 'utf8')).version);
  assert.ok(kb.manual.topics.length > 0 && kb.docs.every((d) => d.sections.length > 0));
});
