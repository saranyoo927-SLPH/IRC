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
    // [Statement fx, amount, method (allocationStatus), rule (basketRule of a basket, bundleRule of a package, else '')]
    alloc: (r.claims || []).map((c) => [c._fx, money(c.allocatedPP), String(c.allocationStatus || ''), String(c.basketRule || c.bundleRule || '')]),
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

// Path of one alloc entry: its method, then '/rule' when a basket or package rule drove it.
const allocPath = ([, , method, rule]) => (rule ? `${method}/${rule}` : String(method));

// What a snapshot misses of a scenario's expect: { status?, path?, exceptionTypes? }. [] when it meets all of it.
export function ppExpectMisses(sc, snap) {
  const out = [];
  const row = (fx) => snap.services.find((r) => r.fx === fx);
  for (const [fx, status] of Object.entries(sc.expect.status || {})) {
    const got = row(fx)?.status;
    if (got !== status) out.push(`${fx}: status ${got ?? '(no row)'}, expected ${status}`);
  }
  for (const [fx, want] of Object.entries(sc.expect.path || {})) {
    const got = (row(fx)?.alloc || []).map(allocPath);
    if (!got.length || got.some((p) => p !== want)) out.push(`${fx}: path ${got.join(', ') || '(none)'}, expected ${want}`);
  }
  for (const [fx, type] of Object.entries(sc.expect.exceptionTypes || {})) {
    if (snap.exceptions.some((e) => e.fx === fx && e.type === type)) continue;
    const has = snap.exceptions.filter((e) => e.fx === fx).map((e) => e.type);
    out.push(`${fx}: no ${type} exception (has ${has.join(', ') || 'none'})`);
  }
  return out;
}

// The fields a legacy fund row (aggregateFundPortfolio) carries that Summary.funds also has; `people` is the legacy peopleCount.
// Money is rounded to satoang and recovery to 4 decimals, so a golden file holds no long digit runs; both sides pass through here.
const round = (n, d) => (n === null || n === undefined ? n : Math.round(Number(n) * 10 ** d) / 10 ** d);
export const pickLegacyFundFields = (f) => ({
  fund: f.fund, count: f.count, people: f.people, registered: round(f.registered, 2), expected: round(f.expected, 2),
  paid: round(f.paid, 2), outstanding: round(f.outstanding, 2), recovery: round(f.recovery, 4),
});
