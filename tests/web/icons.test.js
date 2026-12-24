import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const { iconSvg, hasIcon, createIcons } = await import('../../web/js/icons.js');
const { MODULES, navFor } = await import('../../web/js/nav.js');

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('every icon name used by the app is in the bundled set', () => {
  const names = new Set(['circle', 'file-check', 'folder']);
  for (const m of MODULES) names.add(m.icon);
  // menu items and the submenu heads they sit under
  for (const g of navFor(['admin', 'view.summary', 'view.individual', 'dmis.import'])) for (const i of g.items) { names.add(i.icon); if (i.parentIcon) names.add(i.parentIcon); }
  const files = ['web/js/shell.js', 'web/js/ui/cmdk.js', ...readdirSync(new URL('../../web/js/views/', import.meta.url)).map((f) => 'web/js/views/' + f),
    ...readdirSync(new URL('../../web/js/inst/', import.meta.url)).map((f) => 'web/js/inst/' + f),
    ...readdirSync(new URL('../../web/js/bill/', import.meta.url)).map((f) => 'web/js/bill/' + f),
    ...readdirSync(new URL('../../web/js/fin/', import.meta.url)).map((f) => 'web/js/fin/' + f),
    ...readdirSync(new URL('../../web/js/fkpi/', import.meta.url)).map((f) => 'web/js/fkpi/' + f),
    ...readdirSync(new URL('../../web/js/strat/', import.meta.url)).map((f) => 'web/js/strat/' + f),
    ...readdirSync(new URL('../../web/js/exec/', import.meta.url)).map((f) => 'web/js/exec/' + f),
    ...['iris', 'iris/pages'].flatMap((d) => (existsSync(new URL('../../web/js/' + d + '/', import.meta.url))
      ? readdirSync(new URL('../../web/js/' + d + '/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => 'web/js/' + d + '/' + f) : []))];
  for (const f of files) {
    const src = read(f);
    for (const m of src.matchAll(/data-lucide="([a-z0-9-]+)"/g)) names.add(m[1]);
    for (const m of src.matchAll(/\bicon: '([a-z0-9-]+)'/g)) names.add(m[1]);
  }
  for (const m of read('gas/src/Config.js').matchAll(/^\s*\['D[A-Z]+', '[^']*', '[^']*', '([a-z0-9-]+)'/gm)) names.add(m[1]);
  assert.ok(names.size > 40);
  assert.deepEqual([...names].filter((n) => !hasIcon(n)), []);
});

test('iconSvg: currentColor outline, accent variable, no leftover marks', () => {
  const s = iconSvg('receipt', 'ic');
  assert.match(s, /^<svg [^>]*class="icon ic"[^>]*stroke="currentColor"[^>]*aria-hidden="true">/);
  assert.match(s, /style="fill:var\(--icon-accent,#f7c948\)"/);
  for (const n of ['layout-dashboard', 'stethoscope', 'history', 'smartphone']) assert.doesNotMatch(iconSvg(n), /%[anf]/);
});

test('iconSvg: unknown or hostile names give nothing; class is sanitised', () => {
  assert.equal(iconSvg('no-such-icon'), '');
  assert.equal(iconSvg('constructor'), '');
  assert.equal(iconSvg(undefined), '');
  assert.match(iconSvg('lock', '"><b>x'), /class="icon bx"/);
});

test('createIcons is a no-op without a document', () => {
  assert.doesNotThrow(() => createIcons(undefined));
});
