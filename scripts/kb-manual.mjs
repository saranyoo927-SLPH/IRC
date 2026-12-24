// Builds web/kb/manual.json (the help chatbot's manual knowledge base) from the in-app manual.
// Run: npm run kb:manual. Importing this file never writes anything.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

export async function buildManualKb() {
  // The web modules read location / sessionStorage on import; give them the same stubs the tests use.
  if (!globalThis.location) globalThis.location = { hash: '#/', hostname: 'example.org' };
  if (!globalThis.sessionStorage) {
    const store = new Map();
    globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  }
  const { HELP_TOPICS } = await import('../web/js/help/menu.js');
  const { loadTopic } = await import('../web/js/help/content.js');
  const { whoCanOpen } = await import('../web/js/help/access.js');
  const { capOf } = await import('../web/js/nav.js');

  const topics = [];
  for (const t of HELP_TOPICS) {
    const topic = await loadTopic(t.key);
    const cards = topic.pages.map((p, i) => ({
      i,
      title: p.title,
      href: p.href || null, // null: the card links to no page
      who: p.href ? whoCanOpen(capOf(p.href)) : '',
      what: p.what,
      steps: p.steps,
      notes: p.notes || [],
    }));
    topics.push({ key: t.key, title: t.title, cap: t.cap, cards });
  }
  const version = createHash('sha256').update(JSON.stringify(topics)).digest('hex').slice(0, 12);
  return { version, topics };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const kb = await buildManualKb();
  const out = new URL('../web/kb/manual.json', import.meta.url);
  mkdirSync(fileURLToPath(new URL('./', out)), { recursive: true });
  writeFileSync(out, JSON.stringify(kb, null, 1) + '\n');
  console.log('wrote web/kb/manual.json', kb.version, kb.topics.length + ' topics');
}
