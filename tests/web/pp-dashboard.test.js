import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { dashboardModel, PP_EMPTY_TEXT, ppDateTimeBE, ppEmptyText, monthName, shownMonths } = await import('../../web/js/pp/model.js');

const data = (over = {}) => ({ fy: 2570, syncedAt: '2026-12-20T19:14:00Z', syncedBy: 'nightly', lastRun: { status: 'ok', finished_at: '' },
  cards: { expected: 1000, paid: 800, atRisk: 200, matchRate: 80, critical: 3 }, months: [{ month: '2026-10' }], funds: [{ fund: 'A' }], services: [{ service: 'B' }], ...over });

test('pp dashboard model: five cards in order with the PP(AI) label, empty states name the FY', () => {
  const m = dashboardModel(data(), 2570);
  assert.deepEqual(m.cards.map((c) => c.key), ['expected', 'paid', 'atRisk', 'matchRate', 'critical']);
  assert.deepEqual(m.cards.map((c) => c.label), ['มูลค่าตามสิทธิ', 'PP(AI) ที่ได้รับ', 'Revenue at Risk', 'อัตราจับคู่', 'งานวิกฤต']);
  assert.equal(m.cards[1].value, '฿800');
  assert.equal(m.cards[3].value, '80.0%');
  assert.equal(m.asOf, 'ข้อมูล ณ 21 ธ.ค. 69 02:14 (ซิงก์อัตโนมัติ)');
  assert.equal(dashboardModel(data({ syncedBy: 'manual' }), 2570).asOf, 'ข้อมูล ณ 21 ธ.ค. 69 02:14 (ซิงก์โดยผู้ดูแล)');
  assert.equal(dashboardModel(data({ syncedBy: '' }), 2570).asOf, 'ข้อมูล ณ 21 ธ.ค. 69 02:14');
  assert.equal(ppDateTimeBE('nope'), '');
  assert.equal(m.syncFailed, false);
  assert.equal(dashboardModel(data({ lastRun: { status: 'failed' } }), 2570).syncFailed, true);
  assert.equal(dashboardModel(data({ lastRun: { status: 'timeout' } }), 2570).syncFailed, true);
  // an empty FY keeps only why: the page draws its text and link with emptyStateHtml (pp-view-util.test.js)
  const nd = dashboardModel({ fy: 2570, empty: 'no-data' }, 2570);
  assert.equal(nd.empty, 'no-data');
  assert.equal(dashboardModel({ fy: 2570, empty: 'not-synced' }, 2570).empty, 'not-synced');
  assert.equal(ppEmptyText('no-data', 2570), 'ยังไม่มีข้อมูลนำเข้าของปีงบ 2570');
  assert.equal(ppEmptyText('not-synced', 2570), 'ยังไม่ได้ซิงก์ข้อมูลของปีงบ 2570');
  assert.deepEqual(Object.keys(PP_EMPTY_TEXT), ['no-data', 'not-synced']);
  for (const k of ['settingsHref', 'emptyText', 'emptyHref', 'staleSource']) assert.ok(!(k in nd), k);
});

test('pp dashboard model: never labels money as SMT PP', () => {
  const m = dashboardModel(data(), 2570);
  for (const src of [JSON.stringify(m), readFileSync('web/js/views/pp-dashboard.js', 'utf8')]) {
    assert.doesNotMatch(src, /SMT PP/);
  }
  assert.ok(m.cards.every((c) => c.label !== 'PP'));
  assert.ok(readFileSync('web/js/views/pp-dashboard.js', 'utf8').includes('PP(AI) รายบริการ'));
});

const { alertCell, priceText, statusText, ALERT_LABEL } = await import('../../web/js/pp/model.js');

test('pp dashboard model: Executive Alert cell, PPFS price and top status texts', () => {
  assert.deepEqual(ALERT_LABEL, { critical: 'วิกฤต', high: 'ต้องติดตาม', watch: 'เฝ้าระวัง', normal: 'ปกติ' });
  // A month view has no alerts.
  assert.deepEqual(alertCell(null), { text: '—', badge: '', reasons: '' });
  assert.deepEqual(alertCell(undefined), { text: '—', badge: '', reasons: '' });
  assert.deepEqual(alertCell({ level: 'critical', score: 9, reasons: ['ยอดค้างสูง', 'ยังไม่พบชดเชย 5 รายการ'] }),
    { text: 'วิกฤต', badge: 'badge-error', reasons: 'ยอดค้างสูง · ยังไม่พบชดเชย 5 รายการ' });
  assert.equal(alertCell({ level: 'normal', score: 0, reasons: [] }).text, 'ปกติ');
  assert.equal(alertCell({ level: 'watch', reasons: [] }).badge, 'badge-warn');
  assert.equal(priceText(360), '฿360');
  assert.equal(priceText(null), '—');
  assert.equal(priceText(undefined), '—');
  assert.equal(statusText('unpaid'), 'ยังไม่พบชดเชย');
  assert.equal(statusText('paid'), 'ได้รับชดเชย');
  assert.equal(statusText(''), '—');
});

test('pp dashboard view: fund table has the Executive Alert column; service table shows PPFS price and top status', async () => {
  const V = await import('../../web/js/views/pp-dashboard.js');
  const m = dashboardModel(data({
    funds: [{ fund: 'ANC', count: 2, people: 1, expected: 720, paid: 360, outstanding: 360, recovery: 50, alert: { level: 'high', score: 5, reasons: ['อัตราชดเชยต่ำมาก 50.0%'] } },
      { fund: 'FP', count: 1, people: 1, expected: 80, paid: 80, outstanding: 0, recovery: 100, alert: null }],
    services: [{ service: 'ยาเม็ดเสริมธาตุเหล็ก', count: 3, rate: 100, expected: 240, paid: 240, topStatus: 'paid', price: 80 },
      { service: '<b>ฝากครรภ์</b>', count: 2, rate: 50, expected: 720, paid: 360, topStatus: 'unpaid', price: null }],
  }), 2570);
  const out = V.bodyHtml(m).toString();
  assert.ok(out.includes('<th>Executive Alert</th>'));
  assert.ok(out.includes('ต้องติดตาม') && out.includes('อัตราชดเชยต่ำมาก 50.0%'));
  assert.ok(out.includes('<th>ราคา PPFS</th>') && out.includes('<th>สถานะเด่น</th>'));
  assert.ok(out.includes('฿80') && out.includes('ได้รับชดเชย') && out.includes('ยังไม่พบชดเชย'));
  assert.ok(!out.includes('<b>ฝากครรภ์') && out.includes('&lt;b&gt;'));
  // A fund with no alert and a service with no single price show a dash.
  const fundRows = out.split('<tr>').filter((r) => r.includes('<td>FP</td>'));
  assert.equal(fundRows.length, 1);
  assert.ok(fundRows[0].includes('<td>—</td>'));
  const svcRow = out.split('<tr>').find((r) => r.includes('&lt;b&gt;'));
  assert.ok(svcRow.includes('<td>—</td>'));
});

const zeroKtb = () => ({ paid: { count: 0, amount: 0 }, denied: { count: 0 }, sso: { count: 0 }, waiting: { count: 0, amount: 0 }, missing: { count: 0, amount: 0 },
  hosxpMissed: 0, noRegistryMonth: 0, latestRepDate: '', stale: false, skipped: '', warning: '', unmapped: [] });
const full = (over = {}) => data({
  months: [{ month: '2025-10', count: 4, expected: 720, paid: 360, matched: 2, ktb: 3, paidIneligible: 40 }, { month: '2025-11', count: 1, expected: 360, paid: 0, matched: 0, ktb: 0, paidIneligible: 0 }],
  funds: [{ fund: 'ANC', count: 2, people: 1, expected: 720, paid: 360, outstanding: 360, recovery: 50, alert: null, ktb: 5 }],
  services: [{ service: 'ฝากครรภ์', count: 2, rate: 50, expected: 720, paid: 360, topStatus: 'unpaid', price: 360, ineligible: 4, ktb: 0 },
    { service: 'FPG', count: 3, rate: 0, expected: 0, paid: 0, topStatus: 'ktb-paid', price: 40, ineligible: 0, ktb: 3, paidIneligible: 40 }],
  criteria: { total: 7, byReason: [{ reason: 'อายุไม่อยู่ในเกณฑ์ (35–59 ปี)', count: 5 }, { reason: '<b>เกิน</b> 4 ครั้งต่อปีงบ', count: 2 }], unknown: [] },
  ktb: { ...zeroKtb(), paid: { count: 2, amount: 80 }, denied: { count: 1 }, sso: { count: 1 }, waiting: { count: 3, amount: 120 }, missing: { count: 2, amount: 320 },
    hosxpMissed: 4, noRegistryMonth: 6, warning: 'REP DKTP ล่าสุดใน Seamless For DMIS เก่ากว่า 1 เดือน ควรนำเข้า REP ใหม่ก่อนเชื่อผล ยังไม่พบใน KTB' },
  warnings: ['REP DKTP ล่าสุดใน Seamless For DMIS เก่ากว่า 1 เดือน ควรนำเข้า REP ใหม่ก่อนเชื่อผล ยังไม่พบใน KTB'],
  missingMonths: ['2025-11', '2025-12'], staleSource: true, ...over,
});

test('pp dashboard model: passes criteria, ktb, missingMonths and warnings on, staleSource as its banner text, with safe defaults', () => {
  const m = dashboardModel(full(), 2570);
  assert.deepEqual(m.criteria, full().criteria);
  assert.deepEqual(m.ktb, full().ktb);
  assert.ok(!('staleSource' in m));
  assert.equal(m.staleText, 'ยังไม่มีข้อมูลนำเข้าของปีงบ 2570 ผลที่เห็นเป็นของรอบก่อนย้าย');
  assert.deepEqual(m.missingMonths, ['2025-11', '2025-12']);
  assert.deepEqual(m.warnings, full().warnings);
  const bare = dashboardModel(data(), 2570);
  assert.deepEqual(bare.criteria, { total: 0, byReason: [], unknown: [] });
  assert.equal(bare.ktb, null);
  assert.equal(bare.staleText, '');
  assert.deepEqual([bare.missingMonths, bare.warnings], [[], []]);
  // an empty FY has the same fields, so the page body never reads an undefined list
  const nd = dashboardModel({ fy: 2570, empty: 'no-data' }, 2570);
  assert.deepEqual([nd.criteria, nd.ktb, nd.staleText, nd.missingMonths, nd.warnings], [{ total: 0, byReason: [], unknown: [] }, null, '', [], []]);
});

test('pp month names and the months a view shows are shared by the dashboard, its IRIS report and the list pages', () => {
  assert.equal(monthName('2025-11'), 'พ.ย. 2568');
  assert.equal(monthName('ไม่ทราบเดือน'), 'ไม่ทราบเดือน');
  assert.equal(monthName(''), '—');
  const m = { months: [{ month: '2025-10' }, { month: '2025-11' }] };
  assert.deepEqual(shownMonths(m, ''), m.months);
  assert.deepEqual(shownMonths(m, '2025-11'), [{ month: '2025-11' }]);
  for (const f of ['web/js/views/pp-dashboard.js', 'web/js/iris/pages/pp.js', 'web/js/pp/view-util.js']) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), /const (monthName|shownMonths) =/, f);
  }
});

test('pp dashboard view: shows the stale-source banner, missing months, criteria line, the ผ่าน KTB group and the ไม่นับ column', async () => {
  const V = await import('../../web/js/views/pp-dashboard.js');
  const out = V.bodyHtml(dashboardModel(full(), 2570)).toString();
  assert.ok(out.includes('ยังไม่มีข้อมูลนำเข้าของปีงบ 2570 ผลที่เห็นเป็นของรอบก่อนย้าย'));
  assert.ok(out.includes('เดือนที่ยังไม่มีข้อมูลนำเข้า: พ.ย. 2568, ธ.ค. 2568'));
  // the KTB warning shows once although it is both ktb.warning and in warnings
  assert.equal(out.split('REP DKTP ล่าสุดใน Seamless For DMIS เก่ากว่า 1 เดือน').length - 1, 1);
  assert.ok(out.includes('ไม่นับตามเกณฑ์ 7 รายการ'));
  assert.ok(out.includes('อายุไม่อยู่ในเกณฑ์ (35–59 ปี)') && out.includes('&lt;b&gt;เกิน&lt;/b&gt; 4 ครั้งต่อปีงบ') && !out.includes('<b>เกิน'));
  // the warnings are banners above the cards; the group does not repeat one
  assert.ok(out.indexOf('REP DKTP ล่าสุดใน Seamless For DMIS') < out.indexOf('kpi-grid'));
  assert.ok(out.includes('<h2>ผ่าน KTB</h2>'));
  const ktbCard = out.slice(out.indexOf('<h2>ผ่าน KTB</h2>'), out.indexOf('<div class="card', out.indexOf('<h2>ผ่าน KTB</h2>')));
  const ktbRow = (label) => ktbCard.split('<tr>').find((r) => r.includes(label)) || '';
  assert.ok(ktbRow('ได้รับ (นับใน DMIS)').includes('฿80'));
  assert.ok(ktbRow('KTB ไม่ชดเชย').includes('<td>1</td>') && ktbRow('ประกันสังคมจ่าย').includes('<td>1</td>'));
  const waiting = ktbRow('รอผล KTB ภายใน 180 วัน');
  assert.ok(waiting.includes('<td>3</td>') && waiting.includes('฿120') && waiting.includes('ไม่นับเป็นความเสี่ยง'));
  const missing = ktbRow('ยังไม่พบใน KTB เกิน 180 วัน');
  assert.ok(missing.includes('<td>2</td>') && missing.includes('฿320'));
  for (const s of ['KTB จ่ายแต่ HOSxP ไม่ได้ติด PP: 4 รายการ', 'จาก KTB ในเดือนที่ยังไม่มีทะเบียน: 6 รายการ']) assert.ok(ktbCard.includes(s), s);
  assert.ok(!ktbCard.includes('REP DKTP ล่าสุด'));
  // services: ไม่นับ and ผ่าน KTB columns; funds and the new month table: ผ่าน KTB
  const tableOf = (title) => out.slice(out.indexOf(title)).split('</table>')[0];
  const svc = tableOf('PP(AI) รายบริการ'), fund = tableOf('รายกองทุน'), month = tableOf('<th>เดือน</th>');
  assert.ok(svc.includes('<th>ไม่นับ</th>') && svc.includes('<th>ผ่าน KTB</th>'));
  assert.ok(svc.split('<tr>').find((r) => r.includes('<td>ฝากครรภ์</td>')).includes('<td>4</td>'));
  assert.ok(svc.split('<tr>').find((r) => r.includes('<td>FPG</td>')).includes('จ่ายแล้วทาง KTB'));
  assert.ok(fund.includes('<th>ผ่าน KTB</th>') && fund.split('<tr>').find((r) => r.includes('<td>ANC</td>')).includes('<td>5</td>'));
  // the fund rows are PPFS price categories, not insurance funds: the first column is named หมวดบริการ
  assert.ok(fund.includes('<thead><tr><th>หมวดบริการ</th>') && !fund.includes('<th>กองทุน</th>'));
  assert.ok(month.includes('<th>ผ่าน KTB</th>') && month.includes('ต.ค. 2568') && month.includes('พ.ย. 2568'));
  assert.ok(month.split('<tr>').find((r) => r.includes('ต.ค. 2568')).includes('<td>3</td>'));
  // money paid for items outside the criteria shows under "PP(AI) ที่ได้รับ", only where there is some
  const NOTE = 'ได้เงินแม้เกินเกณฑ์ ฿40';
  assert.ok(month.split('<tr>').find((r) => r.includes('ต.ค. 2568')).includes(NOTE));
  assert.ok(!month.split('<tr>').find((r) => r.includes('พ.ย. 2568')).includes('ได้เงินแม้เกินเกณฑ์'));
  assert.ok(svc.split('<tr>').find((r) => r.includes('<td>FPG</td>')).includes(NOTE));
  assert.ok(!svc.split('<tr>').find((r) => r.includes('<td>ฝากครรภ์</td>')).includes('ได้เงินแม้เกินเกณฑ์'));
  // the banners are warnings (amber warn-box), not failures
  assert.equal(out.split('class="card warn-box" role="status"').length - 1, 3);
  assert.ok(!out.includes('error-box'));
  assert.ok(readFileSync('web/css/app.css', 'utf8').includes('.warn-box {'));
  // a month view lists only that month; the criteria line stays the FY's and says so
  const one = V.bodyHtml(dashboardModel(full(), 2570), '2025-11').toString();
  const oneMonth = one.slice(one.indexOf('<th>เดือน</th>')).split('</table>')[0];
  assert.ok(oneMonth.includes('พ.ย. 2568') && !oneMonth.includes('ต.ค. 2568'));
  assert.ok(one.includes('ไม่นับตามเกณฑ์ 7 รายการ (ทั้งปีงบ)') && !out.includes('(ทั้งปีงบ)'));
  // server text is escaped
  const evil = V.bodyHtml(dashboardModel(full({ warnings: ['<img src=x>'], ktb: { ...zeroKtb(), warning: '<script>1</script>' }, missingMonths: ['<i>'] }), 2570)).toString();
  assert.ok(!evil.includes('<img') && !evil.includes('<script>') && !evil.includes('<i>'));
  assert.ok(evil.includes('&lt;img src=x&gt;') && evil.includes('&lt;script&gt;1&lt;/script&gt;'));
});

test('pp dashboard view: ผ่าน KTB group hidden when all zero and no warning; no banners or criteria line without data', async () => {
  const V = await import('../../web/js/views/pp-dashboard.js');
  const quiet = V.bodyHtml(dashboardModel(full({ ktb: zeroKtb(), warnings: [], staleSource: undefined, missingMonths: [],
    criteria: { total: 0, byReason: [], unknown: [] } }), 2570)).toString();
  assert.ok(!quiet.includes('ผ่าน KTB</h2>') && !quiet.includes('ได้รับ (นับใน DMIS)'));
  assert.ok(!quiet.includes('ผลที่เห็นเป็นของรอบก่อนย้าย') && !quiet.includes('เดือนที่ยังไม่มีข้อมูลนำเข้า') && !quiet.includes('ไม่นับตามเกณฑ์'));
  assert.ok(!V.bodyHtml(dashboardModel(data(), 2570)).toString().includes('ผ่าน KTB</h2>'));
  // a warning alone, or one non-zero value, shows the group
  const warned = V.bodyHtml(dashboardModel(full({ ktb: { ...zeroKtb(), warning: 'ยังไม่มี REP DKTP ใน Seamless For DMIS' }, warnings: [] }), 2570)).toString();
  assert.ok(warned.includes('<h2>ผ่าน KTB</h2>') && warned.includes('ยังไม่มี REP DKTP ใน Seamless For DMIS'));
  assert.ok(V.bodyHtml(dashboardModel(full({ ktb: { ...zeroKtb(), noRegistryMonth: 1 }, warnings: [] }), 2570)).toString().includes('<h2>ผ่าน KTB</h2>'));
});

const { installDom, flush, fire } = await import('../helpers/fake-dom.js');

// Mounts the dashboard signed in with caps (null: signed out); pp.dashboard answers `answer`. Runs fn(dom), then puts
// the globals back.
async function withDash(caps, answer, fn) {
  const V = await import('../../web/js/views/pp-dashboard.js');
  const dom = installDom({ api: async (a, p) => { if (a === 'pp.dashboard') return typeof answer === 'function' ? answer(p) : answer; throw new Error(`unexpected ${a}`); }, caps });
  try {
    await V.mount(dom.root);
    await flush();
    return await fn(dom);
  } finally { dom.uninstall(); }
}

test('pp dashboard page: an empty FY shows the shared empty state with the signed-in user\'s caps', async () => {
  const body = (caps, empty) => withDash(caps, { fy: 2570, empty }, (dom) => dom.root.querySelector('#pp-body').innerHTML);
  const imp = await body(['view.summary', 'pp.import'], 'no-data');
  assert.ok(imp.includes('ยังไม่มีข้อมูลนำเข้าของปีงบ ') && imp.includes('href="#/import"') && imp.includes('ไปศูนย์นำเข้าไฟล์'));
  assert.ok(!(await body(['view.summary', 'admin'], 'no-data')).includes('href='));
  const adm = await body(['view.summary', 'admin'], 'not-synced');
  assert.ok(adm.includes('ยังไม่ได้ซิงก์ข้อมูลของปีงบ ') && adm.includes('href="#/pp/settings"') && adm.includes('ตั้งค่า PP Claim'));
  assert.ok(!(await body(['view.summary', 'pp.import'], 'not-synced')).includes('href='));
  assert.ok(!(await body(null, 'no-data')).includes('href='));
  assert.doesNotMatch(readFileSync('web/js/views/pp-dashboard.js', 'utf8'), /settingsHref/);
});

test('pp dashboard page: picking a month shows that month in the month table', async () => {
  await withDash(['view.summary'], () => full(), async (dom) => {
    const monthTable = () => dom.root.querySelector('#pp-body').innerHTML.split('<th>เดือน</th>')[1].split('</table>')[0];
    assert.ok(monthTable().includes('ต.ค. 2568') && monthTable().includes('พ.ย. 2568'));
    const sel = dom.root.querySelector('#pp-month');
    sel.value = '2025-11';
    fire(sel, 'change');
    await flush();
    assert.deepEqual(dom.calls.map((c) => c[1].month || ''), ['', '2025-11']);
    assert.ok(monthTable().includes('พ.ย. 2568') && !monthTable().includes('ต.ค. 2568'));
  });
});

const { ppNoStatementText } = await import('../../web/js/pp/model.js');

test('pp dashboard model: an FY with no Statement row says why PP(AI) is 0; an empty FY keeps the FYs that hold data', () => {
  assert.equal(ppNoStatementText(2570), 'ปีงบ 2570 ยังไม่มีแถว Statement ใน PP Claim ยอด PP(AI) ที่ได้รับจึงเป็น 0 นำเข้าไฟล์ STM ที่การ์ด PP Claim ในศูนย์นำเข้าไฟล์ (กด "ตรวจ PP" แล้ว "นำเข้า PP")');
  assert.equal(dashboardModel(data({ stmN: 0 }), 2570).noStatementText, ppNoStatementText(2570));
  // rows held, an older backend (no stmN), or no visits left (the stale banner says so): no such banner
  for (const over of [{ stmN: 4 }, {}, { stmN: '0' }, { stmN: 0, staleSource: true }]) {
    assert.equal(dashboardModel(data(over), 2570).noStatementText, '', JSON.stringify(over));
  }
  assert.deepEqual(dashboardModel({ fy: 2569, empty: 'no-data', dataFys: [2570] }, 2569).dataFys, [2570]);
  assert.deepEqual(dashboardModel({ fy: 2569, empty: 'no-data' }, 2569).dataFys, []);
  assert.deepEqual(dashboardModel({ fy: 2569, empty: 'no-data' }, 2569).noStatementText, '');
});

test('pp dashboard view: the no-Statement banner, with the import hub link for pp.import only', async () => {
  const V = await import('../../web/js/views/pp-dashboard.js');
  const m = dashboardModel(full({ stmN: 0, staleSource: undefined }), 2570);
  const out = V.bodyHtml(m).toString();
  // the page escapes the quotes of the text
  const shown = ppNoStatementText(2570).replace(/"/g, '&quot;');
  assert.ok(out.includes(shown));
  assert.ok(!out.includes('href="#/import"'));
  const imp = V.bodyHtml(m, '', { caps: ['pp.import'] }).toString();
  const box = imp.split('class="card warn-box" role="status"').find((b) => b.includes(shown));
  assert.ok(box.includes('<a href="#/import">ไปศูนย์นำเข้าไฟล์</a>'));
  assert.ok(!V.bodyHtml(dashboardModel(full({ stmN: 3 }), 2570), '', { caps: ['pp.import'] }).toString().includes('ยังไม่มีแถว Statement'));
});

test('pp dashboard page: an empty FY offers the FYs that hold data, its button asks the shell for one; a synced FY without Statement rows shows the banner', async () => {
  const { bus } = await import('../../web/js/bus.js');
  const asked = [];
  const onAsk = (e) => asked.push(e.detail);
  bus.addEventListener('fy-select', onAsk);
  try {
    await withDash(['view.summary', 'pp.import'], (p) => ({ fy: p.fy, empty: 'no-data', dataFys: [p.fy - 1] }), async (dom) => {
      const body = dom.root.querySelector('#pp-body');
      const btn = body.querySelector('button[data-pp-fy]');
      assert.ok(body.innerHTML.includes('มีข้อมูลนำเข้าในปีงบ ' + btn.dataset.ppFy) && btn.textContent === 'ดูปีงบ ' + btn.dataset.ppFy);
      btn.click();
      await flush();
      assert.deepEqual(asked, [{ fy: Number(btn.dataset.ppFy), remount: true }]);
      // a month pick reloads the body: still one listener, one ask per press
      fire(dom.root.querySelector('#pp-month'), 'change');
      await flush();
      dom.root.querySelector('#pp-body button[data-pp-fy]').click();
      await flush();
      assert.equal(asked.length, 2);
    });
  } finally { bus.removeEventListener('fy-select', onAsk); }
  const out = await withDash(['view.summary', 'pp.import'], () => full({ stmN: 0, staleSource: undefined }), (dom) => dom.root.querySelector('#pp-body').innerHTML);
  assert.ok(out.includes('ยังไม่มีแถว Statement ใน PP Claim') && out.includes('<a href="#/import">ไปศูนย์นำเข้าไฟล์</a>'));
});
