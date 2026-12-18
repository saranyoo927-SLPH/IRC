import { test } from 'node:test';
import assert from 'node:assert/strict';
import { budgetSource } from '../fixtures/strat.js';
import { loadGas, plain } from '../helpers/gas.js';

const { ctx: G } = loadGas();
const projects = () => plain(G.stratBudgetParse_(budgetSource(), 2570)).projects;
const budgetOut = () => plain(G.stratBudgetParse_(budgetSource(), 2570));

globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location ??= { hash: '#/strat/budget', hostname: 'example.org' };

const C = await import('../../web/js/strat/common.js');
const B = await import('../../web/js/strat/budget.js');
const V = await import('../../web/js/views/strat-budget.js');

const XSS = '<img src=x onerror=alert(1)>';
const ids = (rows) => rows.map((p) => p.id);
const none = { q: '', status: '', strategy: '' };

test('budgetTotals and groups', () => {
  const ps = projects();
  assert.deepEqual(B.budgetTotals(ps), { count: 3, budget: 170000, spent: 90000, remaining: 80000, pct: 52.9 });
  assert.deepEqual(B.budgetTotals([]), { count: 0, budget: null, spent: null, remaining: null, pct: null });
  assert.deepEqual(B.budgetGroups(ps, 'status').map((g) => g.label), ['ดำเนินโครงการ', 'ปิดโครงการ', 'ไม่ระบุ']);
  assert.deepEqual(B.budgetGroups(ps, 'planType').map((g) => g.label), ['เงินบำรุง', 'งบ สปสช.', 'ไม่ระบุ']);
  assert.equal(B.statusTone('ดำเนินโครงการ'), 'ok');
  assert.equal(B.statusTone('เสร็จสิ้น'), 'info');
  assert.equal(B.statusTone('ปิดโครงการ'), 'info');
  assert.equal(B.statusTone('รอดำเนินการ'), 'warn');
  assert.equal(B.statusTone('จัดทำโครงการ'), 'warn');
  assert.equal(B.statusTone('อื่น'), 'none');
});

test('budgetFilter and options', () => {
  const ps = projects();
  assert.deepEqual(ids(B.budgetFilter(ps, { ...none, q: 'ทดสอบ 2' })), [2]);
  assert.deepEqual(ids(B.budgetFilter(ps, { ...none, status: 'ปิดโครงการ' })), [2]);
  assert.deepEqual(ids(B.budgetFilter(ps, none)), [1, 2, 3]);
  assert.deepEqual(ids(B.budgetFilter(ps.map((p) => ({ ...p, responsible: null })), { ...none, q: 'ทดสอบ' })), [1, 2, 3]);
  const o = B.budgetFilterOptions(ps);
  assert.deepEqual(o.strategies, ['1 PP&P Excellence', '2 Service Excellence']);
  assert.deepEqual(o.statuses, ['ดำเนินโครงการ', 'ปิดโครงการ']);
});

test('budgetMonthSums and timeline', () => {
  const ps = projects();
  const s = B.budgetMonthSums(ps);
  assert.deepEqual(s.inPlan.slice(0, 2), [10000, 30000]);
  assert.equal(s.outPlan[2], 50000);
  assert.equal(s.all[3], null);
  assert.deepEqual(s.cumAll.slice(0, 3), [10000, 40000, 90000]);
  const t = B.budgetTimeline(ps);
  assert.deepEqual(t.rows.map((r) => r.id), [1, 2]);
  assert.equal(t.totals.total, 90000);
  assert.equal(t.totals.monthly.length, 12);
});

test('budgetChartSpecs', () => {
  const ps = projects();
  const sp = B.budgetChartSpecs(ps, budgetOut().months);
  assert.deepEqual(Object.keys(sp), ['strat_byStrategy', 'strat_inOut', 'strat_monthly', 'strat_perProject']);
  assert.deepEqual(sp.strat_byStrategy.labels, ['1 PP&P Excellence', '2 Service Excellence', 'ไม่ระบุ']);
  assert.deepEqual(sp.strat_byStrategy.series.map((s) => s.label), ['งบประมาณ', 'เบิกจ่าย']);
  assert.deepEqual(sp.strat_inOut.options, { stacked: true });
  assert.equal(sp.strat_inOut.series[2].line, true);
  assert.deepEqual(sp.strat_inOut.series.map((s) => s.label), ['ในแผน', 'นอกแผน', 'สะสมรวม']);
  assert.equal(sp.strat_monthly.series[1].line, true);
  assert.deepEqual(sp.strat_perProject.labels, ['โครงการทดสอบ ก', 'โครงการทดสอบ ข', 'โครงการทดสอบ ค']);
  assert.equal(sp.strat_perProject.options.horizontal, true);
  const long = [{ ...ps[0], name: 'ก'.repeat(40), strategy: 'ข'.repeat(40) }];
  const l = B.budgetChartSpecs(long, null);
  assert.equal(l.strat_perProject.labels[0].length, 26);
  assert.ok(l.strat_perProject.labels[0].endsWith('…'));
  assert.equal(l.strat_byStrategy.labels[0].length, 21);
  assert.ok(C.STRAT_COLORS.length === 5);
});

test('budgetTabOf and statusBadgeClass', () => {
  assert.equal(B.budgetTabOf({ tab: 'projects' }), 'projects');
  assert.equal(B.budgetTabOf({ tab: 'zzz' }), 'ov');
  assert.equal(B.budgetTabOf(undefined), 'ov');
  assert.equal(B.BUDGET_PAGE_SIZE, 25);
  assert.equal(V.TONE_CLASS.ok, 'badge badge-ok');
  assert.equal(V.TONE_CLASS.warn, 'badge badge-warn');
  assert.equal(V.TONE_CLASS.info, 'badge st-progress');
  assert.equal(V.TONE_CLASS.none, 'badge badge-muted');
});

const info = { fy: 2570, fyNote: '', namesHidden: false };
const secOf = (ps, extra = {}) => ({ state: 'ok', fy: 2570, months: budgetOut().months, warnings: [], projects: ps, ...extra });
const xssProject = (i = 1) => ({ id: i, name: XSS, strategy: XSS, strategyNo: 1, responsible: XSS, budget: 100, approved: 100, spent: 50, remaining: 50, projectType: XSS, planType: XSS, status: XSS, monthly: [10, 20, null, null, null, null, null, null, null, null, null, null] });

test('strat-budget view: escapes, names hidden, pager, empty states', () => {
  const sec = secOf([xssProject()], { months: [XSS, ...budgetOut().months.slice(1)], warnings: [XSS] });
  for (const tab of ['ov', 'projects', 'monthly']) {
    const out = V.budgetBodyHtml(sec, { tab, q: '', status: XSS, strategy: XSS }, info).toString();
    assert.ok(!out.includes('<img'), tab);
    assert.ok(out.includes('&lt;img'), tab);
  }
  assert.ok(!B.projectDetailHtml(xssProject()).toString().includes('<img'));
  assert.ok(B.projectDetailHtml(xssProject()).toString().includes('&lt;img'));

  const named = V.budgetBodyHtml(secOf(projects()), { tab: 'projects' }, info).toString();
  assert.ok(named.includes('ผู้รับผิดชอบ ทดสอบ 1'));
  const hidden = V.budgetBodyHtml(secOf(projects().map((p) => ({ ...p, responsible: null }))), { tab: 'projects' }, { ...info, namesHidden: true }).toString();
  assert.ok(hidden.includes(C.NAMES_NOTE));
  assert.ok(!hidden.includes('ผู้รับผิดชอบ ทดสอบ 1'));

  const many = Array.from({ length: 60 }, (_, i) => ({ ...projects()[0], id: i + 1, name: 'โครงการทดสอบ ' + (i + 1) }));
  const p1 = V.budgetBodyHtml(secOf(many), { tab: 'projects' }, info).toString();
  assert.equal((p1.match(/data-pid=/g) || []).length, 25);
  assert.ok(p1.includes('หน้า 1 / 3'));
  assert.match(p1, /<button[^>]*data-pg="1"/);
  assert.ok(!p1.includes('&lt;div'));
  assert.ok(!V.budgetBodyHtml(secOf(projects()), { tab: 'projects' }, info).toString().includes('data-pg'));
  const p3 = V.budgetBodyHtml(secOf(many), { tab: 'projects', page: 3 }, info).toString();
  assert.equal((p3.match(/data-pid=/g) || []).length, 10);
  const none2 = V.budgetBodyHtml(secOf(many), { tab: 'projects', q: 'ไม่มีชื่อนี้' }, info).toString();
  assert.ok(none2.includes('ไม่พบโครงการ'));

  assert.ok(V.budgetBodyHtml({ state: 'nodata' }, {}, info).toString().includes('ยังไม่มีข้อมูล'));
  assert.ok(V.budgetBodyHtml({ state: 'error', message: 'ข้อความคงที่' }, {}, info).toString().includes('ข้อความคงที่'));
});

test('projects table headers are exact', () => {
  const out = V.budgetBodyHtml(secOf(projects()), { tab: 'projects' }, info).toString();
  const heads = [...out.matchAll(/<th(?:\s[^>]*)?>([^<]*)<\/th>/g)].map((m) => m[1]);
  assert.deepEqual(heads, ['#', 'โครงการ', 'ยุทธศาสตร์', 'ผู้รับผิดชอบ', 'งบประมาณ', 'เบิกจ่าย', 'คงเหลือ', '% เบิกจ่าย', 'สถานะ']);
});

test('missing numbers show a dash, not zero', () => {
  const out = V.budgetBodyHtml(secOf(projects()), { tab: 'projects' }, info).toString();
  const row3 = out.split('<tr').find((r) => r.includes('โครงการทดสอบ ค'));
  assert.ok(row3.includes('—'));
  assert.ok(!/<td[^>]*>0<\/td>/.test(row3));
  const d = B.projectDetailHtml({ ...projects()[2] }).toString();
  assert.ok(d.includes('—'));
  assert.ok(d.includes('ยังไม่มีข้อมูลการเบิกจ่ายรายเดือน'));
  const d1 = B.projectDetailHtml(projects()[0]).toString();
  assert.ok(d1.includes('รวม'));
  const ov = V.budgetBodyHtml(secOf([{ ...projects()[2] }]), { tab: 'ov' }, info).toString();
  assert.ok(ov.includes('โครงการทั้งหมด'));
});

test('badge class per tone in the table and monthly dash', () => {
  const mk = (status, i) => ({ ...projects()[0], id: i, name: 'โครงการทดสอบ ' + i, status });
  const out = V.budgetBodyHtml(secOf([mk('ดำเนินโครงการ', 1), mk('ปิดโครงการ', 2), mk('รอดำเนินการ', 3), mk('อื่น', 4)]), { tab: 'projects' }, info).toString();
  for (const c of ['badge badge-ok', 'badge st-progress', 'badge badge-warn', 'badge badge-muted']) assert.ok(out.includes(`class="${c}"`), c);
  const m = V.budgetBodyHtml(secOf(projects()), { tab: 'monthly' }, info).toString();
  assert.ok(m.includes('รวมทั้งหมด'));
  assert.ok(m.includes('—'));
  assert.ok(V.budgetDesc(secOf(projects())) === '3 โครงการ');
  assert.ok(V.budgetDesc(null) === 'โครงการตามแผนงบประมาณ');
});

test('group cards match the legacy tab', () => {
  const ps = projects();
  const sh = B.budgetGroups(ps, 'status').map((g) => g.share);
  assert.ok(Math.abs(sh.reduce((a, b) => a + b, 0) - 100) < 0.2);
  assert.equal(B.budgetGroups([], 'status').length, 0);
  const ov = V.budgetBodyHtml(secOf(ps), { tab: 'ov' }, info).toString();
  assert.ok(ov.includes('1 (33.3%)'));
  assert.ok(ov.includes('100,000 บาท'));
  assert.ok(ov.includes('เบิกจ่าย 40%'));
  assert.ok(ov.includes('เบิกจ่าย —'));
  const x = V.budgetBodyHtml(secOf([xssProject()]), { tab: 'ov' }, info).toString();
  assert.ok(!x.includes('<img'));
  assert.ok(x.includes('&lt;img'));
});

test('fix round 1: filter trim, month fallback, modal names and dashes', () => {
  const ps = projects();
  const sp = [{ ...ps[0], status: '  ปิดโครงการ ' }];
  assert.equal(B.budgetFilter(sp, { ...none, status: 'ปิดโครงการ' }).length, 1);
  assert.equal(B.budgetFilter(sp, { ...none, status: '  ปิดโครงการ ' }).length, 1);
  const f = B.budgetChartSpecs(ps, null).strat_monthly.labels;
  assert.equal(f.length, 12); assert.equal(f[0], 'เดือนที่ 1'); assert.equal(f[11], 'เดือนที่ 12');
  assert.equal(B.budgetChartSpecs(ps, ['ก']).strat_inOut.labels.length, 12);
  const hid = B.projectDetailHtml(ps[0], budgetOut().months, { namesHidden: true }).toString();
  assert.ok(!hid.includes('ผู้รับผิดชอบ ทดสอบ 1'));
  assert.ok(B.projectDetailHtml(ps[0], budgetOut().months).toString().includes('ผู้รับผิดชอบ ทดสอบ 1'));
  const d = B.projectDetailHtml(ps[1], budgetOut().months).toString();
  const rows = d.split('<tr>').slice(2, 4);
  for (const r of rows) assert.equal((r.match(/<td class="num">—<\/td>/g) || []).length, 2, r);
});

test('budgetBodyHtml: csv source shows the file note, restore button and escapes every cell', () => {
  const fileName = XSS + '.csv';
  const cell = { id: 1, name: XSS + 'n', strategy: XSS + 's', strategyNo: null, responsible: XSS + 'r', budget: 10, approved: null, spent: 5, remaining: 5, projectType: XSS + 't', planType: XSS + 'p', status: XSS + 'st', monthly: Array(12).fill(5) };
  const sec = { state: 'ok', fy: 2570, months: C.fyMonths(2570), warnings: [], projects: [cell] };
  const info = { fy: 2570, source: 'csv', fileName, truncated: true, namesHidden: false };
  for (const tab of ['ov', 'projects', 'monthly']) {
    const out = V.budgetBodyHtml(sec, { tab }, info).toString();
    assert.ok(out.includes('กลับไปใช้ข้อมูลระบบ'), tab);
    assert.ok(out.includes('ข้อมูลจากไฟล์'), tab);
    assert.ok(out.includes('1 โครงการ'), tab);
    assert.ok(out.includes('แสดง 500 แถวแรก'), tab);
    assert.ok(out.includes('ยังไม่บันทึกในระบบ'), tab);
    assert.ok(!out.includes('<img'), tab);
    assert.ok(out.includes('&lt;img'), tab);
  }
  const detail = B.projectDetailHtml(cell, sec.months, { namesHidden: false }).toString();
  assert.ok(!detail.includes('<img'));
  assert.ok(detail.includes('&lt;img'));
  const hub = V.budgetBodyHtml(sec, { tab: 'ov' }, { fy: 2570, namesHidden: false }).toString();
  assert.ok(!hub.includes('กลับไปใช้ข้อมูลระบบ'));
});

test('csv view does not show the hub fiscal-year note', () => {
  const sec = secOf(projects());
  const hubNote = 'หมายเหตุปีงบประมาณจากระบบ';
  const hubInfo = { ...info, fyNote: hubNote };
  assert.ok(V.budgetBodyHtml(sec, { tab: 'ov' }, hubInfo).toString().includes(hubNote));
  const ci = V.csvInfo(hubInfo, { name: 'a.csv' }, { truncated: false });
  assert.equal(ci.fyNote, ''); assert.equal(ci.source, 'csv'); assert.equal(ci.fileName, 'a.csv'); assert.equal(ci.fy, 2570);
  assert.ok(!V.budgetBodyHtml(sec, { tab: 'ov' }, ci).toString().includes(hubNote));
});

test('initialBudgetUi reads the tab from the router { params, query } shape', () => {
  assert.equal(V.initialBudgetUi({ params: {}, query: { tab: 'projects' } }).tab, 'projects');
  assert.equal(V.initialBudgetUi({ query: { tab: 'monthly' } }).tab, 'monthly');
  assert.equal(V.initialBudgetUi({ query: { tab: 'zzz' } }).tab, 'ov');
  assert.equal(V.initialBudgetUi(undefined).tab, 'ov');
  assert.equal(V.initialBudgetUi({ tab: 'projects' }).tab, 'ov');
});
