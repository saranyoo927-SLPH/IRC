// Reduces one engine run to the fields the port must reproduce exactly.
// E = { state, effectiveClaimREP, effectiveClaimSEQ, exceptionExpectedAmount } from the legacy engine or the port.
// exceptions = buildExceptionItems() of the same run.
const money = (n) => (n === null || n === undefined || n === '' ? 0 : Math.round(Number(n) * 100) / 100);
const byKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Fixture rows carry _fx. A registry row split by the family-planning guard keeps the _fx of its source row,
// so its code is appended; rows the engine creates on its own have no _fx and are named by their row label.
function serviceFx(r) {
  if (r._derivedFromDirectServiceEvidence) return r._fx + '>' + r._officialServiceCode;
  return r._fx ?? 'derived:' + r.row;
}

// Exception types raised per Statement row; the rest are raised per service.
const STATEMENT_OF = {
  'rep-confirmed': (src) => src._repGroupStatement,
  ambiguous: (src) => src._ambiguityStatement,
  residual: (src) => src,
  'statement-unmatched': (src) => src,
};

export function ppSnapshot(E, exceptions) {
  const services = (E.state.recon || []).map((r) => ({
    fx: serviceFx(r),
    status: r.matchStatus,
    expected: money(E.exceptionExpectedAmount(r)),
    paid: money(r.paid),
    rep: String(E.effectiveClaimREP(r) || ''),
    seq: String(E.effectiveClaimSEQ(r) || ''),
    alloc: (r.claims || []).map((c) => [c._fx, money(c.allocatedPP)]),
  }));
  const excs = (exceptions || []).map((e) => ({
    fx: STATEMENT_OF[e.type] ? STATEMENT_OF[e.type](e.source)._fx : serviceFx(e.source),
    type: e.type,
    score: e.score,
    level: e.priority,
    risk: money(e.financialRisk),
    review: money(e.reviewAmount),
  }));
  services.sort((a, b) => byKey(a.fx, b.fx));
  excs.sort((a, b) => byKey(a.fx, b.fx) || byKey(a.type, b.type));
  return JSON.parse(JSON.stringify({ services, exceptions: excs }));
}
