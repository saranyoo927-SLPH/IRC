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
