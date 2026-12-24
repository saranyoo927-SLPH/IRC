// CT Scan tracking: per-admission figures, status order and summaries (pure, no store access; spec 6.6).

function ctRightsIndex_(rights) {
  const idx = {};
  (rights || []).forEach(function (r) {
    idx[ctNorm_(r.right_name)] = { main_right: ctNorm_(r.main_right), billing: ctNorm_(r.billing) };
  });
  return idx;
}

// Per CT type: rows sorted by from_date ascending, blank first (a stable sort keeps the later sheet row last on ties).
function ctCostsIndex_(costs) {
  const idx = {};
  (costs || []).forEach(function (r) {
    const k = ctNorm_(r.ct_order);
    (idx[k] = idx[k] || []).push({ cost: Number(r.cost) || 0, from_date: ctNorm_(r.from_date) });
  });
  Object.keys(idx).forEach(function (k) {
    idx[k].sort(function (a, b) { return a.from_date < b.from_date ? -1 : (a.from_date > b.from_date ? 1 : 0); });
  });
  return idx;
}

// Cost of one exam on a date: the row with the greatest from_date not after it (blank applies always), else null.
function ctCostOf_(costsIdx, order, ymd) {
  const rows = costsIdx[ctNorm_(order)] || [];
  let found = null;
  rows.forEach(function (r) {
    if (r.from_date === '' || r.from_date <= ymd) found = r.cost;
  });
  return found;
}

function ctMoney_(v) {
  return v === '' || v === null || v === undefined ? null : arRound2_(Number(v) || 0);
}

// Status by the order of spec 6.6; comp/total come from the AR registers (AR_PAID) or the old file (LEGACY).
function ctStatusOf_(type, mainRight, billing, epRow, legacyRow) {
  const found = !!epRow && epRow.ar_found === 'Y';
  if (found && epRow.has_rep === 'Y') {
    return { status: 'AR_PAID', comp: arRound2_(Number(epRow.comp) || 0), total: ctMoney_(epRow.total) };
  }
  if (legacyRow) return { status: 'LEGACY', comp: arRound2_(Number(legacyRow.comp)), total: ctMoney_(legacyRow.total) };
  let status = 'NOT_FOUND';
  if (type === 'OP' && billing === CT_BILLINGS[0]) status = 'CAPITATION';
  else if (mainRight === 'ชำระเงินเอง' && !found) status = 'SELF_PAY';
  else if (found) status = 'WAIT_REP';
  else if (epRow && epRow.match === 'ambiguous') status = 'AMBIGUOUS';
  return { status: status, comp: null, total: null };
}

// One entry per ep_key of ORDERS, in order of first appearance. data = ctReadAll_ result.
function ctBuildEpisodes_(data) {
  const rightsIdx = ctRightsIndex_(data.rights);
  const costsIdx = ctCostsIndex_(data.costs);
  const epRows = {};
  (data.episodes || []).forEach(function (r) { epRows[r.ep_key] = r; });
  const legacyRows = {};
  (data.legacy || []).forEach(function (r) { legacyRows[r.ep_key] = r; });

  const groups = {};
  const keys = [];
  (data.orders || []).forEach(function (o, i) {
    if (!groups[o.ep_key]) { groups[o.ep_key] = []; keys.push(o.ep_key); }
    groups[o.ep_key].push({ o: o, i: i });
  });

  return keys.map(function (key) {
    const rows = groups[key].sort(function (a, b) {
      if (a.o.ct_date !== b.o.ct_date) return a.o.ct_date < b.o.ct_date ? -1 : 1;
      if (a.o.ct_time !== b.o.ct_time) return a.o.ct_time < b.o.ct_time ? -1 : 1;
      return a.i - b.i;
    });
    const first = rows[0].o;
    const rightName = ctNorm_(first.right_name);
    const right = rightsIdx[rightName] || { main_right: 'ไม่ระบุ', billing: 'ไม่ระบุ' };
    let ctN = 0, billed = 0, cost = 0, costMissing = false, zeroPrice = false, rightMixed = false;
    const items = rows.map(function (r) {
      const o = r.o;
      const qty = Number(o.qty) || 0;
      const unit = ctCostOf_(costsIdx, o.ct_order, o.ct_date);
      const itemCost = unit === null ? null : arRound2_(unit * qty);
      ctN += qty;
      billed += Number(o.billed) || 0;
      if (itemCost === null) costMissing = true; else cost += itemCost;
      if ((Number(o.price) || 0) === 0) zeroPrice = true;
      if (ctNorm_(o.right_name) !== rightName) rightMixed = true;
      return { order: ctNorm_(o.ct_order), date: o.ct_date, time: o.ct_time, qty: qty, price: Number(o.price) || 0, billed: Number(o.billed) || 0, cost: itemCost };
    });
    const epRow = epRows[key] || null;
    const st = ctStatusOf_(first.type, right.main_right, right.billing, epRow, legacyRows[key] || null);
    const ctBilled = arRound2_(billed);
    const ctCost = arRound2_(cost);
    const known = st.comp !== null;
    return {
      ep: key, type: first.type, hn: first.hn, first_date: first.ct_date, month: String(first.ct_date).slice(0, 7), fy: fyOfYmd_(first.ct_date),
      right_name: rightName, right_mixed: rightMixed, main_right: right.main_right, billing: right.billing,
      ct_n: ctN, ct_billed: ctBilled, ct_cost: ctCost, cost_missing: costMissing, zero_price: zeroPrice,
      status: st.status, comp: st.comp, total: st.total,
      diff: known ? arRound2_(st.comp - ctBilled) : null,
      comp_minus_cost: known ? arRound2_(st.comp - ctCost) : null,
      total_minus_cost: known && st.total !== null ? arRound2_(st.total - ctCost) : null,
      net: known && st.total !== null ? arRound2_(st.comp - st.total) : null,
      ar_reg: epRow ? epRow.ar_reg : '', match: epRow ? epRow.match : 'none',
      items: items,
    };
  });
}

function ctByCostDesc_(a, b) {
  return b.cost - a.cost;
}

// Summary of already-filtered episodes. costsIdx (optional) gives by_order its latest unit cost; without it the
// unit cost is read back from the newest item that has a quantity.
function ctSummarize_(episodes, costsIdx) {
  const kpi = { items: 0, ct_n: 0, ep_n: 0, cost: 0, billed: 0, comp: 0, comp_n: 0, waiting_n: 0, no_comp_n: 0 };
  const months = {}, mains = {}, orders = {};
  const statuses = {};
  CT_STATUSES.forEach(function (s) { statuses[s] = 0; });

  episodes.forEach(function (e) {
    const known = e.comp !== null;
    const waiting = CT_WAITING.indexOf(e.status) >= 0;
    kpi.items += e.items.length;
    kpi.ct_n += e.ct_n;
    kpi.ep_n += 1;
    kpi.cost += e.ct_cost;
    kpi.billed += e.ct_billed;
    if (known) { kpi.comp += e.comp; kpi.comp_n += 1; }
    if (waiting) kpi.waiting_n += 1;
    if (e.status === 'CAPITATION' || e.status === 'SELF_PAY') kpi.no_comp_n += 1;
    statuses[e.status] += 1;

    const m = months[e.month] = months[e.month] || { month: e.month, ct_n: 0, cost: 0, comp: 0 };
    m.ct_n += e.ct_n; m.cost += e.ct_cost; if (known) m.comp += e.comp;

    const b = mains[e.main_right] = mains[e.main_right] || { main_right: e.main_right, ep_n: 0, ct_n: 0, billed: 0, cost: 0, comp_n: 0, comp: 0, comp_minus_cost: 0, waiting_n: 0 };
    b.ep_n += 1; b.ct_n += e.ct_n; b.billed += e.ct_billed; b.cost += e.ct_cost;
    if (known) { b.comp_n += 1; b.comp += e.comp; b.comp_minus_cost += e.comp_minus_cost; }
    if (waiting) b.waiting_n += 1;

    e.items.forEach(function (it) {
      const r = orders[it.order] = orders[it.order] || { ct_order: it.order, n: 0, unit_cost: null, cost: 0, billed: 0, last: '' };
      r.n += it.qty; r.billed += it.billed;
      if (it.cost !== null) r.cost += it.cost;
      if (!costsIdx && it.qty > 0 && it.cost !== null && (it.date + ' ' + it.time) >= r.last) {
        r.last = it.date + ' ' + it.time;
        r.unit_cost = arRound2_(it.cost / it.qty);
      }
    });
  });

  const r2 = function (o, keys) { keys.forEach(function (k) { o[k] = arRound2_(o[k]); }); return o; };
  r2(kpi, ['cost', 'billed', 'comp']);
  const byOrder = Object.keys(orders).map(function (k) {
    const r = orders[k];
    if (costsIdx) {
      const rows = costsIdx[k] || [];
      r.unit_cost = rows.length ? rows[rows.length - 1].cost : null;
    }
    delete r.last;
    return r2(r, ['cost', 'billed']);
  });
  return {
    kpi: kpi,
    months: Object.keys(months).sort().map(function (k) { return r2(months[k], ['cost', 'comp']); }),
    by_main: Object.keys(mains).map(function (k) { return r2(mains[k], ['billed', 'cost', 'comp', 'comp_minus_cost']); }).sort(ctByCostDesc_),
    by_order: byOrder.sort(ctByCostDesc_),
    statuses: statuses,
  };
}
