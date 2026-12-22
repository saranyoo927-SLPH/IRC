import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.location = { hash: '#/', hostname: 'example.org' };
const store = new Map();
globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

const { parseHash, matchRoute } = await import('../../web/js/router.js');
const { navFor } = await import('../../web/js/nav.js');
const { HELP_TOPICS } = await import('../../web/js/help/menu.js');
const { loadTopic } = await import('../../web/js/help/content.js');
const { ROLE_CAPS } = await import('../../web/js/help/access.js');

const ROUTES = [...readFileSync(new URL('../../web/js/app.js', import.meta.url), 'utf8').matchAll(/pattern: '([^']*)'/g)].map((m) => ({ pattern: m[1] }));

test('every topic is well formed', async () => {
  for (const t of HELP_TOPICS) {
    const topic = await loadTopic(t.key);
    assert.ok(typeof topic.intro === 'string' && topic.intro.length > 0, t.key);
    assert.ok(Array.isArray(topic.pages) && topic.pages.length > 0, t.key);
    for (const p of topic.pages) {
      assert.ok(p.title && p.what && Array.isArray(p.steps) && p.steps.length > 0, t.key + ' ' + p.title);
      assert.ok(p.href === null || typeof p.href === 'string', t.key + ' ' + p.title);
      for (const s of [...p.steps, ...(p.notes || [])]) assert.equal(typeof s, 'string');
    }
  }
});
test('every page link in the manual opens a real route', async () => {
  for (const t of HELP_TOPICS) for (const p of (await loadTopic(t.key)).pages) {
    if (p.href) assert.ok(matchRoute(ROUTES, parseHash(p.href).path), t.key + ' ' + p.href);
  }
});
test('the manual holds no real-looking identifiers', async () => {
  for (const t of HELP_TOPICS) {
    const text = JSON.stringify(await loadTopic(t.key));
    assert.doesNotMatch(text, /\d{13}/, t.key);
    for (const m of text.matchAll(/\d{6,}/g)) assert.ok(m[0].startsWith('99'), t.key + ' ' + m[0]);
  }
});
test('every page in the menu has a card in the manual', async () => {
  const caps = ROLE_CAPS.ADMIN;
  const hrefs = navFor(caps).flatMap((g) => g.items).filter((i) => !i.soon && !i.external && i.href !== '#/' && !i.href.startsWith('#/help')).map((i) => i.href);
  const covered = new Set();
  for (const t of HELP_TOPICS) for (const p of (await loadTopic(t.key)).pages) if (p.href) covered.add(p.href);
  assert.deepEqual(hrefs.filter((h) => !covered.has(h)), []);
});
test('menu pages list equals the card titles of each topic (search keywords)', async () => {
  for (const t of HELP_TOPICS) assert.deepEqual(t.pages, (await loadTopic(t.key)).pages.map((p) => p.title), t.key);
});
