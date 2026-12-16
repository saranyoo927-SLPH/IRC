import { test } from 'node:test';
import assert from 'node:assert/strict';
import { html } from '../../web/js/html.js';
import { pageHead } from '../../web/js/ui/page.js';

test('pageHead full', () => {
  const s = pageHead({ eyebrow: 'เรียกเก็บ/ลูกหนี้', title: 'TLM Claim', desc: 'ติดตามการเบิก', actions: html`<a class="btn" href="#/x">ไป</a>` }).toString();
  assert.match(s, /^<div class="phead"><div class="phead-txt">/);
  assert.match(s, /<div class="eyebrow">เรียกเก็บ\/ลูกหนี้<\/div>/);
  assert.match(s, /<h1>TLM Claim<\/h1>/);
  assert.match(s, /<p>ติดตามการเบิก<\/p>/);
  assert.match(s, /<div class="phead-actions"><a class="btn" href="#\/x">ไป<\/a><\/div><\/div>$/);
});

test('pageHead minimal and escaping', () => {
  const s = pageHead({ title: '<b>x</b>' }).toString();
  assert.match(s, /<h1>&lt;b&gt;x&lt;\/b&gt;<\/h1>/);
  assert.doesNotMatch(s, /eyebrow|phead-actions|<p>/);
});

test('pageHead escapes eyebrow and desc', () => {
  const s = pageHead({ eyebrow: '<i>', title: 't', desc: '"><script>' }).toString();
  assert.match(s, /<div class="eyebrow">&lt;i&gt;<\/div>/);
  assert.match(s, /<p>&quot;&gt;&lt;script&gt;<\/p>/);
});
