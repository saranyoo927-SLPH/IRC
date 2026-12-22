import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { parseSheetId, priceRowsValid, syncRowLabel, syncWarnings, syncSkippedTabs, ruleKindLabel, mergeSettings, createGuard, filesReady, FILES_NOT_READY_TEXT, ruleTotals } = await import('../../web/js/pp/settings-model.js');
const ID = 'A1b2C3d4E5f6G7h8I9j0K1l2';

test('pp settings model: parseSheetId takes a URL or an id and rejects junk', () => {
  assert.equal(parseSheetId(ID), ID);
  assert.equal(parseSheetId('  ' + ID + ' '), ID);
  assert.equal(parseSheetId('https://docs.google.com/spreadsheets/d/' + ID + '/edit#gid=0'), ID);
  ['', 'short', 'has space in it 1234567890', 'https://example.com/x', null, undefined, 42].forEach((j) => assert.equal(parseSheetId(j), null));
});

test('pp settings model: priceRowsValid flags empty names, negative or non-numeric rates, duplicate codes', () => {
  assert.deepEqual(priceRowsValid([{ code: 'K-1', name: 'ก', rate: 10 }, { name: 'ใหม่', rate: '0' }]), { ok: true, errors: [] });
  const r = priceRowsValid([
    { code: 'K-1', name: ' ', rate: 1 }, { code: 'K-2', name: 'ข', rate: -1 }, { code: 'K-3', name: 'ค', rate: 'abc' },
    { code: 'K-3', name: 'ง', rate: 2 }, { name: 'จ', rate: '' }, { name: 'ฉ', rate: 5 }, { name: 'ฉ', rate: 5 },
  ]);
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors.map((e) => [e.index, e.field]), [[0, 'name'], [1, 'rate'], [2, 'rate'], [3, 'code'], [4, 'rate']]);
  assert.ok(r.errors.every((e) => e.message));
});

test('pp settings model: syncRowLabel for ok, failed, timeout, busy', () => {
  assert.equal(syncRowLabel({ status: 'ok' }), 'สำเร็จ');
  assert.equal(syncRowLabel({ status: 'failed', warnings: JSON.stringify(['ไม่พบแท็บทะเบียน', 'อื่น']) }), 'ล้ม — ไม่พบแท็บทะเบียน');
  assert.equal(syncRowLabel({ status: 'failed', warnings: '[]' }), 'ล้ม');
  assert.equal(syncRowLabel({ status: 'timeout' }), 'เกินเวลา');
  assert.equal(syncRowLabel({ status: 'busy' }), 'ข้าม — มีการซิงก์อื่นทำงานอยู่');
  assert.deepEqual(syncWarnings({ warnings: 'not json' }), ['not json']);
  assert.deepEqual(syncSkippedTabs({ tabs_skipped: '["สรุป"]' }), ['สรุป']);
  assert.equal(ruleKindLabel('basket'), 'ตะกร้า');
});

test('pp settings model: rule totals list the baskets, then the packages', () => {
  assert.deepEqual(ruleTotals({ basketTotals: [{ id: 'B1', label: 'ตะกร้า ก', total: 375 }, { id: 'B2', label: '', total: 10 }], compositeTotals: [{ id: 'C1', label: 'แพ็กเกจ ข', total: 550 }] }),
    [{ kind: 'basket', label: 'ตะกร้า ก', total: 375 }, { kind: 'basket', label: 'B2', total: 10 }, { kind: 'composite', label: 'แพ็กเกจ ข', total: 550 }]);
  assert.deepEqual(ruleTotals({}), []);
  assert.deepEqual(ruleTotals(undefined), []);
});

test('pp settings page: admin gate, privacy and no secrets in the view source', () => {
  const src = readFileSync(new URL('../../web/js/views/pp-settings.js', import.meta.url), 'utf8');
  assert.match(src, /hasCap\('admin'\)/);
  assert.match(src, /บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้/);
  assert.ok(!/stm_key|alloc_json|svc_key|svcKey/.test(src));
  assert.ok(!new RegExp('[0-9]{1' + '3}|AI' + 'za').test(src));
  ['pp.settings.get', 'pp.settings.saveFiles', 'pp.sources.check', 'pp.prices.save', 'pp.prices.copyFrom', 'pp.sync.run', 'pp.patterns.promote', 'pp.patterns.setActive', 'pp.verify.revoke']
    .forEach((a) => assert.ok(src.includes("'" + a + "'"), a));
  assert.match(src, /ซิงก์ตอนนี้/);
  assert.match(src, /เพิ่มให้ปีงบนี้/);
});

const SERVER = (over = {}) => ({ fy: 2570, files: { service: [ID], statement: [] }, neighborHints: [], prices: [{ code: 'K1', name: 'จากเซิร์ฟเวอร์ ' + (over.fy || 2570), rate: 5 }], canCopyFrom: null,
  ruleHealth: [], basketTotals: [], compositeTotals: [{ id: 'C1', label: 'แพ็กเกจทดสอบ', total: 550 }], sync: { last: [] }, refSummary: null, patterns: [], promotable: [], staleVerifications: [], ...over });

test('pp settings model: mergeSettings keeps unsaved edits unless the action replaced them', () => {
  const typed = { fy: 2570, data: {}, files: { service: ['x'.repeat(20)], statement: [] }, prices: [{ code: 'K1', name: 'พิมพ์เอง', rate: '9' }], priceErrors: [{ index: 0, field: 'rate', message: 'm' }], dirtyPrices: true, dirtyFiles: true };
  const afterSync = mergeSettings(typed, SERVER({ sync: { last: [{ status: 'ok' }] } }), { keepPrices: true, keepFiles: true });
  assert.equal(afterSync.prices[0].name, 'พิมพ์เอง');
  assert.deepEqual(afterSync.files, typed.files);
  assert.equal(afterSync.dirtyPrices, true);
  assert.equal(afterSync.data.sync.last.length, 1);
  const afterSave = mergeSettings(typed, SERVER(), { keepPrices: false, keepFiles: true });
  assert.equal(afterSave.prices[0].name, 'จากเซิร์ฟเวอร์ 2570');
  assert.deepEqual(afterSave.priceErrors, []);
  assert.equal(afterSave.dirtyPrices, false);
  assert.equal(afterSave.dirtyFiles, true);
  const afterFiles = mergeSettings(typed, SERVER(), { keepPrices: true, keepFiles: false });
  assert.deepEqual(afterFiles.files, { service: [ID], statement: [] });
  assert.equal(afterFiles.prices[0].name, 'พิมพ์เอง');
});

test('pp settings model: an FY is ready to sync only when both sides list a file', () => {
  assert.equal(filesReady({ service: [ID], statement: [ID] }), true);
  assert.equal(filesReady({ service: [ID], statement: [] }), false);
  assert.equal(filesReady({ service: [], statement: [ID] }), false);
  assert.equal(filesReady(undefined), false);
  assert.equal(FILES_NOT_READY_TEXT, 'ยังซิงก์ไม่ได้ ต้องบันทึกทั้งไฟล์ทะเบียนบริการและไฟล์ Statement ของปีงบนี้');
});

test('pp settings model: a late response for an old token is dropped', () => {
  const g = createGuard();
  const t1 = g.begin();
  const t2 = g.begin();
  assert.equal(g.isCurrent(t1), false);
  assert.equal(g.isCurrent(t2), true);
});

test('pp settings page: typed price survives a sync; a late response of an old mount is dropped', async () => {
  const store = {};
  globalThis.sessionStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  const el = () => ({ setAttribute() {}, append() {}, remove() {}, className: '', textContent: '' });
  globalThis.document = { getElementById: () => el(), createElement: el, body: el() };
  const session = await import('../../web/js/session.js');
  session.setSession({ caps: ['admin'] });
  session.setFy(2570);
  const calls = [];
  const pending = [];
  let hold = false;
  globalThis.fetch = (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push(body);
    const reply = (data) => ({ text: async () => JSON.stringify({ ok: true, data }) });
    if (body.action === 'pp.settings.get' && hold) return new Promise((r) => pending.push(() => r(reply(SERVER({ fy: body.fy })))));
    if (body.action === 'pp.sync.run') return Promise.resolve(reply({ status: 'ok', svcRows: 1, stmRows: 1, ms: 5 }));
    return Promise.resolve(reply(body.action === 'pp.settings.get' ? SERVER({ fy: body.fy }) : {}));
  };
  const makeRoot = () => {
    const h = {}, body = { innerHTML: '' };
    return { innerHTML: '', body, h, addEventListener: (t, f) => { h[t] = f; }, querySelector: (q) => (q === '#pp-set-body' ? body : { removeAttribute() {}, disabled: false }), querySelectorAll: () => [] };
  };
  const { mount } = await import('../../web/js/views/pp-settings.js');
  const root = makeRoot();
  await mount(root);
  assert.match(root.body.innerHTML, /จากเซิร์ฟเวอร์/);
  // The saved files have no Statement side: the sync card says why a sync will be refused.
  assert.ok(root.body.innerHTML.includes(FILES_NOT_READY_TEXT));
  // Rule health shows the package totals with the basket totals.
  assert.ok(root.body.innerHTML.includes('แพ็กเกจทดสอบ') && root.body.innerHTML.includes('฿550') && root.body.innerHTML.includes('แพ็กเกจรวม'));
  root.h.input({ target: { closest: () => ({ dataset: { i: '0', f: 'name' }, value: 'พิมพ์ระหว่างซิงก์' }) } });
  const btn = { dataset: { act: 'sync' }, disabled: false };
  const p = root.h.click({ target: { closest: () => btn } });
  assert.match(root.body.innerHTML, /disabled/);
  await p;
  assert.match(root.body.innerHTML, /พิมพ์ระหว่างซิงก์/);
  assert.ok(!/จากเซิร์ฟเวอร์/.test(root.body.innerHTML));
  assert.doesNotMatch(root.body.innerHTML, /data-act="sync"[^>]*disabled/);
  assert.ok(calls.some((c) => c.action === 'pp.sync.run'));

  // FY changes while pp.settings.get of the old FY is still pending.
  hold = true;
  const rootOld = makeRoot();
  const mountOld = mount(rootOld);
  hold = false;
  session.setFy(2571);
  const rootNew = makeRoot();
  await mount(rootNew);
  assert.match(rootNew.body.innerHTML, /จากเซิร์ฟเวอร์ 2571/);
  pending.forEach((release) => release());
  await mountOld;
  assert.equal(rootOld.body.innerHTML, '');
  calls.length = 0;
  await rootNew.h.click({ target: { closest: () => ({ dataset: { act: 'save-prices' }, disabled: false }) } });
  const save = calls.find((c) => c.action === 'pp.prices.save');
  assert.equal(save.fy, 2571);
  assert.deepEqual(save.rows.map((r) => r.name), ['จากเซิร์ฟเวอร์ 2571']);
});
