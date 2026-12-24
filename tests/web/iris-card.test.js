import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { IRIS_TEXT, irisActionsHtml, irisCardHtml } = await import('../../web/js/iris/card.js');
const { hasIcon } = await import('../../web/js/icons.js');

const IMG = '<img src=x onerror=alert(1)>';
const evil = () => ({ result: { summary: IMG, status: 'green', statusText: IMG, findings: [{ level: 'high', title: IMG, detail: IMG, action: IMG }], recommendations: [IMG] }, model: IMG, asOf: '2026-12-18T03:00:00.000Z' });

test('hostile text in every field never becomes a tag', () => {
  const s = irisCardHtml(evil(), { at: '2026-12-18T03:00:00.000Z', scopeLabel: IMG, asOfText: IMG, filterNote: IMG }).toString();
  assert.ok(!s.includes('<img src=x'));
  assert.ok(s.includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('unknown status falls back to yellow, unknown level to info', () => {
  const s = irisCardHtml({ result: { summary: 'x', status: 'purple', findings: [{ level: '__proto__', title: 't', detail: 'd', action: '' }, { level: 'constructor', title: 't', detail: 'd' }] }, model: 'm' }).toString();
  assert.match(s, /class="ai-status" data-st="warn"/);
  assert.ok(s.includes('ควรติดตาม'));
  assert.equal((s.match(/data-st="info"/g) || []).length, 4);
  assert.ok(!s.includes('แนะนำ:'));
});

test('card has header, action prefix, ordered list, meta and the two buttons', () => {
  const s = irisCardHtml(evil(), { at: '2026-12-18T03:00:00.000Z', scopeLabel: 'ปีงบ 2570' }).toString();
  assert.ok(s.includes('img/iris/iris.svg') && s.includes(IRIS_TEXT.done));
  assert.ok(s.includes('<strong>' + IRIS_TEXT.done + ' · ปีงบ 2570</strong>'), 'the header names the period');
  assert.ok(irisCardHtml(evil(), {}).toString().includes('<strong>' + IRIS_TEXT.done + '</strong>'));
  assert.ok(s.includes('แนะนำ: ') && s.includes('<ol>') && s.includes('🔴 ความเสี่ยงสูง'));
  assert.ok(s.includes('รุ่น ') && s.includes('วิเคราะห์เมื่อ ') && s.includes('ข้อมูล ณ ') && s.includes('ปีงบ 2570'));
  assert.ok(s.includes('data-iris-copy') && s.includes('data-iris-close') && s.includes(IRIS_TEXT.disclaimer));
  assert.ok(!s.includes(IRIS_TEXT.filterNote));
});

test('card header classes do not collide with the help chatbot panel (.iris-head / .iris-logo)', () => {
  const s = irisCardHtml({ result: {}, model: 'm' }).toString();
  assert.ok(s.includes('class="iris-card-head"') && s.includes('class="iris-card-logo"'));
  assert.ok(!/class="iris-head"|class="iris-logo"/.test(s));
  const css = readFileSync(new URL('../../web/css/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.iris-card-head \{/);
  assert.match(css, /\.iris-card-logo \{/);
});

test('the two lists have the labels ข้อสังเกต and ข้อเสนอแนะ; empty lists have none', () => {
  const s = irisCardHtml(evil(), {}).toString();
  assert.ok(s.includes('<h3>ข้อสังเกต</h3>') && s.includes('<h3>ข้อเสนอแนะ</h3>'));
  assert.ok(s.indexOf('<h3>ข้อสังเกต</h3>') < s.indexOf('class="ai-anomaly"'));
  assert.ok(s.indexOf('<h3>ข้อเสนอแนะ</h3>') < s.indexOf('<ol>'));
  const e = irisCardHtml({ result: { summary: 'x', findings: [], recommendations: [] }, model: 'm' }).toString();
  assert.ok(!e.includes('ข้อสังเกต') && !e.includes('ข้อเสนอแนะ'));
});

test('asOfText wins over asOf; no asOf at all leaves the part out; filterNote shows', () => {
  const a = irisCardHtml({ result: {}, model: 'm', asOf: '2026-12-18T03:00:00.000Z' }, { asOfText: 'ข้อมูล ณ ของหน้า', filterNote: IRIS_TEXT.filterNote }).toString();
  assert.ok(a.includes('ข้อมูล ณ ของหน้า') && a.includes(IRIS_TEXT.filterNote));
  const b = irisCardHtml({ result: {}, model: 'm' }).toString();
  assert.ok(!b.includes('ข้อมูล ณ'));
});

test('logged out gets the login link with returnTo; logged in gets two buttons', () => {
  const out = irisActionsHtml({ loggedIn: false, returnTo: '#/bill?x=1&y=2' }).toString();
  assert.ok(out.includes('href="#/login?returnTo=' + encodeURIComponent('#/bill?x=1&y=2').replace(/&/g, '&amp;') + '"'));
  assert.ok(out.includes(IRIS_TEXT.login) && !out.includes('iris-go'));
  const inn = irisActionsHtml({ loggedIn: true, returnTo: '#/bill' }).toString();
  assert.ok(inn.includes('id="iris-go"') && inn.includes('id="iris-report"') && inn.includes('img/iris/iris-small.svg" alt=""') && inn.includes('data-lucide="file-text"'));
});

test('icons used by the card exist', () => {
  const src = readFileSync(new URL('../../web/js/iris/card.js', import.meta.url), 'utf8');
  const names = [...src.matchAll(/data-lucide="([a-z0-9-]+)"/g)].map((m) => m[1]);
  assert.ok(names.length >= 1);
  assert.deepEqual(names.filter((n) => !hasIcon(n)), []);
});

test('fixed busy and done sentences end with ค่ะ', () => {
  assert.match(IRIS_TEXT.done, /ค่ะ$/);
  assert.match(IRIS_TEXT.busy.replace(/….*$/, ''), /ค่ะ$/);
});
