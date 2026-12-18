// Receivable register reports (spec 6.8): setup, outstanding, aging, receipt and adjust. Pure sums over CASES/LOG.

const AR_REPORT_KINDS = ['setup', 'outstanding', 'aging', 'receipt', 'adjust'];
const AR_REPORT_MAX_DAYS = 366;
const AR_REF_PARAM_MAX = 64;

function arReportStr_(p, k) {
  const v = p[k];
  if (typeof v !== 'string') throw apiError_('INVALID_INPUT');
  return v;
}

function arReportRange_(p) {
  const from = arReportStr_(p, 'from');
  const to = arReportStr_(p, 'to');
  const a = /^\d{4}-\d{2}-\d{2}$/.test(from) ? dmisDayNum_(from) : null;
  const b = /^\d{4}-\d{2}-\d{2}$/.test(to) ? dmisDayNum_(to) : null;
  if (a === null || b === null) throw apiError_('INVALID_INPUT', 'ช่วงวันที่ไม่ถูกต้อง');
  if (a > b) throw apiError_('INVALID_INPUT', 'วันที่เริ่มต้องไม่เกินวันที่สิ้นสุด');
  if (b - a + 1 > AR_REPORT_MAX_DAYS) throw apiError_('INVALID_INPUT', 'ช่วงวันที่ต้องไม่เกิน ' + AR_REPORT_MAX_DAYS + ' วัน');
  return { from: from, to: to };
}

function arReportCmp_(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

// Per case base (the AN of IPD, the visit key of OPD): MAIN gross, the CR and PRB split-offs; EXTRA rows are not counted.
function arReportSetup_(L, q) {
  const byBase = Object.create(null);
  const order = [];
  L.cases.forEach(function (c) {
    const b = arBaseOf_(c.case_key);
    if (!byBase[b]) { byBase[b] = []; order.push(b); }
    byBase[b].push(c);
  });
  const acc = Object.create(null);
  const t = { n: 0, gross: 0, main: 0, cr: 0, prb: 0 };
  order.forEach(function (base) {
    const rows = byBase[base];
    const main = rows.filter(function (c) { return c.kind === 'MAIN'; })[0];
    const head = main || rows[0];
    if (head.disch_date < q.from || head.disch_date > q.to) return;
    let cr = 0;
    let prb = 0;
    rows.forEach(function (c) {
      if (c.kind === 'CR') cr += Number(c.setup_amount) || 0;
      else if (c.kind === 'PRB') prb += Number(c.setup_amount) || 0;
    });
    let gross;
    if (!main) gross = cr + prb;
    else if (main.gross_amount !== '' && main.gross_amount !== undefined) gross = Number(main.gross_amount) || 0;
    else gross = (Number(main.setup_amount) || 0) + cr + prb;
    gross = arRound2_(gross); cr = arRound2_(cr); prb = arRound2_(prb);
    const mainAmt = arRound2_(gross - cr - prb);
    const right = arNormRight_(head.origin_right || head.right_name);
    const m = L.mapIdx[right];
    const group = m ? m.group : AR_UNMAPPED;
    const account = m ? m.ar_account : '';
    const k = group + '\u0001' + account + '\u0001' + right;
    const r = acc[k] || (acc[k] = { ar_account: account, group: group, right: right, n: 0, gross: 0, main: 0, cr: 0, prb: 0 });
    r.n++; r.gross += gross; r.main += mainAmt; r.cr += cr; r.prb += prb;
    t.n++; t.gross += gross; t.main += mainAmt; t.cr += cr; t.prb += prb;
  });
  const rows = Object.keys(acc).sort().map(function (k) {
    const r = acc[k];
    ['gross', 'main', 'cr', 'prb'].forEach(function (f) { r[f] = arRound2_(r[f]); });
    return r;
  });
  ['gross', 'main', 'cr', 'prb'].forEach(function (f) { t[f] = arRound2_(t[f]); });
  return { rows: rows, totals: t };
}

function arReportOutstanding_(L) {
  const sums = ['due', 'comp', 'high', 'low', 'net', 'accrued', 'received', 'accruedReceived', 'outstanding', 'accruedLeft'];
  const acc = Object.create(null);
  L.cases.forEach(function (c) {
    const calc = arCaseCalc_(c, L.mapIdx, L.today, L.rule);
    const k = calc.group + '\u0001' + (calc.setupMonth === '' ? '\uffff' : calc.setupMonth);
    let r = acc[k];
    if (!r) {
      r = acc[k] = { group: calc.group, month: calc.setupMonth, n: 0 };
      sums.forEach(function (f) { r[f] = 0; });
    }
    r.n++;
    ['due', 'comp', 'high', 'low', 'net', 'accrued', 'received', 'outstanding', 'accruedLeft'].forEach(function (f) { r[f] += calc[f]; });
    r.accruedReceived += calc.accrued - calc.accruedLeft;
  });
  return {
    rows: Object.keys(acc).sort().map(function (k) {
      const r = acc[k];
      sums.forEach(function (f) { r[f] = arRound2_(r[f]); });
      return r;
    }),
  };
}

function arReportAging_(L) {
  const labels = AR_AGE_LABELS.concat([AR_AGE_NONE]);
  const acc = Object.create(null);
  L.cases.forEach(function (c) {
    const calc = arCaseCalc_(c, L.mapIdx, L.today, L.rule);
    if (calc.outstanding === 0) return;
    const k = calc.group + '\u0001' + calc.arAccount;
    let r = acc[k];
    if (!r) {
      r = acc[k] = { ar_account: calc.arAccount, group: calc.group, buckets: {} };
      labels.forEach(function (l) { r.buckets[l] = { n: 0, amount: 0 }; });
    }
    r.buckets[calc.ageBucket].n++;
    r.buckets[calc.ageBucket].amount += calc.outstanding;
  });
  return {
    rows: Object.keys(acc).sort().map(function (k) {
      const r = acc[k];
      labels.forEach(function (l) { r.buckets[l].amount = arRound2_(r.buckets[l].amount); });
      return r;
    }),
  };
}

function arReportAdjust_(L, month) {
  const acc = Object.create(null);
  L.store.read('LOG').forEach(function (r) {
    if (String(r.ts).indexOf(month) !== 0 || r.amount === '' || r.amount === undefined) return;
    const m = L.mapIdx[arNormRight_(r.right)];
    const group = m ? m.group : AR_UNMAPPED;
    const account = m ? m.ar_account : '';
    const k = group + '\u0001' + account;
    const o = acc[k] || (acc[k] = { ar_account: account, group: group, increase: 0, decrease: 0, net: 0 });
    const a = Number(r.amount) || 0;
    if (a > 0) o.increase += a; else o.decrease += -a;
  });
  return {
    rows: Object.keys(acc).sort().map(function (k) {
      const o = acc[k];
      o.net = arRound2_(o.increase - o.decrease);
      o.increase = arRound2_(o.increase);
      o.decrease = arRound2_(o.decrease);
      return o;
    }),
  };
}

// Receipt report (spec 6.8.4, ruling R18). A case is paid by receipt N when arReceiptOf_ over all its refs gives N (every
// ref received; the latest received_date wins). By receipt: the cases paid by N. By a received ref: the cases holding the
// ref that its receipt paid. By a ref not yet received: the cases holding it, as pending. Amounts: net/accrued and what
// was cut (received, accruedReceived = accrued − accruedLeft). Rows (masked) only with view.individual.
function arReportReceipt_(L, q, ctx, svc) {
  const refMap = arRefMap_(L.store);
  const out = { pending: false };
  let want = null;
  let target;
  if (q.ref !== undefined) {
    target = q.ref;
    out.ref = q.ref;
    const r = refMap[q.ref];
    out.pending = !r || !r.receipt_no;
    out.receipt_no = out.pending ? '' : r.receipt_no;
    out.received_date = out.pending ? '' : String(r.received_date || '');
    want = out.pending ? null : r.receipt_no;
  } else {
    target = q.receipt;
    want = q.receipt;
    out.receipt_no = q.receipt;
    out.refs = Object.keys(refMap).filter(function (k) { return refMap[k].receipt_no === q.receipt; }).sort();
  }
  const acc = Object.create(null);
  const hit = [];
  L.cases.forEach(function (c) {
    const refs = arRefList_(c.refs);
    if (q.ref !== undefined && refs.indexOf(q.ref) === -1) return;
    if (want !== null && arReceiptOf_(refs, refMap).receipt_no !== want) return;
    const calc = arCaseCalc_(c, L.mapIdx, L.today, L.rule);
    hit.push({ c: c, calc: calc });
    const k = calc.group + '\u0001' + calc.arAccount;
    const o = acc[k] || (acc[k] = { ar_account: calc.arAccount, group: calc.group, n: 0, net: 0, accrued: 0, received: 0, accruedReceived: 0 });
    o.n++;
    o.net += calc.net;
    o.accrued += calc.accrued;
    o.received += calc.received;
    o.accruedReceived += calc.accrued - calc.accruedLeft;
  });
  out.totals = Object.keys(acc).sort().map(function (k) {
    ['net', 'accrued', 'received', 'accruedReceived'].forEach(function (f) { acc[k][f] = arRound2_(acc[k][f]); });
    return acc[k];
  });
  if (can_(ctx.role, 'view.individual')) {
    hit.sort(arCaseOrder_);
    out.rows = hit.map(function (h) { return arMaskCase_(h.c, h.calc, ctx); });
    audit_(svc, ctx, 'view.individual', 'ar', target, q.ref !== undefined ? { report: 'receipt', ref: q.ref } : { report: 'receipt', receipt: q.receipt });
  }
  return out;
}

// Exactly one of ref / receipt (a blank one counts as given and refused).
function arReceiptQuery_(p) {
  const hasRef = p.ref !== undefined;
  const hasReceipt = p.receipt !== undefined;
  if (hasRef === hasReceipt || p.ref === '' || p.receipt === '') throw apiError_('INVALID_INPUT', 'เลือกงวดหรือเลขที่ใบเสร็จอย่างใดอย่างหนึ่ง');
  if (hasRef) {
    if (typeof p.ref !== 'string' || p.ref.length > AR_REF_PARAM_MAX) throw apiError_('INVALID_INPUT', 'เลขงวดไม่ถูกต้อง');
    return { ref: p.ref };
  }
  if (typeof p.receipt !== 'string' || p.receipt.length > AR_RECEIPT_MAX) throw apiError_('INVALID_INPUT', 'เลขที่ใบเสร็จไม่ถูกต้อง');
  return { receipt: p.receipt };
}

function arReport_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  if (AR_REPORT_KINDS.indexOf(p.kind) === -1) throw apiError_('INVALID_INPUT');
  const kind = p.kind;
  let q = null;
  let part = '';
  if (kind === 'setup') {
    q = arReportRange_(p);
    part = q.from + ':' + q.to;
  } else if (kind === 'adjust') {
    q = arReportStr_(p, 'month');
    if (!/^\d{4}-\d{2}$/.test(q)) throw apiError_('INVALID_INPUT', 'เดือนไม่ถูกต้อง');
    part = q;
  } else if (kind === 'receipt') {
    q = arReceiptQuery_(p);
  }
  const key = 'ar:' + reg + ':rep:' + kind + ':' + part + ':' + arVersion_(svc, reg);
  if (kind !== 'receipt') {
    const hit = cacheGetJson_(svc, key);
    if (hit) return hit;
  }
  const L = arLoadCases_(svc, reg);
  let out;
  if (kind === 'setup') out = arReportSetup_(L, q);
  else if (kind === 'outstanding') out = arReportOutstanding_(L);
  else if (kind === 'aging') out = arReportAging_(L);
  else if (kind === 'adjust') out = arReportAdjust_(L, q);
  else return arReportReceipt_(L, q, ctx, svc);
  cachePutJson_(svc, key, out, CONFIG.AR_CACHE_TTL_SEC);
  return out;
}
