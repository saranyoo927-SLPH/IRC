import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { loginAs, call } from '../helpers/dmis.js';
import { ctFake } from '../helpers/ct.js';
import { makeCtDev, makeArIpdDev } from '../../scripts/dev-data.mjs';

const { ctx: G, ev } = loadGas();
const TODAY = '2026-12-15';
const ipdAns = makeArIpdDev({ today: TODAY }).registerRows.slice(3).map((r) => String(r[0]).trim()).filter((k) => /^99\d+$/.test(k));

test('makeCtDev: synthetic only (no 13-digit run), every row passes the backend validator, both IP and OP, some legacy', () => {
  const dev = makeCtDev({ ipdAns, today: TODAY });
  assert.match(dev.fileName, /\.xlsx$/);
  assert.ok(dev.rows.length >= 140 && dev.rows.length <= 170, 'about 150 rows, got ' + dev.rows.length);
  assert.doesNotMatch(JSON.stringify(dev.rows), /\d{13}/);
  dev.rows.forEach((r) => { assert.match(r.hn, /^99\d{2,6}$/); assert.match(r.ep, /^99\d+$|^\d{12}$/); });
  const ip = dev.rows.filter((r) => r.type === 'IP');
  const op = dev.rows.filter((r) => r.type === 'OP');
  assert.ok(ip.length > 20 && op.length > 20);
  ip.forEach((r) => assert.ok(r.ep.startsWith('99')));
  assert.ok(ip.some((r) => ipdAns.includes(r.ep)), 'some IP found in the IPD register');
  assert.ok(ip.some((r) => !ipdAns.includes(r.ep)), 'some IP not in the register');
  // OP VNs decode to the row's own date and time (B.E. yymmddhhmmss)
  op.forEach((r) => {
    assert.match(r.ep, /^\d{12}$/);
    assert.equal(r.ep.slice(0, 2), String((Number(r.date.slice(0, 4)) + 543) % 100));
    assert.equal(r.ep.slice(2, 6), r.date.slice(5, 7) + r.date.slice(8, 10));
    assert.equal(r.ep.slice(6, 10), r.time.replace(':', ''));
  });
  const years = new Set(dev.rows.map((r) => r.date.slice(0, 4)));
  assert.ok(years.size >= 2, 'spans the current and the previous fiscal year');
  const legacy = dev.rows.filter((r) => 'comp' in r);
  assert.ok(legacy.length > 5 && legacy.length < dev.rows.length / 2);
  legacy.forEach((r) => ['main_right', 'billing', 'cost', 'total'].forEach((k) => assert.ok(k in r, k)));
  // the real backend validator (not a copy) accepts every row
  const clean = ev('ctValidateRows_')({ fileName: dev.fileName, sheet: 'dev', rows: dev.rows });
  assert.equal(clean.length, dev.rows.length);
  // same seed, same rows
  assert.deepEqual(makeCtDev({ ipdAns, today: TODAY }).rows, dev.rows);
});

test('makeCtDev: imports and syncs through the real actions', () => {
  const dev = makeCtDev({ ipdAns, today: TODAY });
  const f = ctFake({ gas: G });
  const token = loginAs(f, G, 'ADMIN');
  const r = call(f, G, token, 'ct.import.commit', { fileName: dev.fileName, sheet: 'dev', rows: dev.rows });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.data.sync.ok, true);
  const s = call(f, G, token, 'ct.summary', { fy: 'all' });
  assert.equal(s.ok, true, JSON.stringify(s.error));
  assert.ok(s.data.kpi.ct_n > 50);
});
