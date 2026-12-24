import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { priceRowsValid, syncRowLabel, syncWarnings, ruleKindLabel, mergeSettings, createGuard, ruleTotals, noDataText, countedPayload, ktbNormItem, ktbMapValid } = await import('../../web/js/pp/settings-model.js');
const { loadGas } = await import('../helpers/gas.js');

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
  ['pp.settings.get', 'pp.counted.save', 'pp.prices.save', 'pp.prices.copyFrom', 'pp.prices.addOfficial', 'pp.ktbMap.save', 'pp.sync.run', 'pp.patterns.promote', 'pp.patterns.setActive', 'pp.verify.revoke']
    .forEach((a) => assert.ok(src.includes("'" + a + "'"), a));
  ['pp.settings.saveFiles', 'pp.sources.check', 'neighborHints', 'saveFiles'].forEach((a) => assert.ok(!src.includes(a), a));
  assert.match(src, /ซิงก์ตอนนี้/);
});

test('pp settings model: no Sheets leftovers', async () => {
  const m = await import('../../web/js/pp/settings-model.js');
  ['parseSheetId', 'filesReady', 'FILES_NOT_READY_TEXT'].forEach((k) => assert.equal(m[k], undefined, k));
});

test('ktbNormItem matches dmisNormItem_ on doubled and edge spaces', () => {
  const g = loadGas();
  ['  ตรวจ  มะเร็ง\t\nปากมดลูก ', 'a  b', '', null, undefined, 12, ' x ', 'ก\u00a0ข'].forEach((v) => {
    assert.equal(ktbNormItem(v), g.ctx.dmisNormItem_(v), JSON.stringify(v));
  });
  assert.equal(ktbNormItem('  ก   ข '), 'ก ข');
});

test('ktbMapValid messages', () => {
  assert.equal(ktbMapValid([{ item: 'ก', code: 'PPFS-001' }, { item: 'ข', code: 'PPFS-070' }]), '');
  assert.equal(ktbMapValid([]), '');
  assert.equal(ktbMapValid([{ item: '  ', code: 'PPFS-001' }]), 'กรอกชื่อรายการ KTB');
  assert.equal(ktbMapValid([{ item: 'ก', code: 'PPFS-1' }]), 'รหัส PPFS ต้องเป็นแบบ PPFS-001');
  assert.equal(ktbMapValid([{ item: 'ก', code: '' }]), 'รหัส PPFS ต้องเป็นแบบ PPFS-001');
  assert.equal(ktbMapValid([{ item: 'ก  ข', code: 'PPFS-001' }, { item: ' ก ข', code: 'PPFS-002' }]), 'ชื่อรายการ KTB ซ้ำ');
});

test('pp settings model: noDataText and countedPayload', () => {
  assert.equal(noDataText(2570), 'ยังไม่มีข้อมูลนำเข้าของปีงบ 2570');
  assert.deepEqual(countedPayload([{ kind: 'anc', on: true }, { kind: 'fit', on: false }]), { anc: true, fit: false });
  assert.deepEqual(countedPayload(undefined), {});
});

const SERVER = (over = {}) => ({ fy: 2570, prices: [{ code: 'PPFS-001', name: 'จากเซิร์ฟเวอร์ ' + (over.fy || 2570), rate: 5, limit: 'อายุ 30–70 ปี' }], canCopyFrom: null,
  data: { visitsN: 3, stmN: 7, months: [{ month: '2026-10', visits: 3 }], missingMonths: ['2026-11'], imports: [{ importId: 'i1', kind: 'visits', fys: [2570], fileNames: ['<b>f1.xls</b>'], from: '2026-10-01', to: '2026-10-31', added: 3, replaced: 1, pp: 450, by: 'ครู<i>', at: '2026-11-02T03:00:00Z' }] },
  counted: [{ kind: 'anc', label: 'ฝากครรภ์', code: 'PPFS-001', on: true, hasPrice: true }, { kind: 'fit', label: 'FIT', code: 'PPFS-070', on: false, hasPrice: false }],
  unknownLabels: [{ label: 'ป้ายแปลก', count: 4 }], officialMissing: [{ code: 'PPFS-002', name: 'รายการทางการ', rate: 120 }],
  ktbMap: { rows: [{ item: 'ตรวจ ก', code: 'PPFS-001', active: true, inPrices: true }, { item: 'ตรวจ ข', code: 'PPFS-099', active: false, inPrices: false }], unmapped: [{ item: 'รายการใหม่', rows: 5, amount: 1500 }] },
  ruleHealth: [], basketTotals: [], compositeTotals: [{ id: 'C1', label: 'แพ็กเกจทดสอบ', total: 550 }], sync: { last: [] }, refSummary: null, patterns: [], promotable: [], staleVerifications: [], ...over });

test('pp settings model: mergeSettings keeps unsaved edits unless the action replaced them', () => {
  const typed = { fy: 2570, data: {}, prices: [{ code: 'K1', name: 'พิมพ์เอง', rate: '9' }], priceErrors: [{ index: 0, field: 'rate', message: 'm' }], dirtyPrices: true,
    counted: [{ kind: 'anc', on: false }], dirtyCounted: true, ktbRows: [{ item: 'x', code: 'PPFS-001', active: true }], dirtyKtb: true };
  const keepAll = { keepPrices: true, keepCounted: true, keepKtb: true };
  const afterSync = mergeSettings(typed, SERVER({ sync: { last: [{ status: 'ok' }] } }), keepAll);
  assert.equal(afterSync.prices[0].name, 'พิมพ์เอง');
  assert.deepEqual(afterSync.counted, typed.counted);
  assert.deepEqual(afterSync.ktbRows, typed.ktbRows);
  assert.equal(afterSync.dirtyPrices && afterSync.dirtyCounted && afterSync.dirtyKtb, true);
  assert.equal(afterSync.data.sync.last.length, 1);
  const afterSave = mergeSettings(typed, SERVER(), { ...keepAll, keepPrices: false });
  assert.equal(afterSave.prices[0].name, 'จากเซิร์ฟเวอร์ 2570');
  assert.deepEqual(afterSave.priceErrors, []);
  assert.equal(afterSave.dirtyPrices, false);
  assert.equal(afterSave.dirtyKtb, true);
  const afterKtb = mergeSettings(typed, SERVER(), { ...keepAll, keepKtb: false });
  assert.deepEqual(afterKtb.ktbRows.map((r) => r.item), ['ตรวจ ก', 'ตรวจ ข']);
  assert.equal(afterKtb.dirtyKtb, false);
  const afterCounted = mergeSettings(typed, SERVER(), { ...keepAll, keepCounted: false });
  assert.deepEqual(afterCounted.counted.map((c) => [c.kind, c.on]), [['anc', true], ['fit', false]]);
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

// ---- page behaviour against the imported-data payload ----
async function openPage(over = {}, official = 'PPFS-002', respond = null) {
  const store = {};
  globalThis.sessionStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  const el = () => ({ setAttribute() {}, append() {}, remove() {}, className: '', textContent: '' });
  globalThis.document = { getElementById: () => el(), createElement: el, body: el() };
  const session = await import('../../web/js/session.js');
  session.setSession({ caps: ['admin'] });
  session.setFy(2570);
  const calls = [], toasts = [];
  globalThis.fetch = (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push(body);
    const reply = (data) => ({ text: async () => JSON.stringify({ ok: true, data }) });
    if (respond && body.action !== 'pp.settings.get') { const r = respond(body); if (r) return Promise.resolve(r); }
    return Promise.resolve(reply(body.action === 'pp.settings.get' ? SERVER(over) : {}));
  };
  const h = {}, body = { innerHTML: '' }, shown = [];
  const root = { innerHTML: '', body, h, addEventListener: (t, f) => { h[t] = f; },
    querySelector: (q) => (q === '#pp-set-body' ? body : q === '#pp-official' ? { value: official }
      : { removeAttribute(a) { if (a === 'hidden') shown.push(q); }, disabled: false }), querySelectorAll: () => [] };
  const { mount } = await import('../../web/js/views/pp-settings.js');
  await mount(root);
  const click = (dataset) => root.h.click({ target: { closest: () => ({ dataset, disabled: false }) } });
  const input = (dataset, extra) => root.h.input({ target: { closest: () => ({ dataset, ...extra }) } });
  return { root, calls, click, input, html: () => root.body.innerHTML, toasts, shown };
}
const posts = (calls) => calls.filter((c) => c.action !== 'pp.settings.get').map(({ token, ...rest }) => rest);

test('pp settings page: cards in order with the imported-data card', async () => {
  const p = await openPage();
  const h = p.html();
  const titles = ['1. ข้อมูลที่นำเข้า', '2. รายการที่นับ', '3. ตารางราคา PPFS', '4. จับคู่รายการ KTB', '5. สุขภาพของกฎ', '6. ซิงก์', '7. สรุปเลขอ้างอิง REP/SEQ', '8. การยืนยันและตะกร้า'];
  let at = -1;
  titles.forEach((t) => { const i = h.indexOf('<h2>' + t + '</h2>'); assert.ok(i > at, t); at = i; });
  assert.ok(h.includes('แถว Statement 7 แถว'));
  assert.ok(h.includes('href="#/import"') && h.includes('ไปศูนย์นำเข้าไฟล์'));
  // server texts and file names are escaped
  assert.ok(!h.includes('<b>f1.xls</b>') && h.includes('&lt;b&gt;f1.xls&lt;/b&gt;'));
  assert.ok(!h.includes('ครู<i>'));
  assert.ok(h.includes('ป้ายแปลก') && h.includes('ป้าย BH ที่ไม่รู้จัก 1 แบบ'));
  assert.ok(h.includes('อายุ 30–70 ปี') && h.includes('ข้อจำกัด'));
  assert.ok(h.includes('data-act="add-official"') && h.includes('data-act="save-counted"') && h.includes('data-act="save-ktb"'));
});

test('setupNeeded: an amber line above the cards says setup() is to be run; none without it', async () => {
  const { PP_SETUP_NEEDED_TEXT } = await import('../../web/js/views/pp-settings.js');
  assert.ok(PP_SETUP_NEEDED_TEXT.includes('setup()'));
  const p = await openPage({ setupNeeded: true, imports: [], ktbMap: { rows: [], unmapped: [] } });
  const h = p.html();
  assert.ok(h.includes(`<div class="card warn-box" role="status"><p>${PP_SETUP_NEEDED_TEXT}</p></div>`));
  assert.ok(h.indexOf(PP_SETUP_NEEDED_TEXT) < h.indexOf('<h2>1. ข้อมูลที่นำเข้า</h2>'), 'above the cards, which still draw');
  assert.ok(!(await openPage()).html().includes(PP_SETUP_NEEDED_TEXT));
});

test('missing months are flagged in the imported-data card', async () => {
  const p = await openPage();
  const h = p.html();
  const i = h.indexOf('2026-11');
  assert.ok(i > 0);
  assert.ok(h.slice(i, i + 400).includes('ยังไม่มีข้อมูลนำเข้า'));
  assert.ok(h.includes('2026-10'));
});

test('counted kinds: no-price kind says so; save-counted posts the toggled map', async () => {
  const p = await openPage();
  assert.ok(p.html().includes('ฝากครรภ์ (PPFS-001)') && p.html().includes('FIT (PPFS-070)'));
  assert.ok(p.html().includes('ไม่มีราคาในปีงบนี้'));
  p.input({ kind: 'anc' }, { checked: false });
  p.input({ kind: 'fit' }, { checked: true });
  await p.click({ act: 'save-counted' });
  const post = posts(p.calls);
  assert.equal(post.length, 1);
  assert.deepEqual(post[0], { action: 'pp.counted.save', fy: 2570, counted: { anc: false, fit: true } });
  assert.ok(p.calls.filter((c) => c.action === 'pp.settings.get').length >= 2, 'reloads after save');
});

test('toggling a "นับ" box or typing in a KTB row shows that card\'s unsaved note at once (no re-render)', async () => {
  const p = await openPage();
  assert.match(p.html(), /<p class="muted" id="pp-counted-dirty" role="status" hidden>มีการแก้ไขที่ยังไม่ได้บันทึก<\/p>/);
  assert.match(p.html(), /<p class="muted" id="pp-ktb-dirty" role="status" hidden>มีการแก้ไขการจับคู่ที่ยังไม่ได้บันทึก<\/p>/);
  const before = p.html();
  p.input({ kind: 'anc' }, { checked: false });
  assert.deepEqual(p.shown, ['#pp-counted-dirty']);
  p.input({ kf: 'code', ki: '0' }, { value: 'PPFS-003' });
  assert.deepEqual(p.shown, ['#pp-counted-dirty', '#pp-ktb-dirty']);
  assert.equal(p.html(), before, 'the notes show without a re-render that would drop the focus');
  // a later re-render keeps them shown
  await p.click({ act: 'add-price' });
  assert.match(p.html(), /id="pp-counted-dirty" role="status" ?>มีการแก้ไขที่ยังไม่ได้บันทึก/);
  assert.match(p.html(), /id="pp-ktb-dirty" role="status" ?>มีการแก้ไขการจับคู่ที่ยังไม่ได้บันทึก/);
});

test('the sync table has no "แท็บที่ข้าม" column (a HOSxP sync reads no tabs)', async () => {
  const p = await openPage({ sync: { last: [{ run_id: 'r1', status: 'ok', started_at: '2026-12-16T02:00:00+07:00', ms: '5000', svc_rows: '3', stm_rows: '7', tabs_read: '2', tabs_skipped: '[]', warnings: '[]', by: 'system', trigger: 'nightly' }] } });
  const h = p.html();
  assert.ok(h.includes('<th>แถวที่อ่าน</th><th>คำเตือน</th>'), 'the column after "แถวที่อ่าน" is "คำเตือน"');
  assert.ok(!h.includes('แท็บที่ข้าม'));
  const row = h.slice(h.indexOf('ทะเบียน 3 · Statement 7'));
  assert.equal((row.slice(0, row.indexOf('</tr>')).match(/<td>/g) || []).length, 2, 'two cells after the rows read: warnings, by');
});

const okReply = (data) => ({ text: async () => JSON.stringify({ ok: true, data }) });

test('add-official posts the chosen code, keeps unsaved price edits, shows the new row and reloads', async () => {
  const added = { code: 'PPFS-002', name: 'รายการทางการ', rate: 120, limit: '' };
  const p = await openPage({}, 'PPFS-002', (b) => (b.action === 'pp.prices.addOfficial' ? okReply({ fy: 2570, prices: [{ code: 'PPFS-001', name: 'จากเซิร์ฟเวอร์ 2570', rate: 5 }, added] }) : null));
  assert.ok(p.html().includes('PPFS-002'));
  p.input({ i: '0', f: 'rate' }, { value: '777' });
  const before = p.calls.filter((c) => c.action === 'pp.settings.get').length;
  await p.click({ act: 'add-official' });
  assert.deepEqual(posts(p.calls), [{ action: 'pp.prices.addOfficial', fy: 2570, codes: ['PPFS-002'] }]);
  assert.equal(p.calls.filter((c) => c.action === 'pp.settings.get').length, before + 1);
  const h = p.html();
  assert.ok(h.includes('value="777"'), 'edit kept');
  assert.ok(h.includes('<code>PPFS-002</code>') && h.includes('value="รายการทางการ"'), 'new row shown');
  assert.equal((h.match(/<code>PPFS-001<\/code>/g) || []).length, 1);
});

test('a failed add-official leaves the edited price table unchanged', async () => {
  const bad = { text: async () => JSON.stringify({ ok: false, error: { code: 'CONFLICT', message: 'มีรหัสนี้ในปีงบนี้แล้ว' } }) };
  const p = await openPage({}, 'PPFS-002', (b) => (b.action === 'pp.prices.addOfficial' ? bad : null));
  p.input({ i: '0', f: 'rate' }, { value: '777' });
  const before = p.calls.filter((c) => c.action === 'pp.settings.get').length;
  await p.click({ act: 'add-official' });
  assert.equal(p.calls.filter((c) => c.action === 'pp.settings.get').length, before, 'no reload on failure');
  await p.click({ act: 'save-prices' });
  const save = posts(p.calls).find((c) => c.action === 'pp.prices.save');
  assert.deepEqual(save.rows.map((r) => [r.code, String(r.rate)]), [['PPFS-001', '777']]);
});

test('ktb map: unmapped item adds an editable row, nothing posted until save', async () => {
  const p = await openPage();
  assert.ok(p.html().includes('รหัสนี้ไม่อยู่ในตารางราคา PP ปีงบ 2570'));
  assert.ok(p.html().includes('รายการใหม่') && p.html().includes('เพิ่มคู่'));
  await p.click({ act: 'add-ktb', i: '0' });
  assert.equal(posts(p.calls).length, 0);
  assert.ok(p.html().includes('value="รายการใหม่"'));
  // code still empty: invalid, nothing posted
  await p.click({ act: 'save-ktb' });
  assert.equal(posts(p.calls).length, 0);
  p.input({ ki: '2', kf: 'code' }, { value: 'PPFS-070' });
  await p.click({ act: 'save-ktb' });
  const post = posts(p.calls);
  assert.equal(post.length, 1);
  assert.deepEqual(post[0], { action: 'pp.ktbMap.save', rows: [
    { item: 'ตรวจ ก', code: 'PPFS-001', active: true }, { item: 'ตรวจ ข', code: 'PPFS-099', active: false }, { item: 'รายการใหม่', code: 'PPFS-070', active: true }] });
});

test('del-ktb removes a row and save posts the map without it; import kind and unknown count are labelled', async () => {
  const p = await openPage();
  assert.ok(p.html().includes('<td>ข้อมูลรับบริการ HOSxP</td>'));
  assert.ok(p.html().includes('ป้ายแปลก · 4'));
  await p.click({ act: 'del-ktb', i: '0' });
  assert.equal(posts(p.calls).length, 0);
  await p.click({ act: 'save-ktb' });
  assert.deepEqual(posts(p.calls), [{ action: 'pp.ktbMap.save', rows: [{ item: 'ตรวจ ข', code: 'PPFS-099', active: false }] }]);
});

test('save-ktb with a duplicate item shows "ชื่อรายการ KTB ซ้ำ" and posts nothing', async () => {
  const p = await openPage();
  p.input({ ki: '1', kf: 'item' }, { value: ' ตรวจ   ก ' });
  await p.click({ act: 'save-ktb' });
  assert.equal(posts(p.calls).length, 0);
  assert.ok(p.html().includes('ชื่อรายการ KTB ซ้ำ'));
});

test('no imported data: sync button disabled with "ยังไม่มีข้อมูลนำเข้าของปีงบ 2570"', async () => {
  const p = await openPage({ data: { visitsN: 0, stmN: 0, months: [], missingMonths: [], imports: [] } });
  assert.ok(p.html().includes('ยังไม่มีข้อมูลนำเข้าของปีงบ 2570'));
  assert.match(p.html(), /data-act="sync"[^>]*disabled/);
  await p.click({ act: 'sync' });
  assert.equal(posts(p.calls).length, 0);
  const q = await openPage();
  assert.doesNotMatch(q.html(), /data-act="sync"[^>]*disabled/);
});
