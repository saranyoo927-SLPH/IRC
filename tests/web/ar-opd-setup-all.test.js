import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { installDom, fire, flush, xlsxFile } from '../helpers/fake-dom.js';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const {
  STATE_TEXT, regSummaryHtml, regDetailsHtml, commitLabel, resultHtml, multiOwnerHtml, multiRightVisitsHtml, crUnusedHtml, allHistoryHtml,
  noOwnerHtml, unmappedRegsHtml, mount,
} = await import('../../web/js/views/ar-opd-setup-all.js');
const { skippedRightsHtml, crUnplacedHtml } = await import('../../web/js/ar/opd-forms.js');
const { importHistoryHtml, IMPORT_STATE_TEXT } = await import('../../web/js/ar/view-util.js');
const { AR_REGS } = await import('../../web/js/ar/registers.js');
const { parseHash, matchRoute } = await import('../../web/js/router.js');

const COUNT_UNKNOWN = 'อ่านจำนวนรายในทะเบียนไม่สำเร็จ จึงถือเป็นทะเบียนว่าง';

// Synthetic visits only: HN starts with 99, no 13-digit numbers.
const HN = '9900123';
const rows = (n) => Array.from({ length: n }, (_, i) => ({
  key: `${HN}|2026-11-05|08${i}0`, vn: '', hn: HN, name: 'ผู้ป่วยทดสอบ', service_date: '2026-11-05', right_name: 'UC ใน จังหวัด', gross: 10, cr: 0,
}));
const entry = (reg, state, extra = {}) => ({
  reg, rows: rows(2), state, empty: false, include: false, importId: null, preview: null, result: null, error: '', selected: new Set(), all: false, ...extra,
});
const PV = { total: 3, counts: { new: 2, same: 1, conflict: 0 }, byAccount: [{ gross: 100 }, { gross: 50.5 }], conflictTotal: 0, conflicts: [] };
// the backend's visit label, HN masked
const CONFLICT = { i: 4, an: '99xxx23 2026-11-05 08:10', name: 'ผู้ป่วยทดสอบ', old: { setup: 100, cr: 0, right: 'UC' }, new: { setup: 120, cr: 0, right: 'UC' } };

// Every HTML string drawn here: no 13-digit number and no HN of the fixtures.
function safe(s) {
  assert.equal(typeof s, 'string');
  assert.ok(!/\d{13}/.test(s), 'a 13-digit number in the HTML');
  assert.ok(!s.includes(HN), 'an HN in the HTML');
  return s;
}

test('regSummaryHtml: one row per register with its state; an empty register offers the include box', () => {
  const list = [
    entry('OPD_UC', 'ready', { preview: PV, importId: 'I-UC' }),
    entry('OPD_OFC', 'empty', { empty: true }),
    entry('OPD_LGO', 'no-mapping', { rows: [] }),
    entry('OPD_SSS', 'failed', { error: 'มีผู้อื่นกำลังนำเข้าทะเบียนนี้อยู่' }),
    entry('OPD_OTH', 'not-installed', { rows: [] }),
  ];
  const out = safe(regSummaryHtml(list));
  for (const s of ['OPD UC', '150.50', 'ยังไม่มีข้อมูล (ยังไม่ได้ย้ายทะเบียนเดิม)', 'class="ar-inc" data-reg="OPD_OFC"',
    'หลังนำเข้า จะย้ายทะเบียนเดิมเข้าทะเบียนนี้ไม่ได้อีก', 'ยังไม่มี MAPPING', 'มีผู้อื่นกำลังนำเข้าทะเบียนนี้อยู่', 'ยังไม่ได้ติดตั้ง']) {
    assert.ok(out.includes(s), s);
  }
  for (const h of ['ทะเบียน', 'ครั้ง', 'ใหม่', 'ซ้ำยอดเท่าเดิม (ข้าม)', 'ขัดแย้ง', 'ยอดตั้งหนี้ (รายการใหม่)', 'สถานะ']) assert.ok(out.includes(`${h}</th>`), h);
  const trs = out.match(/<tr>[\s\S]*?<\/tr>/g).slice(1);
  assert.equal(trs.length, 5);
  assert.ok(trs[0].includes(STATE_TEXT.ready));
  assert.equal((out.match(/class="ar-inc"/g) || []).length, 1, 'only the empty register with rows has the box');
  assert.ok(!trs[1].includes('checked'));
  // before a preview: the visits are the rows sent and the other figures are '-'
  assert.ok(trs[1].includes('<td class="num">2</td>') && trs[1].includes('<td class="num">-</td>'));
  assert.ok(safe(regSummaryHtml([entry('OPD_OFC', 'pending', { empty: true, include: true })])).includes('checked'));
  // once imported, the box of a register that was empty can no longer be unticked
  const done = safe(regSummaryHtml([entry('OPD_OFC', 'done', { empty: true, include: true, preview: PV, result: { created: 3 } })]));
  assert.ok(/class="ar-inc" data-reg="OPD_OFC" checked disabled>/.test(done) && done.includes(STATE_TEXT.done));
  assert.ok(safe(regSummaryHtml([entry('OPD_UC', 'commit-failed', { error: 'ไม่พบการนำเข้านี้' })])).includes('ไม่พบการนำเข้านี้'));
  // each include box is named by its register (the text beside it reads the same in every row); the name starts with
  // that visible text, so a voice-control user can say what they see (WCAG 2.5.3 label in name)
  assert.ok(out.includes('<input type="checkbox" aria-label="รวมทะเบียนนี้ด้วย: OPD จ่ายตรง" class="ar-inc" data-reg="OPD_OFC"'));
  assert.ok(done.includes('aria-label="รวมทะเบียนนี้ด้วย: OPD จ่ายตรง"'));
  const two = safe(regSummaryHtml([entry('OPD_OFC', 'empty', { empty: true }), entry('OPD_OTH', 'empty', { empty: true })]));
  const names = [...two.matchAll(/aria-label="([^"]*)" class="ar-inc"/g)].map((m) => m[1]);
  assert.deepEqual(names, ['รวมทะเบียนนี้ด้วย: OPD จ่ายตรง', 'รวมทะเบียนนี้ด้วย: OPD อื่น ๆ']);
  assert.ok(names.every((n) => n.startsWith('รวมทะเบียนนี้ด้วย')) && two.includes('> รวมทะเบียนนี้ด้วย</label>'));
});

test('regSummaryHtml: a register whose case count could not be read says so and still offers the include box', () => {
  const out = safe(regSummaryHtml([entry('OPD_OFC', 'empty', { empty: true, countUnknown: true }), entry('OPD_SSS', 'empty', { empty: true })]));
  const trs = out.match(/<tr>[\s\S]*?<\/tr>/g).slice(1);
  assert.ok(trs[0].includes(COUNT_UNKNOWN) && !trs[0].includes(STATE_TEXT.empty));
  assert.ok(trs[0].includes('class="ar-inc" data-reg="OPD_OFC"') && trs[0].includes('หลังนำเข้า จะย้ายทะเบียนเดิมเข้าทะเบียนนี้ไม่ได้อีก'));
  assert.ok(trs[1].includes(STATE_TEXT.empty) && !trs[1].includes(COUNT_UNKNOWN));
  // ticked, it waits like any other register
  const ticked = safe(regSummaryHtml([entry('OPD_OFC', 'pending', { empty: true, include: true, countUnknown: true })]));
  assert.ok(ticked.includes(STATE_TEXT.pending) && !ticked.includes(COUNT_UNKNOWN));
});

test('regDetailsHtml uses per-register ids and opens registers with conflicts', () => {
  const pv = { ...PV, conflictTotal: 1, counts: { new: 2, same: 1, conflict: 1 }, conflicts: [CONFLICT] };
  const list = [
    entry('OPD_UC', 'ready', { preview: pv, importId: 'I-UC', selected: new Set([4]) }),
    entry('OPD_OFC', 'ready', { preview: PV, importId: 'I-OFC' }),
    entry('OPD_SSS', 'failed', { error: 'x' }),
  ];
  const out = safe(regDetailsHtml(list));
  assert.ok(out.includes('id="s-OPD_UC-all"') && out.includes('id="s-OPD_UC-conf"'));
  assert.ok(out.includes('<details data-reg="OPD_UC" open><summary>OPD UC</summary>'));
  assert.ok(out.includes('<details data-reg="OPD_OFC"><summary>OPD จ่ายตรง</summary>'));
  // the registers the user opened or closed are drawn that way; the others still follow the conflicts
  const kept = safe(regDetailsHtml(list, { OPD_UC: false }));
  assert.ok(kept.includes('<details data-reg="OPD_UC"><summary>') && kept.includes('<details data-reg="OPD_OFC"><summary>'));
  assert.ok(safe(regDetailsHtml(list, { OPD_OFC: true })).includes('<details data-reg="OPD_OFC" open><summary>'));
  assert.ok(!out.includes('OPD ประกันสังคม'), 'only ready registers have details');
  assert.ok(!out.includes('<h2>'));
  assert.ok(/class="cf-sel" data-i="4" checked/.test(out));
  assert.equal(regDetailsHtml([]), '');
});

test('commitLabel names the registers that will be skipped', () => {
  const ready = [entry('OPD_UC', 'ready', { preview: PV }), entry('OPD_OTH', 'ready', { preview: PV })];
  assert.equal(commitLabel([
    ...ready, entry('OPD_OFC', 'failed', { error: 'x' }), entry('OPD_LGO', 'empty', { empty: true }), entry('OPD_SSS', 'no-rows', { rows: [] }),
  ]), 'นำเข้า 2 ทะเบียน (ข้าม OPD จ่ายตรง, OPD อปท.)');
  assert.equal(commitLabel(ready), 'นำเข้า 2 ทะเบียน');
  assert.equal(commitLabel([...ready, entry('OPD_OFC', 'done', { result: { created: 1 } })]), 'นำเข้า 2 ทะเบียน');
});

test('resultHtml warns when some registers were not imported', () => {
  const uc = entry('OPD_UC', 'done', { result: { created: 5, crCreated: 1, same: 2, conflicts: 0, applied: 0, capacityWarn: true } });
  const out = safe(resultHtml([uc, entry('OPD_OFC', 'commit-failed', { error: 'ไม่พบการนำเข้านี้ กรุณานำเข้าใหม่' }), entry('OPD_LGO', 'no-rows', { rows: [] })]));
  assert.ok(out.includes('<h2>สรุปผลการนำเข้า</h2>'));
  assert.ok(out.includes('<div class="imp-warn" role="alert">นำเข้าไม่ครบ: OPD จ่ายตรง</div>'));
  assert.ok(out.includes('พื้นที่เก็บข้อมูลของทะเบียน OPD UC ใกล้เต็ม'));
  assert.ok(out.includes('ไม่พบการนำเข้านี้ กรุณานำเข้าใหม่'));
  for (const h of ['สร้างใหม่', 'แถว CR ใหม่', 'ซ้ำ (ข้าม)', 'ขัดแย้ง', 'ปรับตามไฟล์ใหม่']) assert.ok(out.includes(`${h}</th>`), h);
  assert.ok(!out.includes('OPD อปท.'), 'only done and commit-failed registers are listed');
  const all = safe(resultHtml([{ ...uc, result: { ...uc.result, capacityWarn: false } }, entry('OPD_OFC', 'done', { result: { created: 1 } })]));
  assert.ok(!all.includes('นำเข้าไม่ครบ'));
  assert.ok(!all.includes('ใกล้เต็ม'));
  // an empty register left unticked is not imported either
  assert.ok(safe(resultHtml([uc, entry('OPD_SSS', 'empty', { empty: true })])).includes('นำเข้าไม่ครบ: OPD ประกันสังคม'));
});

test('crUnusedHtml when OPD_UC is not imported this round', () => {
  const others = [entry('OPD_OFC', 'ready', { preview: PV })];
  for (const uc of [entry('OPD_UC', 'empty', { empty: true }), entry('OPD_UC', 'failed', { error: 'x' }), null]) {
    const out = safe(crUnusedHtml(true, uc ? [uc, ...others] : others));
    assert.ok(out.includes('ไม่ได้ใช้ไฟล์ CR'), String(uc && uc.state));
    assert.ok(out.includes('imp-warn'));
  }
  assert.equal(crUnusedHtml(true, [entry('OPD_UC', 'ready', { preview: PV }), ...others]), '');
  assert.equal(crUnusedHtml(true, [entry('OPD_UC', 'done', { result: {} }), ...others]), '');
  assert.equal(crUnusedHtml(false, others), '');
  assert.equal(crUnusedHtml(false, [entry('OPD_UC', 'failed', { error: 'x' })]), '');
});

test('multiOwnerHtml, multiRightVisitsHtml and allHistoryHtml', () => {
  const mo = safe(multiOwnerHtml([{ right: '<b>กองทุน</b>', regs: ['OPD_UC', 'OPD_OFC'], n: 4 }]));
  assert.ok(mo.includes('สิทธิอยู่หลายทะเบียน (ไม่นำเข้า)') && mo.includes('imp-warn'));
  assert.ok(mo.includes('&lt;b&gt;กองทุน&lt;/b&gt; · 4 ครั้ง · อยู่ใน OPD UC, OPD จ่ายตรง') && !mo.includes('<b>กองทุน'));
  assert.equal(multiOwnerHtml([]), '');
  assert.equal(multiOwnerHtml(undefined), '');
  assert.ok(safe(multiRightVisitsHtml(3)).includes('ครั้งบริการ 3 ครั้งมีหลายสิทธิในไฟล์ จึงถูกตั้งหนี้มากกว่าหนึ่งทะเบียน'));
  assert.equal(multiRightVisitsHtml(0), '');
  const list = [
    { reg: 'OPD_OFC', started_at: '2026-12-01T03:00:00Z', username: 'u1', file_names: 'old.xlsx', row_count: 5, state: 'done' },
    { reg: 'OPD_UC', started_at: '2026-12-20T03:00:00Z', username: 'u2', file_names: '<i>new.xlsx', row_count: 7, state: 'cancelled' },
    { reg: 'OPD_SSS', started_at: '2026-12-10T03:00:00Z', username: 'u3', file_names: 'mid.xlsx', row_count: 1, state: 'staging' },
  ];
  const h = safe(allHistoryHtml(list));
  for (const th of ['เมื่อ', 'ทะเบียน', 'ผู้นำเข้า', 'ไฟล์', 'แถว', 'ผล']) assert.ok(h.includes(`${th}</th>`), th);
  const trs = h.match(/<tr>[\s\S]*?<\/tr>/g).slice(1);
  assert.deepEqual(trs.map((t) => ['OPD UC', 'OPD ประกันสังคม', 'OPD จ่ายตรง'].find((s) => t.includes(s))), ['OPD UC', 'OPD ประกันสังคม', 'OPD จ่ายตรง']);
  assert.ok(h.includes('&lt;i&gt;new.xlsx') && !h.includes('<i>new'));
  // the result words are those of the per-register history
  const words = (s) => s.match(/<tr>[\s\S]*?<\/tr>/g).slice(1).map((t) => t.match(/<td>([^<]*)<\/td>\s*<\/tr>$/)[1]);
  const perReg = importHistoryHtml(list.map((r) => ({ ...r, kind: 'SETUP' })), 'SETUP');
  assert.deepEqual(words(h).sort(), words(perReg).sort());
  assert.ok(safe(allHistoryHtml([])).includes('ยังไม่มีข้อมูล'));
  const many = Array.from({ length: 35 }, (_, i) => ({ reg: 'OPD_UC', started_at: `2026-11-${String(i % 28 + 1).padStart(2, '0')}T01:00:00Z`, row_count: i, state: 'done' }));
  assert.equal(safe(allHistoryHtml(many)).match(/<tr>/g).length - 1, 30);
});

test('allHistoryHtml shares the result words and the row cells of importHistoryHtml', () => {
  assert.deepEqual(IMPORT_STATE_TEXT, { done: 'สำเร็จ', cancelled: 'ยกเลิก' });
  // newest first, as allHistoryHtml orders them
  const list = [
    { reg: 'OPD_UC', started_at: '2026-12-20T03:00:00Z', username: 'u2', file_names: '<i>new.xlsx', row_count: 1234, state: 'cancelled' },
    { reg: 'OPD_SSS', started_at: '2026-12-10T03:00:00Z', username: '', file_names: 'mid.xlsx', row_count: null, state: 'staging' },
    { reg: 'OPD_OFC', started_at: '', username: 'u1', file_names: '', row_count: 5, state: 'done' },
  ];
  const trs = (s) => s.match(/<tr>[\s\S]*?<\/tr>/g).slice(1);
  const perReg = trs(importHistoryHtml(list.map((r) => ({ ...r, kind: 'SETUP' })), 'SETUP'));
  // a row here is the per-register row with the register's cell after the date
  assert.deepEqual(trs(allHistoryHtml(list)).map((t, i) => t.replace(`<td>${AR_REGS[list[i].reg].short}</td>`, '')), perReg);
  // one map of words: a change there shows in both tables
  const was = IMPORT_STATE_TEXT.done;
  try {
    IMPORT_STATE_TEXT.done = 'สำเร็จแล้ว';
    assert.ok(allHistoryHtml(list).includes('<td>สำเร็จแล้ว</td>') && importHistoryHtml([{ ...list[2], kind: 'SETUP' }], 'SETUP').includes('<td>สำเร็จแล้ว</td>'));
  } finally { IMPORT_STATE_TEXT.done = was; }
});

test('skippedRightsHtml and crUnplacedHtml take a title and a reason, defaults unchanged', () => {
  const l = [{ right: 'สิทธิ ก', n: 9 }, { right: 'สิทธิ  ข', n: 3 }];
  const HINT = 'ถ้าเป็นสิทธิของทะเบียนนี้ที่ตกหล่น ให้เพิ่มเข้า MAPPING ที่หน้าตั้งค่าลูกหนี้ แล้วตรวจไฟล์ใหม่';
  for (const owners of [null, new Map(), new Map([['สิทธิ ก', 'OPD_OFC']])]) {
    const def = safe(skippedRightsHtml(l, owners));
    assert.equal(def, skippedRightsHtml(l, owners, {}));
    assert.equal(def, skippedRightsHtml(l, owners, { title: 'สิทธิไม่อยู่ในทะเบียนนี้ (ไม่นำเข้า)' }));
    assert.equal(def, skippedRightsHtml(l, owners, { hint: HINT }));
    assert.ok(def.includes('<strong>สิทธิไม่อยู่ในทะเบียนนี้ (ไม่นำเข้า)</strong>'));
    assert.ok(def.endsWith(`<div>${HINT}</div></div>`));
  }
  // the hint replaces the last line, escaped
  const hinted = safe(skippedRightsHtml(l, null, { hint: '<b>เพิ่มเข้า MAPPING' }));
  assert.ok(hinted.endsWith('<div>&lt;b&gt;เพิ่มเข้า MAPPING</div></div>'));
  assert.ok(!hinted.includes(HINT));
  const titled = safe(skippedRightsHtml(l, new Map(), { title: 'สิทธิไม่อยู่ในทะเบียน OPD ใดเลย (ไม่นำเข้า)' }));
  assert.ok(titled.includes('<strong>สิทธิไม่อยู่ในทะเบียน OPD ใดเลย (ไม่นำเข้า)</strong>'));
  assert.ok(!titled.includes('สิทธิไม่อยู่ในทะเบียนนี้ (ไม่นำเข้า)'));
  assert.ok(skippedRightsHtml(l, null, { title: '<b>x' }).includes('&lt;b&gt;x'));
  assert.equal(skippedRightsHtml([], null, { title: 'x' }), '');

  const nf = [{ name: 'b.xlsx', n: 2, rows: [3, 5] }];
  const stats = { crAmbiguous: 0, crNotFound: 2 };
  const old = 'แถว CR ที่ไม่พบครั้งบริการ 2 แถว (ไม่มีในไฟล์ตั้งหนี้ที่เลือก หรือครั้งบริการนั้นเป็นสิทธิที่ไม่อยู่ในทะเบียนนี้ ไม่นำมาใช้)';
  const def = safe(crUnplacedHtml(stats, [], nf));
  assert.ok(def.includes(old));
  assert.equal(def, crUnplacedHtml(stats, [], nf, {}));
  const why = safe(crUnplacedHtml(stats, [], nf, { notFoundWhy: 'ไม่มีในไฟล์ตั้งหนี้ที่เลือก หรือไม่ใช่ครั้งบริการของทะเบียน UC' }));
  assert.ok(why.includes('แถว CR ที่ไม่พบครั้งบริการ 2 แถว (ไม่มีในไฟล์ตั้งหนี้ที่เลือก หรือไม่ใช่ครั้งบริการของทะเบียน UC ไม่นำมาใช้)'));
  assert.ok(!why.includes('ไม่อยู่ในทะเบียนนี้'));
  assert.equal(crUnplacedHtml({ crAmbiguous: 0, crNotFound: 0 }, [], [], { notFoundWhy: 'x' }), '');
});

test('the no-owner box of the all-registers page names no single register', () => {
  const l = [{ right: 'สิทธิ ก', n: 9 }, { right: 'สิทธิ  ข', n: 3 }];
  const out = safe(noOwnerHtml(l));
  assert.ok(out.includes('<strong>สิทธิไม่อยู่ในทะเบียน OPD ใดเลย (ไม่นำเข้า)</strong>'));
  assert.equal(out.split('ไม่อยู่ในทะเบียน OPD ใดเลย').length - 1, 1, 'said once, in the title');
  assert.ok(!out.includes('ทะเบียนนี้'));
  assert.ok(out.includes('<li>สิทธิ ก · 9 ครั้ง</li>') && out.includes('<li>สิทธิ  ข · 3 ครั้ง</li>'), 'no per-item tail');
  assert.ok(out.includes('<div>ครั้งบริการของสิทธิเหล่านี้จะไม่ถูกตั้งหนี้ในทะเบียนใด ถ้าเป็นสิทธิที่ต้องตั้งหนี้ ให้เพิ่มเข้า MAPPING ของทะเบียนที่ถูกต้องที่หน้าตั้งค่าลูกหนี้ แล้วตรวจไฟล์ใหม่</div>'));
  assert.equal(noOwnerHtml([]), '');
});

test('unmappedRegsHtml names each register with unmapped rights, in register order', () => {
  const metas = { OPD_SSS: { counts: { cases: 4, unmapped: 1 } }, OPD_OFC: { counts: { cases: 9, unmapped: 0 } }, OPD_LGO: null, OPD_UC: { counts: { cases: 10, unmapped: 3 } } };
  const out = safe(unmappedRegsHtml(metas));
  assert.ok(out.startsWith('<div class="imp-warn" role="status">'));
  const uc = out.indexOf('<div>ทะเบียน OPD UC: มี 3 รายที่สิทธิยังไม่จับคู่ ยอดอยู่ในกลุ่ม "ยังไม่จับคู่สิทธิ"</div>');
  const sss = out.indexOf('<div>ทะเบียน OPD ประกันสังคม: มี 1 รายที่สิทธิยังไม่จับคู่ ยอดอยู่ในกลุ่ม "ยังไม่จับคู่สิทธิ"</div>');
  const admin = out.indexOf('<div>ผู้ดูแลระบบจับคู่สิทธิได้ที่หน้าตั้งค่าลูกหนี้</div>');
  assert.ok(uc > 0 && uc < sss && sss < admin, 'OPD_REGS order, then the admin line');
  assert.ok(!out.includes('OPD จ่ายตรง') && !out.includes('OPD อปท.'));
  assert.equal(unmappedRegsHtml({ OPD_UC: { counts: { unmapped: 0 } }, OPD_OFC: null }), '');
  assert.equal(unmappedRegsHtml({}), '');
  assert.equal(unmappedRegsHtml(null), '');
});

test('the all-registers page is routed before ar/:reg/setup and wires the shared pieces', () => {
  const app = readFileSync(new URL('../../web/js/app.js', import.meta.url), 'utf8');
  const at = app.indexOf("pattern: 'ar/OPD/setup'");
  assert.ok(at >= 0 && at < app.indexOf("pattern: 'ar/:reg/setup'"));
  assert.ok(app.slice(at, app.indexOf('\n', at)).includes("import('./views/ar-opd-setup-all.js')"));
  // the router takes the first route that matches: the all-registers page, and still the per-register page for a register
  const routes = [...app.matchAll(/pattern: '([^']*)', view: \(\) => import\('([^']+)'\)/g)].map((m) => ({ pattern: m[1], view: m[2] }));
  assert.equal(matchRoute(routes, parseHash('#/ar/OPD/setup').path).route.view, './views/ar-opd-setup-all.js');
  for (const reg of ['OPD_UC', 'OPD_OFC', 'IPD']) assert.equal(matchRoute(routes, parseHash(`#/ar/${reg}/setup`).path).route.view, './views/ar-setup.js');
  const src = readFileSync(new URL('../../web/js/views/ar-opd-setup-all.js', import.meta.url), 'utf8');
  for (const s of ["regTabsHtml('OPD', 'setup')", 'mountSetupFiles(', "reg: 'OPD_UC'", 'splitOpdSetup(', 'planEntries(', 'stageEntries(',
    'commitEntries(', 'cancelEntries(', "'ar.mappings'", "'ar.meta'", 'combineEl.innerHTML = noOwnerHtml(split.noOwner)',
    'skippedRightsHtml(list, null, {', 'unmappedRegsHtml(']) {
    assert.ok(src.includes(s), s);
  }
  assert.ok(!src.includes('new Map()'), 'the no-owner box gets no owners');
  // the unmapped warning sits under the tabs, above the card, beside the MAPPING-failure banner
  const tabs = src.indexOf("regTabsHtml('OPD', 'setup')"), card = src.indexOf('<div class="card">');
  for (const id of ['<div id="s-load"></div>', '<div id="ar-unmapped"></div>']) assert.ok(src.indexOf(id) > tabs && src.indexOf(id) < card, id);
});

test('cancel drops the plan but keeps the result of a round that already imported some registers', () => {
  const src = readFileSync(new URL('../../web/js/views/ar-opd-setup-all.js', import.meta.url), 'utf8');
  const from = src.indexOf("cancelBtn.addEventListener('click'");
  const cancel = src.slice(from, src.indexOf('retryBtn.addEventListener', from));
  assert.ok(from >= 0 && cancel.includes('cancelEntries(api, entries)'));
  // the round is read before the plan is dropped, and the result goes only when nothing was imported
  const read = cancel.indexOf('anyImported(entries)'), dropped = cancel.indexOf('entries = []');
  assert.ok(read >= 0 && read < dropped, 'anyImported(entries) before entries = []');
  assert.doesNotMatch(cancel, /;\s*sumEl\.innerHTML = ''/, 'the result is not cleared on every cancel');
  assert.match(cancel, /if \(![a-zA-Z]+\) sumEl\.innerHTML = ''/);
});

test('STATE_TEXT words', () => {
  assert.deepEqual(STATE_TEXT, {
    'not-installed': 'ยังไม่ได้ติดตั้ง', 'no-mapping': 'ยังไม่มี MAPPING', 'no-rows': 'ไม่มีแถว', empty: 'ยังไม่มีข้อมูล (ยังไม่ได้ย้ายทะเบียนเดิม)',
    pending: 'รอตรวจ', ready: 'พร้อมนำเข้า', done: 'นำเข้าแล้ว',
  });
});

// ---- The page itself: mount() in the fake DOM, with a fake backend ----

const SPEC = { type: 'SETUP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'สิทธิ', amount: { col: 'ภาระหนี้' } };
// One visit per right; HN starts with 99, no 13-digit numbers.
const visitsFile = (...rights) => xlsxFile('setup.xlsx', [['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ภาระหนี้'],
  ...rights.map((r, i) => [`99000${i + 1}`, '2026-11-05', `08:${10 + i}`, r, 100 + i])]);
const cases = (n, unmapped = 0) => ({ counts: { cases: n, unmapped } });
const previewOf = (n, conflicts) => ({
  total: n, counts: { new: n - conflicts, same: 0, conflict: conflicts }, byAccount: [], unmapped: [], conflictTotal: conflicts,
  conflicts: Array.from({ length: conflicts }, (_, i) => ({ i, an: `99xxx0${i + 1} 2026-11-05 08:10`, name: 'ผู้ป่วยทดสอบ',
    old: { setup: 100, cr: 0, right: 'UC' }, new: { setup: 120, cr: 0, right: 'UC' } })),
});
// A promise the test settles when it wants: an answer of the fake backend waits on it.
const later = () => { let release; const p = new Promise((r) => { release = r; }); return { p, release }; };
// No text form: drawing it throws a TypeError (an answer the page cannot use, not an API error).
const NO_TEXT = { toString: 0, valueOf: 0 };

// The rejections nobody handled while `fn` ran and the page settled.
async function unhandled(fn) {
  const seen = [];
  const on = (e) => seen.push(e);
  process.on('unhandledRejection', on);
  try { await fn(); await flush(); } finally { process.off('unhandledRejection', on); }
  return seen;
}

// The backend `back` may change between steps: mappings (the ar.mappings answer, or an Error), metas ({ [reg]: ar.meta
// answer | Error }), history ({ [reg]: imports }), conflicts ({ [reg]: n in its preview }), wait ({ [action]: a promise
// its answers wait on }).
function openPage(t, b) {
  const back = { metas: {}, history: {}, conflicts: {}, wait: {}, ...b };
  const sent = {};
  const answer = (x) => { if (x instanceof Error) throw x; return x; };
  const dom = installDom({
    api: async (action, p) => {
      if (back.wait[action]) await back.wait[action];
      switch (action) {
        case 'ar.mappings': return answer(back.mappings);
        case 'ar.meta': return answer(back.metas[p.reg] ?? new Error('ไม่มีคำตอบ'));
        case 'ar.imports.list': return { imports: back.history[p.reg] || [] };
        case 'ar.templates.list': return { templates: p.reg === 'OPD_UC' ? [{ name: 'T', payer: '', spec: SPEC }] : [] };
        case 'ar.import.begin': sent[p.reg] = p.rowCount; return { importId: `I-${p.reg}` };
        case 'ar.import.chunk': case 'ar.import.cancel': return {};
        case 'ar.import.preview': return previewOf(sent[p.reg], back.conflicts[p.reg] || 0);
        default: throw new Error(`unexpected ${action}`);
      }
    },
  });
  t.after(() => dom.uninstall());
  const $ = (s) => dom.root.querySelector(s);
  return {
    dom, back, $,
    open: async () => { await mount(dom.root); await flush(); },
    pick: async (file) => { const input = $('#s-file'); input.files = [file]; fire(input, 'change'); await flush(); },
    click: async (el) => { (typeof el === 'string' ? $(el) : el).click(); await flush(); },
    // the element with the focus is `el` (named by its tag and attributes when it is not)
    hasFocus: (el) => {
      const a = dom.document.activeElement;
      assert.ok(el && a === el, `the focus is on ${a.outerHTML.slice(0, a.outerHTML.indexOf('>') + 1)}`);
    },
    // "REG:visits" for each ar.import.begin, from call `from` on
    begins: (from = 0) => dom.calls.slice(from).filter(([a]) => a === 'ar.import.begin').map(([, p]) => `${p.reg}:${p.rowCount}`),
    // a register's row in the summary table, its include box and its <details> (found by the register's name)
    row: (reg) => dom.root.querySelectorAll('#s-regs tbody tr').find((tr) => tr.firstElementChild?.textContent === AR_REGS[reg].short) || null,
    box: (reg) => $(`#s-regs .ar-inc[data-reg="${reg}"]`),
    details: (reg) => dom.root.querySelectorAll('#s-regs details').find((d) => d.querySelector('summary')?.textContent === AR_REGS[reg].short) || null,
  };
}

test('each check reads MAPPING and the case counts again: the split of a second check uses the new MAPPING', async (t) => {
  const pg = openPage(t, { mappings: { regs: { OPD_UC: ['UC ใน จังหวัด'], OPD_OFC: ['ข้าราชการ'] } }, metas: { OPD_UC: cases(5), OPD_OFC: cases(0) } });
  await pg.open();
  await pg.pick(visitsFile('UC ใน จังหวัด', 'UC นอก จังหวัด', 'ข้าราชการ', 'ประกันสังคม'));
  await pg.click('#s-check');
  assert.deepEqual(pg.begins(), ['OPD_UC:1'], 'OPD_OFC has no cases yet: it waits for its tick');
  await pg.click('#s-cancel');
  // meanwhile an admin changed the MAPPING (OPD_UC takes a second right, OPD_SSS is installed) and the counts moved
  pg.back.mappings = { regs: { OPD_UC: ['UC ใน จังหวัด', 'UC นอก จังหวัด'], OPD_OFC: ['ข้าราชการ'], OPD_SSS: ['ประกันสังคม'] } };
  pg.back.metas = { OPD_UC: new Error('x'), OPD_OFC: cases(4, 2), OPD_SSS: new Error('x') };
  const hold = later();
  pg.back.wait['ar.mappings'] = hold.p;
  const from = pg.dom.calls.length;
  await pg.click('#s-check');
  assert.equal(pg.$('#s-msg').textContent, 'กำลังโหลด MAPPING ของทะเบียน OPD');
  assert.deepEqual(pg.begins(from), [], 'nothing is split before MAPPING is in');
  hold.release(); await flush();
  const asked = pg.dom.calls.slice(from).map(([a, p]) => (a === 'ar.meta' ? `meta ${p.reg}` : a));
  assert.deepEqual(asked.slice(0, 4), ['ar.mappings', 'meta OPD_UC', 'meta OPD_OFC', 'meta OPD_SSS']);
  // OPD_UC: both UC rights now, and its count, unread this time, stays 5; OPD_OFC: its fresh count 4 replaces 0
  assert.deepEqual(pg.begins(from), ['OPD_UC:2', 'OPD_OFC:1']);
  // OPD_SSS: installed since the page opened and its count never read: empty, and the row says why
  assert.ok(pg.row('OPD_SSS').textContent.includes(COUNT_UNKNOWN));
  assert.ok(pg.box('OPD_SSS') && !pg.box('OPD_SSS').checked);
  assert.match(pg.$('#ar-unmapped').textContent, /ทะเบียน OPD จ่ายตรง: มี 2 รายที่สิทธิยังไม่จับคู่/);
  assert.equal(pg.$('#s-msg').textContent, '');
});

test('MAPPING that cannot be read at a check: nothing is staged, the line says so and the check can be pressed again', async (t) => {
  const v1 = { regs: { OPD_UC: ['UC ใน จังหวัด'] } };
  const pg = openPage(t, { mappings: v1, metas: { OPD_UC: cases(5) } });
  await pg.open();
  await pg.pick(visitsFile('UC ใน จังหวัด'));
  pg.back.mappings = new Error('ติดต่อไม่ได้');
  assert.deepEqual(await unhandled(() => pg.click('#s-check')), []);
  assert.equal(pg.dom.calls.filter(([a]) => a === 'ar.mappings').length, 2, 'asked again at the check');
  assert.deepEqual(pg.begins(), []);
  assert.equal(pg.$('#s-msg').textContent, 'โหลด MAPPING ของทะเบียน OPD ไม่สำเร็จ กรุณากดตรวจสอบไฟล์อีกครั้ง');
  assert.equal(pg.$('#s-act').hidden, false);
  assert.equal(pg.$('#s-check').disabled, false);
  assert.equal(pg.$('#s-load').textContent, '', 'not the banner of a page that could not open');
  pg.back.mappings = v1;
  await pg.click('#s-check');
  assert.deepEqual(pg.begins(), ['OPD_UC:1']);
});

// OPD_UC (conflicts: open by the rule) and OPD_OFC (none: closed) are staged; OPD_SSS has no cases yet and waits for its tick.
async function readyPage(t) {
  const pg = openPage(t, {
    mappings: { regs: { OPD_UC: ['UC ใน จังหวัด'], OPD_OFC: ['ข้าราชการ'], OPD_SSS: ['ประกันสังคม'] } },
    metas: { OPD_UC: cases(5), OPD_OFC: cases(3), OPD_SSS: cases(0) },
    conflicts: { OPD_UC: 1, OPD_SSS: 1 },
  });
  await pg.open();
  await pg.pick(visitsFile('UC ใน จังหวัด', 'ข้าราชการ', 'ประกันสังคม'));
  await pg.click('#s-check');
  assert.deepEqual(pg.begins(), ['OPD_UC:1', 'OPD_OFC:1']);
  assert.equal(pg.details('OPD_UC').open, true);
  assert.equal(pg.details('OPD_OFC').open, false);
  return pg;
}

test('a redraw keeps the registers the user opened or closed and gives the focus back to the box ticked', async (t) => {
  const pg = await readyPage(t);
  await pg.click(pg.details('OPD_UC').querySelector('summary'));
  await pg.click(pg.details('OPD_OFC').querySelector('summary'));
  const box = pg.box('OPD_SSS');
  box.focus(); // a click focuses the box
  await pg.click(box);
  assert.deepEqual(pg.begins().slice(2), ['OPD_SSS:1']);
  assert.ok(pg.box('OPD_SSS') !== box, 'the table was drawn again');
  pg.hasFocus(pg.box('OPD_SSS'));
  assert.equal(pg.box('OPD_SSS').checked, true);
  assert.equal(pg.details('OPD_UC').open, false, 'closed by the user');
  assert.equal(pg.details('OPD_OFC').open, true, 'opened by the user');
  assert.equal(pg.details('OPD_SSS').open, true, 'never touched: open for its conflict');
  // a new plan starts from the rule again
  await pg.click('#s-cancel');
  await pg.click('#s-check');
  assert.equal(pg.details('OPD_UC').open, true);
  assert.equal(pg.details('OPD_OFC').open, false);
});

test('the focus moved to a summary in the table while a register stages comes back to that summary', async (t) => {
  const pg = await readyPage(t);
  const hold = later();
  pg.back.wait['ar.import.begin'] = hold.p;
  const box = pg.box('OPD_SSS');
  box.focus();
  await pg.click(box); // OPD_SSS is staging: the table was drawn once and waits for the second draw
  pg.hasFocus(pg.box('OPD_SSS'));
  const summary = pg.details('OPD_OFC').querySelector('summary');
  summary.focus();
  summary.click();
  hold.release(); await flush();
  assert.ok(pg.details('OPD_OFC').querySelector('summary') !== summary, 'the table was drawn again');
  pg.hasFocus(pg.details('OPD_OFC').querySelector('summary'));
  assert.equal(pg.details('OPD_OFC').open, true);
});

test('a redraw while the focus is outside the table leaves the focus where it is', async (t) => {
  const pg = await readyPage(t);
  const go = pg.$('#s-go');
  go.focus();
  pg.hasFocus(go);
  await pg.click(pg.box('OPD_SSS')); // ticked without taking the focus
  assert.deepEqual(pg.begins().slice(2), ['OPD_SSS:1']);
  pg.hasFocus(go);
});

test('a history answer the page cannot draw (not an API error) does not leave the history loading', async (t) => {
  const pg = openPage(t, {
    mappings: { regs: { OPD_UC: ['UC ใน จังหวัด'] } }, metas: { OPD_UC: cases(5) },
    history: { OPD_UC: [{ kind: 'SETUP', started_at: '2026-12-01T03:00:00Z', username: NO_TEXT, file_names: 'a.xlsx', row_count: 1, state: 'done' }] },
  });
  assert.deepEqual(await unhandled(() => pg.open()), []);
  assert.equal(pg.$('#s-hist').hasAttribute('aria-busy'), false);
  assert.match(pg.$('#s-hist').textContent, /โหลดประวัติการนำเข้าไม่สำเร็จ/);
});

test('a MAPPING answer the page cannot read (not an API error) shows the MAPPING banner and does not leave the history loading', async (t) => {
  const pg = openPage(t, { mappings: { regs: { OPD_UC: [NO_TEXT] } } });
  assert.deepEqual(await unhandled(() => pg.open()), []);
  assert.match(pg.$('#s-load').textContent, /โหลด MAPPING ของทะเบียน OPD ไม่สำเร็จ กรุณารีเฟรชหน้า/);
  assert.equal(pg.$('#s-hist').hasAttribute('aria-busy'), false);
  assert.match(pg.$('#s-hist').textContent, /โหลดประวัติการนำเข้าไม่สำเร็จ/);
});
