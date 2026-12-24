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
