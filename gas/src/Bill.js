// BILL (NHSO billing) proxy: legacy GET ?action=all&fy=<FY>. The reply is cut down to a field whitelist before it is cached
// or returned, so unknown keys and patient-level rows never leave the hub.

const BILL_FAILED = 'ดึงข้อมูลการเรียกเก็บไม่สำเร็จ';
const BILL_STR_MAX = 200;
const BILL_MONTHS_MAX = 24;
const BILL_ROWS_MAX = 300;
const BILL_CODE_RE = /^[A-Za-z0-9_-]{1,20}$/;
const BILL_BYFUND_MAX = 60;

function billNum_(v) {
  const n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
  return Number.isFinite(n) ? n : 0;
}

function billStr_(v) {
  // C0 controls (except tab, LF, CR) and DEL are illegal in XML 1.0 and would make the Word file unreadable.
  return v === null || v === undefined ? '' : String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, BILL_STR_MAX);
}

function billIsObj_(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// Copies only the named fields: nums coerced to finite numbers, strs to capped strings.
function billPick_(src, nums, strs) {
  const s = billIsObj_(src) ? src : {};
  const out = {};
  (strs || []).forEach(function (k) { out[k] = billStr_(s[k]); });
  (nums || []).forEach(function (k) { out[k] = billNum_(s[k]); });
  return out;
}

function billRows_(v, max, fn) {
  return (Array.isArray(v) ? v : []).filter(billIsObj_).slice(0, max).map(fn);
}

// A section is { summary, <list>... }; null when the upstream did not send an object for it.
function billSection_(src, sumNums, lists) {
  if (!billIsObj_(src)) return null;
  const out = { summary: billIsObj_(src.summary) ? billPick_(src.summary, sumNums) : null };
  Object.keys(lists).forEach(function (name) {
    const def = lists[name];
    out[name] = billRows_(src[name], def.max || BILL_MONTHS_MAX, function (r) { return billPick_(r, def.nums, def.strs); });
  });
  return out;
}

const BILL_MONTH_STR = ['month'];
const BILL_ITEM_STR = ['code', 'name'];
const BILL_OPIP_SUM = ['totalOpCnt', 'totalOpComp', 'totalIpCnt', 'totalIpComp', 'totalAll'];
const BILL_OPIP_MONTH = { months: { nums: ['opCnt', 'opComp', 'ipCnt', 'ipComp', 'total'], strs: ['month'] } };
const BILL_CLAIM_SUM = ['totalComp', 'totalCount', 'totalItems'];

function billClaimItems_() {
  return { items: { max: BILL_ROWS_MAX, nums: ['count', 'comp'], strs: BILL_ITEM_STR } };
}

// Absent stays null (never 0), so the UI can tell "not sent" from zero.
function billNumOrNull_(v) {
  return v === null || v === undefined ? null : billNum_(v);
}

function billByMonthFund_(v) {
  const out = {};
  if (!billIsObj_(v)) return out;
  let n = 0;
  Object.keys(v).forEach(function (k) {
    if (n >= BILL_BYFUND_MAX || !BILL_CODE_RE.test(k)) return;
    out[k] = billNum_(v[k]);
    n++;
  });
  return out;
}

function billSmt_(src) {
  if (!billIsObj_(src)) return null;
  const q = billIsObj_(src.quality) ? src.quality : {};
  return {
    summary: billIsObj_(src.summary)
      ? billPick_(src.summary, ['totalAmount', 'totalNet', 'totalDeferred', 'totalDeducted', 'totalRecords', 'heldPending', 'heldPendingCount', 'heldReleased'])
      : null,
    byFund: billRows_(src.byFund, BILL_ROWS_MAX, function (r) {
      return billPick_(r, ['count', 'amount', 'net', 'totalAmt', 'totalNet', 'records', 'remain'], BILL_ITEM_STR);
    }),
    byMonth: billRows_(src.byMonth, BILL_MONTHS_MAX, function (r) {
      const o = billPick_(r, ['amount', 'deferred', 'deducted', 'remain', 'net'], BILL_MONTH_STR);
      o.byFund = billByMonthFund_(r.byFund);
      return o;
    }),
    // Only counts: the upstream rows may carry patient-level fields.
    quality: {
      duplicateCount: Array.isArray(q.duplicateRows) ? q.duplicateRows.length : 0,
      duplicateNet: billNum_(q.duplicateNet),
      codeFixedCount: Array.isArray(q.codeFixedItems) ? q.codeFixedItems.length : 0,
    },
  };
}

function billOp_(src) {
  const out = billSection_(src, ['totalCases', 'totalPassed', 'totalNotPassed', 'totalOpae', 'totalEr', 'totalUcep', 'totalAmbul', 'totalWalkin', 'totalTtm', 'totalPc', 'totalPros'], {
    months: {
      nums: ['totalCases', 'passed', 'notPassed', 'opaeComp', 'erComp', 'ucepTotal', 'ucepOpComp', 'ucepIpComp', 'ambulComp', 'walkinTotal', 'ttmComp', 'pcTotal', 'prosTotal', 'thalassemia', 'rh'],
      strs: BILL_MONTH_STR,
    },
  });
  if (out && out.summary) {
    // The legacy table falls back to summing thalassemia when totalTlm is absent, so absence must stay visible.
    out.summary.totalTlm = billNumOrNull_(src.summary.totalTlm);
  }
  return out;
}

const BILL_ANC_CNT = ['familyCnt', 'prtCnt', 'ironCnt', 'dentalCnt', 'scanCnt', 'ancCnt', 'labCnt', 'labPreCnt', 'postnatalCnt'];

// Capitation transfers: OP (from SMT) and PP (from the sheet เหมาจ่ายOP) share one shape.
function billFixed_(src) {
  return billIsObj_(src) ? Object.assign(billPick_(src, ['totalIn', 'totalOut', 'net']), {
    items: billRows_(src.items, BILL_ROWS_MAX, function (r) { return billPick_(r, ['amount'], ['month', 'item', 'note']); }),
  }) : null;
}

function billClean_(body) {
  const b = body;
  const out = { timestamp: billStr_(b.timestamp) };
  out.pivot = billIsObj_(b.pivot) ? {
    funds: billRows_(b.pivot.funds, BILL_ROWS_MAX, function (r) { return billPick_(r, ['amount', 'count'], ['name']); }),
    totalAmount: billNum_(b.pivot.totalAmount),
  } : null;
  out.pivotMap = billIsObj_(b.pivotMap) ? {
    mappings: billRows_(b.pivotMap.mappings, BILL_ROWS_MAX, function (r) { return billPick_(r, [], ['shortCode', 'mainFund', 'subFund']); }),
  } : null;
  out.smt = billSmt_(b.smt);
  out.op = billOp_(b.op);
  out.opFixed = billFixed_(b.opFixed);
  out.ppFixed = billFixed_(b.ppFixed);
  out.ip = billSection_(b.ip, ['totalCases', 'totalPassed', 'totalNotPassed', 'totalAdjRW', 'totalCompBefore', 'totalLaborCut', 'totalCompAfter'], {
    months: { nums: ['totalCases', 'passed', 'notPassed', 'pctNotPassed', 'sumAdjRW', 'compBeforeCut', 'laborCut', 'compAfterCut', 'baseRate'], strs: BILL_MONTH_STR },
  });
  out.ipSum = billIsObj_(b.ipSum) ? billPick_(b.ipSum, ['laborCut68', 'laborCutCum', 'laborCutRemain']) : null;
  out.anc = billSection_(b.anc, ['totalFamily', 'totalPrt', 'totalIron', 'totalDental', 'totalScan', 'totalAnc', 'totalLab', 'totalLabPre', 'totalPostnatal', 'totalAll'], {
    months: {
      nums: ['familyComp', 'prtComp', 'ironComp', 'dentalComp', 'scanComp', 'ancComp', 'labComp', 'postnatalComp', 'totalAll'].concat(BILL_ANC_CNT),
      strs: BILL_MONTH_STR,
    },
  });
  out.ofc = billSection_(b.ofc, BILL_OPIP_SUM, BILL_OPIP_MONTH);
  out.lgo = billSection_(b.lgo, BILL_OPIP_SUM, BILL_OPIP_MONTH);
  out.telemed = billSection_(b.telemed, ['totalCount', 'totalComp'], { months: { nums: ['count', 'comp'], strs: BILL_MONTH_STR } });
  out.kidney = billSection_(b.kidney, ['totalComp', 'totalCount'], {
    months: { nums: ['count', 'comp'], strs: BILL_MONTH_STR },
    items: { max: BILL_ROWS_MAX, nums: ['count', 'comp'], strs: BILL_ITEM_STR },
  });
  out.rh = billSection_(b.rh, ['totalComp'], { months: { nums: ['comp'], strs: BILL_MONTH_STR } });
  if (out.rh) out.rh.source = billIsObj_(b.rh) ? billStr_(b.rh.source) : '';
  out.hcDrug = billSection_(b.hcDrug, ['totalAll', 'totalStrokeCnt', 'totalStrokeComp', 'totalStemiCnt', 'totalStemiComp'], {
    months: { nums: ['strokeCnt', 'strokeComp', 'stemiCnt', 'stemiComp', 'total'], strs: BILL_MONTH_STR },
  });
  out.otherFunds = billSection_(b.otherFunds, ['totalSso', 'totalPrb', 'totalBkk', 'totalBmta', 'totalTeacher', 'totalSrt', 'totalAll'], {
    months: { nums: ['sso', 'prb', 'bkk', 'bmta', 'teacher', 'srt', 'total'], strs: BILL_MONTH_STR },
  });
  if (out.otherFunds && out.otherFunds.summary) {
    // Same as totalTlm: the legacy Word report omits these when absent, so absence must stay visible.
    ['totalTeacher', 'totalSrt'].forEach(function (k) {
      out.otherFunds.summary[k] = billNumOrNull_(b.otherFunds.summary[k]);
    });
  }
  out.ktpClaim = billSection_(b.ktpClaim, BILL_CLAIM_SUM, billClaimItems_());
  out.mophClaim = billSection_(b.mophClaim, BILL_CLAIM_SUM, billClaimItems_());
  return out;
}

// The figures of one fiscal year from the source set for it: the sheet (ERP70), or the figures pulled from the NHSO sites
// with the sheet's own figures beside them. In the second case the sheet may be down: its figures are then missing (null).
function billLoad_(svc, fy) {
  const active = billNhsoActive_(svc, fy);
  if (active.source !== 'nhso') return billLoadSheet_(svc, fy);
  let sheet = null;
  try { sheet = billLoadSheet_(svc, fy); } catch (e) { sheet = null; }
  const usable = sheet && !(typeof sheet.fyReturned === 'number' && sheet.fyReturned !== fy);
  return {
    data: billNhsoMerge_(usable ? sheet.data : null, active, active),
    fyReturned: fy,
    fetchedAt: usable ? sheet.fetchedAt : svc.clock.nowIso(),
  };
}

// Whitelisted data for one fiscal year, cached; a failure is never cached. Its own error text is never relayed.
function billLoadSheet_(svc, fy) {
  const cacheKey = 'up:BILL:' + fy;
  const hit = cacheGetJson_(svc, cacheKey);
  if (hit && hit.data && hit.fetchedAt) return hit;
  const body = upstreamQueryOk_(svc, 'BILL', { action: 'all', fy: fy }, BILL_FAILED);
  const fyRaw = body.fiscalYear;
  let fyRet = null;
  if (typeof fyRaw === 'number' && Number.isFinite(fyRaw)) fyRet = fyRaw;
  else if (typeof fyRaw === 'string' && /^\d{4}$/.test(fyRaw)) fyRet = Number(fyRaw);
  const out = {
    data: billClean_(body),
    fyReturned: fyRet,
    fetchedAt: svc.clock.nowIso(),
  };
  try { cachePutJson_(svc, cacheKey, out, CONFIG.UPSTREAM_TTL_SEC); } catch (e) { /* caching is best effort */ }
  return out;
}

// Only fiscal years the system holds data for, so a public caller cannot drive one legacy fetch per year.
function billFyInRange_(svc, fy) {
  return typeof fy === 'number' && fy >= CONFIG.FIRST_FY && fy <= fyOfYmd_(svc.clock.today());
}

// Shared by erp.billing and erp.ai.
function billParseFy_(svc, v) {
  const fy = tlmParseFy_(v);
  if (fy === 'all' || !billFyInRange_(svc, fy)) throw apiError_('INVALID_INPUT');
  return fy;
}

function billErp_(params, ctx, svc) {
  const fy = billParseFy_(svc, params && params.fy);
  const loaded = billLoad_(svc, fy);
  ctx.cachedAt = loaded.fetchedAt;
  return { data: loaded.data, fyReturned: loaded.fyReturned };
}

// Lets api errors propagate; the home summary catches them per card.
function billHomeCard_(svc, fy) {
  if (!billFyInRange_(svc, fy)) return { state: 'nodata' };
  const loaded = billLoad_(svc, fy);
  // The legacy endpoint answers for its own deployed year; another year's figures must not pose as this one's.
  if (typeof loaded.fyReturned === 'number' && loaded.fyReturned !== fy) return { state: 'nodata' };
  const d = loaded.data;
  const smt = d.smt;
  if (!smt || smt.byMonth.length === 0 || !smt.summary) return { state: 'nodata' };
  const net = smt.summary.totalNet;
  // A transfer held first and paid later is two SMT rows, both with the full amount: take the held row out so it counts once.
  // Money still held stays in, since it is billed and not paid yet.
  const base = smt.summary.totalAmount - smt.summary.heldReleased;
  const funds = d.pivot && d.pivot.funds.length ? d.pivot.funds.length : smt.byFund.length;
  return {
    state: 'ok',
    badge: base > 0 ? { label: 'ชดเชย', value: Math.round(net / base * 1000) / 10, unit: '%' } : null,
    metrics: [
      { label: 'ยอดชดเชย', value: net, unit: 'บาท' },
      { label: 'จำนวนกองทุน', value: funds, unit: 'กองทุน' },
    ],
  };
}
