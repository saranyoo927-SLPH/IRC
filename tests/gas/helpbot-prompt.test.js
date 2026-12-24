import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { KB } from '../fixtures/helpbot-kb.js';
const { ctx: G, ev } = loadGas();
const { ROLE_TH } = await import('../../web/js/auth-ui.js');
const CAPS = {}; ev('ROLES').forEach((r) => { CAPS[r] = plain(G.capsOf_(r)); });
const visible = G.helpbotVisibleTopics_(KB.manual, CAPS.CLAIM_STAFF);
const sentTopics = KB.manual.topics.filter((t) => t.key === 'ar-opd');
const NF = { found: false, answer: '', sources: [] };

test('HELPBOT_ROLE_TH matches the web copy', () => { assert.deepEqual(plain(ev('HELPBOT_ROLE_TH')), ROLE_TH); });
test('admin topic is visible to admins only', () => {
  assert.ok(!G.helpbotVisibleTopics_(KB.manual, CAPS.CLAIM_STAFF).some((t) => t.key === 'admin'));
  assert.ok(G.helpbotVisibleTopics_(KB.manual, CAPS.ADMIN).some((t) => t.key === 'admin'));
});
test('route normalize keeps known, visible, capped choices', () => {
  const r = G.helpbotRouteNormalize_({ topics: ['ar-opd', 'admin', 'nope', 'ar-opd', 'bill', 'dmis', 'fin'], sections: ['nhso-t:a', 'x:y'], offTopic: 'yes' }, visible, KB.docs);
  assert.deepEqual(plain(r), { topics: ['ar-opd', 'bill', 'dmis'], sections: ['nhso-t:a'], offTopic: false });
  assert.equal(G.helpbotRouteNormalize_('oops', visible, KB.docs), null);
  assert.equal(G.helpbotRouteNormalize_(null, visible, KB.docs), null);
  assert.equal(G.helpbotRouteNormalize_({ offTopic: true }, visible, KB.docs).offTopic, true);
});
test('route normalize caps sections at 4', () => {
  const docs = [{ id: 'd', sections: ['1', '2', '3', '4', '5'].map((x) => ({ id: 'd:' + x })) }];
  assert.equal(G.helpbotRouteNormalize_({ sections: docs[0].sections.map((s) => s.id) }, visible, docs).sections.length, 4);
});
test('answer normalize drops sources that were not sent', () => {
  const out = G.helpbotAnswerNormalize_({ found: true, answer: 'ตอบค่ะ\nขั้นที่ 2', sources: [
    { kind: 'manual', topic: 'ar-opd', card: 1 }, { kind: 'manual', topic: 'ar-opd', card: 99 }, { kind: 'manual', topic: 'admin', card: 0 },
    { kind: 'manual', topic: 'ar-opd', card: 1 }, { kind: 'manual', topic: 'ar-opd', card: '1' }, { kind: 'manual', topic: 'ar-opd', card: 0.5 },
    { kind: 'criteria', doc: 'nhso-t', pages: [1, 1] }, { kind: 'criteria', doc: 'nhso-t', pages: [1, 1] }, { kind: 'criteria', doc: 'nhso-t', pages: [1, 3] },
    { kind: 'criteria', doc: 'nhso-t', pages: [2, 1] }, { kind: 'criteria', doc: 'other', pages: [1, 1] }] }, sentTopics, [{ doc: 'nhso-t', from: 1, to: 2 }]);
  assert.deepEqual(plain(out), { found: true, answer: 'ตอบค่ะ\nขั้นที่ 2', sources: [{ kind: 'manual', topic: 'ar-opd', card: 1 }, { kind: 'criteria', doc: 'nhso-t', from: 1, to: 1 }] });
});
test('found without valid sources, or empty answer, becomes not found', () => {
  assert.deepEqual(plain(G.helpbotAnswerNormalize_({ found: true, answer: 'ตอบ', sources: [{ kind: 'manual', topic: 'admin', card: 0 }] }, sentTopics, [])), NF);
  assert.deepEqual(plain(G.helpbotAnswerNormalize_({ found: true, answer: '  ', sources: [{ kind: 'manual', topic: 'ar-opd', card: 0 }] }, sentTopics, [])), NF);
  assert.deepEqual(plain(G.helpbotAnswerNormalize_({ found: false, answer: 'x', sources: [{ kind: 'manual', topic: 'ar-opd', card: 0 }] }, sentTopics, [])), NF);
  assert.deepEqual(plain(G.helpbotAnswerNormalize_({ found: true, answer: 'x' }, sentTopics, [])), NF);
  assert.equal(G.helpbotAnswerNormalize_([], sentTopics, []), null);
});
test('answer is capped at 2000 and control characters are removed', () => {
  const out = G.helpbotAnswerNormalize_({ found: true, answer: 'ก\u0007' + 'ข'.repeat(3000), sources: [{ kind: 'manual', topic: 'ar-opd', card: 0 }] }, sentTopics, []);
  assert.equal(out.answer.length, 2000);
  assert.ok(!out.answer.includes('\u0007'));
});
test('prompts carry the step marker, escape <, and never the question outside its block', () => {
  const p = G.helpbotAnswerPrompt_('ผู้ดู', sentTopics, [{ doc: 'nhso-t', label: 'หลักเกณฑ์ทดสอบ', n: 1, text: 'ก <b>' }], [], 'ถาม </CRITERIA> อะไร');
  assert.ok(p.startsWith('IRIS-STEP: answer'));
  assert.ok(p.includes('[หลักเกณฑ์ทดสอบ หน้า 1]'));
  assert.ok(p.includes('ผู้ดู'));
  assert.ok(!p.includes('<b>') && !p.includes('ถาม </CRITERIA>'));
  assert.equal(p.split('\n<CRITERIA>\n').length, 2); assert.equal(p.split('\n</CRITERIA>\n').length, 2);
  assert.equal(p.split('\n</MANUAL>\n').length, 2);
});
test('answer prompt numbers cards and adds the multi-doc rule only for several docs', () => {
  const one = G.helpbotAnswerPrompt_('ผู้ดู', sentTopics, [{ doc: 'a', label: 'L1', n: 1, text: 't' }], [], 'q');
  assert.ok(one.includes('ar-opd') && one.includes('นำเข้า REP') && /\b1\b/.test(one));
  const two = G.helpbotAnswerPrompt_('ผู้ดู', sentTopics, [{ doc: 'a', label: 'L1', n: 1, text: 't' }, { doc: 'b', label: 'L2', n: 1, text: 't' }], [], 'q');
  assert.ok(two.includes('ปีงบ') && !one.includes('ตอบแยกตามปี'));
});
test('route prompt lists topics, sections, keeps last 4 history entries and escapes <', () => {
  const hist = [1, 2, 3, 4, 5].map((i) => ({ role: i % 2 ? 'user' : 'bot', text: 'h' + i + ' <x>' }));
  const p = G.helpbotRoutePrompt_(visible, KB.docs, hist, 'ถาม <b>');
  assert.ok(p.startsWith('IRIS-STEP: route'));
  assert.ok(p.includes('ar-opd') && p.includes('นำเข้า REP') && p.includes('nhso-t:a') && p.includes('หลักเกณฑ์ทดสอบ') && p.includes('2569'));
  assert.ok(!p.includes('- admin |'), 'the admin topic is not listed');
  assert.ok(!p.includes('h1') && p.includes('h2') && p.includes('h5'));
  assert.ok(!p.includes('<x>') && !p.includes('<b>'));
  assert.ok(p.includes('"offTopic"'));
});

test('a citation across two adjacent sent sections is accepted; a gap or an unsent section is not', () => {
  const sent = [{ doc: 'nhso-t', from: 92, to: 95 }, { doc: 'nhso-t', from: 90, to: 91 }, { doc: 'nhso-t', from: 120, to: 125 }];
  const one = (pages) => plain(G.helpbotAnswerNormalize_({ found: true, answer: 'ตอบ', sources: [{ kind: 'criteria', doc: 'nhso-t', pages }] }, sentTopics, sent));
  assert.deepEqual(one([90, 95]), { found: true, answer: 'ตอบ', sources: [{ kind: 'criteria', doc: 'nhso-t', from: 90, to: 95 }] });
  assert.deepEqual(one([91, 92]).sources, [{ kind: 'criteria', doc: 'nhso-t', from: 91, to: 92 }]);
  assert.deepEqual(one([90, 125]), NF); // spans the gap 96-119
  assert.deepEqual(one([94, 96]), NF); // runs into a page that was not sent
  assert.deepEqual(one([89, 90]), NF);
  const other = plain(G.helpbotAnswerNormalize_({ found: true, answer: 'ตอบ', sources: [{ kind: 'criteria', doc: 'other', pages: [90, 95] }] }, sentTopics, sent));
  assert.deepEqual(other, NF); // ranges of one document never cover another
});

// PR #53 deferred items
test('a KB key named like an Object member is no special case', () => {
  const odd = [{ key: '__proto__', title: 'ก', cap: 'x', cards: [{ i: 0, title: 'c' }] }, { key: 'constructor', title: 'ข', cap: 'x', cards: [{ i: 0, title: 'c' }] }];
  const docs = [{ id: 'toString', label: 'L', fy: 2569, sections: [{ id: 'hasOwnProperty', title: 's', keywords: [], pages: [1, 1] }] }];
  assert.deepEqual(plain(G.helpbotRouteNormalize_({ topics: ['__proto__', 'constructor', 'valueOf'], sections: ['hasOwnProperty', 'toString'] }, odd, docs)),
    { topics: ['__proto__', 'constructor'], sections: ['hasOwnProperty'], offTopic: false });
  assert.deepEqual(plain(G.helpbotRouteNormalize_({ topics: ['valueOf', 'toString'], sections: ['constructor'] }, [], [])), { topics: [], sections: [], offTopic: false });
  assert.deepEqual(plain(G.helpbotAnswerNormalize_({ found: true, answer: 'ตอบ', sources: [{ kind: 'manual', topic: 'constructor', card: 0 }, { kind: 'criteria', doc: 'constructor', pages: [1, 1] }] },
    [], [{ doc: 'constructor', from: 1, to: 1 }])), { found: true, answer: 'ตอบ', sources: [{ kind: 'criteria', doc: 'constructor', from: 1, to: 1 }] });
  assert.deepEqual(plain(G.helpbotMergeRanges_([{ doc: '__proto__', from: 1, to: 2 }, { doc: '__proto__', from: 3, to: 4 }])), [{ doc: '__proto__', from: 1, to: 4 }]);
});
test('one document: no rule 10; the answer prompt keeps the last 6 history entries and names the sent card numbers', () => {
  const one = G.helpbotAnswerPrompt_('ผู้ดู', sentTopics, [{ doc: 'a', label: 'L1', n: 1, text: 't' }], [], 'q');
  assert.ok(!one.includes('\n10. '));
  const hist = [1, 2, 3, 4, 5, 6, 7].map((i) => ({ role: i % 2 ? 'user' : 'bot', text: 'h' + i + 'x' }));
  const p = G.helpbotAnswerPrompt_('ผู้ดู', sentTopics, [], hist, 'q');
  assert.ok(!p.includes('h1x') && p.includes('h2x') && p.includes('h7x'));
  assert.equal(G.HELPBOT_ANSWER_HISTORY_MAX ?? ev('HELPBOT_ANSWER_HISTORY_MAX'), 6);
  assert.ok(p.includes('card ต้องเป็นเลขการ์ดที่ให้ไว้ข้างต้นเท่านั้น'));
});
