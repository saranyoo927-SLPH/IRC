// Shared PP Claim test data. Every identifier here is synthetic: HNs start with 99, ID numbers are at most 9 digits.
import assert from 'node:assert/strict';

export const PP_FIXED_NOW_ISO = '2026-12-15T10:00:00+07:00';

// HN ×3, ID number ×2, name ×3. assertNoPpPii fails when any of them shows up.
export const PP_PII = ['990000301', '990000302', '990000303', '99003011', '99003012', 'สมปอง ทดสอบ', 'มาลี ตัวอย่าง', 'จันทร์เพ็ญ สมมติ'];

export function assertNoPpPii(value) {
  const json = JSON.stringify(value);
  PP_PII.forEach((p) => {
    if (json.includes(p)) throw new Error('PII found in output: ' + p.slice(0, 2) + '***');
  });
}

// Keys rows with the production rule (ppAssignServiceKeys_). Works on copies, so shared fixture rows stay untouched.
// G = { ppAssignServiceKeys_ }.
export function withKeys(G, rows) {
  return G.ppAssignServiceKeys_(rows.map((r) => ({ ...r })));
}

// Header rows as the hospital's files have them. A registry tab is read with the Task 9 service parser; a Statement
// detail tab has REP/TRAN_ID/HN/PID/name/date/MAININSCL up front, PP(AI) in column AI, the total in AL and SEQ in AM.
export const PP_SVC_TAB_HEAD = ['VN', 'HN', 'CID', 'ชื่อผู้ป่วย', 'วันที่ตรวจ', 'เวลา', 'เลขที่หนังสือ', 'SEQ', 'เรียกเก็บ', 'ชื่อรายการ'];
const STM_COLS = { rep: 0, tran: 2, hn: 3, cid: 5, name: 6, date: 7, maininscl: 9, pp_paid: 34, total_paid: 37, seq: 38 };
const STM_HEAD_AT = { rep: 'REP', tran: 'TRAN_ID', hn: 'HN', cid: 'PID', name: 'ชื่อ-สกุล', date: 'วันเข้ารักษา', maininscl: 'MAININSCL', pp_paid: 'PP', total_paid: 'ยอดชดเชยทั้งสิ้น', seq: 'SEQ' };
const STM_WIDTH = 42; // A:AP

// 2025-11-03 → '03/11/2568', the way the files show a date.
const beDate = (iso) => {
  const [y, m, d] = String(iso || '').split('-');
  return iso ? d + '/' + m + '/' + (Number(y) + 543) : '';
};
const cell = (v) => (v === null || v === undefined ? '' : String(v));

// Scenario rows back into a SourceFile ({ title, tabs: [{ title, values, rowCount, colCount }] }) the Task 9 parsers
// read again. kind 'service': one tab per source_sheet; kind 'statement': one tab per sheet, file title from the rows.
// Tabs keep the rows' first-seen order. Parsing the result gives back the same rows with HN/CID normalised the way
// the parsers do and `row` = the line in its tab.
export function toTabs(rows, kind, title) {
  const groups = new Map();
  for (const r of rows) {
    const tab = kind === 'service' ? r.source_sheet : r.sheet;
    if (!groups.has(tab)) groups.set(tab, []);
    groups.get(tab).push(r);
  }
  const tabs = [...groups].map(([tab, list]) => {
    let values;
    if (kind === 'service') {
      values = [PP_SVC_TAB_HEAD, ...list.map((r) => [r.claim_reference, r.hn, r.cid, r.name, beDate(r.date), r.time, r.rep_ref, r.seq, r.claim_expected, r.item_detail].map(cell))];
    } else {
      const head = new Array(STM_WIDTH).fill('');
      Object.entries(STM_HEAD_AT).forEach(([k, h]) => { head[STM_COLS[k]] = h; });
      values = [head, ...list.map((x) => {
        const row = new Array(STM_WIDTH).fill('');
        Object.entries(STM_COLS).forEach(([k, i]) => { row[i] = k === 'date' ? beDate(x.date) : cell(x[k]); });
        return row;
      })];
    }
    return { title: tab, values, rowCount: values.length, colCount: kind === 'service' ? PP_SVC_TAB_HEAD.length : STM_WIDTH };
  });
  const fileTitle = title || (kind === 'service' ? 'ทะเบียนบริการ PP ทดสอบ' : (rows[0] && rows[0].file) || 'statement ทดสอบ');
  return { title: fileTitle, tabs };
}

// The human-verified ledger is keyed by legacy hashes. Legacy humanServiceKey hashed its serviceId, which is the
// port's serviceId of the row without _key plus '|' + row; legacy humanStatementId is the same as the port's.
// G = { ppEngineBuild_ }, PPFS = the price table, nowMs = the run's clock.
export function ledgerToVerifications(G, PPFS, nowMs, sc, services) {
  if (!sc.ledger) return [];
  const E = G.ppEngineBuild_({ fy: 2569, nowMs, prices: PPFS });
  E.state.prices = PPFS;
  const legacySvcKey = (s) => 'SVC-' + E.stableHash53(E.serviceId(s) + '|' + s.row);
  return Object.entries(sc.ledger).map(([stmId, d]) => {
    const stm = sc.stm.find((x) => E.humanStatementId(x) === stmId);
    assert.ok(stm, 'ledger statement ' + stmId + ' is not in the scenario');
    return {
      stmKey: E.statementNaturalKey(stm),
      note: d.note,
      alloc: d.allocations.map((a) => {
        const i = sc.services.findIndex((s) => legacySvcKey(s) === a.serviceKey);
        assert.ok(i >= 0, 'ledger service ' + a.serviceKey + ' is not in the scenario');
        const ruleId = E.serviceDeterministicRuleId(services[i]);
        const rate = ruleId ? E.aliasRuleById(ruleId).rate : 0;
        return { svcKey: services[i]._key, qty: rate > 0 ? Math.round(a.amount / rate) : 1, amount: a.amount };
      }),
    };
  });
}
