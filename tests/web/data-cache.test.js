import test from 'node:test';
import assert from 'node:assert/strict';
import { bus } from '../../web/js/bus.js';
import { api } from '../../web/js/api.js';
import { setSession, clearSession } from '../../web/js/session.js';
import { cachedApi, beginView, clearDataCache, enableDataCache, isWriteAction } from '../../web/js/data-cache.js';
import { confirmSession } from '../../web/js/boot.js';
import { dataNoteHtml } from '../../web/js/ui/data-note.js';
import { loadGas } from '../helpers/gas.js';

class Store {
  constructor() { this.m = new Map(); }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.get(k) ?? null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
const tick = () => new Promise((r) => setImmediate(r));
let asked, answers, states;
bus.addEventListener('data-state', (e) => states.push(e.detail.status));
const stored = () => [...sessionStorage.m.keys()].filter((k) => k.startsWith('irc.data.'));

function reset(answer) {
  globalThis.sessionStorage = new Store();
  asked = []; states = []; answers = answer;
  globalThis.fetch = async (_url, { body }) => {
    const { action, token, ...params } = JSON.parse(body);
    asked.push(action);
    const data = await answers(action, params, token); // a throw is a lost connection
    return { text: async () => JSON.stringify({ ok: true, data, meta: { cachedAt: null, unmaskUntil: null } }) };
  };
  clearDataCache();
  beginView();
}

// Runs first: the switch cannot be turned off again.
test('off until the app turns it on: every call is live', async () => {
  reset(() => ({ n: 1 }));
  await cachedApi('home.summary'); await cachedApi('home.summary');
  assert.equal(asked.length, 2);
  assert.equal(stored().length, 0);
  enableDataCache();
});

test('a second visit shows the stored answer at once and reports that nothing changed', async () => {
  reset(() => ({ n: 1 }));
  assert.deepEqual(await cachedApi('home.summary', { fy: 2570 }), { n: 1 });
  assert.deepEqual(states, []);
  beginView();
  let release;
  answers = () => new Promise((r) => { release = () => r({ n: 1 }); });
  assert.deepEqual(await cachedApi('home.summary', { fy: 2570 }), { n: 1 }); // the hub has not answered yet
  assert.deepEqual(states, ['checking']);
  release(); await tick();
  assert.deepEqual(states, ['checking', 'same']);
});

test('changed figures: reported once, and the mount after the check shows them without asking again', async () => {
  let n = 1;
  reset(() => ({ n }));
  await cachedApi('home.summary');
  n = 2; beginView();
  assert.deepEqual(await cachedApi('home.summary'), { n: 1 });
  await tick();
  assert.deepEqual(states, ['checking', 'changed']);
  beginView({ afterCheck: true });
  assert.deepEqual(await cachedApi('home.summary'), { n: 2 });
  await tick();
  assert.equal(asked.length, 2);
  beginView(); // an ordinary visit is checked again
  await cachedApi('home.summary'); await tick();
  assert.equal(asked.length, 3);
});

test('a failed check is reported, never silent', async () => {
  reset(() => ({ n: 1 }));
  await cachedApi('home.summary');
  beginView(); answers = () => { throw new Error('offline'); };
  assert.deepEqual(await cachedApi('home.summary'), { n: 1 });
  await tick();
  assert.deepEqual(states, ['checking', 'failed']);
});

test('without a stored answer a failure reaches the page', async () => {
  reset(() => { throw new Error('offline'); });
  await assert.rejects(cachedApi('home.summary'), { code: 'NETWORK' });
});

test('a page with several reads reports once, after the last of them', async () => {
  reset(() => ({ n: 1 }));
  await cachedApi('ar.opd.data', { reg: 'A' }); await cachedApi('ar.opd.data', { reg: 'B' });
  beginView();
  const release = {};
  answers = (_a, { reg }) => new Promise((r) => { release[reg] = () => r({ n: reg === 'A' ? 2 : 1 }); });
  await cachedApi('ar.opd.data', { reg: 'A' }); await cachedApi('ar.opd.data', { reg: 'B' });
  release.A(); await tick();
  assert.ok(!states.includes('changed'));
  release.B(); await tick();
  assert.equal(states.filter((s) => s === 'changed').length, 1);
});

test('a check that ends after the user left the page says nothing about the new page', async () => {
  reset(() => ({ n: 1 }));
  await cachedApi('home.summary');
  beginView(); let release;
  answers = () => new Promise((r) => { release = () => r({ n: 2 }); });
  await cachedApi('home.summary');
  beginView(); release(); await tick();
  assert.deepEqual(states, ['checking']);
});

test('coming back to a page still loading joins the request under way', async () => {
  let release;
  reset(() => new Promise((r) => { release = () => r({ n: 1 }); }));
  const a = cachedApi('chart.summary', { fy: 2570 });
  beginView();
  const b = cachedApi('chart.summary', { fy: 2570 });
  await tick(); release();
  assert.deepEqual([await a, await b], [{ n: 1 }, { n: 1 }]);
  assert.equal(asked.length, 1);
});

test('answers are apart per user and rights, and gone after logout', async () => {
  reset((_a, _p, token) => ({ who: token }));
  setSession({ token: 'T1', user: { username: 'a', role: 'ADMIN' }, caps: ['admin'] });
  await cachedApi('dmis.funds');
  setSession({ token: 'T2', user: { username: 'b', role: 'VIEWER' }, caps: ['view.summary'] });
  assert.deepEqual(await cachedApi('dmis.funds'), { who: 'T2' });
  assert.equal(stored().length, 2);
  clearSession();
  assert.equal(stored().length, 0);
  assert.deepEqual(await cachedApi('dmis.funds'), { who: null });
});

test('an action that changes data drops every stored answer, also one still on its way', async () => {
  let n = 1, release;
  reset(() => ({ n }));
  await cachedApi('home.summary');
  answers = (action) => (action === 'ar.data' ? new Promise((r) => { release = () => r({ old: true }); }) : { n });
  const late = cachedApi('ar.data');
  await tick();
  n = 2; await api('ar.import.commit');
  release(); await late;
  answers = (action) => (action === 'ar.data' ? { old: false } : { n });
  beginView();
  assert.deepEqual(await cachedApi('home.summary'), { n: 2 });
  assert.deepEqual(await cachedApi('ar.data'), { old: false });
});

test('a write whose answer was lost also drops them', async () => {
  reset(() => ({ n: 1 }));
  await cachedApi('home.summary');
  answers = () => { throw new Error('lost'); };
  await assert.rejects(api('dmis.importCommit'));
  assert.equal(stored().length, 0);
});

test('per-case receivable rows never reach the browser storage; a page cannot alter a stored answer', async () => {
  reset(() => ({ rows: [1] }));
  (await cachedApi('ar.data')).rows.push(2);
  assert.equal(stored().length, 0);
  assert.deepEqual(await cachedApi('ar.data'), { rows: [1] });
  await tick();
});

test('every hub action is known as a read, a step before a commit, or a write', () => {
  const actions = Object.keys(loadGas().ctx.actionTable_());
  const other = /^(meta\.|auth\.|erp\.|help\.|inst\.(?!updatePrices)|admin\.ai\.(get|test|clear)$)|\.(list|get|data|summary|dashboard|rows|meta|items|itemNames|funds|compare|codes|reps|search|history|assignees|precheck|report|mappings|patients|overdue|log|resetPin|export|begin|chunk|preview|cancel|importBegin|importChunk)$/;
  for (const a of actions) assert.notEqual(isWriteAction(a), other.test(a), a);
  for (const a of ['ar.import.commit', 'dmis.importCommit', 'dmis.deleteRep', 'ct.sync', 'pp.sync.run', 'inst.updatePrices', 'ar.cases.adjust']) assert.ok(isWriteAction(a), a);
});

const S = { token: 'T', user: { username: 'a', role: 'ADMIN' }, caps: ['admin'] };
test('confirmSession: same user keeps the page; an ended session or other rights do not', async () => {
  reset(() => ({ user: S.user, caps: S.caps }));
  assert.equal(await confirmSession(), false);
  assert.equal(asked.length, 0); // signed out: nothing to ask
  setSession(S);
  assert.equal(await confirmSession(), false);
  answers = () => ({ user: S.user, caps: ['view.summary'] });
  assert.equal(await confirmSession(), true);
  answers = () => { throw new Error('offline'); };
  assert.equal(await confirmSession(), false);
  assert.ok(sessionStorage.getItem('irc.session'));
  answers = () => ({ user: null });
  assert.equal(await confirmSession(), true);
  assert.equal(sessionStorage.getItem('irc.session'), null);
});

test('confirmSession: an answer about an earlier login does not touch the new one', async () => {
  let release;
  reset(() => new Promise((r) => { release = () => r({ user: null }); }));
  setSession(S);
  const p = confirmSession();
  await tick();
  setSession({ ...S, token: 'T2' });
  release();
  assert.equal(await p, false);
  assert.equal(JSON.parse(sessionStorage.getItem('irc.session')).token, 'T2');
});

test('the note says stored figures are shown, and offers a reload when they are old', () => {
  assert.equal(dataNoteHtml(null), '');
  assert.equal(dataNoteHtml({ status: 'same' }), '');
  assert.match(dataNoteHtml({ status: 'checking', at: '2026-12-30T09:05:00+07:00' }), /30\/12\/2569 09:05/);
  assert.match(dataNoteHtml({ status: 'changed' }), /data-reload/);
  assert.match(dataNoteHtml({ status: 'failed', at: null }), /ไม่สำเร็จ[\s\S]*data-reload/);
});
