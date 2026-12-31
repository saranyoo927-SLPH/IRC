import { test } from 'node:test'; import assert from 'node:assert/strict';
import { pullSmt, pullMis, pool, subTargets, ENDPOINTS, MAX_PARALLEL } from '../../web/js/bill/nhso-fetch.js';
import { loadGas } from '../helpers/gas.js';
import { smtRow } from '../fixtures/bill-nhso.js';
const { ctx: G } = loadGas();
const MM = ['10', '11', '12', '01', '02', '03', '04', '05', '06', '07', '08', '09'];
const months = (set = {}) => MM.map((m) => ({ MM: m, CUR_VISIT: set[m]?.[0] ?? 0, CUR_AMT: set[m]?.[1] ?? 0, PREV_AMT: 9 }));
const reply = (o, { ok = true, bom = false } = {}) => ({ ok, status: ok ? 200 : 500, text: async () => (bom ? '\uFEFF' : '') + (typeof o === 'string' ? o : JSON.stringify(o)) });
const smtReply = (rows) => ({ status: 'success', sumAmount: '1,234,500.50', sumWait: '0.00', sumDebt: '0.00', sumTotal: '1,234,500.50', datas: rows });
const siteRow = (o) => ({ ...smtRow({ amount: 1234500.5, total: 1234500.5 }), vndrNo: '0000011069', bankName: 'x', ...o });

test('SMT: one POST for the year up to today; totals with separators; only the listed fields leave', async () => {
  const calls = [];
  const got = await pullSmt(2570, { today: '2026-12-31', doFetch: async (u, o) => { calls.push([u, o]); return reply(smtReply([siteRow()])); } });
  assert.equal(calls.length, 1); assert.equal(calls[0][0], ENDPOINTS.smt); assert.equal(calls[0][1].credentials, 'omit');
  assert.deepEqual(JSON.parse(calls[0][1].body), { vendorSearchConditionCode: '2', vendorId5Digit: '11069', budgetYear: '2570', transferStartDate: '01/10/2569', transferEndDate: '31/12/2569' });
  assert.deepEqual(got.sums, { amount: 1234500.5, wait: 0, debt: 0, total: 1234500.5 });
  assert.deepEqual(Object.keys(got.rows[0]).sort(), Object.keys(smtRow()).sort());
  assert.equal(G.billNhsoSmt_(got, 2570, G.billCodeMap_([])).rows.length, 1);
  await pullSmt(2570, { today: '2027-11-02', doFetch: async (u, o) => { calls.push([u, o]); return reply(smtReply([siteRow()])); } });
  assert.equal(JSON.parse(calls[1][1].body).transferEndDate, '30/09/2570');
});

test('SMT: another hospital, a missing total or an unreadable figure stops the pull', async () => {
  const pull = (r) => pullSmt(2570, { today: '2026-12-31', doFetch: async () => reply(r) });
  await assert.rejects(pull(smtReply([siteRow({ vndrNo: '0000010001' })])), /ไม่ใช่ของโรงพยาบาลนี้/);
  await assert.rejects(pull({ ...smtReply([siteRow()]), sumTotal: undefined }), /เปลี่ยนไป/);
  await assert.rejects(pull({ ...smtReply([siteRow()]), sumTotal: '1,23,4' }), /เปลี่ยนไป/);
  await assert.rejects(pull({ status: 'success' }), /เปลี่ยนไป/);
});

// The MIS sites, made up. over: (body, url) => a reply, or undefined for the default.
function site(over = () => undefined) {
  const calls = []; let live = 0, peak = 0;
  const FUNDS = { 1: [['HC16', 'WALKIN', 1], ['HC16', 'WALKIN_X', 2], ['OPCS', 'OPCS', 40], ['OTCS', 'FPNHSO', 7], ['OPLG', 'OPLG', 0], ['OTSSS_PP', 'PP_ANC_PNC', 5], ['OPKTMN', 'OPKTMN', 3], ['DM04', 'STROKE-DRUG', 6], ['OP01', 'OTHER', 9]],
    2: [['IPCS', 'IPCS', 60], ['IPKTMN', 'IPKTMN', 4], ['DM04SSS', 'IPSTEMISSS', 8]] };
  const answer = (b, u) => {
    if (u.startsWith(ENDPOINTS.performance)) return [{ MONTH_SEND: '202610', NUMALL: u.includes('ptype=1') ? '50' : '9', NOTPASS: '2', C_NOTPASS: 1, OTH_NUMALL: 99 }];
    if (b.part === 'claim') return { data: { claim: { types: Object.fromEntries([1, 2].map((t) => [t, { funds: FUNDS[t].map(([FUND_AF, SUB_FUND, v]) => ({ FUND_AF, SUB_FUND, NAME: 'x', CUR_VISIT: v ? 1 : 0, CUR_AMT: v })) }])) } } };
    if (b.part === 'sub') return { data: { sub: { months: months({ 10: [1, FUNDS[b.ptype].find((f) => f[0] === b.fund && f[1] === b.sub)[2]] }) } } };
    if (b.part === 'herb') return { data: { herb: { monthly: months({ 11: [3, 30] }) } } };
    if (b.part === 'ip_send') return { data: { ip_send: { monthly: MM.map((MM_) => ({ MM: MM_, CUR_CASES: 1, CUR_ADJRW: 1.23456 })) } } };
    if (b.part === 'dmis') return { data: { ckd: { items: [{ SUB_FUND: 'HD', NAME: 'ไต', CUR_VISIT: 2, CUR_AMT: 3000 }, { SUB_FUND: 'NONE', NAME: 'ว่าง', CUR_VISIT: 0, CUR_AMT: 0 }] }, ktp: { items: [] }, moph: { items: [] } } };
    const total = { csmbs: 100, lgo: 0 }[b.report];
    return { data: { report: { monthly: months(total === undefined ? { 10: [1, 11] } : { 10: [2, total] }), items: b.report === 'csmbs' ? [['OPCS', 'OPCS'], ['IPCS', 'IPCS']].map(([FUND_AF, SUB_FUND]) => ({ FUND_AF, SUB_FUND })) : [] } } };
  };
  const doFetch = async (u, o = {}) => {
    const b = o.body ? JSON.parse(o.body) : {};
    calls.push({ u, b }); live++; peak = Math.max(peak, live);
    await new Promise((r) => setImmediate(r));
    live--;
    return over(b, u, calls) ?? reply(answer(b, u), { bom: true });
  };
  return { doFetch, calls, peak: () => peak };
}
const cell = (rows, s, k, m = '10') => rows.find((r) => r.s === s && r.k === k && r.m === m);

test('MIS: every figure lands in its place and the hub accepts the result', async () => {
  const w = site(); const seen = [];
  const rows = await pullMis(2570, { doFetch: w.doFetch, onProgress: (n, all) => seen.push([n, all]) });
  assert.equal(G.billNhsoFigs_(rows).length, rows.length);
  assert.equal(cell(rows, 'op', 'walkin').v, 3); // every WALKIN sub-fund
  assert.deepEqual([cell(rows, 'ofc', 'total').v, cell(rows, 'ofc', 'op').v, cell(rows, 'ofc', 'ip').v], [100, 40, 60]); // FPNHSO is not in the OFC report
  assert.equal(cell(rows, 'other', 'bkk').v, 7); assert.equal(cell(rows, 'anc', 'postnatal').v, 5);
  assert.deepEqual([cell(rows, 'hcDrug', 'stroke').v, cell(rows, 'hcDrug', 'stemi').v], [6, 8]);
  assert.deepEqual([cell(rows, 'op', 'sent').n, cell(rows, 'ip', 'sent').n, cell(rows, 'op', 'failed').n, cell(rows, 'op', 'sent', '11').n], [50, 9, 2, 0]);
  assert.equal(cell(rows, 'op', 'ttm', '11').v, 30); assert.equal(cell(rows, 'ip', 'adjrw').v, 1.2346);
  assert.deepEqual(rows.filter((r) => r.m === '').map((r) => r.k), ['HD']);
  assert.ok(w.peak() <= MAX_PARALLEL); assert.equal(seen.at(-1)[0], seen.at(-1)[1]);
});

test('MIS: only the listed places are asked, and the log is not switched off', async () => {
  const w = site();
  await pullMis(2570, { doFetch: w.doFetch });
  const allowed = [ENDPOINTS.api, ENDPOINTS.dashboard, ENDPOINTS.performance];
  for (const c of w.calls) {
    assert.ok(allowed.includes(c.u.split('?')[0]), c.u);
    assert.ok(!/nolog/.test(c.u + JSON.stringify(c.b)));
    if (c.b.hcode) { assert.equal(c.b.hcode, '11069'); assert.equal(c.b.year, 2027); }
  }
});

test('MIS: a request that fails once is asked again; twice, an error body or a missing month fails the part', async () => {
  let n = 0;
  const once = site((b) => (b.report === 'iron' && n++ === 0 ? reply('', { ok: false }) : undefined));
  assert.equal(cell(await pullMis(2570, { doFetch: once.doFetch }), 'anc', 'iron').v, 11);
  const fails = (over) => assert.rejects(pullMis(2570, { doFetch: site(over).doFetch }), /เว็บ สปสช\. ไม่ตอบหรือตอบไม่ครบ/);
  await fails((b) => (b.report === 'iron' ? reply({ error: 'db down' }) : undefined));
  await fails((b) => (b.report === 'iron' ? reply('<html>') : undefined));
  await fails((b) => (b.report === 'iron' ? reply({ data: { report: { monthly: months().slice(1) } } }) : undefined));
  await assert.rejects(pullMis(2570, { doFetch: site((b) => (b.report === 'iron' ? reply({ data: { report: { monthly: months({ 10: [1, null] }).map((x) => ({ ...x, CUR_AMT: x.MM === '10' ? null : 0 })) } } }) : undefined)).doFetch }), /เปลี่ยนไป/);
});

test('stopping the pull ends it without asking the rest', async () => {
  const stop = new AbortController();
  const w = site((b, u, calls) => { if (calls.length === 6) stop.abort(); if (stop.signal.aborted) throw new Error('aborted'); return undefined; });
  await assert.rejects(pullMis(2570, { doFetch: w.doFetch, signal: stop.signal }), /ยกเลิก/);
  assert.ok(w.calls.length <= 6 + MAX_PARALLEL, String(w.calls.length));
});

test('pool: results keep their order; subTargets leaves unknown funds out', async () => {
  assert.deepEqual(await pool([async () => 1, async () => 2, async () => 3, async () => 4]), [1, 2, 3, 4]);
  assert.deepEqual(subTargets('OP01', 'OP01', '1'), []); assert.deepEqual(subTargets('OTCS', 'PP_ANC_PNC', '1'), [['anc', 'postnatal'], ['ofc', 'op']]);
});

test('MIS: claim counts that are empty, renamed or of another year, and an empty fund list, fail the part', async () => {
  const perf = (rows) => assert.rejects(pullMis(2570, { doFetch: site((b, u) => (u.startsWith(ENDPOINTS.performance) ? reply(rows) : undefined)).doFetch }), /ไม่ตอบ|เปลี่ยนไป/);
  await perf([]); await perf([{ MONTH_SEND: '202610', TOTAL: 5 }]); await perf([{ MONTH_SEND: 'ต.ค.', NUMALL: 5, NOTPASS: 0 }]); await perf([{ MONTH_SEND: '202510', NUMALL: 5, NOTPASS: 0 }]);
  await assert.rejects(pullMis(2570, { doFetch: site((b) => (b.part === 'claim' ? reply({ data: { claim: { types: { 1: { funds: [] }, 2: { funds: [] } } } } }) : undefined)).doFetch }), /ไม่ตอบ/);
});
