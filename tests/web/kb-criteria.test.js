import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCriteriaDoc, criteriaVersion } from '../../scripts/kb/criteria.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const KB_DIR = join(ROOT, 'web/kb');
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));

test('index.json lists docs that exist and agree with their files', () => {
  const index = readJson('web/kb/index.json');
  assert.equal(index.manual, 'manual.json');
  for (const d of index.docs) {
    assert.match(d.file, /^[a-z0-9-]+\.json$/);
    const doc = readJson('web/kb/' + d.file);
    assert.deepEqual([doc.id, doc.label, doc.fy], [d.id, d.label, d.fy]);
    assert.deepEqual(checkCriteriaDoc(doc), []);
  }
});
test('criteria 2569 covers the whole book', () => {
  const doc = readJson('web/kb/criteria-2569.json');
  assert.equal(doc.pages.length, 400);
  assert.ok(doc.sections.length >= 60, String(doc.sections.length));
  for (const n of [55, 73, 152, 304, 400]) assert.ok(doc.skipped.includes(n), String(n));
});
test('web/kb stays within its size budget', () => {
  const total = readdirSync(KB_DIR).reduce((s, f) => s + statSync(join(KB_DIR, f)).size, 0);
  assert.ok(total <= 1.5 * 1024 * 1024, String(total));
});

test('index.json doc ids are unique (the two-document routing relies on it)', () => {
  const ids = readJson('web/kb/index.json').docs.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length, ids.join(','));
});
test('the criteria 2569 section list in scripts/kb matches the shipped KB, and its version is the one the build computes', () => {
  const meta = readJson('scripts/kb/criteria-2569.sections.json');
  const doc = readJson('web/kb/criteria-2569.json');
  assert.deepEqual([meta.id, meta.label, meta.fy, meta.source], [doc.id, doc.label, doc.fy, doc.source]);
  assert.deepEqual(meta.skipped, doc.skipped);
  assert.deepEqual(meta.sections, doc.sections);
  assert.equal(doc.version, criteriaVersion(doc.pages, doc.sections));
});
