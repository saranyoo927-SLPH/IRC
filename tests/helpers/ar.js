import { loadGas, plain } from './gas.js';

const { ev } = loadGas();
const SCHEMA_AR = plain(ev('SCHEMA.ar'));

// One row of the legacy IPD dashboard feed (ar.data), as the AR dashboard and IRIS read it: fund, debt, estimate, paid,
// outstanding, set-up month, status, age band and claim status. Shared by the web and hub IRIS tests.
export const arDashRow = (o) => ({ fn: 'UCS', db: 1000, cp: 800, pd: 300, ou: 500, md: '04/2567', st: 'ค้างชำระ', ag: '30 วัน', cl: 'ส่งแล้ว', ...o });

// Synthetic identifiers and names only (HN/AN start with 99). assertNoPii fails when any of them shows up.
export const AR_PII = ['990000101', '990000102', '990000103', '990100201', '990100202', '990100203', 'สมชาย ทดสอบ', 'สมหญิง ตัวอย่าง', 'วิชัย สมมติ'];

const str = (v) => (v === null || v === undefined ? '' : String(v));
const fill = (sheet, row) => Object.fromEntries(SCHEMA_AR[sheet].map((c) => [c, str(row[c])]));

// Writes rows straight into the fake 'ar:<reg>' sheets (IPD unless given); every column not given is ''.
export function seedAr(f, { mapping = [], cases = [], results = [], refs = [], log = [] } = {}, reg = 'IPD') {
  const db = f.sheets['ar:' + reg];
  mapping.forEach((r) => db.MAPPING.push(fill('MAPPING', r)));
  cases.forEach((r) => db.CASES.push(fill('CASES', r)));
  results.forEach((r) => db.RESULTS.push(fill('RESULTS', r)));
  refs.forEach((r) => db.REFS.push(fill('REFS', r)));
  log.forEach((r) => db.LOG.push(fill('LOG', r)));
}

export function assertNoPii(rows) {
  const json = JSON.stringify(rows);
  AR_PII.forEach((p) => {
    if (json.includes(p)) throw new Error('PII found in output: ' + p.slice(0, 2) + '***');
  });
}
