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
