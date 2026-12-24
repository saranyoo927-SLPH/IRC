import { loadGas, plain } from './gas.js';
import { makeFakeSvc } from './fakes.js';

const { ev } = loadGas();
const SCHEMA_CT = plain(ev('SCHEMA.ct'));

const str = (v) => (v === null || v === undefined ? '' : String(v));
const fill = (sheet, row) => Object.fromEntries(SCHEMA_CT[sheet].map((c) => [c, str(row[c])]));

// A fake service whose script properties say the CT spreadsheet is installed.
export function ctFake(opts = {}) {
  return makeFakeSvc({ ...opts, props: { PIN_PEPPER: 'pep', CT_SPREADSHEET_ID: 'ct-test', ...(opts.props || {}) } });
}

// Writes rows straight into the fake 'ct' sheets; every column not given is ''.
export function seedCt(f, { orders = [], legacy = [], episodes = [], rights = [], costs = [], sync = [] } = {}) {
  const db = f.sheets.ct;
  orders.forEach((r) => db.ORDERS.push(fill('ORDERS', r)));
  legacy.forEach((r) => db.LEGACY.push(fill('LEGACY', r)));
  episodes.forEach((r) => db.EPISODES.push(fill('EPISODES', r)));
  rights.forEach((r) => db.RIGHTS.push(fill('RIGHTS', r)));
  costs.forEach((r) => db.COSTS.push(fill('COSTS', r)));
  sync.forEach((r) => db.SYNC.push(fill('SYNC', r)));
}

// One CT order row with synthetic defaults (HN/AN start with 99).
export function ctOrder(o) {
  return {
    type: 'IP', ep_key: '990000001', hn: '99001', ct_date: '2026-10-05', ct_time: '10:00', ct_order: 'CT Brain',
    qty: '1', price: '3100', billed: '3100', right_name: 'สิทธิ ก', import_id: 'seed', ...o,
  };
}
