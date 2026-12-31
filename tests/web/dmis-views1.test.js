import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { navFor, searchIndex, MODULES } = await import('../../web/js/nav.js');
const { buildFundCards, renderFundCards } = await import('../../web/js/views/dmis-funds.js');
const { dashboardTiles, codeResultRows, dashboardNoData, dmisKpiTileHtml, bodyHtml } = await import('../../web/js/views/dmis-dashboard.js');
const { compareRows } = await import('../../web/js/views/dmis-compare.js');
const { renderGuide, STATES } = await import('../../web/js/views/dmis-guide.js');
const { buildHomeModel, renderHome } = await import('../../web/js/views/home.js');
const { lineChart, barChart } = await import('../../web/js/ui/charts.js');

const EXEC = ['view.summary', 'account', 'view.reports', 'view.individual'];
const ADMINISH = [...EXEC, 'dmis.import', 'dmis.dnap.individual', 'admin'];

const none = (code, name, description) => ({ code, name, description, icon: 'x', hasData: false, repCount: 0, itemCount: 0,
  claim: 0, pay: 0, deny: 0, pct: null, openCount: 0, openAmount: 0, recovered: 0 });
const fundsData = () => ({ fy: 2570, cards: [
  { code: 'OVERVIEW', name: 'ภาพรวมทุกกองทุน', description: 'รวมทุกกองทุน', icon: 'layout-dashboard', hasData: true, repCount: 2, itemCount: 5,
    claim: 1920, pay: 820, deny: 1100, pct: 42.708333, openCount: 2, openAmount: 1100, recovered: 300 },
  none('DCKD', 'ไตวายเรื้อรัง', 'บริการผู้ป่วยไตวายเรื้อรัง'),
  none('DDSA', 'ฟื้นฟูสมรรถภาพ', 'บริการฟื้นฟูสมรรถภาพด้านการแพทย์'),
  none('DTTM', 'แพทย์แผนไทย', 'บริการการแพทย์แผนไทย'),
  none('DMOR', 'หมอพร้อม', 'บริการผ่านระบบหมอพร้อม'),
  { code: 'DMTB', name: 'วัณโรค', description: 'บริการผู้ป่วยวัณโรค', icon: 'microscope', hasData: true, repCount: 1, itemCount: 3,
    claim: 420, pay: 320, deny: 100, pct: 76.190476, openCount: 1, openAmount: 100, recovered: 300 },
  none('DTLM', 'ธาลัสซีเมีย', 'บริการผู้ป่วยธาลัสซีเมีย'),
  none('DKTP', 'Krungthai Digital Health', 'บริการผ่าน Krungthai Digital Health'),
  { code: 'DNAP', name: 'เอชไอวี/เอดส์', description: 'บริการป้องกันและดูแลเอชไอวี/เอดส์', icon: 'heart-pulse', hasData: true, repCount: 1, itemCount: 1,
    claim: 1500, pay: 500, deny: 1000, pct: 33.333333, openCount: 1, openAmount: 1000, recovered: 0 },
] });
const cardOf = (m, code) => m.cards.find((c) => c.code === code);

test('nav: DMIS sits in the finance group between Claim Center and การเงินการคลัง; guide and settings close its submenu', () => {
  const groups = navFor(['view.summary']);
  assert.ok(!groups.some((x) => x.group === 'Seamless DMIS'));
  const fin = groups.find((x) => x.group === 'รายได้-การเงิน');
  // Claim Center first, then the DMIS work pages, help and admin settings, then การเงินการคลัง (FIN and FKPI),
  // then the thalassemia pages (hidden: they open from cards on #/dmis)
  const dmisAt = fin.items.findIndex((i) => i.href === '#/dmis');
  const finAt = fin.items.findIndex((i) => i.href === '#/fin');
  assert.deepEqual(fin.items.slice(0, dmisAt).map((i) => i.href), ['#/bill', '#/bill/detail', '#/bill/report', '#/bill/nhso']);
  assert.ok(finAt > dmisAt && fin.items.slice(finAt).filter((i) => !i.hidden).every((i) => /^#\/(fin|fkpi)(\/|$)/.test(i.href)));
  const whole = { items: [...fin.items.slice(dmisAt, finAt), ...fin.items.slice(finAt).filter((i) => i.hidden)] };
  assert.deepEqual(whole.items.map((i) => i.href), ['#/dmis', '#/dmis/OVERVIEW/summary', '#/dmis/OVERVIEW/items',
    '#/dmis/cases', '#/dmis/compare', '#/dmis/import', '#/dmis/guide', '#/dmis/settings', '#/pp', '#/pp/work', '#/pp/audit', '#/pp/settings', '#/tlm', '#/tlm/patients', '#/dmis/DTLM/dashboard']);
  // all eight DMIS pages sit under one submenu: the group is shared, so guide and settings stay with DMIS
  assert.deepEqual(whole.items.map((i) => [i.parent, i.short]).slice(0, 8), [
    ['Seamless For DMIS', 'แดชบอร์ด'], ['Seamless For DMIS', 'สรุป'], ['Seamless For DMIS', 'รายชื่อผู้ป่วย'],
    ['Seamless For DMIS', 'ติดตามรายการไม่ชดเชย'], ['Seamless For DMIS', 'เปรียบเทียบปีงบ'], ['Seamless For DMIS', 'นำเข้าไฟล์ REP'],
    ['Seamless For DMIS', 'คู่มือ DMIS'], ['Seamless For DMIS', 'ตั้งค่า DMIS']]);
  assert.ok(whole.items.slice(0, 8).every((i) => i.parentIcon === 'insurance-clipboard'));
  assert.ok(whole.items.slice(-3).every((i) => !i.parent));
  assert.deepEqual(whole.items.filter((i) => i.hidden).map((i) => i.href), ['#/tlm', '#/tlm/patients', '#/dmis/DTLM/dashboard']);
  const g = { items: whole.items.filter((i) => i.href.startsWith('#/dmis') && !i.href.includes('DTLM')) };
  assert.deepEqual(g.items.map((i) => [i.label, i.locked]), [
    ['Seamless For DMIS', false], ['Seamless For DMIS · สรุป', true], ['Seamless For DMIS · รายชื่อผู้ป่วย', true],
    ['ติดตามรายการไม่ชดเชย', true], ['เปรียบเทียบปีงบ', false], ['นำเข้าไฟล์ REP', true], ['คู่มือ DMIS', false], ['ตั้งค่า DMIS', true]]);
  assert.deepEqual(g.items.map((i) => i.icon), ['file-check', 'file-check', 'file-check', 'list-checks', 'line-chart', 'upload', 'book-open', 'settings']);
  const all = navFor(['view.summary', 'view.reports', 'view.individual', 'dmis.import', 'admin']).find((x) => x.group === 'รายได้-การเงิน');
  assert.ok(all.items.filter((i) => i.href.startsWith('#/dmis') || i.href.startsWith('#/tlm')).every((i) => i.locked === false));
});

test('searchIndex: extras present and locked by cap; only BILL, DMIS, PP, FIN, FKPI, AR, CHART, CT, TLM and INST have extra', () => {
  const idx = searchIndex(['view.summary']);
  const imp = idx.find((i) => i.label === 'นำเข้าไฟล์ REP');
  assert.equal(imp.href, '#/dmis/import'); assert.equal(imp.locked, true);
  assert.equal(idx.find((i) => i.label === 'คู่มือ DMIS').locked, false);
  assert.deepEqual(MODULES.filter((m) => m.extra).map((m) => m.code), ['BILL', 'DMIS', 'PP', 'FIN', 'FKPI', 'AR', 'AROPD', 'CHART', 'CT', 'TLM', 'INST']);
});

test('buildFundCards: filters, DNAP lock, no fake numbers', () => {
  // 8 funds less DTLM, plus treatment and the two screening cards; treatment is still loading, so it counts in "all" only
  const m = buildFundCards(fundsData(), EXEC);
  assert.deepEqual(m.counts, { all: 11, has: 3, none: 7 });
  assert.equal(m.cards.length, 11);
  assert.deepEqual(cardOf(m, 'OVERVIEW').actions.map((a) => a.href),
    ['#/dmis/OVERVIEW/dashboard', '#/dmis/OVERVIEW/summary', '#/dmis/OVERVIEW/items']);
  const n = buildFundCards(fundsData(), EXEC, { filter: 'none' });
  assert.equal(n.cards.length, 7);
  const out = renderFundCards(n, { loggedIn: true }).toString();
  assert.ok(!out.includes('฿')); assert.ok(!/\d+(\.\d)?%/.test(out.replace(/href="[^"]*"/g, ''))); // links hold %-encoded Thai
  assert.equal(out.split('ยังไม่มีข้อมูล').length - 1, 7);
  assert.deepEqual(buildFundCards(fundsData(), EXEC, { filter: 'has' }).cards.map((c) => c.code), ['OVERVIEW', 'DMTB', 'DNAP']);
  const dnap = cardOf(m, 'DNAP').actions.find((a) => a.label === 'รายบุคคล');
  const dmtb = cardOf(m, 'DMTB').actions.find((a) => a.label === 'รายบุคคล');
  assert.equal(dnap.locked, true); assert.equal(dmtb.locked, false);
  assert.equal(dmtb.href, '#/dmis/DMTB/items');
  const full = buildFundCards(fundsData(), ADMINISH);
  assert.equal(cardOf(full, 'DNAP').actions[2].locked, false);
  const pub = buildFundCards(fundsData(), ['view.summary']);
  assert.deepEqual(cardOf(pub, 'DMTB').actions.map((a) => a.locked), [false, true, true]);
  assert.deepEqual(buildFundCards(fundsData(), EXEC, { q: 'วัณ' }).cards.map((c) => c.code), ['DMTB']);
  assert.equal(buildFundCards(fundsData(), EXEC, { q: 'วัณ' }).counts.all, 1);
});

test('buildFundCards: pct null shows dash, numbers shown when data', () => {
  const d = fundsData(); d.cards[5].pct = null;
  const out = renderFundCards(buildFundCards(d, EXEC, { q: 'DMTB' }), { loggedIn: true }).toString();
  assert.ok(out.includes('—')); assert.ok(out.includes('฿420'));
});

test('renderFundCards escapes admin-edited text', () => {
  const d = fundsData(); d.cards[1].name = '<img src=x>'; d.cards[1].description = '<script>x</script>';
  const out = renderFundCards(buildFundCards(d, EXEC), { loggedIn: true }).toString();
  assert.ok(out.includes('&lt;img')); assert.ok(!out.includes('<img')); assert.ok(!out.includes('<script>'));
});

test('dashboardTiles / codeResultRows', () => {
  const kpi = { claim: 420, pay: 320, deny: 100, pct: 76.190476, netPay: 320, openCount: 1, openAmount: 100, recovered: 300 };
  const t = dashboardTiles(kpi);
  assert.deepEqual(t.map((x) => x.label), ['เรียกเก็บ', 'ชดเชย', 'ไม่ชดเชย', '% ชดเชย', 'ชดเชยสุทธิ', 'ค้างแก้', 'ได้คืน']);
  assert.equal(t[0].value, '฿420'); assert.equal(t[3].value, '76.2%');
  assert.equal(`${t[5].value} ${t[5].unit}`, '฿100 / 1 รายการ');
  assert.equal(t[6].value, '฿300');
  assert.equal(dashboardTiles({ ...kpi, pct: null })[3].value, '—');
  const r = codeResultRows([
    { code: 'TB305', description: 'ไม่พบผลตรวจ', cases: 6, amount: 600, resubmitted: 5, paidAfter: 0, successPct: 0, warn: true },
    { code: 'TB301', description: 'x', cases: 2, amount: 20, resubmitted: 0, paidAfter: 0, successPct: null, warn: false }]);
  assert.ok(JSON.stringify(r[0]).includes('⚠'));
  assert.ok(!JSON.stringify(r[1]).includes('⚠'));
  assert.equal(r[1].successPct, '—');
});

test('compareRows', () => {
  const rows = compareRows({ fy: 2570, baseFy: 2569, byFund: [
    { code: 'DMTB', name: 'วัณโรค', fy: { claim: 420, pay: 320, pct: 76.190476 }, base: { claim: 840, pay: 20, pct: 2.380952 } },
    { code: 'DCKD', name: 'ไต', fy: { claim: 0, pay: 0, pct: null }, base: { claim: 0, pay: 0, pct: null } }] });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].fyPay, '฿320'); assert.equal(rows[0].basePay, '฿20'); assert.equal(rows[0].diffPay, '฿300');
  assert.deepEqual([rows[1].fyClaim, rows[1].fyPay, rows[1].fyPct, rows[1].baseClaim, rows[1].basePay, rows[1].basePct, rows[1].diffPay], Array(7).fill('—'));
  const half = compareRows({ byFund: [{ code: 'X', name: 'x', fy: { claim: 10, pay: 5, pct: 50 }, base: { claim: 0, pay: 0, pct: null } }] })[0];
  assert.deepEqual([half.fyPay, half.basePay, half.diffPay], ['฿5', '—', '—']);
});

test('lineChart / barChart exist and tolerate missing Chart global', () => {
  assert.equal(typeof lineChart, 'function');
  const saved = globalThis.Chart; delete globalThis.Chart;
  assert.equal(lineChart({}, { labels: [], series: [] }), null);
  assert.equal(barChart({}, { labels: [], series: [], stacked: true }), null);
  globalThis.Chart = saved;
});

test('lineChart keeps null points as gaps and barChart can stack', () => {
  let cfg;
  const saved = globalThis.Chart;
  globalThis.Chart = class { constructor(_c, c) { cfg = c; } static getChart() { return null; } };
  lineChart({}, { labels: ['a', 'b'], series: [{ label: 's', data: [1, null], color: '#000' }] });
  assert.equal(cfg.type, 'line'); assert.deepEqual(cfg.data.datasets[0].data, [1, null]); assert.equal(cfg.data.datasets[0].spanGaps, false);
  barChart({}, { labels: ['a'], series: [{ label: 's', data: [1], color: '#000' }], stacked: true });
  assert.equal(cfg.options.scales.x.stacked, true); assert.equal(cfg.options.scales.y.stacked, true);
  barChart({}, { labels: ['a'], series: [{ label: 's', data: [1], color: '#000' }] });
  assert.ok(!cfg.options.scales?.x?.stacked);
  globalThis.Chart = saved;
});

test('lineChart and stacked barChart take the palette in order when a series has no colour', async () => {
  const { CHART_COLORS } = await import('../../web/js/ui/charts.js');
  let cfg;
  const saved = globalThis.Chart;
  globalThis.Chart = class { constructor(_c, c) { cfg = c; } static getChart() { return null; } };
  try {
    lineChart({}, { labels: ['a'], series: [{ label: 'x', data: [1] }, { label: 'y', data: [2], color: '#123456' }] });
    assert.deepEqual(cfg.data.datasets.map((d) => d.borderColor), [CHART_COLORS[0], '#123456']);
    barChart({}, { labels: ['a'], series: [{ label: 'x', data: [1] }, { label: 'y', data: [2] }], stacked: true });
    assert.deepEqual(cfg.data.datasets.map((d) => d.backgroundColor), [CHART_COLORS[0], CHART_COLORS[1]]);
    assert.equal(cfg.options.scales.y.stacked, true);
    assert.equal(cfg.options.scales.y.grid.color, '#e2ebea');
  } finally { globalThis.Chart = saved; }
});

test('home metric with value2', () => {
  const s = { cards: { DMIS: { state: 'ok', badge: null, metrics: [{ label: 'REP · รายการ', value: 2, unit: 'REP', value2: 5, unit2: 'รายการ' }] } } };
  const out = renderHome(buildHomeModel(MODULES, s, {}, ['view.summary'], {}), { loggedIn: true }).toString();
  assert.ok(out.includes('<strong style="--fit-len:5">2 REP</strong><small>5 รายการ</small>'), out);
});

test('guide: load failure shows only the error, not an empty state', () => {
  const out = renderGuide(null, '', true).toString();
  assert.ok(out.includes('โหลดตารางรหัสไม่สำเร็จ')); assert.ok(!out.includes('ยังไม่มีข้อมูล'));
  assert.ok(renderGuide({ codes: [] }).toString().includes('ยังไม่มีข้อมูล'));
});

test('guide: 6 states, codes table with highlight, escaping', () => {
  assert.deepEqual(STATES.map((s) => s.state), ['TODO', 'IN_PROGRESS', 'RESUBMITTED', 'PAID', 'WONT_FIX', 'NO_ACTION']);
  const codes = [{ code: 'TB104', description: 'เคยจ่ายแล้ว', fixable: false }, { code: 'TB305', description: '<b>x</b>', fixable: true }];
  const out = renderGuide({ codes }, 'TB305').toString();
  assert.ok(out.includes('Individual')); assert.ok(out.includes('TB104'));
  assert.ok(out.includes('&lt;b&gt;x'));
  assert.equal(out.split('data-code-row').length - 1, 2);
  assert.ok(/id="code-TB305"[^>]*class="[^"]*hl|class="[^"]*hl[^"]*"[^>]*id="code-TB305"/.test(out));
  assert.ok(!/id="code-TB104"[^>]*hl/.test(out));
});

test('I3: a fund card without FY data still shows ค้างแก้ (all years) and a ได้คืน line, no fake FY baht', () => {
  const d = fundsData();
  Object.assign(d.cards[1], { openCount: 3, openAmount: 900 });
  const out = renderFundCards(buildFundCards(d, EXEC, { q: 'DCKD' }), { loggedIn: true }).toString();
  assert.ok(out.includes('ค้างแก้') && out.includes('3 รายการ · ฿900'), out);
  assert.ok(out.includes('ได้คืน'));
  assert.ok(out.includes('ยังไม่มีข้อมูลปีงบนี้'));
  assert.ok(!out.includes('฿0'));
  assert.equal(buildFundCards(d, EXEC).counts.none, 7);
  const withData = renderFundCards(buildFundCards(fundsData(), EXEC, { q: 'DMTB' }), { loggedIn: true }).toString();
  assert.ok(withData.includes('ได้คืน') && withData.includes('฿300'));
});

test('I3: dashboard is empty only with no FY REP and no open cases', () => {
  const empty = { claim: 0, pay: 0, deny: 0, pct: null, netPay: 0, openCount: 0, openAmount: 0, recovered: 0 };
  const monthly = Array.from({ length: 12 }, () => ({ pay: null, deny: null }));
  assert.equal(dashboardNoData({ kpi: empty, monthly }), true);
  assert.equal(dashboardNoData({ kpi: { ...empty, openCount: 2, openAmount: 500 }, monthly }), false);
  assert.equal(dashboardNoData({ kpi: { ...empty, claim: 10, pct: 50 }, monthly }), false);
  const t = dashboardTiles({ ...empty, openCount: 2, openAmount: 500 }, false);
  assert.deepEqual(t.slice(0, 5).map((x) => x.value), ['—', '—', '—', '—', '—']);
  assert.equal(t[5].value, '฿500'); assert.equal(t[5].unit, '/ 2 รายการ');
});

test('dashboard KPI tiles carry icon and status; no FY data greys the FY tiles only', () => {
  const kpi = { claim: 420, pay: 320, deny: 100, pct: 76.190476, netPay: 320, openCount: 1, openAmount: 100, recovered: 300 };
  const t = dashboardTiles(kpi);
  assert.ok(t.every((x) => typeof x.icon === 'string' && x.icon));
  assert.deepEqual(t.map((x) => x.st), ['info', 'ok', 'bad', 'ok', 'ok', 'warn', 'ok']);
  const empty = dashboardTiles({ ...kpi, openCount: 0, recovered: 0 }, false);
  assert.deepEqual(empty.map((x) => x.st), ['none', 'none', 'none', 'none', 'none', 'none', 'none']);
  assert.deepEqual(dashboardTiles({ ...kpi, recovered: 0 }, false).map((x) => x.st), ['none', 'none', 'none', 'none', 'none', 'warn', 'none']);
});

test('ชดเชยสุทธิ tile: pay + appeal add − recall, the appeal change on its sub line only when there is one', () => {
  const kpi = { claim: 420, pay: 320, deny: 100, pct: 76.190476, netPay: 370, openCount: 1, openAmount: 100, recovered: 300 };
  const net = dashboardTiles(kpi)[4];
  assert.deepEqual([net.label, net.value, net.unit, net.icon, net.st], ['ชดเชยสุทธิ', '฿370', 'อุทธรณ์ +฿50', 'wallet', 'ok']);
  assert.equal(dashboardTiles({ ...kpi, netPay: 300 })[4].unit, 'อุทธรณ์ -฿20');
  assert.equal(dashboardTiles({ ...kpi, netPay: 320 })[4].unit, '');
  // Float noise from the two rounded sums must not show as satang (100.6 − 50.6 is 49.99999999999999 in JS).
  assert.equal(dashboardTiles({ ...kpi, pay: 50.6, netPay: 100.6 })[4].unit, 'อุทธรณ์ +฿50');
  assert.equal(dashboardTiles({ ...kpi, pay: 1505070.2, netPay: 1515660.3 })[4].unit, 'อุทธรณ์ +฿10,590.10');
  // An answer without netPay (older hub) shows a dash, never a fake ฿0 or a sub line.
  const { netPay: _drop, ...old } = kpi;
  assert.deepEqual([dashboardTiles(old)[4].value, dashboardTiles(old)[4].unit], ['—', '']);
  const noFy = dashboardTiles({ ...kpi, netPay: 0 }, false)[4];
  assert.deepEqual([noFy.value, noFy.unit, noFy.st], ['—', 'ยังไม่มีข้อมูลปีงบนี้', 'none']);
});

test('dmisKpiTileHtml: Smart TB tile markup, escaped, sub line only when there is one', () => {
  const s = dmisKpiTileHtml({ icon: 'clock', st: 'warn', label: '<ค้าง>', value: '฿100', unit: '/ 1 รายการ' }).toString();
  assert.match(s, /^<div class="card kpi-tile" data-st="warn"><span class="ico" aria-hidden="true"><i data-lucide="clock"><\/i><\/span>/);
  assert.match(s, /<span class="l">&lt;ค้าง&gt;<\/span><strong class="v" style="--fit-len:4">฿100<\/strong><small class="m muted">\/ 1 รายการ<\/small><\/div>$/);
  const bare = dmisKpiTileHtml({ icon: 'banknote', st: 'ok', label: 'ชดเชย', value: '฿320', unit: '' }).toString();
  assert.doesNotMatch(bare, /<small/);
  const none = dmisKpiTileHtml(dashboardTiles({ claim: 0, pay: 0, deny: 0, pct: null, openCount: 0, openAmount: 0, recovered: 0 }, false)[0]).toString();
  assert.match(none, /data-st="none"/); assert.ok(none.includes('—') && none.includes('ยังไม่มีข้อมูลปีงบนี้'));
});

// ---- thalassemia: three cards in the fund grid, in the thalassemia fund's place ----
const tlmData = (over = {}) => ({ stats: { totalRecords: 40, totalClaim: 50000, totalPaid: 42000, claimAmountRate: 84, successCount: 30,
  pendingCount: 6, pendingAmount: 5000, errorCCount: 4, errorCAmount: 3000, uniquePatientCount: 12, ...over } });
const withScreen = () => {
  const d = fundsData();
  Object.assign(cardOf(d, 'DTLM'), { hasData: true, repCount: 2, itemCount: 7, claim: 900, pay: 600, deny: 300, pct: 66.666667, openCount: 1, openAmount: 300, recovered: 0 });
  return d;
};
// The fund's items: syphilis 3 / ฿300 / ฿120, so thalassemia is the rest, 4 / ฿600 / ฿480.
const SPLIT = { byItem: [
  { key: 'ค่าบริการตรวจคัดกรองโรคธาลัสซีเมีย', n: 4, claim: 600, pay: 480, deny: 120 },
  { key: 'ค่าบริการตรวจคัดกรองโรคซิฟิลิส ด้วยวิธี VDRL', n: 2, claim: 200, pay: 100, deny: 100 },
  { key: 'ค่าบริการตรวจยืนยันโรคซิฟิลิส ด้วยวิธี TPHA', n: 1, claim: 100, pay: 20, deny: 80 },
] };
const SYPH = 'คัดกรองซิฟิลิส(สามี)';
const thal = (m) => m.cards.filter((c) => ['TLM', 'DTLM'].includes(c.code));

test('fund grid: the thalassemia fund becomes treatment and two screening cards where it stood', () => {
  const m = buildFundCards(withScreen(), EXEC, { tlm: tlmData() });
  assert.deepEqual(m.cards.map((c) => c.code), ['OVERVIEW', 'DCKD', 'DDSA', 'DTTM', 'DMOR', 'DMTB', 'TLM', 'DTLM', 'DTLM', 'DKTP', 'DNAP']);
  assert.deepEqual(m.cards.slice(6, 9).map((c) => [c.name, c.icon]), [['รักษาธาลัสซีเมีย', 'stethoscope'], ['คัดกรองธาลัสซีเมีย', 'test-tube'], [SYPH, 'shield-check']]);
  // search and filters treat them like any fund card
  assert.deepEqual(buildFundCards(withScreen(), EXEC, { tlm: tlmData(), q: 'ธาลัส' }).cards.map((c) => c.code), ['TLM', 'DTLM']);
  assert.deepEqual(buildFundCards(withScreen(), EXEC, { tlm: tlmData(), q: 'รักษาธาลัส' }).cards.map((c) => c.code), ['TLM']);
  assert.deepEqual(buildFundCards(withScreen(), EXEC, { tlm: tlmData(), split: SPLIT, filter: 'has' }).cards.map((c) => c.code), ['OVERVIEW', 'DMTB', 'TLM', 'DTLM', 'DTLM', 'DNAP']);
  // DTLM switched off in settings: the cards still show, at the end
  const gone = { cards: fundsData().cards.filter((c) => c.code !== 'DTLM') };
  assert.deepEqual(buildFundCards(gone, EXEC).cards.map((c) => c.code).slice(-4), ['DNAP', 'TLM', 'DTLM', 'DTLM']);
});

test('thalassemia cards: treatment from tlm.summary, screening from the DTLM fund', () => {
  const m = buildFundCards(withScreen(), EXEC, { tlm: tlmData(), split: SPLIT, q: 'ธาลัส' });
  const [treat, screen] = m.cards;
  assert.deepEqual([treat.state, treat.hasData], ['ok', true]);
  assert.deepEqual(treat.actions.map((a) => [a.label, a.href, a.locked]), [['แดชบอร์ด →', '#/tlm', false], ['รายชื่อผู้ป่วย', '#/tlm/patients', false]]);
  assert.deepEqual([screen.state, screen.hasData], ['ok', true]);
  assert.deepEqual(screen.actions.map((a) => a.href), ['#/dmis/DTLM/dashboard', '#/dmis/DTLM/summary', '#/dmis/DTLM/items?item=' + encodeURIComponent('ธาลัสซีเมีย')]);
  const out = renderFundCards(m, { loggedIn: true }).toString();
  // treatment: claimed, paid and rate, then error C, pending and patients
  for (const t of ['฿50,000', '฿42,000', '84.0%', 'ติด C', '4 รายการ · ฿3,000', 'รอรับชดเชย', '6 รายการ · ฿5,000', '12 ราย']) assert.ok(out.includes(t), t);
  // screening: the fund less its syphilis items; open cases are the whole fund's and say so
  for (const t of ['฿600', '฿480', '80.0%', 'ค้างแก้ (ธาลัสซีเมีย+ซิฟิลิส)', '1 รายการ · ฿300', '2 REP · 4 รายการ']) assert.ok(out.includes(t), t);
  assert.ok(out.includes('href="#/tlm"') && out.includes('href="#/dmis/DTLM/dashboard"'));
  assert.equal(out.split('<h3>').length - 1, 2);
});

test('thalassemia cards: locks follow the caps; signed-out users get a login link', () => {
  const m = buildFundCards(withScreen(), ['view.summary'], { tlm: tlmData(), q: 'ธาลัส' });
  const [treat, screen] = m.cards;
  assert.deepEqual(treat.actions.map((a) => a.locked), [false, true]);
  assert.deepEqual(screen.actions.map((a) => a.locked), [false, true, true]);
  const anon = renderFundCards(m, { loggedIn: false }).toString();
  assert.ok(anon.includes('#/login?returnTo=' + encodeURIComponent('#/tlm/patients')));
});

test('thalassemia cards: treatment loading, failed or empty shows no made-up numbers and counts honestly', () => {
  // still loading: a skeleton, counted in "all" only
  const loading = buildFundCards(withScreen(), EXEC, { split: SPLIT });
  assert.equal(thal(loading)[0].state, 'loading');
  assert.deepEqual(loading.counts, { all: 11, has: 5, none: 5 });
  const l = renderFundCards(buildFundCards(withScreen(), EXEC, { q: 'รักษาธาลัส' }), { loggedIn: true }).toString();
  assert.ok(l.includes('skeleton') && !l.includes('฿'));
  // failed: its own message, escaped, links kept, counted in "all" only; the screening card is unaffected
  const failed = buildFundCards(withScreen(), EXEC, { split: SPLIT, tlmError: '<b>ระบบเดิมไม่ตอบ</b>' });
  assert.deepEqual(thal(failed).map((c) => c.state), ['error', 'ok', 'ok']);
  assert.deepEqual(failed.counts, { all: 11, has: 5, none: 5 });
  const e = renderFundCards(buildFundCards(withScreen(), EXEC, { tlmError: '<b>ระบบเดิมไม่ตอบ</b>', q: 'รักษาธาลัส' }), { loggedIn: true }).toString();
  assert.ok(e.includes('โหลดไม่สำเร็จ') && e.includes('&lt;b&gt;ระบบเดิมไม่ตอบ') && !e.includes('<b>'));
  assert.ok(e.includes('href="#/tlm"'));
  // no rows this year, no DTLM REP, or DTLM not in the list at all
  const gone = { cards: fundsData().cards.filter((c) => c.code !== 'DTLM') };
  for (const [funds, tlm] of [[fundsData(), tlmData({ totalRecords: 0 })], [gone, { stats: null }]]) {
    const m = buildFundCards(funds, EXEC, { tlm, q: 'ธาลัส' });
    assert.deepEqual(m.cards.map((c) => [c.state, c.hasData]), [['ok', false], ['ok', false]]);
    assert.deepEqual(m.counts, { all: 2, has: 0, none: 2 });
    const out = renderFundCards(m, { loggedIn: true }).toString();
    assert.equal(out.split('ยังไม่มีข้อมูลปีงบนี้').length - 1, 2);
    assert.ok(!out.includes('฿'), out);
  }
});

// ---- the overview card's hero also counts the treatment money (legacy TLM sheet); its rows stay REP-only ----
const overviewOut = (funds, opts) => renderFundCards(buildFundCards(funds, EXEC, { ...opts, q: 'OVERVIEW' }), { loggedIn: true }).toString();
const noRepOverview = () => {
  const d = fundsData();
  Object.assign(cardOf(d, 'OVERVIEW'), { hasData: false, repCount: 0, itemCount: 0, claim: 0, pay: 0, deny: 0, pct: null,
    openCount: 0, openAmount: 0, recovered: 0 });
  return d;
};

test('overview card: claimed, paid and rate add the treatment money and say how much; REP rows unchanged', () => {
  // REP 1,920 / 820 plus treatment 50,000 / 42,000 -> 51,920 / 42,820, rate 82.5%
  const out = overviewOut(fundsData(), { tlm: tlmData() });
  for (const t of ['฿51,920', '฿42,820', '82.5%', 'รวมรักษาธาลัสซีเมีย', 'เรียกเก็บ ฿50,000', 'ชดเชย ฿42,000',
    '2 รายการ · ฿1,100', '฿300', '2 REP · 5 รายการ']) assert.ok(out.includes(t), t);
  assert.ok(!out.includes('฿1,920') && !out.includes('42.7%'), out);
  // no REP this year: the treatment money alone gives the overview data, the REP rows stay empty, never a fake ฿0
  const m = buildFundCards(noRepOverview(), EXEC, { tlm: tlmData(), q: 'OVERVIEW' });
  assert.deepEqual(m.counts, { all: 1, has: 1, none: 0 });
  const only = renderFundCards(m, { loggedIn: true }).toString();
  for (const t of ['฿50,000', '฿42,000', '84.0%']) assert.ok(only.includes(t), t);
  assert.ok(!only.includes('ยังไม่มีข้อมูลปีงบนี้') && !only.includes('REP ·') && !only.includes('฿0'), only);
});

test('overview card: treatment loading, failed or empty never shows a total that leaves it out unannounced', () => {
  // loading: the hero waits (skeleton), the REP rows already show
  const loading = overviewOut(fundsData(), {});
  assert.ok(loading.includes('skeleton') && !loading.includes('฿1,920') && loading.includes('2 REP · 5 รายการ'), loading);
  // failed: REP figures with a warning that treatment is not in them, also when there is no REP
  const failed = overviewOut(fundsData(), { tlmError: 'ระบบเดิมไม่ตอบ' });
  for (const t of ['฿1,920', '฿820', '42.7%', 'ยังไม่รวมรักษาธาลัสซีเมีย']) assert.ok(failed.includes(t), t);
  const failedNoRep = overviewOut(noRepOverview(), { tlmError: 'ระบบเดิมไม่ตอบ' });
  assert.ok(failedNoRep.includes('ยังไม่มีข้อมูลปีงบนี้') && failedNoRep.includes('ยังไม่รวมรักษาธาลัสซีเมีย'), failedNoRep);
  // no treatment rows this year: REP figures only, nothing to announce
  for (const tlm of [tlmData({ totalRecords: 0, totalClaim: 0, totalPaid: 0 }), { stats: null }]) {
    const out = overviewOut(fundsData(), { tlm });
    assert.ok(out.includes('฿1,920') && out.includes('42.7%') && !out.includes('ธาลัสซีเมีย'), out);
  }
});

test('dashboard tables: long item names and code meanings wrap so the figures stay inside the card', () => {
  const long = 'ค่าบริการเจาะเลือดจากหลอดเลือดดำ '.repeat(8).trim();
  const g = (key) => ({ key, n: 1, claim: 10, pay: 10, deny: 0 });
  const s = bodyHtml({ kpi: { claim: 10, pay: 10, deny: 0, pct: 100, netPay: 10, openCount: 0, openAmount: 0, recovered: 0 }, monthly: [],
    byRight: [g('UCS')], byItem: [g(long)],
    topDeny: [{ code: 'C1', description: `deny ${long}`, fixable: true, n: 1, amount: 5 }],
    codeResults: [{ code: 'C1', description: `result ${long}`, cases: 1, amount: 5, resubmitted: 0, paidAfter: 0, successPct: null }] }).toString();
  for (const text of [long, `deny ${long}`, `result ${long}`]) assert.ok(s.includes(`<td class="cell-wrap">${text}</td>`), text.slice(0, 12));
});

// ---- live layout: the seeded DTDT fund (never any REP) stands mid-list, DTLM was added at the end by its first import ----
const liveFunds = (seed = {}) => {
  const d = fundsData();
  const at = d.cards.findIndex((c) => c.code === 'DTLM');
  d.cards[at] = { ...none('DTDT', 'ธาลัสซีเมีย', 'บริการผู้ป่วยธาลัสซีเมีย'), ...seed };
  d.cards.push({ ...none('DTLM', 'DTLM', ''), hasData: true, repCount: 5, itemCount: 65, claim: 5540, pay: 5540, pct: 100 });
  return d;
};

test('fund grid: DTLM feeds the screening card in the seeded DTDT place; empty DTDT gets no card', () => {
  const m = buildFundCards(liveFunds(), EXEC, { tlm: tlmData(), split: { byItem: [] } });
  assert.deepEqual(m.cards.map((c) => c.code), ['OVERVIEW', 'DCKD', 'DDSA', 'DTTM', 'DMOR', 'DMTB', 'TLM', 'DTLM', 'DTLM', 'DKTP', 'DNAP']);
  const c = cardOf(m, 'DTLM');
  assert.deepEqual([c.name, c.hasData, c.pay, c.repCount], ['คัดกรองธาลัสซีเมีย', true, 5540, 5]);
});

test('fund grid: a DTDT fund that holds REP or open cases keeps a card of its own', () => {
  for (const seed of [{ hasData: true, repCount: 1, claim: 100, pay: 100 }, { openCount: 2, openAmount: 50 }]) {
    const codes = buildFundCards(liveFunds(seed), EXEC, { tlm: tlmData() }).cards.map((c) => c.code);
    assert.deepEqual(codes.slice(6), ['TLM', 'DTLM', 'DTLM', 'DTDT', 'DKTP', 'DNAP']);
  }
});

test('syphilis screening card: its own items of the DTLM fund, and the two screening cards add up to the fund', () => {
  const m = buildFundCards(withScreen(), EXEC, { tlm: tlmData(), split: SPLIT });
  const [, screen, syph] = thal(m);
  assert.deepEqual([syph.name, syph.itemCount, syph.claim, syph.pay, syph.deny, syph.pct], [SYPH, 3, 300, 120, 180, 40]);
  for (const [k, total] of [['itemCount', 7], ['claim', 900], ['pay', 600], ['deny', 300]]) assert.equal(screen[k] + syph[k], total, k);
  assert.equal(syph.actions[2].href, '#/dmis/DTLM/items?item=' + encodeURIComponent('ซิฟิลิส'));
  // a REP without syphilis items: that card is empty, thalassemia holds the whole fund
  const none = thal(buildFundCards(withScreen(), EXEC, { split: { byItem: SPLIT.byItem.slice(0, 1) } }));
  assert.deepEqual([none[2].hasData, none[1].claim], [false, 900]);
  // no open or recovered money: nothing to call shared
  const clean = withScreen();
  Object.assign(cardOf(clean, 'DTLM'), { openCount: 0, openAmount: 0 });
  assert.ok(!renderFundCards(buildFundCards(clean, EXEC, { split: SPLIT, q: 'DTLM' }), { loggedIn: true }).toString().includes('ธาลัสซีเมีย+ซิฟิลิส'));
});

test('screening cards: item figures loading or failed show no fund money on either card', () => {
  for (const [opts, state] of [[{}, 'loading'], [{ splitError: 'ล้มเหลว' }, 'error']]) {
    const m = buildFundCards(withScreen(), EXEC, { ...opts, q: 'DTLM' });
    assert.deepEqual(m.cards.map((c) => c.state), [state, state]);
    assert.ok(!renderFundCards(m, { loggedIn: true }).toString().includes('฿'));
  }
});
