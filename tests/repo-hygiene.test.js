import { test } from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEGACY = ['IP-Dashboard-main/', 'Medical-Receivable-Management-System-main/', 'SMART-INSTRUMENTS-main/', 'SMART-TLM-main/', 'Super-ERP-main (2)/'];

test('no private or legacy files are tracked', { skip: !fs.existsSync(path.join(ROOT, '.git')) }, () => {
  const out = execFileSync('git', ['-c', 'core.quotepath=off', 'ls-files'], { cwd: ROOT, encoding: 'utf8' });
  const files = out.split('\n').filter(Boolean);
  for (const f of files) {
    assert.ok(!f.toLowerCase().endsWith('.xlsx'), `xlsx tracked: ${f}`);
    assert.ok(!f.toLowerCase().endsWith('.pdf'), `pdf tracked: ${f}`);
    assert.ok(!f.startsWith('data-private/'), `data-private tracked: ${f}`);
    for (const l of LEGACY) assert.ok(!f.startsWith(l), `legacy folder tracked: ${f}`);
  }
});

// No 13-digit run (an ID card shape) in what ships or runs: web/, gas/src/, scripts/ and the docs people read.
// Test fixtures and old plan docs hold synthetic 13-digit numbers on purpose (masking tests), so they are not scanned.
// No Google API key anywhere: "AIza" followed by 35 key characters (the word alone, in prose, is fine).
const TEXT_EXT = /\.(?:js|mjs|cjs|json|html|css|md|txt|gs|py|yml|yaml|svg)$/i;
test('no 13-digit run in shipped code, scripts or user docs; no Google API key anywhere', { skip: !fs.existsSync(path.join(ROOT, '.git')) }, () => {
  const out = execFileSync('git', ['-c', 'core.quotepath=off', 'ls-files'], { cwd: ROOT, encoding: 'utf8' });
  const files = out.split('\n').filter((f) => f && TEXT_EXT.test(f));
  const shipped = (f) => /^(?:web\/|gas\/src\/|scripts\/|README\.md$)/.test(f) || (f.startsWith('docs/') && !f.startsWith('docs/superpowers/'));
  const long = /(?<![\d.])\d{13}(?!\d)/;
  const key = /AIza[0-9A-Za-z_-]{35}/;
  const bad = [];
  for (const f of files) {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    if (shipped(f) && long.test(text)) bad.push('13 digits: ' + f);
    if (key.test(text)) bad.push('API key: ' + f);
  }
  assert.deepEqual(bad, []);
});
