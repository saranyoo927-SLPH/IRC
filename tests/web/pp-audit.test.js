import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { seedPpData } from '../helpers/pp-data.js';
import { PP_VISITS, PP_STMROWS } from '../fixtures/pp/visits.js';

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
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  f.svc.store('pp').append('PRICES', G.ppSeedPriceRows_(2569));
  seedPpData(f, G, { visits: PP_VISITS, stm: PP_STMROWS });
  assert.equal(plain(G.ppSync_(f.svc, 2569, { trigger: 'manual', username: 'admin1' })).status, 'ok');
  const slot = G.ppActiveSlot_(f.svc, 2569).slot;
  const seen = new Set(f.sheets.pp['SVC_2569_' + slot].map((r) => r.status));
  assert.ok(seen.size >= 2);
  for (const s of seen) assert.ok(M.STATUS_LABEL[s], `no label for ${s}`);
  const refs = new Set(f.sheets.pp['SVC_2569_' + slot].map((r) => r.ref_source));
  for (const s of refs) assert.ok(M.REF_SOURCE_LABEL[s], `no label for ref source ${s}`);
  // one label per status an SVC row can hold; the Krungthai ones read as the backend writes them
  assert.deepEqual(Object.keys(M.STATUS_LABEL).sort(), plain(ev('PP_SVC_STATUSES')).sort());
  Object.entries(plain(ev('PP_KTB_STATUS_TEXT_'))).forEach(([s, text]) => assert.equal(M.STATUS_LABEL[s], text, s));
  assert.deepEqual([M.STATUS_LABEL.ineligible, M.STATUS_LABEL['paid-ineligible']], ['ไม่ผ่านเกณฑ์', 'ได้เงินแม้เกินเกณฑ์']);
  assert.deepEqual(['ktb-paid', 'ktb-denied', 'ktb-sso', 'ktb-waiting', 'ktb-missing'].map((s) => M.STATUS_LABEL[s]),
    ['จ่ายแล้วทาง KTB', 'KTB ไม่ชดเชย · ติดตามที่ DMIS', 'ประกันสังคมจ่าย (KT099)', 'รอผล KTB', 'ยังไม่พบใน KTB']);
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

test('pp audit: csv has the reason; a KTB row leaves PP(AI) empty (its money is counted in DMIS)', () => {
  const row = { date: '2025-11-03', fund: 'ANC', service: 'FPG', name: 'สม***', hn: '99***1', cid: '1*****9', rep: 'K1', seq: '', refSource: 'none', expected: 40, paid: 40,
    status: 'ktb-paid', reason: '=x', route: 'ktb' };
  const [k, s] = M.csvRows([row, { ...row, route: 'stm', status: 'paid', reason: '' }]);
  const at = (r, h) => r[M.CSV_HEADERS.indexOf(h)];
  assert.equal(M.CSV_HEADERS[M.CSV_HEADERS.length - 1], 'เหตุผล');
  assert.deepEqual([at(k, 'PP(AI) ที่ได้รับ'), at(k, 'สถานะ'), at(k, 'เหตุผล')], ['', 'จ่ายแล้วทาง KTB', "'=x"]);
  assert.deepEqual([at(s, 'PP(AI) ที่ได้รับ'), at(s, 'เหตุผล')], [40, '']);
});

const AV = await import('../../web/js/views/pp-audit.js');
const arow = (o = {}) => ({ id: 's1', date: '2025-11-03', fund: 'ANC', service: 'ฝากครรภ์', name: 'สม***', hn: '99***1', rep: 'R1', seq: '3', refSource: 'backfill',
  expected: 360, paid: 360, status: 'paid', reason: '', route: 'stm', ...o });

test('pp audit: audit row shows reason; ktb-denied links #/dmis/cases', () => {
  const out = AV.rowsHtml([
    arow({ id: 'a', status: 'ineligible', reason: 'อายุไม่อยู่ในเกณฑ์ (35–59 ปี)', expected: 0, paid: 0, route: 'none' }),
    arow({ id: 'b', status: 'ktb-denied', reason: 'KTB ไม่ชดเชย · C01 <b>ไม่มีสิทธิ</b>', service: 'FPG', expected: 40, paid: 0, route: 'ktb' }),
    arow({ id: 'c', status: 'ktb-paid', service: 'FPG', expected: 40, paid: 40, route: 'ktb' }),
    arow({ id: 'd' }),
  ]);
  const heads = [...out.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map((x) => x[1]);
  assert.equal(heads[heads.length - 1], 'เหตุผล');
  const row = (id) => out.split('<tr').find((r) => r.includes(`data-id="${id}"`));
  const tds = (id) => [...row(id).matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((x) => x[1]);
  const reasonAt = heads.indexOf('เหตุผล'), paidAt = heads.indexOf('PP(AI) ที่ได้รับ');
  assert.equal(tds('a')[reasonAt], 'อายุไม่อยู่ในเกณฑ์ (35–59 ปี)');
  assert.ok(row('a').includes('ไม่ผ่านเกณฑ์'));
  assert.ok(tds('b')[reasonAt].includes('&lt;b&gt;ไม่มีสิทธิ&lt;/b&gt;') && !out.includes('<b>ไม่มีสิทธิ'));
  assert.ok(tds('b')[reasonAt].includes('<a href="#/dmis/cases">ติดตามที่ DMIS</a>'));
  assert.equal(out.split('href="#/dmis/cases"').length - 1, 1, 'only the ktb-denied row links to DMIS');
  assert.equal(tds('d')[reasonAt], '—');
  // KTB money is counted in DMIS, so a route-ktb row shows no PP(AI)
  assert.deepEqual([tds('b')[paidAt], tds('c')[paidAt], tds('d')[paidAt]], ['—', '—', '฿360']);
  // the detail of a KTB row says what KTB paid, apart from PP(AI); the reason shows there too
  const det = AV.detailHtml({ ...arow({ status: 'ktb-paid', service: 'FPG', expected: 40, paid: 40, route: 'ktb' }), statements: [], rule: '', refSource: 'none' });
  assert.ok(det.includes('KTB จ่าย ฿40 (นับใน DMIS)') && det.includes('PP(AI) ที่ได้รับ —'));
  const plainDet = AV.detailHtml({ ...arow({ status: 'ineligible', reason: 'ไม่ใช่<คนไทย>', paid: 0, route: 'none' }), statements: [], rule: '', refSource: 'none' });
  assert.ok(!plainDet.includes('KTB จ่าย') && plainDet.includes('ไม่ใช่&lt;คนไทย&gt;') && plainDet.includes('PP(AI) ที่ได้รับ ฿0'));
});

test('pp audit: the KTB money line shows only for money KTB paid', () => {
  const detail = (o) => AV.detailHtml({ ...arow({ service: 'FPG', expected: 40, route: 'ktb', ...o }), statements: [], rule: '', refSource: 'none' });
  const paid = detail({ status: 'ktb-paid', paid: 52.5 });
  assert.ok(paid.includes('KTB จ่าย ฿52.50 (นับใน DMIS)') && paid.includes('PP(AI) ที่ได้รับ —'));
  // a ktb-paid item outside the criteria still got KTB money
  assert.ok(detail({ status: 'ktb-paid', paid: 40, reason: 'อายุไม่อยู่ในเกณฑ์ (35–59 ปี)' }).includes('KTB จ่าย ฿40 (นับใน DMIS)'));
  // no money, or SSO money (KT099 is collected from the SSO, not paid by KTB): the status says what happened
  for (const o of [{ status: 'ktb-waiting', paid: 0 }, { status: 'ktb-missing', paid: 0 }, { status: 'ktb-denied', paid: 0, reason: 'KTB ไม่ชดเชย · C01 x' },
    { status: 'ktb-sso', paid: 0 }, { status: 'ktb-sso', paid: 40 }, { status: 'ineligible', paid: 0, reason: 'ไม่มีเลขบัตร จับคู่ KTB ไม่ได้' },
    { status: 'ktb-paid', paid: 0 }]) {
    const d = detail(o);
    assert.ok(!d.includes('KTB จ่าย'), JSON.stringify(o));
    assert.ok(d.includes('PP(AI) ที่ได้รับ —'), JSON.stringify(o));
  }
});

const { installDom, flush } = await import('../helpers/fake-dom.js');

// Mounts the audit page signed in with caps, the API answered by api; runs fn(dom), then puts the globals back.
async function withAudit(caps, api, fn) {
  const dom = installDom({ caps, api });
  try {
    await AV.mount(dom.root);
    await flush();
    return await fn(dom);
  } finally { dom.uninstall(); }
}

test('pp audit page: the DMIS link of a ktb-denied row opens no service detail; an empty FY links pp.import users to the import hub', async () => {
  const denied = arow({ id: 'b', status: 'ktb-denied', reason: 'KTB ไม่ชดเชย · C01 x', route: 'ktb', paid: 0 });
  await withAudit(['view.individual'], async (a) => {
    if (a === 'pp.services.list') return { rows: [denied], total: 1, page: 1, pages: 1, funds: ['ANC'], months: ['2025-11'], syncedAt: '', syncedBy: '', pageSize: 100 };
    if (a === 'pp.services.get') return { ...denied, statements: [], rule: '', refSource: 'none' };
    throw new Error(`unexpected ${a}`);
  }, async (dom) => {
    dom.root.querySelector('a[href="#/dmis/cases"]').click();
    await flush();
    assert.ok(!dom.calls.some(([a]) => a === 'pp.services.get'));
    dom.root.querySelector('.svc-row td').click();
    await flush();
    assert.ok(dom.calls.some(([a]) => a === 'pp.services.get'));
  });
  const list = await withAudit(['view.individual', 'pp.import'], async (a) => { if (a === 'pp.services.list') return { empty: 'no-data', pageSize: 100 }; throw new Error(`unexpected ${a}`); },
    (dom) => dom.root.querySelector('#a-list').innerHTML);
  assert.ok(list.includes('ยังไม่มีข้อมูลนำเข้าของปีงบ ') && list.includes('href="#/import"') && list.includes('ไปศูนย์นำเข้าไฟล์'));
});

test('pp audit and work pages: an empty FY\'s "ดูปีงบ" button asks the shell for that year', async () => {
  const { bus } = await import('../../web/js/bus.js');
  const WV = await import('../../web/js/views/pp-work.js');
  const asked = [];
  const onAsk = (e) => asked.push(e.detail);
  bus.addEventListener('fy-select', onAsk);
  try {
    for (const [V, action] of [[AV, 'pp.services.list'], [WV, 'pp.work.list']]) {
      const dom = installDom({ caps: ['view.individual'], api: async (a) => { if (a === action) return { empty: 'no-data', pageSize: 100, dataFys: [2569] }; throw new Error(`unexpected ${a}`); } });
      try {
        await V.mount(dom.root);
        await flush();
        // the page shows today's FY (no year picked in this session); 2569 is another one
        dom.root.querySelector('button[data-pp-fy="2569"]').click();
        await flush();
      } finally { dom.uninstall(); }
    }
    assert.deepEqual(asked, [{ fy: 2569, remount: true }, { fy: 2569, remount: true }]);
  } finally { bus.removeEventListener('fy-select', onAsk); }
});
