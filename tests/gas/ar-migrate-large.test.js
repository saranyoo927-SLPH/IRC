import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { seedAr } from '../helpers/ar.js';

// The one-time register move takes more rows than a monthly import, and writes them within one Apps Script run.
// Synthetic rows only: HN starts with 99, no 13-digit numbers.
const { ctx: G } = loadGas();
const REG = 'OPD_UC';
const UC = 'UC ใน จังหวัด';

function fake() {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  seedAr(f, { mapping: [{ right_name: UC, group: 'UC', ar_account: '1102', rev_account: '4101' }] }, REG);
  // counts store calls per sheet, as makeSheetStore_ would make them
  const calls = [];
  const store = f.svc.store;
  f.svc.store = (db) => {
    const s = store(db);
    if (db !== 'ar:' + REG) return s;
    return { ...s,
      read: (n) => { calls.push(['read', n]); return s.read(n); },
      append: (n, rows) => { calls.push(['append', n, rows.length]); return s.append(n, rows); },
    };
  };
  return { f, calls, tok: loginAs(f, G, 'ADMIN') };
}
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r.error)); return r.data; };
const api = (x, action, p) => call(x.f, G, x.tok, action, { reg: REG, ...p });
const begin = (x, kind, rowCount, meta) => api(x, 'ar.import.begin', { kind, fileNames: ['old.xlsx'], rowCount, meta });
const row = (i) => {
  const hn = '99' + String(i).padStart(5, '0');
  return { key: `${hn}|2026-11-05|0830`, vn: '', hn, name: '', service_date: '2026-11-05', right_name: UC, origin_right: UC, kind: 'MAIN',
    setup_amount: 10, gross_amount: '', adj_amount: 0, comp: 4, refs: 'R1', received_date: '', receipt_no: '' };
};

test('begin: the register move takes up to 60,000 rows, the monthly imports still 30,000', () => {
  const x = fake();
  ok(begin(x, 'MIGRATE', 60000));
  const over = begin(x, 'MIGRATE', 60001);
  assert.deepEqual([over.ok, over.error.code, over.error.message], [false, 'INVALID_INPUT', 'จำนวนแถวต้องอยู่ระหว่าง 1 ถึง 60000']);
  for (const [kind, meta] of [['SETUP'], ['REP', { payer: 'UC', template: '' }]]) {
    ok(begin(x, kind, 30000, meta));
    const r = begin(x, kind, 30001, meta);
    assert.deepEqual([kind, r.ok, r.error.message], [kind, false, 'จำนวนแถวต้องอยู่ระหว่าง 1 ถึง 30000']);
  }
});

test('MIGRATE commit: a big register is written in parts, complete and in order, and STAGE is read once', () => {
  const x = fake();
  const n = 5200;
  const { importId } = ok(begin(x, 'MIGRATE', n));
  for (let seq = 0; seq * 500 < n; seq++) {
    ok(api(x, 'ar.import.chunk', { importId, seq, rows: Array.from({ length: Math.min(500, n - seq * 500) }, (_, k) => row(seq * 500 + k)) }));
  }
  assert.equal(ok(api(x, 'ar.import.preview', { importId })).total, n);
  x.calls.length = 0;
  assert.deepEqual(ok(api(x, 'ar.import.commit', { importId })), { cases: n, results: n, refs: 1, capacityWarn: false });
  const sizes = (sheet) => x.calls.filter((c) => c[0] === 'append' && c[1] === sheet).map((c) => c[2]);
  assert.deepEqual([sizes('CASES'), sizes('RESULTS'), sizes('REFS')], [[5000, 200], [5000, 200], [1]]);
  assert.equal(x.calls.filter((c) => c[0] === 'read' && c[1] === 'STAGE').length, 1);
  const db = x.f.sheets['ar:' + REG];
  assert.deepEqual(db.CASES.map((c) => c.case_key), Array.from({ length: n }, (_, i) => row(i).key));
  assert.equal(db.STAGE.length, 0);
});

test('commit clears only its own STAGE rows', () => {
  const x = fake();
  const { importId } = ok(begin(x, 'MIGRATE', 1));
  ok(api(x, 'ar.import.chunk', { importId, seq: 0, rows: [row(1)] }));
  const other = { import_id: 'other', seq: '0', i: '0', data: '{}' };
  x.f.sheets['ar:' + REG].STAGE.unshift(other);
  ok(api(x, 'ar.import.commit', { importId }));
  assert.deepEqual(x.f.sheets['ar:' + REG].STAGE, [other]);
});
