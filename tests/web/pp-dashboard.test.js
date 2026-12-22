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
