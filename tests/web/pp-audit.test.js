import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { toTabs } from '../helpers/pp.js';
import { PP_SCENARIOS } from '../fixtures/pp/scenarios.js';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const M = await import('../../web/js/pp/audit-model.js');
const { ctx: G, ev } = loadGas();

test('pp audit: normalizeQuery keeps HN and 13-digit CID, drops names', () => {
  const cid = ['12345', '67890', '123'].join('');
  assert.equal(M.normalizeQuery(cid), cid);
  assert.equal(M.normalizeQuery('HN 99-0012'), '990012');
  assert.equal(M.normalizeQuery('123456789'), '123456789');
  assert.equal(M.normalizeQuery('1234567890'), '');
  assert.equal(M.normalizeQuery(cid.slice(0, 12)), '');
  assert.equal(M.normalizeQuery('สมชาย ใจดี'), '');
  assert.equal(M.normalizeQuery(''), '');
  assert.equal(M.normalizeQuery(null), '');
  assert.match(M.QUERY_HINT, /ไม่เกิน 9 หลัก/);
});

test('pp audit: labels for every status and ref source', () => {
  // statuses a real sync produces
  const SVC = 'S1b2C3d4E5f6G7h8I9j0K1l2', STM = 'T1b2C3d4E5f6G7h8I9j0K1l2';
  const svcs = [...new Set(PP_SCENARIOS.flatMap((s) => s.services))], stms = [...new Set(PP_SCENARIOS.flatMap((s) => s.stm))];
  const f = makeFakeSvc({ gas: G, sources: { [SVC]: toTabs(svcs, 'service'), [STM]: toTabs(stms, 'statement') }, props: { PIN_PEPPER: 'pep' } });
  f.svc.store('pp').append('PRICES', G.ppSeedPriceRows_(2569));
  G.ppSetSettings_(f.svc, { 'fy.2569.service_ids': JSON.stringify([SVC]), 'fy.2569.statement_ids': JSON.stringify([STM]) }, 'admin1');
  assert.equal(plain(G.ppSync_(f.svc, 2569, { trigger: 'manual', username: 'admin1' })).status, 'ok');
  const slot = G.ppActiveSlot_(f.svc, 2569).slot;
  const seen = new Set(f.sheets.pp['SVC_2569_' + slot].map((r) => r.status));
  assert.ok(seen.size >= 2);
  for (const s of seen) assert.ok(M.STATUS_LABEL[s], `no label for ${s}`);
  const refs = new Set(f.sheets.pp['SVC_2569_' + slot].map((r) => r.ref_source));
  for (const s of refs) assert.ok(M.REF_SOURCE_LABEL[s], `no label for ref source ${s}`);
  // every matched status plus ambiguous and unpaid
  for (const s of [...plain(ev('PP_MATCHED_STATUSES')), 'ambiguous', 'unpaid']) assert.ok(M.STATUS_LABEL[s], s);
  assert.deepEqual(Object.keys(M.STATUS_LABEL).sort(), [...plain(ev('PP_MATCHED_STATUSES')), 'ambiguous', 'unpaid'].sort());
  assert.deepEqual(M.REF_SOURCE_LABEL, { raw: 'ทะเบียน', sameDay: 'บริการวันเดียวกัน', backfill: 'Statement', none: 'ไม่มี' });
});

test('pp audit: listParams drops empties; csv rows masked, Thai headers, formula-safe', () => {
  assert.deepEqual(M.listParams({ fund: '', month: '', status: '', q: '' }, 2569), { fy: 2569 });
  assert.deepEqual(M.listParams({ fund: 'ANC', month: '2025-11', status: 'paid', q: '990012' }, 2569), { fy: 2569, fund: 'ANC', month: '2025-11', status: 'paid', q: '990012' });
  const row = { date: '2025-11-03', fund: 'ANC', service: '=cmd()', name: '-สม***', hn: '99***1', cid: '1*****9', rep: 'R1', seq: '3', refSource: 'backfill', expected: 360, paid: null, status: 'paid' };
  const [r] = M.csvRows([row]);
  assert.equal(r.length, M.CSV_HEADERS.length);
  assert.ok(M.CSV_HEADERS.every((h) => /[ก-๙]/.test(h)));
  assert.equal(r[M.CSV_HEADERS.indexOf('บริการ')], "'=cmd()");
  assert.equal(r[M.CSV_HEADERS.indexOf('ชื่อ-สกุล')], "'-สม***");
  assert.equal(r[M.CSV_HEADERS.indexOf('เลข HN')], '99***1');
  assert.equal(r[M.CSV_HEADERS.indexOf('ที่มา REP/SEQ')], 'Statement');
  assert.equal(r[M.CSV_HEADERS.indexOf('สถานะ')], 'ได้รับชดเชย');
  assert.equal(M.csvFilename(2569), 'pp-audit-2569.csv');
  // A tab or carriage return in front is quoted too; every cell goes through the shared safeCell.
  const [t] = M.csvRows([{ ...row, service: '\t=cmd()', fund: '\r+1', rep: '@R' }]);
  assert.deepEqual([t[M.CSV_HEADERS.indexOf('บริการ')], t[M.CSV_HEADERS.indexOf('กองทุน')], t[M.CSV_HEADERS.indexOf('เลข REP')]], ["'\t=cmd()", "'\r+1", "'@R"]);
  assert.ok(t.every((c) => typeof c !== 'string' || !/^[=+\-@\t\r]/.test(c)));
});
