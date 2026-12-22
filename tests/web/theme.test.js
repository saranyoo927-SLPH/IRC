import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const web = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web');
const indexHtml = readFileSync(join(web, 'index.html'), 'utf8');
const css = readFileSync(join(web, 'css', 'app.css'), 'utf8');

const jsFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? jsFiles(join(dir, e.name)) : e.name.endsWith('.js') ? [join(dir, e.name)] : []);

test('index.html: fonts and theme colour', () => {
  assert.match(indexHtml, /IBM\+Plex\+Sans\+Thai:wght@400;500;600;700/);
  assert.match(indexHtml, /Plus\+Jakarta\+Sans:wght@500;600;700;800/);
  assert.match(indexHtml, /<meta name="theme-color" content="#14776f">/);
  assert.doesNotMatch(indexHtml, /Sarabun/);
});

test('app.css: Smart TB tokens, exact values', () => {
  const tokens = {
    '--brand': '#14776f', '--brand-hover': '#0f655e', '--brand-ink': '#0f6b65', '--brand-bg': '#e3f4f2',
    '--sun': '#f7c948', '--bg': '#f3f8f7', '--surface-2': '#f7fbfa', '--line': '#e2ebea',
    '--ink': '#1d2340', '--ink-2': '#454c6b', '--muted': '#626984',
    '--mint-ink': '#1b7340', '--amber-ink': '#9a5d00', '--coral-ink': '#bf2d4c',
    '--radius': '20px', '--side-w': '272px', '--side-wc': '78px',
  };
  for (const [k, v] of Object.entries(tokens)) {
    assert.match(css, new RegExp(k + '\\s*:\\s*' + v + '\\s*[;}]'), k);
  }
});

test('app.css defines every static class used in web/js', () => {
  const used = new Set(['badge-ok', 'badge-warn', 'badge-error', 'badge-muted', 'toast-error']);
  for (const f of jsFiles(join(web, 'js'))) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/class(?:Name)?\s*=\s*(["'])(.*?)\1/g)) {
      for (const name of m[2].replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)) {
        if (/^[a-z]([a-z0-9-]*[a-z0-9])?$/.test(name)) used.add(name);
      }
    }
  }
  assert.ok(used.size > 30, 'scan found the classes');
  const missing = [...used].filter((n) => !new RegExp('\\.' + n + '(?![a-z0-9-])').test(css)).sort();
  assert.deepEqual(missing, []);
});

test('app.css: responsive and motion rules exist', () => {
  assert.match(css, /@media\s*\(max-width:\s*980px\)/);
  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(css, /@media\s*\(pointer:\s*coarse\)/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /@media print/);
});

// ---- final-review fixes ----
test('closed mobile drawer is out of the tab order (visibility, not only transform)', () => {
  const narrow = css.slice(css.indexOf('@media (max-width:980px)'));
  assert.match(narrow, /\.side\s*\{[^}]*visibility:\s*hidden/);
  assert.match(narrow, /body\.side-open \.side\s*\{[^}]*visibility:\s*visible/);
});
test('nothing white-on-teal sits on a lightened background (AA 4.5:1)', () => {
  const side = css.slice(css.indexOf('/* ---------- เมนูซ้าย'), css.indexOf('/* ---------- แผงเนื้อหา'));
  assert.doesNotMatch(side, /background:\s*rgba\(255,\s*255,\s*255,\s*\.(12|2)\)/);
});
test('a note badge above a page body wraps: a long note (BILL data quality) must not widen the page on a phone', () => {
  // .badge is nowrap for short pills; the note paragraph (.tlm-undated) holds sentence-length text.
  assert.match(css, /\.badge\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(css, /\.tlm-undated \.badge\s*\{[^}]*white-space:\s*normal/);
  // the dot stays beside the first line when the text wraps
  assert.match(css, /\.tlm-undated \.badge\s*\{[^}]*align-items:\s*flex-start/);
  assert.match(css, /\.tlm-undated \.badge::before\s*\{[^}]*margin-top:/);
});
test('a modal heading focused on open (focus: title) draws no focus ring: it is not a control', () => {
  assert.match(css, /\.modal h2\[tabindex="-1"\]:focus-visible\s*\{[^}]*outline:\s*none/);
});
test('KPI label is styled by its own class, not by position', () => {
  assert.match(css, /\.kpi-tile \.l\s*\{/);
  assert.doesNotMatch(css, /\.kpi-tile > \.muted:first-of-type/);
});
test('without icons the sidebar cannot collapse and the menu button has text', () => {
  assert.match(css, /body\.no-icons \.side-collapse\s*\{[^}]*display:\s*none/);
  assert.match(css, /body\.no-icons \.iconbtn \.fb\s*\{[^}]*display:\s*inline/);
});
test('AR checkbox labels have their own class; .sel-all keeps the one DMIS rule (M2)', () => {
  assert.equal(css.match(/(^|\n)\.sel-all\s*\{/g).length, 1);
  assert.match(css, /\.ar-check\s*\{[^}]*margin:\s*8px 0/);
  for (const f of jsFiles(join(web, 'js', 'views')).filter((p) => /[\\/]ar-[^\\/]+\.js$/.test(p))) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), /sel-all/, f);
  }
});
test('submenu children sit behind a guide line; collapsed, the line goes and section headings become dividers', () => {
  assert.match(css, /\.side \.sub-items\s*\{[^}]*border-left:\s*1\.5px solid/);
  assert.match(css, /\.side \.sub-sec-h\s*\{[^}]*color:\s*#fff/);
  assert.match(css, /body\.collapsed \.side \.sub-items\s*\{[^}]*border-left:\s*0/);
  assert.match(css, /body\.collapsed \.side \.sub-sec-h\s*\{[^}]*color:\s*transparent/);
});
