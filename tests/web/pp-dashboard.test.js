import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { dashboardModel, PP_EMPTY_TEXT, ppDateTimeBE } = await import('../../web/js/pp/model.js');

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
  const nc = dashboardModel({ fy: 2570, empty: 'not-configured' }, 2570);
  assert.equal(nc.empty, 'not-configured');
  assert.equal(nc.emptyText, 'ยังไม่ได้ตั้งค่าไฟล์ของปีงบ 2570');
  assert.equal(nc.settingsHref, '');
  assert.equal(dashboardModel({ fy: 2570, empty: 'not-configured' }, 2570, ['admin']).settingsHref, '#/pp/settings');
  const ns = dashboardModel({ fy: 2570, empty: 'not-synced' }, 2570, ['admin']);
  assert.equal(ns.emptyText, 'ยังไม่ได้ซิงก์ข้อมูลของปีงบ 2570');
  assert.equal(ns.settingsHref, '');
  assert.deepEqual(Object.keys(PP_EMPTY_TEXT), ['not-configured', 'not-synced']);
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
