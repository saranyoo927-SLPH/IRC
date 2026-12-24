import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { ctOrder } from '../helpers/ct.js';
const { ctx: G, ev } = loadGas();
const STATUSES = plain(ev('CT_STATUSES'));

const data = (o = {}) => ({ orders: [], legacy: [], episodes: [], rights: [], costs: [], sync: [], ...o });
const ep = (o) => ({ ep_key: '990000001', type: 'IP', ar_reg: 'IPD', ar_found: 'Y', has_rep: '', comp: '', total: '', match: 'ok', synced_at: '', ...o });
const right = (name, main_right, billing) => ({ right_name: name, main_right, billing });
const one = (d) => plain(G.ctBuildEpisodes_(d))[0];

test('cost: from_date picks the latest row not after the CT date; blank from_date applies always; none -> null', () => {
  const idx = G.ctCostsIndex_([{ ct_order: 'CT  Brain', cost: '1980', from_date: '' }, { ct_order: 'CT Brain', cost: '2100', from_date: '2026-11-01' }]);
  assert.equal(G.ctCostOf_(idx, 'CT Brain', '2026-10-31'), 1980);
  assert.equal(G.ctCostOf_(idx, 'CT Brain ', '2026-11-01'), 2100);
  assert.equal(G.ctCostOf_(idx, 'CT Knee', '2026-11-01'), null);
});

test('episode: 3 CTs of one AN count comp/total/net once; qty 0 -> cost 0; first item sets right and month', () => {
  const d = data({
    orders: [
      ctOrder({ ct_date: '2026-10-03', ct_time: '09:00', right_name: 'สิทธิ ข' }),
      ctOrder({ ct_date: '2026-09-30', ct_time: '10:00', right_name: 'สิทธิ ก' }),
      ctOrder({ ct_date: '2026-10-02', ct_time: '08:00', qty: '0', right_name: 'สิทธิ ก' }),
    ],
    legacy: [{ ep_key: '990000001', comp: '9000', total: '20000' }],
    costs: [{ ct_order: 'CT Brain', cost: '1980', from_date: '' }],
  });
  const e = one(d);
  assert.equal(e.ct_n, 2);
  assert.equal(e.ct_cost, 3960);
  assert.equal(e.month, '2026-09');
  assert.equal(e.fy, 2569);
  assert.equal(e.first_date, '2026-09-30');
  assert.equal(e.right_name, 'สิทธิ ก');
  assert.equal(e.status, 'LEGACY');
  assert.equal(e.comp, 9000);
  assert.equal(e.total, 20000);
  assert.equal(e.net, -11000);
  assert.deepEqual(e.items.map((i) => i.date), ['2026-09-30', '2026-10-02', '2026-10-03']);
  assert.equal(e.items[1].cost, 0);
  assert.equal(plain(G.ctSummarize_(G.ctBuildEpisodes_(d))).kpi.comp, 9000);
});

test('status order covers all 7 cases', () => {
  const cap = 'เหมาจ่ายรายหัวใน CUP';
  const rights = [right('สิทธิ ก', 'UC ในCUP', 'เรียกเก็บได้'), right('สิทธิ ค', 'UC ในCUP', cap), right('สิทธิ จ', 'ชำระเงินเอง', 'เรียกเก็บได้')];
  const mk = (k, type, rn) => ctOrder({ ep_key: k, type, right_name: rn });
  const d = data({
    rights,
    orders: [mk('990000001', 'IP', 'สิทธิ ก'), mk('990000002', 'IP', 'สิทธิ ก'), mk('990000003', 'OP', 'สิทธิ ค'), mk('990000004', 'OP', 'สิทธิ จ'),
      mk('990000005', 'IP', 'สิทธิ ก'), mk('990000006', 'OP', 'สิทธิ ก'), mk('990000007', 'IP', 'สิทธิ ก')],
    legacy: [{ ep_key: '990000001', comp: '1000', total: '2000' }, { ep_key: '990000002', comp: '1500', total: '' }],
    episodes: [
      ep({ ep_key: '990000001', has_rep: 'Y', comp: '5000', total: '8000' }),
      ep({ ep_key: '990000002' }),
      ep({ ep_key: '990000003', type: 'OP' }),
      ep({ ep_key: '990000005' }),
      ep({ ep_key: '990000006', type: 'OP', ar_found: '', match: 'ambiguous' }),
    ],
  });
  const eps = plain(G.ctBuildEpisodes_(d));
  assert.deepEqual(eps.map((e) => e.status), ['AR_PAID', 'LEGACY', 'CAPITATION', 'SELF_PAY', 'WAIT_REP', 'AMBIGUOUS', 'NOT_FOUND']);
  assert.equal(eps[0].comp, 5000);
  assert.equal(eps[0].total, 8000);
  assert.equal(eps[1].comp, 1500);
  assert.equal(eps[1].total, null);
  assert.equal(eps[2].comp, null);
  assert.equal(eps[3].match, 'none');
  assert.equal(eps[6].ar_reg, '');
  const s = plain(G.ctSummarize_(G.ctBuildEpisodes_(d)));
  assert.equal(s.kpi.waiting_n, 3);
  assert.equal(s.kpi.no_comp_n, 2);
});

test('formulas: diff = comp - billed, comp - cost, total - cost, net = comp - total; null comp -> all null and left out of sums', () => {
  const d = data({
    rights: [right('สิทธิ ก', 'จ่ายตรง', 'เรียกเก็บได้')],
    costs: [{ ct_order: 'CT Brain', cost: '1980', from_date: '' }],
    orders: [
      ctOrder({ ep_key: '990000001', billed: '3100' }), ctOrder({ ep_key: '990000001', billed: '3100', ct_date: '2026-10-06' }),
      ctOrder({ ep_key: '990000002', billed: '500' }),
    ],
    legacy: [{ ep_key: '990000001', comp: '9000', total: '20000' }],
  });
  const eps = plain(G.ctBuildEpisodes_(d));
  assert.equal(eps[0].ct_billed, 6200);
  assert.equal(eps[0].diff, 2800);
  assert.equal(eps[0].comp_minus_cost, 5040);
  assert.equal(eps[0].total_minus_cost, 16040);
  assert.equal(eps[0].net, -11000);
  ['diff', 'comp_minus_cost', 'total_minus_cost', 'net'].forEach((k) => assert.equal(eps[1][k], null, k));
  const m = plain(G.ctSummarize_(G.ctBuildEpisodes_(d))).by_main.find((r) => r.main_right === 'จ่ายตรง');
  assert.equal(m.ep_n, 2);
  assert.equal(m.comp_n, 1);
  assert.equal(m.comp, 9000);
  assert.equal(m.comp_minus_cost, 5040);
});

test('legacy row without total: comp figures computed, total-based figures null', () => {
  const d = data({
    costs: [{ ct_order: 'CT Brain', cost: '1000', from_date: '' }],
    orders: [ctOrder({ billed: '3000' })],
    legacy: [{ ep_key: '990000001', comp: '4000', total: '' }],
  });
  const e = one(d);
  assert.equal(e.comp, 4000);
  assert.equal(e.total, null);
  assert.equal(e.diff, 1000);
  assert.equal(e.comp_minus_cost, 3000);
  assert.equal(e.total_minus_cost, null);
  assert.equal(e.net, null);
});

test('rights match after whitespace normalisation; unknown right -> ไม่ระบุ', () => {
  const d = data({
    rights: [right('UC  ในCUP ', 'UC ในCUP', 'เรียกเก็บได้')],
    orders: [ctOrder({ ep_key: '990000001', right_name: 'UC ในCUP' }), ctOrder({ ep_key: '990000002', right_name: 'สิทธิ ที่ไม่มี' })],
  });
  const eps = plain(G.ctBuildEpisodes_(d));
  assert.equal(eps[0].main_right, 'UC ในCUP');
  assert.equal(eps[0].billing, 'เรียกเก็บได้');
  assert.equal(eps[1].main_right, 'ไม่ระบุ');
  assert.equal(eps[1].billing, 'ไม่ระบุ');
});

test('CT orders and rights differing only by whitespace still match COSTS and RIGHTS', () => {
  const d = data({
    rights: [right('สิทธิ  ก', 'ชำระเงินเอง', 'เรียกเก็บได้')],
    costs: [{ ct_order: ' CT   Brain', cost: '2000', from_date: '' }],
    orders: [ctOrder({ type: 'OP', ct_order: 'CT Brain  ', right_name: 'สิทธิ ก ' })],
  });
  const e = one(d);
  assert.equal(e.ct_cost, 2000);
  assert.equal(e.cost_missing, false);
  assert.equal(e.main_right, 'ชำระเงินเอง');
  assert.equal(e.status, 'SELF_PAY');
  assert.equal(e.items[0].order, 'CT Brain');
});

test('right_mixed when items of one episode carry different rights; first by date+time wins', () => {
  const mixed = one(data({ orders: [
    ctOrder({ ct_date: '2026-10-05', ct_time: '11:00', right_name: 'สิทธิ ข' }),
    ctOrder({ ct_date: '2026-10-05', ct_time: '09:00', right_name: 'สิทธิ ก' }),
  ] }));
  assert.equal(mixed.right_mixed, true);
  assert.equal(mixed.right_name, 'สิทธิ ก');
  const same = one(data({ orders: [ctOrder({ right_name: 'สิทธิ  ก' }), ctOrder({ right_name: 'สิทธิ ก', ct_date: '2026-10-06' })] }));
  assert.equal(same.right_mixed, false);
});

test('flags: zero_price when any item price 0; cost_missing when any item has no cost', () => {
  const d = data({
    costs: [{ ct_order: 'CT Brain', cost: '1000', from_date: '' }],
    orders: [ctOrder({ ep_key: '990000001', price: '0' }), ctOrder({ ep_key: '990000002' }), ctOrder({ ep_key: '990000003', ct_order: 'CT Knee' })],
  });
  const eps = plain(G.ctBuildEpisodes_(d));
  assert.equal(eps[0].zero_price, true);
  assert.equal(eps[0].cost_missing, false);
  assert.equal(eps[1].zero_price, false);
  assert.equal(eps[2].cost_missing, true);
  assert.equal(eps[2].ct_cost, 0);
  assert.equal(eps[2].items[0].cost, null);
});

test('summary: months sorted, by_order uses Σ qty and the latest unit cost, statuses has all 7 keys', () => {
  const costs = [{ ct_order: 'CT Brain', cost: '1000', from_date: '' }, { ct_order: 'CT  Brain', cost: '1200', from_date: '2026-11-01' }, { ct_order: 'CT Knee', cost: '300', from_date: '' }];
  const d = data({
    costs,
    orders: [
      ctOrder({ ep_key: '990000001', ct_date: '2026-11-05', qty: '2', billed: '100' }),
      ctOrder({ ep_key: '990000002', ct_date: '2026-10-05', ct_order: 'CT  Brain', billed: '50' }),
      ctOrder({ ep_key: '990000003', ct_date: '2026-10-07', ct_order: 'CT Knee', billed: '20' }),
    ],
  });
  const eps = G.ctBuildEpisodes_(d);
  const s = plain(G.ctSummarize_(eps, G.ctCostsIndex_(costs)));
  assert.deepEqual(s.months.map((m) => m.month), ['2026-10', '2026-11']);
  assert.equal(s.months[0].ct_n, 2);
  assert.equal(s.months[1].cost, 2400);
  const brain = s.by_order.find((r) => r.ct_order === 'CT Brain');
  assert.equal(brain.n, 3);
  assert.equal(brain.unit_cost, 1200);
  assert.equal(brain.cost, 3400);
  assert.equal(brain.billed, 150);
  assert.equal(s.by_order[0].ct_order, 'CT Brain');
  assert.deepEqual(Object.keys(s.statuses), STATUSES);
  assert.equal(s.statuses.NOT_FOUND, 3);
  assert.equal(s.kpi.items, 3);
  assert.equal(s.kpi.ep_n, 3);
  assert.equal(s.kpi.ct_n, 4);
  assert.equal(s.kpi.billed, 170);
});
