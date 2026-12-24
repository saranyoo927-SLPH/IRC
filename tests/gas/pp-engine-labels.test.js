// Rows the engine makes itself (logical rows of a validated basket, composite virtual components, family-planning split
// halves) came with the legacy Sheets-era labels ('ฝากครรภ์', 'ฝากครรภ์(30011)', 'วางแผนครอบครัว', and service names
// that are not price names). The HOSxP registry labels its rows with the PRICES category and name, so a sync gives the
// engine's own rows the category and name of their PRICES row too. The legacy parity runs keep the old labels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { PP_FIXED_NOW_ISO, withKeys } from '../helpers/pp.js';
import { ppFake, ppSlotReaders, svcKeyOf } from '../helpers/pp-data.js';
import { PP_SCENARIOS } from '../fixtures/pp/scenarios.js';
import { PP_VISIT, PP_PEOPLE, stmOf } from '../fixtures/pp/visits.js';

process.env.TZ = 'Asia/Bangkok';

const { ctx: G, ev } = loadGas();
const PPFS = plain(ev('PP_PPFS_2569_'));
const NOW = Date.parse(PP_FIXED_NOW_ISO);
const clone = (x) => JSON.parse(JSON.stringify(x));
const SC = Object.fromEntries(PP_SCENARIOS.map((sc) => [sc.id, sc]));
const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const price = (code) => PPFS.find((p) => p.code === code);
const ANC_CAT = norm(price('PPFS-001').category);

const keyedAnc = () => ({ ...SC['paid-single'].services[0], _key: 'K-ANC' });
const ancStm = (pp) => ({ ...SC['paid-single'].stm[0], pp_paid: pp, total_paid: pp, seq: '' });
const run = (services, statements, over = {}) => G.ppRunEngine_({
  fy: 2569, nowMs: NOW, services, statements, prices: clone(PPFS), verifications: [], patterns: [], ...over,
});
const labels = (rows) => plain(rows.map((r) => [norm(r.fund_sub), norm(r.source_sheet), r.service_type]));

test('labelByPrice: validated-basket logical rows take the category and name of their PRICES row', () => {
  // ANC care with REP; the Statement pays 1,360 = care 360 + ultrasound 400 + lab 600: two logical rows.
  const on = run([keyedAnc()], [ancStm(1360)], { labelByPrice: true }).recon.filter((r) => r._derivedFromValidatedBasket);
  assert.deepEqual(labels(on).sort(), [
    [ANC_CAT, ANC_CAT, price('PPFS-002').name],
    [ANC_CAT, ANC_CAT, price('PPFS-004').name],
  ].sort());
  // Without the option (the legacy parity runs) the labels stay as the legacy engine wrote them.
  const off = run([keyedAnc()], [ancStm(1360)]).recon.filter((r) => r._derivedFromValidatedBasket);
  assert.ok(off.length === 2 && off.every((r) => r.fund_sub === 'ฝากครรภ์'), JSON.stringify(labels(off)));
});

test('labelByPrice: a composite virtual component takes its PRICES row, found by the rule\'s price code', () => {
  // 960 = lab 600 + care 360: lab materialized from the ANC row (legacy fund 'ฝากครรภ์(30011)').
  const lab1 = run([keyedAnc()], [ancStm(960)], { labelByPrice: true }).recon.filter((r) => r._derivedFromCompositeClaim);
  assert.deepEqual(labels(lab1), [[ANC_CAT, ANC_CAT, price('PPFS-002').name]]);
  // 550 = lab 2 (30013) 190 + care 360. The rule's official-name pattern does not match the price name 'แล็บ2',
  // so the row is bound by the rule's price code, not by name.
  const lab2 = run([keyedAnc()], [ancStm(550)], { labelByPrice: true }).recon.filter((r) => r._derivedFromCompositeClaim);
  assert.deepEqual(labels(lab2), [[ANC_CAT, ANC_CAT, price('PPFS-003').name]]);
});

test('labelByPrice: family-planning split halves take the insert and removal PRICES rows', () => {
  const services = withKeys(clone(SC['basket-implant-2500'].services));
  const halves = run(services, clone(SC['basket-implant-2500'].stm), { labelByPrice: true }).recon.filter((r) => r._fx === 'bi-fp');
  const FP = norm(price('PPFS-034').category);
  assert.deepEqual(labels(halves), [[FP, FP, price('PPFS-034').name], [FP, FP, price('PPFS-035').name]]);
});

test('labelByPrice: registry rows keep their own labels', () => {
  const reg = { ...keyedAnc(), price_code: 'PPFS-001', fund_sub: 'หมวดของทะเบียน', source_sheet: 'หมวดของทะเบียน', service_type: 'ชื่อของทะเบียน' };
  const row = run([reg], [ancStm(360)], { labelByPrice: true }).recon.find((r) => r._key === 'K-ANC');
  assert.deepEqual(labels([row]), [['หมวดของทะเบียน', 'หมวดของทะเบียน', 'ชื่อของทะเบียน']]);
});

test('sync: rows the engine recovers from a registry ANC visit sit in the ANC category under price names', () => {
  // A's ANC visit with a REP; its Statement row pays 1,360 = care 360 + ultrasound 400 + lab 600.
  const visit = { ...PP_VISIT.paid, date: '2026-03-10', vn: 'V-LBL-1', rep: '690000201', seq: '', visit_key: PP_VISIT.paid.hn + '|2026-03-10|0900' };
  const f = ppFake(G, { visits: [visit], stm: [stmOf(PP_PEOPLE.A, '2026-03-10', '690000201', '710201', 1360)] });
  const { live, agg } = ppSlotReaders(G);
  const s = plain(G.ppSync_(f.svc, 2569, { trigger: 'manual', username: 'admin1' }));
  assert.equal(s.status || s.state || 'ok', 'ok', JSON.stringify(s));
  const anchor = svcKeyOf(visit, 'PPFS-001');
  const rows = live(f, 'SVC').filter((r) => r.svc_key === anchor || r.svc_key.startsWith(anchor + '>'));
  assert.ok(rows.length >= 3, JSON.stringify(rows.map((r) => [r.svc_key, r.fund, r.service])));
  assert.ok(rows.every((r) => norm(r.fund) === ANC_CAT), JSON.stringify(rows.map((r) => [r.fund, r.service])));
  assert.deepEqual(rows.map((r) => r.service).sort(), [price('PPFS-001').name, price('PPFS-002').name, price('PPFS-004').name].sort());
  // The dashboard: one ANC category row with all 1,360, no legacy-named row.
  const funds = agg(f, 'funds');
  assert.deepEqual(funds.map((x) => norm(x.fund)), [ANC_CAT]);
  assert.equal(funds[0].paid, 1360);
  assert.ok(agg(f, 'services').every((x) => PPFS.some((p) => p.name === x.service)), JSON.stringify(agg(f, 'services').map((x) => x.service)));
});
