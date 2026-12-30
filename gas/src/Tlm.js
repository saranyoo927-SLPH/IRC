// TLM Claim module: normalizes legacy TLM sheet data fetched via the proxy, computes stats, serves masked rows.
// Ported from SMART-TLM index.html (resolvers, getPaidMeta, validDataRows, statement lookups, dashboardStats, chartData).

const TLM_PAGE_SIZE = 100;
const TLM_NO_GROUP = 'ไม่ระบุ';

function tlmPaidMeta_(value) {
  const raw = value === null || value === undefined ? '' : String(value).trim();
  const upper = raw.toUpperCase();
  const isNA = upper === '#N/A' || upper === 'N/A' || upper === '#NA';
  const numeric = isNA || raw === '' ? null : toNumeric_(raw);
  return { numeric: numeric, isNA: isNA, isZero: !isNA && numeric !== null && numeric === 0, isPaid: !isNA && numeric !== null && numeric > 0 };
}

function tlmResolveCid_(item) {
  return normalizeLongNumber_(pickFirst_(item, ['cid', 'CID', 'เลขบัตรประชาชน', 'เลขบัตรประชาชน\n (VCTID,NAPNumber,PID)']));
}
function tlmResolveName_(item) { return pickFirst_(item, ['name', 'ชื่อ - นามสกุล', 'ชื่อ-สกุล', 'ชื่อ-นามสกุล']); }
function tlmResolveClaimRaw_(item) { return pickFirst_(item, ['claim', 'ขอเบิก', 'จำนวนเงินที่ขอเบิก']); }
function tlmResolvePaidRaw_(item) { return pickFirst_(item, ['paid', 'ชดเชย', 'จ่ายชดเชยสุทธิ']); }
function tlmResolveStatus_(item) { return pickFirst_(item, ['status', 'สถานะ']); }
function tlmResolveRemark_(item) { return pickFirst_(item, ['remark', 'หมายเหตุ']); }
function tlmResolveGroup_(item) { return pickFirst_(item, ['groupL', 'category', 'หมวดหมู่']); }
function tlmResolveItemText_(item) { return pickFirst_(item, ['item', 'รายการ']); }

function tlmIsHeaderRow_(item) {
  const t = function (v) { return String(v).trim(); };
  const nameText = t(tlmResolveName_(item));
  return t(pickFirst_(item, ['id', 'ID'])).toLowerCase() === 'id'
    && t(pickFirst_(item, ['cid', 'CID'])).toUpperCase() === 'CID'
    && (nameText === 'ชื่อ - นามสกุล' || nameText === 'ชื่อ-นามสกุล' || nameText === 'ชื่อ-สกุล')
    && t(pickFirst_(item, ['date', 'วันที่รับบริการ'])).toLowerCase() === 'date'
    && t(tlmResolveClaimRaw_(item)) === 'ขอเบิก'
    && t(tlmResolvePaidRaw_(item)) === 'ชดเชย'
    && t(tlmResolveStatus_(item)) === 'สถานะ'
    && t(tlmResolveRemark_(item)) === 'หมายเหตุ'
    && t(tlmResolveItemText_(item)) === 'รายการ';
}

function tlmIsValidRow_(item) {
  if (!item || typeof item !== 'object') return false;
  const any = [pickFirst_(item, ['id', 'ID']), tlmResolveCid_(item), tlmResolveName_(item), item.date, tlmResolveClaimRaw_(item),
    tlmResolvePaidRaw_(item), tlmResolveStatus_(item), tlmResolveRemark_(item), tlmResolveItemText_(item)]
    .some(function (v) { return v !== null && v !== undefined && String(v).trim() !== ''; });
  return any && !tlmIsHeaderRow_(item);
}

function tlmStatementLookup_(statement) {
  const m = { hnByCidDate: {}, hnByCid: {}, itemByCidDate: {}, itemByCid: {} };
  const has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  (Array.isArray(statement) ? statement : []).forEach(function (item) {
    if (!item || typeof item !== 'object') return;
    const cid = tlmResolveCid_(item);
    const hn = String(pickFirst_(item, ['hn', 'HN', 'hospitalNumber', 'hospital_number'])).trim();
    const svcItem = String(pickFirst_(item, ['item', 'รายการ', 'รายการเบิก', 'รายการ/ประเภทที่ขอเบิก\n ( ความหมาย SubFund )'])).trim();
    const d = parseDateLoose_(pickFirst_(item, ['date', 'K']));
    const exact = cid && d ? cid + '|' + d.monthKey + '|' + d.d : '';
    if (exact && hn && !has(m.hnByCidDate, exact)) m.hnByCidDate[exact] = hn;
    if (exact && svcItem && !has(m.itemByCidDate, exact)) m.itemByCidDate[exact] = svcItem;
    if (cid && hn && !has(m.hnByCid, cid)) m.hnByCid[cid] = hn;
    if (cid && svcItem && !has(m.itemByCid, cid)) m.itemByCid[cid] = svcItem;
  });
  return m;
}

function tlmLookup_(byCidDate, byCid, cid, parsed) {
  if (!cid) return '';
  if (parsed) {
    const k = cid + '|' + parsed.monthKey + '|' + parsed.d;
    if (Object.prototype.hasOwnProperty.call(byCidDate, k)) return byCidDate[k];
  }
  return Object.prototype.hasOwnProperty.call(byCid, cid) ? byCid[cid] : '';
}

function normalizeTlmRows_(upstream) {
  const data = upstream && Array.isArray(upstream.data) ? upstream.data : [];
  const lk = tlmStatementLookup_(upstream && upstream.statement);
  const out = [];
  data.forEach(function (item) {
    if (!tlmIsValidRow_(item)) return;
    const cid = tlmResolveCid_(item);
    const parsed = parseDateLoose_(item.date);
    const claim = toNumeric_(tlmResolveClaimRaw_(item));
    const pm = tlmPaidMeta_(tlmResolvePaidRaw_(item));
    const ownHn = String(pickFirst_(item, ['hn', 'HN'])).trim();
    const ownItem = String(pickFirst_(item, ['item', 'รายการ', 'serviceItem', 'service_item', 'รายการเบิก'])).trim();
    out.push({
      id: String(pickFirst_(item, ['id', 'ID'])),
      cid: cid,
      name: String(tlmResolveName_(item)).trim(),
      hn: ownHn || tlmLookup_(lk.hnByCidDate, lk.hnByCid, cid, parsed),
      ymd: parsed ? parsed.ymd : null,
      monthKey: parsed ? parsed.monthKey : null,
      fy: parsed ? fyOfYmd_(parsed.ymd) : null,
      claim: claim,
      paid: pm.numeric,
      paidState: pm.isNA ? 'PENDING' : pm.isZero ? 'ERROR_C' : pm.isPaid ? 'PAID' : 'UNKNOWN',
      status: String(tlmResolveStatus_(item)).trim(),
      remark: String(tlmResolveRemark_(item)).trim(),
      item: ownItem || tlmLookup_(lk.itemByCidDate, lk.itemByCid, cid, parsed),
      group: String(tlmResolveGroup_(item)).trim() || TLM_NO_GROUP,
    });
  });
  return out;
}

function tlmFilterFy_(rows, fy) {
  if (fy === 'all') return rows.slice();
  return rows.filter(function (r) { return r.fy === fy; });
}

function tlmPct_(num, den) { return den > 0 ? (num / den) * 100 : 0; }

function tlmStats_(rows) {
  const totalRecords = rows.length;
  let totalClaim = 0, totalPaid = 0, successCount = 0, pendingCount = 0, pendingAmount = 0, errorCCount = 0, errorCAmount = 0;
  const patients = {};
  let uniquePatientCount = 0;
  const groupIdx = {};
  const groupCounts = [];
  const monthIdx = {};
  const monthly = [];

  rows.forEach(function (r, i) {
    const claim = r.claim === null ? 0 : r.claim;
    const paid = r.paid === null ? 0 : r.paid;
    totalClaim += claim; totalPaid += paid;
    const pkey = String(r.cid || r.hn || r.name || '').trim();
    if (pkey && !Object.prototype.hasOwnProperty.call(patients, pkey)) { patients[pkey] = true; uniquePatientCount++; }
    if (r.paidState === 'PENDING') { pendingCount++; pendingAmount += claim; }
    else if (r.paidState === 'ERROR_C') { errorCCount++; errorCAmount += claim; }
    else if (r.paidState === 'PAID') successCount++;

    if (Object.prototype.hasOwnProperty.call(groupIdx, r.group)) groupCounts[groupIdx[r.group]].count++;
    else { groupIdx[r.group] = groupCounts.length; groupCounts.push({ group: r.group, count: 1 }); }

    if (r.monthKey) {
      if (!Object.prototype.hasOwnProperty.call(monthIdx, r.monthKey)) {
        monthIdx[r.monthKey] = monthly.length;
        monthly.push({ monthKey: r.monthKey, claim: 0, paid: 0, serviceCount: 0, uniquePatientCount: 0, claimRate: 0, _p: {} });
      }
      const m = monthly[monthIdx[r.monthKey]];
      m.claim += claim; m.paid += paid; m.serviceCount++;
      const mk = String(r.cid || r.hn || r.name || 'UNKNOWN-' + i).trim();
      if (!Object.prototype.hasOwnProperty.call(m._p, mk)) { m._p[mk] = true; m.uniquePatientCount++; }
    }
  });

  groupCounts.sort(function (a, b) { return b.count - a.count; });
  monthly.sort(function (a, b) { return a.monthKey < b.monthKey ? -1 : a.monthKey > b.monthKey ? 1 : 0; });
  monthly.forEach(function (m) { m.claimRate = tlmPct_(m.paid, m.claim); delete m._p; });

  return {
    totalRecords: totalRecords, totalClaim: totalClaim, totalPaid: totalPaid, successCount: successCount,
    pendingCount: pendingCount, pendingAmount: pendingAmount, errorCCount: errorCCount, errorCAmount: errorCAmount,
    uniquePatientCount: uniquePatientCount,
    claimCountRate: tlmPct_(successCount, totalRecords), claimAmountRate: tlmPct_(totalPaid, totalClaim),
    errorCRate: tlmPct_(errorCCount, totalRecords),
    averagePaidPerVisit: totalRecords > 0 ? totalPaid / totalRecords : 0,
    averagePaidPerPatient: uniquePatientCount > 0 ? totalPaid / uniquePatientCount : 0,
    groupCounts: groupCounts, monthly: monthly,
  };
}

function tlmParseFy_(v) {
  if (v === 'all') return 'all';
  let n = null;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string' && /^\d{1,6}$/.test(v)) n = Number(v);
  if (n === null || !Number.isInteger(n) || n < 2500 || n > 2700) throw apiError_('INVALID_INPUT');
  return n;
}

function tlmLoadRows_(svc) {
  const up = fetchUpstream_(svc, 'TLM');
  return { rows: normalizeTlmRows_(up.body), fetchedAt: up.fetchedAt };
}

// { data, fetchedAt } of tlm.summary for one fiscal year, written by cache warming only (WarmCache.js). It holds no
// person data, so it may live longer than the raw rows (up:TLM).
function tlmSumKey_(fy) {
  return 'up:TLM:sum:' + fy;
}

function tlmWarmSummary_(svc, fy) {
  const c = publicCtx_();
  const data = tlmSummary_({ fy: fy }, c, svc);
  cachePutJson_(svc, tlmSumKey_(fy), { data: data, fetchedAt: c.cachedAt }, CONFIG.UPSTREAM_TTL_SEC);
}

function tlmSummary_(params, ctx, svc) {
  const fy = tlmParseFy_(params && params.fy);
  const warm = cacheGetJson_(svc, tlmSumKey_(fy));
  if (warm && warm.data && warm.fetchedAt) {
    ctx.cachedAt = warm.fetchedAt;
    return warm.data;
  }
  const loaded = tlmLoadRows_(svc);
  ctx.cachedAt = loaded.fetchedAt;
  const rows = tlmFilterFy_(loaded.rows, fy);
  const seen = {};
  rows.forEach(function (r) { if (r.monthKey) seen[r.monthKey] = true; });
  // Rows whose date cannot be parsed belong to no FY; counted across all FYs so the gap is visible in every view.
  const undatedCount = loaded.rows.filter(function (r) { return r.ymd === null; }).length;
  return { fy: fy, stats: tlmStats_(rows), monthOptions: Object.keys(seen).sort().reverse(), undatedCount: undatedCount };
}

// Search filter for tlm.rows; needle is already trimmed and lowercased. While masked, a field that is hidden from
// the caller only matches in full, so repeated searches cannot rebuild a CID, HN or name piece by piece (PDPA).
function tlmMatchRow_(r, needle, ctx) {
  const cid = String(r.cid || '').toLowerCase();
  const hn = String(r.hn || '').trim().toLowerCase();
  const name = String(r.name || '').toLowerCase();
  if (ctx && ctx.unmasked) return cid.indexOf(needle) !== -1 || hn.indexOf(needle) !== -1 || name.indexOf(needle) !== -1;
  const digits = needle.replace(/\D/g, '');
  if (digits.length === 13 && digits === cid.replace(/\D/g, '')) return true;
  if (can_(ctx && ctx.role, 'view.hn') ? hn.indexOf(needle) !== -1 : hn === needle) return true;
  const words = name.split(/\s+/).filter(Boolean);
  return words.indexOf(needle) !== -1 || words.join(' ') === needle.replace(/\s+/g, ' ');
}

function tlmRows_(params, ctx, svc) {
  const p = params || {};
  const fy = tlmParseFy_(p.fy);
  const month = p.month === undefined ? 'all' : p.month;
  if (month !== 'all' && !(typeof month === 'string' && /^\d{4}-\d{2}$/.test(month))) throw apiError_('INVALID_INPUT');
  const page = p.page === undefined ? 1 : p.page;
  if (typeof page !== 'number' || !Number.isInteger(page) || page < 1) throw apiError_('INVALID_INPUT');
  const q = p.q === undefined ? '' : p.q;
  if (typeof q !== 'string' || q.length > 100) throw apiError_('INVALID_INPUT');

  const loaded = tlmLoadRows_(svc);
  ctx.cachedAt = loaded.fetchedAt;
  let rows = tlmFilterFy_(loaded.rows, fy);
  if (month !== 'all') rows = rows.filter(function (r) { return r.monthKey === month; });
  const needle = q.trim().toLowerCase();
  if (needle) rows = rows.filter(function (r) { return tlmMatchRow_(r, needle, ctx); });
  const start = (page - 1) * TLM_PAGE_SIZE;
  const out = rows.slice(start, start + TLM_PAGE_SIZE).map(function (r) {
    return maskPerson_({
      id: r.id, cid: r.cid, name: r.name, hn: r.hn, ymd: r.ymd, monthKey: r.monthKey, claim: r.claim, paid: r.paid,
      paidState: r.paidState, status: r.status, remark: r.remark, item: r.item,
    }, { name: 'name', cid: 'cid', hn: 'hn' }, ctx);
  });
  audit_(svc, ctx, 'view.individual', 'tlm', '-', { fy: fy, month: month, page: page, hasQuery: q !== '', unmasked: !!ctx.unmasked });
  return { rows: out, total: rows.length, page: page, pageSize: TLM_PAGE_SIZE };
}
