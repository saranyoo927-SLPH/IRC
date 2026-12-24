import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGas } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { makeGeminiFake, makeKbFetch } from '../../scripts/dev-data.mjs';

const KB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/kb');
const BASE = 'http://dev.local/kb/';
const ask = (fake, prompt, json = true) =>
  JSON.parse(JSON.parse(fake('u', { contents: [{ parts: [{ text: prompt }] }], generationConfig: json ? { responseMimeType: 'application/json' } : {} }).text).candidates[0].content.parts[0].text);

test('route step: topics start + the first criteria section id found in the prompt the backend builds', async () => {
  const { readFileSync } = await import('node:fs');
  const { ctx: G } = loadGas();
  const manual = JSON.parse(readFileSync(path.join(KB_DIR, 'manual.json'), 'utf8'));
  const doc = JSON.parse(readFileSync(path.join(KB_DIR, 'criteria-2569.json'), 'utf8'));
  const p = G.helpbotRoutePrompt_(manual.topics, [doc], [], 'ฝากครรภ์');
  assert.deepEqual(ask(makeGeminiFake(), p), { topics: ['start'], sections: [doc.sections[0].id], offTopic: false });
});

test('route step with no section id gives an empty sections list', () => {
  assert.deepEqual(ask(makeGeminiFake(), 'IRIS-STEP: route\nไม่มีสารบัญ').sections, []);
});

test('answer step: synthetic Thai answer with the start card 0 source', () => {
  const r = ask(makeGeminiFake(), 'IRIS-STEP: answer\nอะไรก็ได้');
  assert.equal(r.found, true);
  assert.ok(r.answer.startsWith('[ตัวอย่างจากระบบทดลอง] '));
  assert.ok(r.answer.endsWith('ค่ะ'));
  assert.deepEqual(r.sources, [{ kind: 'manual', topic: 'start', card: 0 }]);
});

test('other JSON requests keep the EXEC analysis answer', () => {
  assert.equal(ask(makeGeminiFake(), 'วิเคราะห์').overallStatus, 'yellow');
});

test('makeKbFetch serves web/kb files, 404s unknown names and passes other URLs on', () => {
  const seen = [];
  const f = makeKbFetch(BASE, (url) => { seen.push(url); return { status: 200, text: 'inner' }; }, KB_DIR);
  const idx = f(BASE + 'index.json');
  assert.equal(idx.status, 200);
  assert.equal(JSON.parse(idx.text).docs[0].id, 'nhso-2569');
  assert.deepEqual(f(BASE + 'nope.json'), { status: 404, text: '' });
  assert.deepEqual(f(BASE + '../package.json'), { status: 404, text: '' });
  assert.deepEqual(f('http://other/x'), { status: 200, text: 'inner' });
  assert.deepEqual(seen, ['http://other/x']);
});

test('help.ask end to end with the dev fakes returns found + a start manual source', () => {
  const { ctx: G } = loadGas();
  const { svc } = makeFakeSvc({
    now: 'real',
    gas: G,
    props: { PIN_PEPPER: 'dev', GEMINI_API_KEY: 'dev-key', HELPBOT_KB_URL: BASE, HELPBOT_ROLES: 'VIEWER,EXECUTIVE,AUDITOR,CLAIM_STAFF,ADMIN' },
    fetch: makeKbFetch(BASE, () => ({ status: 404, text: '' }), KB_DIR),
    ai: makeGeminiFake(),
  });
  G.createUser_(svc, { username: 'admin', displayName: 'admin', role: 'ADMIN', pin: '123456' });
  const token = G.authLogin_({ username: 'admin', pin: '123456' }, G.publicCtx_(), svc).token;
  const r = G.handle_({ action: 'help.ask', token, question: 'เข้าสู่ระบบยังไง' }, svc);
  assert.equal(r.ok, true);
  assert.equal(r.data.found, true);
  assert.ok(r.data.answer.startsWith('[ตัวอย่างจากระบบทดลอง] '), 'the dev answer is marked as synthetic');
  assert.ok(r.data.sources.some((s) => s.kind === 'manual' && s.href.startsWith('#/help/start')));
});
