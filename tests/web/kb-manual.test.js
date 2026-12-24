import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.location = { hash: '#/', hostname: 'example.org' };
const store = new Map();
globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

const { buildManualKb } = await import('../../scripts/kb-manual.mjs');
const { HELP_TOPICS } = await import('../../web/js/help/menu.js');

test('committed manual.json matches the manual (run npm run kb:manual)', async () => {
  const committed = JSON.parse(readFileSync(new URL('../../web/kb/manual.json', import.meta.url), 'utf8'));
  assert.deepEqual(committed, await buildManualKb());
});
test('manual kb carries caps and who-can-open text', async () => {
  const kb = await buildManualKb();
  assert.equal(kb.topics.length, HELP_TOPICS.length);
  assert.equal(kb.topics.find((t) => t.key === 'admin').cap, 'admin');
  const login = kb.topics.find((t) => t.key === 'start').cards.find((c) => c.href === '#/login');
  assert.equal(login.who, 'ทุกคน ไม่ต้องเข้าสู่ระบบ');
  assert.match(kb.version, /^[0-9a-f]{12}$/);
  assert.doesNotMatch(JSON.stringify(kb), /\d{13}/);
});

// PR #53 deferred items
test('cards are numbered 0..n-1 in each topic; a card without a link has href null and an empty who', async () => {
  const kb = await buildManualKb();
  for (const t of kb.topics) assert.deepEqual(t.cards.map((c) => c.i), t.cards.map((_, k) => k), t.key);
  const bare = kb.topics.flatMap((t) => t.cards).filter((c) => !c.href);
  assert.ok(bare.length > 0, 'some card has no page');
  for (const c of bare) { assert.equal(c.href, null); assert.equal(c.who, ''); }
  assert.doesNotMatch(JSON.stringify(kb), /AIza/);
});
test('importing the script writes nothing', async () => {
  const { spawnSync } = await import('node:child_process');
  const { statSync } = await import('node:fs');
  const file = new URL('../../web/kb/manual.json', import.meta.url);
  const before = statSync(file).mtimeMs;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./scripts/kb-manual.mjs')"], { encoding: 'utf8', cwd: new URL('../../', import.meta.url) });
  assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, '');
  assert.equal(statSync(file).mtimeMs, before);
});
