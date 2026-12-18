import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeArIpdDev, arIpdDevModel } from '../../scripts/dev-data.mjs';
import { parseMapping, parseRegister } from '../../web/js/ar/migrate-parse.js';
import { toYmd } from '../../web/js/ar/util.js';

const { ev } = loadGas();
const DEF = JSON.parse(JSON.stringify(ev('AR_SETTING_DEFAULTS')));
const TODAY = '2026-12-15';
const OPTS = { crRight: DEF.cr_right, prbRight: DEF.prb_right };

const dev = makeArIpdDev({ today: TODAY });
const model = arIpdDevModel(dev);
const mapping = parseMapping(model);
const reg = parseRegister(model, OPTS);

test('model has the legacy sheet names (trailing space) and parses with the real readers', () => {
  assert.deepEqual(model.sheetNames, ['ทะเบียนคุมลูกหนี้ ', 'MAPPING']);
  assert.equal(mapping.error, undefined);
  assert.equal(reg.error, undefined);
  assert.equal(reg.renamed, 0);
});

test('12 rights in 6 groups; CR and PRB rights are the backend defaults and are mapped', () => {
  assert.equal(mapping.rows.length, 12);
  assert.equal(new Set(mapping.rows.map((r) => r.group)).size, 6);
  const names = mapping.rows.map((r) => r.right_name);
  assert.ok(names.includes(DEF.cr_right));
  assert.ok(names.includes(DEF.prb_right));
});

test('300 cases, synthetic ids only, no 13-digit number anywhere', () => {
  const mains = reg.rows.filter((r) => r.kind === 'MAIN');
  assert.equal(mains.length, 300);
  assert.equal(new Set(mains.map((r) => r.an)).size, 300);
  reg.rows.forEach((r) => {
    assert.match(r.an, /^99\d{5}$/);
    assert.ok(r.hn === '' || /^99\d{4}$/.test(r.hn), 'hn shape');
  });
  assert.ok(mains.every((r) => /^99\d{4}$/.test(r.hn)));
  assert.ok(reg.rows.filter((r) => r.kind === 'CR').every((r) => r.hn === ''));
  assert.ok(reg.rows.some((r) => r.kind === 'MAIN' && r.name.length > 0));
  assert.ok(!/\d{13}/.test(JSON.stringify(dev)));
});

test('every kind is present: MAIN, CR, PRB, EXTRA, รอ REP, REP not received, received', () => {
  const kinds = new Set(reg.rows.map((r) => r.kind));
  ['MAIN', 'CR', 'PRB', 'EXTRA'].forEach((k) => assert.ok(kinds.has(k), k));
  assert.ok(reg.rows.some((r) => r.kind === 'MAIN' && r.refs === ''), 'รอ REP');
  assert.ok(reg.rows.some((r) => r.kind === 'MAIN' && r.refs !== '' && r.receipt_no === ''), 'REP not received');
  assert.ok(reg.rows.some((r) => r.kind === 'MAIN' && r.refs !== '' && r.receipt_no !== ''), 'received');
});

test('real-data key shapes: AN  dd/mm/yyyy, AN-n, and a CR split AN  dd/mm/yyyy-n', () => {
  const keys = dev.registerRows.map((r) => String(r[0]));
  assert.ok(keys.some((k) => /^\d+\s+\d{2}\/\d{2}\/\d{4}$/.test(k)), 'CR key');
  assert.ok(keys.some((k) => /^\d+-\d+$/.test(k)), 'split key');
  assert.ok(keys.some((k) => /^\d+\s+\d{2}\/\d{2}\/\d{4}-\d+$/.test(k)), 'CR split key');
  const crSplit = dev.registerRows.find((r) => /^\d+\s+\d{2}\/\d{2}\/\d{4}-\d+$/.test(String(r[0])));
  assert.equal(crSplit[5], DEF.cr_right);
});

test('date shapes: BE serials, BE text, CE serials with a time fraction; all parse', () => {
  const cells = dev.registerRows.slice(3).map((r) => r[4]).filter((v) => v !== '' && v != null);
  assert.ok(cells.some((v) => typeof v === 'number' && v > 240000), 'BE serial');
  assert.ok(cells.some((v) => typeof v === 'string' && /^\d{2}\/\d{2}\/25\d{2}$/.test(v)), 'BE text');
  assert.ok(cells.some((v) => typeof v === 'number' && v < 100000 && !Number.isInteger(v)), 'CE serial with time');
  assert.ok(reg.rows.every((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.disch_date) && /^\d{4}-\d{2}-\d{2}$/.test(r.admit_date)));
});

test('discharge dates stay within 14 months before the given today, and follow it', () => {
  const lo = toYmd('15/10/2025'.replace('2025', '2568'));
  assert.ok(reg.rows.every((r) => r.disch_date >= lo && r.disch_date <= TODAY), 'range');
  const later = parseRegister(arIpdDevModel(makeArIpdDev({ today: '2027-03-10' })), OPTS);
  assert.ok(later.rows.every((r) => r.disch_date <= '2027-03-10'));
  assert.ok(Math.max(...later.rows.map((r) => Date.parse(r.disch_date))) > Date.parse('2026-12-20'));
});

test('sheet totals follow the legacy formulas: I = G + H, received = net only with a receipt', () => {
  const t = reg.sheetTotals;
  assert.equal(Object.keys(t).length, 6);
  Object.values(t).forEach((g) => {
    assert.ok(g.n > 0);
    assert.ok(Math.abs(g.net - g.received - g.outstanding) < 0.005);
    assert.ok(g.net <= g.due + 0.005);
  });
});

test('deterministic', () => {
  assert.deepEqual(makeArIpdDev({ today: TODAY }), dev);
});
