// Per-ref (installment) listing and receipts of the receivable register (spec 6.7). A case is paid only when
// every ref it holds is received, which arRecomputeFromResults_ derives; receiving never changes comp.

const AR_VOUCHER_MAX = 40;
const AR_REF_NOTE_MAX = 200;

function arRefParam_(v) {
  if (typeof v !== 'string' || !v || v.length > AR_REF_MAX) throw apiError_('INVALID_INPUT', 'เลขงวดไม่ถูกต้อง');
  return v;
}

function arOptText_(v, max, why) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string' || v.trim().length > max) throw apiError_('INVALID_INPUT', why);
  return v.trim();
}

function arRefsList_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  if (p.open !== undefined && typeof p.open !== 'boolean') throw apiError_('INVALID_INPUT');
  const L = arLoadCases_(svc, reg);
  const sums = Object.create(null);
  L.cases.forEach(function (c) {
    const refs = arRefList_(c.refs);
    if (!refs.length) return;
    const calc = arCaseCalc_(c, L.mapIdx, L.today, L.rule);
    refs.forEach(function (r) {
      const s = sums[r] || (sums[r] = { net: 0, low: 0 });
      s.net += calc.net;
      s.low += calc.accrued;
    });
  });
  let rows = L.store.read('REFS').map(function (r) {
    const s = sums[r.ref] || { net: 0, low: 0 };
    return {
      ref: r.ref, payer: r.payer, n_cases: Number(r.n_cases) || 0, total_comp: arRound2_(Number(r.total_comp) || 0),
      net: arRound2_(s.net), accrued: arRound2_(s.low), received_date: r.received_date, receipt_no: r.receipt_no,
      voucher_no: r.voucher_no, note: r.note, status: r.receipt_no ? 'ลงรับแล้ว' : 'รอรับเงิน',
    };
  });
  if (p.open === true) rows = rows.filter(function (r) { return r.status === 'รอรับเงิน'; });
  rows.sort(function (a, b) {
    if (a.status !== b.status) return a.status === 'รอรับเงิน' ? -1 : 1;
    return a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0;
  });
  return { rows: rows };
}

// Recomputes every case holding the ref after its REFS row changed; logs one row per case (receipt_no before/after).
// Returns how many cases moved from unpaid to paid.
function arRefsApply_(store, ref, action, reason, now, username) {
  const cases = store.read('CASES').filter(function (c) { return arRefList_(c.refs).indexOf(ref) !== -1; });
  if (!cases.length) return { n: 0, paid: 0 };
  const patches = arRecomputeFromResults_(store, cases.map(function (c) { return c.case_key; }), arRefMap_(store), now);
  store.patchMany('CASES', 'case_key', patches);
  let paid = 0;
  store.append('LOG', cases.map(function (c) {
    const after = patches[c.case_key].receipt_no;
    if (c.receipt_no === '' && after !== '') paid++;
    return {
      ts: now, username: username, case_key: c.case_key, action: action, field: 'receipt_no', before: String(c.receipt_no),
      after: String(after), amount: '', right: '', ref: ref, reason: reason,
    };
  }));
  return { n: cases.length, paid: paid };
}

function arRefsReceive_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  const ref = arRefParam_(p.ref);
  if (typeof p.received_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.received_date) || !dmisValidYmd_(p.received_date)) {
    throw apiError_('INVALID_INPUT', 'วันที่รับเงินไม่ถูกต้อง');
  }
  const receiptNo = arOptText_(p.receipt_no, AR_RECEIPT_MAX, 'เลขที่ใบเสร็จไม่ถูกต้อง');
  if (!receiptNo) throw apiError_('INVALID_INPUT', 'เลขที่ใบเสร็จไม่ถูกต้อง');
  const voucher = arOptText_(p.voucher_no, AR_VOUCHER_MAX, 'เลขที่ใบสำคัญไม่ถูกต้อง');
  const note = arOptText_(p.note, AR_REF_NOTE_MAX, 'หมายเหตุไม่ถูกต้อง');
  return svc.lock.withLock(function () {
    const store = arStore_(svc, reg);
    const row = store.read('REFS').filter(function (r) { return r.ref === ref; })[0];
    if (!row) throw apiError_('INVALID_INPUT', 'ไม่พบงวดนี้');
    if (row.receipt_no) throw apiError_('CONFLICT', 'งวดนี้ลงรับแล้ว');
    // A voided ref keeps its REFS row with no cases; receiving it would record money against nothing.
    if (!(Number(row.n_cases) > 0)) throw apiError_('CONFLICT', 'งวดนี้ไม่มีรายที่ลงผลไว้ (ยกเลิกผลแล้ว) ลงรับเงินไม่ได้');
    const now = svc.clock.nowIso();
    const username = ctx.user.username;
    store.update('REFS', 'ref', ref, {
      received_date: p.received_date, receipt_no: receiptNo, voucher_no: voucher, note: note, updated_at: now, updated_by: username,
    });
    const r = arRefsApply_(store, ref, 'receive', '', now, username);
    audit_(svc, ctx, 'receive', 'ar', ref, { receipt_no: receiptNo, n: r.n });
    arBumpVersion_(svc, reg);
    return { ref: ref, cases: r.n, paid: r.paid };
  });
}

function arRefsUnreceive_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  const ref = arRefParam_(p.ref);
  if (typeof p.reason !== 'string' || !p.reason.trim() || p.reason.trim().length > AR_REASON_MAX) {
    throw apiError_('INVALID_INPUT', 'กรุณาระบุเหตุผล (ไม่เกิน ' + AR_REASON_MAX + ' ตัวอักษร)');
  }
  const reason = p.reason.trim();
  return svc.lock.withLock(function () {
    const store = arStore_(svc, reg);
    const row = store.read('REFS').filter(function (r) { return r.ref === ref; })[0];
    if (!row) throw apiError_('INVALID_INPUT', 'ไม่พบงวดนี้');
    if (!row.receipt_no) throw apiError_('INVALID_INPUT', 'งวดนี้ยังไม่ลงรับเงิน');
    const now = svc.clock.nowIso();
    const username = ctx.user.username;
    store.update('REFS', 'ref', ref, { received_date: '', receipt_no: '', voucher_no: '', updated_at: now, updated_by: username });
    const r = arRefsApply_(store, ref, 'unreceive', reason, now, username);
    audit_(svc, ctx, 'unreceive', 'ar', ref, { n: r.n });
    arBumpVersion_(svc, reg);
    return { ref: ref, cases: r.n };
  });
}
