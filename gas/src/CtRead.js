// CT Scan tracking: dashboard, item list, settings and the home card (spec 6.1, 6.7-6.10).

const CT_SUMMARY_TTL = 600;
const CT_TYPES = ['IP', 'OP'];

function ctFlag_(v) {
  return v === true || v === 'true' || v === '1' || v === 1;
}

function ctParseMonth_(v) {
  const s = v === undefined || v === null ? '' : String(v);
  if (s !== '' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw apiError_('INVALID_INPUT');
  return s;
}

function ctParseFilters_(p) {
  const src = p || {};
  const type = src.type === undefined || src.type === null ? '' : String(src.type);
  if (type !== '' && CT_TYPES.indexOf(type) < 0) throw apiError_('INVALID_INPUT');
  const mainRight = src.main_right === undefined || src.main_right === null ? '' : ctNorm_(src.main_right);
  if (mainRight !== '' && mainRight !== 'ไม่ระบุ' && CT_MAIN_RIGHTS.indexOf(mainRight) < 0) throw apiError_('INVALID_INPUT');
  const status = src.status === undefined || src.status === null ? '' : String(src.status);
  if (status !== '' && status !== 'WAITING' && CT_STATUSES.indexOf(status) < 0) throw apiError_('INVALID_INPUT');
  return {
    fy: tlmParseFy_(src.fy), month: ctParseMonth_(src.month), type: type, main_right: mainRight, status: status,
    below_cost: ctFlag_(src.below_cost), zero_price: ctFlag_(src.zero_price), no_cost: ctFlag_(src.no_cost),
    q: src.q === undefined || src.q === null ? '' : ctNorm_(src.q),
  };
}

// One filter for the dashboard, the list and the home card (the card passes only fy).
function ctFilterEpisodes_(episodes, f) {
  const qHn = f.q ? ctNormHn_(f.q) : '';
  return episodes.filter(function (e) {
    if (f.fy !== 'all' && e.fy !== f.fy) return false;
    if (f.month && e.month !== f.month) return false;
    if (f.type && e.type !== f.type) return false;
    if (f.main_right && e.main_right !== f.main_right) return false;
    if (f.status === 'WAITING') { if (CT_WAITING.indexOf(e.status) < 0) return false; } else if (f.status && e.status !== f.status) return false;
    if (f.below_cost && !(e.comp_minus_cost !== null && e.comp_minus_cost < 0)) return false;
    if (f.zero_price && !e.zero_price) return false;
    if (f.no_cost && !e.cost_missing) return false;
    if (f.q && ctNorm_(e.ep) !== f.q && !(qHn !== '' && ctNormHn_(e.hn) === qHn)) return false;
    return true;
  });
}

// True when a register moved on since the last sync read it (only the registers the sync recorded count).
function ctArChanged_(svc, syncRows) {
  let changed = false;
  syncRows.forEach(function (r) {
    const m = /^AR_(.+)_VER$/.exec(String(r.key));
    if (m && String(r.value) !== arVersion_(svc, m[1])) changed = true;
  });
  return changed;
}

function ctSyncValue_(syncRows, key) {
  let v = '';
  syncRows.forEach(function (r) { if (r.key === key) v = String(r.value); });
  return v;
}

function ctSortedUnique_(list) {
  const seen = Object.create(null);
  list.forEach(function (v) { seen[v] = true; });
  return Object.keys(seen).sort();
}

function ctSummaryBody_(svc, f) {
  const data = ctReadAll_(svc);
  const all = ctBuildEpisodes_(data);
  const inFy = ctFilterEpisodes_(all, { fy: f.fy, month: '', type: '', main_right: '' });
  const picked = ctFilterEpisodes_(all, { fy: f.fy, month: f.month, type: f.type, main_right: f.main_right });
  const sum = ctSummarize_(picked, ctCostsIndex_(data.costs));
  const fys = ctSortedUnique_(all.map(function (e) { return e.fy; })).map(Number).sort(function (a, b) { return b - a; });
  return {
    fy: f.fy, last_sync_at: ctSyncValue_(data.sync, 'last_sync_at'),
    kpi: sum.kpi, months: sum.months, by_main: sum.by_main, by_order: sum.by_order, statuses: sum.statuses,
    filters: { fys: fys, months: ctSortedUnique_(inFy.map(function (e) { return e.month; })), main_rights: ctSortedUnique_(inFy.map(function (e) { return e.main_right; })) },
  };
}

function ctSummary_(params, ctx, svc) {
  ctStore_(svc);
  const f = ctParseFilters_(params);
  const key = 'ct:sum:' + ctVersion_(svc) + ':' + f.fy + ':' + f.month + ':' + f.type + ':' + f.main_right;
  let body = cacheGetJson_(svc, key);
  if (!body) {
    body = ctSummaryBody_(svc, f);
    cachePutJson_(svc, key, body, CT_SUMMARY_TTL);
  }
  const sync = svc.store('ct').read('SYNC');
  return Object.assign({}, body, { last_sync_at: ctSyncValue_(sync, 'last_sync_at'), ar_changed: ctArChanged_(svc, sync) });
}

function ctByFirstDateDesc_(a, b) {
  if (a.first_date !== b.first_date) return a.first_date < b.first_date ? 1 : -1;
  return a.ep < b.ep ? -1 : (a.ep > b.ep ? 1 : 0);
}

function ctItems_(params, ctx, svc) {
  ctStore_(svc);
  const f = ctParseFilters_(params);
  const src = params || {};
  const page = src.page === undefined || src.page === null || src.page === '' ? 1 : Number(src.page);
  if (!Number.isInteger(page) || page < 1) throw apiError_('INVALID_INPUT');
  const rows = ctFilterEpisodes_(ctBuildEpisodes_(ctReadAll_(svc)), f).sort(ctByFirstDateDesc_);
  const size = CONFIG.CT_PAGE_SIZE;
  const slice = ctFlag_(src.all) ? rows : rows.slice((page - 1) * size, page * size);
  const showHn = can_(ctx.role, 'view.hn');
  const out = slice.map(function (e) {
    return showHn ? e : Object.assign({}, e, { ep: maskHn_(e.ep), hn: maskHn_(e.hn) });
  });
  return { total: rows.length, page: ctFlag_(src.all) ? 1 : page, pageSize: size, rows: out };
}

function ctSettingsGet_(params, ctx, svc) {
  const data = ctReadAll_(svc);
  const known = Object.create(null);
  data.rights.forEach(function (r) { known[ctNorm_(r.right_name)] = true; });
  const costKnown = Object.create(null);
  data.costs.forEach(function (r) { costKnown[ctNorm_(r.ct_order)] = true; });
  const mr = Object.create(null), mc = Object.create(null);
  data.orders.forEach(function (o) {
    const rn = ctNorm_(o.right_name), co = ctNorm_(o.ct_order);
    if (!known[rn]) mr[rn] = (mr[rn] || 0) + 1;
    if (!costKnown[co]) mc[co] = (mc[co] || 0) + 1;
  });
  const episodes = ctBuildEpisodes_(data);
  return {
    rights: data.rights.map(function (r) { return { right_name: r.right_name, main_right: r.main_right, billing: r.billing }; }),
    costs: data.costs.map(function (r) { return { ct_order: r.ct_order, cost: Number(r.cost), from_date: r.from_date }; }),
    missing_rights: Object.keys(mr).sort().map(function (k) { return { right_name: k, n: mr[k] }; }),
    missing_costs: Object.keys(mc).sort().map(function (k) { return { ct_order: k, n: mc[k] }; }),
    right_mixed_n: episodes.filter(function (e) { return e.right_mixed; }).length,
    main_rights: CT_MAIN_RIGHTS, billings: CT_BILLINGS,
  };
}

function ctBadName_(v) {
  const s = ctNorm_(v);
  return s === '' || s.length > 200;
}

function ctValidateSettings_(params) {
  const p = params || {};
  if (!Array.isArray(p.rights) || !Array.isArray(p.costs)) throw apiError_('INVALID_INPUT');
  if (p.rights.length > CONFIG.CT_MAX_ROWS || p.costs.length > CONFIG.CT_MAX_ROWS) throw apiError_('INVALID_INPUT', 'ตารางมีแถวมากเกินไป');
  const seenR = Object.create(null), seenC = Object.create(null);
  const bad = function (msg) { return apiError_('INVALID_INPUT', msg); };
  const rights = p.rights.map(function (r, i) {
    const n = i + 1;
    if (!r || typeof r !== 'object') throw bad('ตารางสิทธิแถวที่ ' + n + ' ไม่ถูกต้อง');
    if (ctNorm_(r.right_name) === '') throw bad('ชื่อสิทธิว่างที่แถวที่ ' + n);
    if (ctBadName_(r.right_name)) throw bad('ชื่อสิทธิแถวที่ ' + n + ' ยาวเกินไป');
    const name = ctNorm_(r.right_name), main = ctNorm_(r.main_right), billing = ctNorm_(r.billing);
    if (CT_MAIN_RIGHTS.indexOf(main) < 0) throw bad('สิทธิหลักของแถวที่ ' + n + ' ไม่ถูกต้อง (' + name + ')');
    if (CT_BILLINGS.indexOf(billing) < 0) throw bad('การเรียกเก็บของแถวที่ ' + n + ' ไม่ถูกต้อง (' + name + ')');
    if (seenR[name]) throw bad('ชื่อสิทธิซ้ำ: ' + name);
    seenR[name] = true;
    return { right_name: name, main_right: main, billing: billing };
  });
  const costs = p.costs.map(function (r, i) {
    const n = i + 1;
    if (!r || typeof r !== 'object') throw bad('ต้นทุนแถวที่ ' + n + ' ไม่ถูกต้อง');
    if (ctNorm_(r.ct_order) === '') throw bad('ชนิด CT ว่างที่แถวที่ ' + n);
    if (ctBadName_(r.ct_order)) throw bad('ชนิด CT แถวที่ ' + n + ' ยาวเกินไป');
    const order = ctNorm_(r.ct_order);
    const raw = typeof r.cost === 'string' ? r.cost.trim() : r.cost;
    const cost = raw === '' || raw === null || raw === undefined || typeof raw === 'boolean' ? NaN : Number(raw);
    if (!isFinite(cost) || cost < 0) throw bad('ต้นทุนแถวที่ ' + n + ' ไม่ถูกต้อง');
    const from = r.from_date === undefined || r.from_date === null ? '' : String(r.from_date).trim();
    if (from !== '' && !dmisValidYmd_(from)) throw bad('วันที่แถวที่ ' + n + ' ไม่ถูกต้อง');
    const k = order + '|' + from;
    if (seenC[k]) throw bad('ชนิด CT ซ้ำ: ' + order + (from ? ' (ใช้ตั้งแต่ ' + from + ')' : ' (ไม่ระบุวันที่)'));
    seenC[k] = true;
    return { ct_order: order, cost: cost, from_date: from };
  });
  return { rights: rights, costs: costs };
}

function ctSettingsSave_(params, ctx, svc) {
  const next = ctValidateSettings_(params);
  const st = ctStore_(svc);
  const now = svc.clock.nowIso();
  const who = ctx && ctx.user ? ctx.user.username : '-';
  const changes = [];
  svc.lock.withLock(function () {
    const oldR = Object.create(null), oldC = Object.create(null);
    st.read('RIGHTS').forEach(function (r) { oldR[ctNorm_(r.right_name)] = r; });
    st.read('COSTS').forEach(function (r) { oldC[ctNorm_(r.ct_order) + '|' + ctNorm_(r.from_date)] = r; });
    const rightRows = next.rights.map(function (r) {
      const o = oldR[r.right_name];
      delete oldR[r.right_name];
      if (o && ctNorm_(o.main_right) === r.main_right && ctNorm_(o.billing) === r.billing) {
        return { right_name: r.right_name, main_right: r.main_right, billing: r.billing, updated_at: o.updated_at, updated_by: o.updated_by };
      }
      changes.push({ action: 'ct.right', target: r.right_name, detail: { main_right: [o ? o.main_right : '', r.main_right], billing: [o ? o.billing : '', r.billing] } });
      return { right_name: r.right_name, main_right: r.main_right, billing: r.billing, updated_at: now, updated_by: who };
    });
    Object.keys(oldR).forEach(function (k) {
      const o = oldR[k];
      changes.push({ action: 'ct.right', target: ctNorm_(o.right_name), detail: { main_right: [o.main_right, ''], billing: [o.billing, ''] } });
    });
    const costRows = next.costs.map(function (r) {
      const k = r.ct_order + '|' + r.from_date;
      const o = oldC[k];
      delete oldC[k];
      if (o && Number(o.cost) === r.cost) {
        return { ct_order: r.ct_order, cost: String(r.cost), from_date: r.from_date, updated_at: o.updated_at, updated_by: o.updated_by };
      }
      changes.push({ action: 'ct.cost', target: r.ct_order, detail: { from_date: r.from_date, cost: [o ? Number(o.cost) : null, r.cost] } });
      return { ct_order: r.ct_order, cost: String(r.cost), from_date: r.from_date, updated_at: now, updated_by: who };
    });
    Object.keys(oldC).forEach(function (k) {
      const o = oldC[k];
      changes.push({ action: 'ct.cost', target: ctNorm_(o.ct_order), detail: { from_date: ctNorm_(o.from_date), cost: [Number(o.cost), null] } });
    });
    st.writeAll('RIGHTS', rightRows);
    st.writeAll('COSTS', costRows);
    ctBumpVersion_(svc);
  });
  changes.forEach(function (c) { audit_(svc, ctx, c.action, 'ct', c.target, c.detail); });
  return { rights: next.rights.length, costs: next.costs.length };
}

// Counts only, no money. Not installed or nothing for the year -> nodata (the home page stays cached).
function ctHomeCard_(svc, fy) {
  if (!ctInstalled_(svc)) return { state: 'nodata' };
  const eps = ctFilterEpisodes_(ctBuildEpisodes_(ctReadAll_(svc)), { fy: fy, month: '', type: '', main_right: '' });
  if (eps.length === 0) return { state: 'nodata' };
  const kpi = ctSummarize_(eps).kpi;
  return {
    state: 'ok', badge: null,
    metrics: [{ label: 'รายการ CT', value: kpi.ct_n, unit: 'รายการ' }, { label: 'ยังรอเงิน', value: kpi.waiting_n, unit: 'ราย' }],
  };
}
