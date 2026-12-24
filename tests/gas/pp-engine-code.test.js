import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { PP_FIXED_NOW_ISO } from '../helpers/pp.js';

const { ev } = loadGas();
const G = Object.fromEntries(['ppRunEngine_', 'ppEngineBuild_', 'ppSummarize_'].map((n) => [n, ev(n)]));
const PPFS = plain(ev('PP_PPFS_2569_'));
const NOW = Date.parse(PP_FIXED_NOW_ISO);
const rateOf = (code) => PPFS.find((p) => p.code === code).rate;

let n = 0;
// A service shaped like the ones Task 8 builds from registry items. Text fields say nothing about the price.
const svc = (over) => {
  n++;
  return {
    row: n, date: '2025-10-01', time: '08:00', hn: '99000' + String(1000 + n), cid: '9900' + String(10000000 + n), name: 'ทดสอบ ระบบ',
    fund_sub: 'อะไรก็ได้', right_main: 'UCS', right_sub: '', rep_ref: '', seq: '', ppfs: '', items: [], service_type: 'อะไรก็ได้',
    source_sheet: 'อะไรก็ได้', claim_expected: 0, claim_reference: '', item_detail: 'อะไรก็ได้', aux_service_text: '',
    qty: 1, _key: 'K' + n, ...over,
  };
};
const stm = (s, paid, over) => ({
  file: 'f', sheet: 's', type: 'OP', rep: '69000' + String(100 + s.row), tran: String(s.row), hn: s.hn, cid: s.cid, name: s.name,
  date: s.date, maininscl: 'UCS', pp_paid: paid, total_paid: paid, source: 'x', seq: '', ...over,
});
const run = (services, statements = [], prices = PPFS) => G.ppRunEngine_({
  fy: 2569, nowMs: NOW, services, statements, prices: JSON.parse(JSON.stringify(prices)), verifications: [], patterns: [],
});

test('price_code picks the price row and rule, not the text', () => {
  const s = svc({ price_code: 'PPFS-062' });
  const out = run([s]);
  const r = out.recon[0];
  assert.equal(r.expected, rateOf('PPFS-062'));
  assert.equal(r.expected, 40);
  assert.equal(r.priceRule, 'FPG_40');
  assert.equal(r.matchStatus, 'unpaid');
  assert.ok(out.exceptions.some((e) => e.type === 'unpaid'));
});

test('price_code missing from PRICES → no price', () => {
  const s = svc({ price_code: 'PPFS-062' });
  const out = run([s], [], PPFS.filter((p) => p.code !== 'PPFS-062'));
  const r = out.recon[0];
  assert.equal(r.expected, null);
  assert.equal(r.officialPrice, null);
  assert.equal(plain(out.E.bestOfficialPriceForService(out.recon[0])), null);
  assert.equal(out.E.deterministicOfficialPriceForService(s), null);
  assert.equal(r.expectedSource, 'ไม่พบรหัสราคา');
  assert.deepEqual(plain(r.priceMissing), ['PPFS-062']);
  // Its price job: an unpaid job of the same service outranks it and keeps it as a secondary type.
  const job = plain(out.exceptions.find((e) => e.serviceId === r._id));
  assert.equal(job.type, 'unpaid');
  assert.ok(job.secondaryTypes.includes('price-mismatch'), JSON.stringify(job.secondaryTypes));
  // a zero rate is no price either
  const z = run([svc({ price_code: 'PPFS-062' })], [], PPFS.map((p) => (p.code === 'PPFS-062' ? { ...p, rate: 0 } : p)));
  assert.equal(z.recon[0].expected, null);
});

test('PPFS-005 binds to DENTAL_CLEANING_500, the one rule a 500-baht dental Statement label finds', () => {
  const s = svc({ price_code: 'PPFS-005' });
  const E = run([s], [], PPFS).E;
  assert.equal(E.deterministicOfficialPriceForService(s)._deterministicRule, 'DENTAL_CLEANING_500');
  assert.equal(E.uniqueAliasRuleForVirtual({ label: 'ตรวจและทำความสะอาดฟัน', amount: 500 }).id, 'DENTAL_CLEANING_500');
});

test('price_code ignores the source of the price row and returns the full price shape', () => {
  const s = svc({ price_code: 'PPFS-062' });
  const E = run([s], [], PPFS.map((p) => (p.code === 'PPFS-062' ? { ...p, source: 'seed' } : p))).E;
  const p = plain(E.deterministicOfficialPriceForService(s));
  assert.equal(p.rate, 40);
  assert.equal(p._matchScore, 200);
  assert.equal(p._deterministicRule, 'FPG_40');
  assert.equal(p._canonicalFund, p.category);
  assert.equal(p._canonicalService, p.name);
  assert.equal(plain(E.bestOfficialPriceForService(s))._deterministicRule, 'FPG_40');
});

test('pills qty 3 at PPFS-030 → expected 120', () => {
  const s = svc({ price_code: 'PPFS-030', qty: 3 });
  const out = run([s]);
  assert.equal(rateOf('PPFS-030'), 40);
  assert.equal(out.recon[0].expected, 120);
});

test('ineligible service without Statement: status ineligible, expected 0, no job', () => {
  const s = svc({ price_code: 'PPFS-062', ineligible: true, ineligible_reason: 'อายุต่ำกว่าเกณฑ์' });
  const out = run([s]);
  const r = out.recon[0];
  assert.equal(r.expected, 0);
  assert.equal(r.matchStatus, 'ineligible');
  assert.equal(r.ineligible_reason, 'อายุต่ำกว่าเกณฑ์');
  assert.equal(out.exceptions.length, 0);
});

test('ineligible service paid by Statement at its price: status paid-ineligible, paid set, no statement-unmatched', () => {
  const s = svc({ price_code: 'PPFS-062', ineligible: true, ineligible_reason: 'อายุต่ำกว่าเกณฑ์' });
  const out = run([s], [stm(s, 40)]);
  const r = out.recon[0];
  assert.equal(r.paid, 40);
  assert.equal(r.expected, 0);
  assert.equal(r.matchStatus, 'paid-ineligible');
  assert.equal(r.ineligible_reason, 'อายุต่ำกว่าเกณฑ์');
  assert.deepEqual(plain(out.E.state.unmatchedSTM), []);
  assert.equal(out.exceptions.length, 0);
});

test('postpartum basket 285 still pays PPFS-027 + PPFS-028 on one date', () => {
  // Registry items of one visit differ in their item text, so the source duplicate guard keeps both.
  const a = svc({ price_code: 'PPFS-027', hn: '990009001', cid: '99000900100', item_detail: 'รายการ ก', service_type: 'รายการ ก' });
  const b = svc({ price_code: 'PPFS-028', hn: '990009001', cid: '99000900100', item_detail: 'รายการ ข', service_type: 'รายการ ข' });
  const out = run([a, b], [stm(a, 285)]);
  assert.equal(rateOf('PPFS-027') + rateOf('PPFS-028'), 285);
  assert.deepEqual(plain(out.recon.map((r) => r.matchStatus)), ['paid', 'paid']);
  assert.deepEqual(plain(out.recon.map((r) => r.paid)), [rateOf('PPFS-027'), rateOf('PPFS-028')]);
  assert.deepEqual(plain(out.E.state.unmatchedSTM), []);
});

test('matchRate ignores ineligible rows; services rows count ineligible', () => {
  const paidSvc = svc({ price_code: 'PPFS-062' });
  const unpaidSvc = svc({ price_code: 'PPFS-062' });
  const inel = svc({ price_code: 'PPFS-062', ineligible: true, ineligible_reason: 'x' });
  const inelPaid = svc({ price_code: 'PPFS-062', ineligible: true, ineligible_reason: 'x' });
  const out = run([paidSvc, unpaidSvc, inel, inelPaid], [stm(paidSvc, 40), stm(inelPaid, 40)]);
  const s = plain(G.ppSummarize_(out.E, out.exceptions, 2569));
  assert.equal(s.cards.matchRate, 50);
  const row = s.services.find((v) => v.service === 'อะไรก็ได้');
  assert.equal(row.count, 4);
  assert.equal(row.ineligible, 2);
  // the service's rate leaves its ineligible rows out too: 1 matched of 2 counted
  assert.equal(row.rate, 50);
  // a run with only ineligible rows has no rate to show
  const only = run([svc({ price_code: 'PPFS-062', ineligible: true, ineligible_reason: 'x' })]);
  assert.equal(plain(G.ppSummarize_(only.E, only.exceptions, 2569)).cards.matchRate, 0);
});

test('a service with one matched row and one over-limit row has rate 100, ineligible 1', () => {
  const ok = svc({ price_code: 'PPFS-062' });
  const over = svc({ price_code: 'PPFS-062', ineligible: true, ineligible_reason: 'นับไปแล้ว' });
  const out = run([ok, over], [stm(ok, 40)]);
  const s = plain(G.ppSummarize_(out.E, out.exceptions, 2569));
  const row = s.services.find((v) => v.service === 'อะไรก็ได้');
  assert.deepEqual([row.rate, row.count, row.ineligible], [100, 2, 1]);
  assert.equal(s.cards.matchRate, 100);
});

test('new exception types are known and ranked the same in sync and engine', () => {
  const E = G.ppEngineBuild_({ fy: 2569, nowMs: NOW, prices: [] });
  const m = plain(E.EXCEPTION_META);
  assert.equal(m['ktb-missing'].label, 'ยังไม่พบใน KTB');
  assert.equal(m['ktb-missing'].short, 'ยังไม่พบ KTB');
  assert.equal(m['ktb-missing'].base, 85);
  assert.equal(m['ktb-missing'].action, 'ตรวจว่าส่งเบิกผ่าน Krungthai Digital Health แล้วหรือยัง และนำเข้า REP DKTP ล่าสุดที่ Seamless For DMIS');
  assert.equal(m['pp-candidate'].label, 'อาจตกหล่นจาก PP Fee schedule');
  assert.equal(m['pp-candidate'].short, 'อาจตกหล่น');
  assert.equal(m['pp-candidate'].base, 50);
  assert.equal(m['pp-candidate'].action, 'ตรวจเวชระเบียนว่าเป็นบริการ PP หรือไม่ ถ้าใช่ ให้แก้ PP Fee schedule ใน HOSxP แล้วนำเข้าไฟล์เดือนนั้นใหม่');
  ['ktb-missing', 'pp-candidate'].forEach((k) => ['css', 'desc'].forEach((f) => assert.ok(m[k][f], k + '.' + f)));
  const rank = plain(ev('PP_SYNC_TYPE_RANK'));
  assert.equal(rank['ktb-missing'], 70);
  assert.equal(rank['pp-candidate'], 40);
  // Same ranking in the engine: when two jobs share a service, the higher rank wins. Both new types lose to unpaid (72)
  // and beat price-mismatch (50) only for ktb-missing.
  assert.ok(rank['ktb-missing'] < rank.unpaid && rank['ktb-missing'] > rank['price-mismatch']);
  assert.ok(rank['pp-candidate'] < rank['price-mismatch']);
});

test('a fund with only an ineligible unpaid row is not flagged and has no counts', () => {
  const out = run([svc({ price_code: 'PPFS-062', ineligible: true, ineligible_reason: 'x' })]);
  assert.equal(out.recon[0].matchStatus, 'ineligible');
  assert.deepEqual(plain(out.E.aggregateFundPortfolio('')), []);
  const ok = svc({ price_code: 'PPFS-062', fund_sub: 'กองอื่น', service_type: 'กองอื่น', source_sheet: 'กองอื่น' });
  const mixed = run([svc({ price_code: 'PPFS-062', ineligible: true, ineligible_reason: 'x' }), ok], [stm(ok, 40)]);
  const funds = plain(mixed.E.aggregateFundPortfolio(''));
  assert.equal(funds.length, 1);
  assert.equal(funds[0].count, 1);
  assert.equal(funds[0].status.unpaid, 0);
  assert.equal(funds[0].health, 'good');
});

test('registry services with the same text but different _key both survive the duplicate guard', () => {
  const base = { hn: '990009100', cid: '99000910000', item_detail: 'รายการเดียวกัน', service_type: 'รายการเดียวกัน', price_code: 'PPFS-062' };
  const out = run([svc({ ...base, _key: 'DUP-A' }), svc({ ...base, _key: 'DUP-B' })]);
  assert.equal(out.recon.length, 2);
  assert.deepEqual(plain(out.recon.map((r) => r._key)).sort(), ['DUP-A', 'DUP-B']);
});

test('registry services with the same _key merge into one', () => {
  const base = { hn: '990009100', cid: '99000910000', item_detail: 'รายการเดียวกัน', service_type: 'รายการเดียวกัน', price_code: 'PPFS-062' };
  assert.equal(run([svc({ ...base, _key: 'DUP-A' }), svc({ ...base, _key: 'DUP-A' })]).recon.length, 1);
});
