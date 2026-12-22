import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { hash: '#/', hostname: 'example.org' };
const { dash, monthName, setFacet, emptyStateHtml } = await import('../../web/js/pp/view-util.js');
const { settingsHref } = await import('../../web/js/pp/model.js');

test('pp view-util: dash and monthName fall back to a dash or the raw key', () => {
  assert.equal(dash(null), '—');
  assert.equal(dash(''), '—');
  assert.equal(dash(0), 0);
  assert.equal(dash('x'), 'x');
  assert.equal(monthName(''), '—');
  assert.equal(monthName('bad'), 'bad');
  assert.notEqual(monthName('2025-11'), '2025-11');
});

test('pp view-util: setFacet keeps the current selection and escapes values', () => {
  const el = { value: 'gone', innerHTML: '' };
  setFacet(el, ['a', '<b>'], (v) => v);
  assert.ok(el.innerHTML.includes('value="gone"'));
  assert.ok(el.innerHTML.includes('&lt;b&gt;') && !el.innerHTML.includes('<b>'));
  assert.equal(el.value, 'gone');
});

test('pp view-util: an empty page links an admin to the settings when the FY has no files, like the dashboard', async () => {
  const { readFileSync } = await import('node:fs');
  assert.equal(settingsHref('not-configured', ['admin']), '#/pp/settings');
  assert.equal(settingsHref('not-configured', ['view.individual']), '');
  assert.equal(settingsHref('not-synced', ['admin']), '');
  assert.equal(settingsHref('not-configured'), '');
  const admin = emptyStateHtml('not-configured', 2570, ['admin']);
  assert.ok(admin.includes('ยังไม่ได้ตั้งค่าไฟล์ของปีงบ 2570') && admin.includes('href="#/pp/settings"'));
  assert.ok(!emptyStateHtml('not-configured', 2570, []).includes('href='));
  const ns = emptyStateHtml('not-synced', 2570, ['admin']);
  assert.ok(ns.includes('ยังไม่ได้ซิงก์ข้อมูลของปีงบ 2570') && !ns.includes('href='));
  for (const page of ['pp-work.js', 'pp-audit.js']) {
    const src = readFileSync(new URL('../../web/js/views/' + page, import.meta.url), 'utf8');
    assert.match(src, /emptyStateHtml\(data\.empty, fy, hasCap\('admin'\) \? \['admin'\] : \[\]\)/, page);
  }
});
