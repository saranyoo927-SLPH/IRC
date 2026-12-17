// INST (Smart Instruments) proxy: legacy POST {action, ...} endpoint, dashboard summed here so raw usage rows never leave the hub.

const INST_DASH_KEY = 'up:INST:dash';
const INST_TABLE_KEY = 'up:INST:table';
const INST_RIGHTS = ['ofc', 'ucs', 'lgo', 'bkk', 'bmt', 'nhs', 'sss'];
const INST_DENIED = 'ระบบต้นทางปฏิเสธการเข้าถึง';

// The legacy reply, or UPSTREAM_FAILED. Its own error text is never relayed.
function instPost_(svc, action, params, failMsg) {
  let res;
  try {
    res = postUpstream_(svc, 'INST', Object.assign({ action: action }, params || {}));
  } catch (e) {
    if (isApiError_(e) && e.apiMessage === INST_DENIED) throw e;
    throw apiError_('UPSTREAM_FAILED', failMsg);
  }
  if (res.error !== undefined && res.error !== null && res.error !== '') {
    if (res.error === 'forbidden') throw apiError_('UPSTREAM_FAILED', INST_DENIED);
    throw apiError_('UPSTREAM_FAILED', failMsg);
  }
  return res;
}

function instNum_(v) {
  const n = parseFloat(typeof v === 'string' ? v : String(v === null || v === undefined ? '' : v));
  return Number.isFinite(n) ? n : 0;
}

function instFindKey_(keys, parts) {
  return keys.find(function (k) { return parts.some(function (p) { return k.indexOf(p) !== -1; }); });
}

function instRows_(v) {
  return (Array.isArray(v) ? v : []).filter(function (r) { return r && typeof r === 'object' && !Array.isArray(r); });
}

// Ranking of the "[... | 02 | ...]" items found in raw usage rows: name with the leading code removed, summed quantity.
function instUsageTop_(rawRows) {
  const agg = {};
  const order = [];
  (Array.isArray(rawRows) ? rawRows : []).forEach(function (row) {
    if (row === null || row === undefined) return;
    const text = typeof row === 'object' ? Object.keys(row).map(function (k) { return row[k]; }).join(' ') : String(row);
    const matches = text.match(/\[(.*?)\]/g);
    if (!matches) return;
    matches.forEach(function (m) {
      const parts = m.replace(/\[|\]/g, '').split('|').map(function (s) { return s.trim(); });
      if (parts.length < 6 || parts[1] !== '02') return;
      const qty = parseFloat(parts[4]) || 0;
      if (!(qty > 0)) return;
      const cm = parts[3].match(/^([A-Za-z0-9-]+)\s+(.*)$/);
      const name = cm ? cm[2] : parts[3];
      if (!Object.prototype.hasOwnProperty.call(agg, name)) { agg[name] = 0; order.push(name); }
      agg[name] += qty;
    });
  });
  const top = order.map(function (k) { return { name: k, value: agg[k] }; })
    .sort(function (a, b) { return b.value - a.value; }).slice(0, 10);
  return { labels: top.map(function (i) { return i.name; }), data: top.map(function (i) { return i.value; }) };
}

function instTopComp_(totalRows, keyPart) {
  if (totalRows.length === 0) return { labels: [], data: [] };
  const keys = Object.keys(totalRows[0]);
  const kItem = instFindKey_(keys, ['รายการ']);
  const kVal = instFindKey_(keys, [keyPart]);
  const top = totalRows
    .map(function (r) { return { name: kItem && r[kItem] ? String(r[kItem]) : '', v: instNum_(kVal ? r[kVal] : 0) }; })
    .filter(function (i) { return i.v > 0; })
    .sort(function (a, b) { return b.v - a.v; }).slice(0, 10);
  return { labels: top.map(function (i) { return i.name; }), data: top.map(function (i) { return i.v; }) };
}

// Ported from the legacy renderDashboard. Returns numbers only; null when there is no monthly or total data.
function instDashSummary_(body) {
  const b = body && typeof body === 'object' ? body : {};
  const monthly = instRows_(b.monthly);
  const totalRows = instRows_(b.total);
  const mData = monthly.length > 0 ? monthly : totalRows;
  if (mData.length === 0) return null;
  const keys = Object.keys(mData[0]);
  const kMonth = instFindKey_(keys, ['เดือน']);
  const kOpCount = instFindKey_(keys, ['OP(ครั้ง)', 'OP-จำนวน']);
  const kOpComp = instFindKey_(keys, ['OP(ชดเชย)', 'OP-ชดเชย']);
  const kIpCount = instFindKey_(keys, ['IP(ครั้ง)', 'IP-จำนวน']);
  const kIpComp = instFindKey_(keys, ['IP(ชดเชย)', 'IP-ชดเชย']);
  const get = function (row, k) { return k ? instNum_(row[k]) : 0; };
  const out = { opCount: 0, opComp: 0, ipCount: 0, ipComp: 0, monthly: { labels: [], op: [], ip: [] } };
  mData.forEach(function (row) {
    if (kMonth && row[kMonth]) out.monthly.labels.push(String(row[kMonth]));
    const opc = get(row, kOpComp);
    const ipc = get(row, kIpComp);
    if (kMonth) { out.monthly.op.push(opc); out.monthly.ip.push(ipc); }
    out.opCount += get(row, kOpCount); out.opComp += opc;
    out.ipCount += get(row, kIpCount); out.ipComp += ipc;
  });
  out.topOpComp = instTopComp_(totalRows, 'OP-ชดเชย');
  out.topIpComp = instTopComp_(totalRows, 'IP-ชดเชย');
  out.topOpUsage = instUsageTop_(b.opUsage);
  out.topIpUsage = instUsageTop_(b.ipUsage);
  return out;
}

// Only a successful, reduced summary is cached (never the raw body, never a failure).
function instDashLoad_(svc) {
  const hit = cacheGetJson_(svc, INST_DASH_KEY);
  if (hit && hit.fetchedAt && Object.prototype.hasOwnProperty.call(hit, 'summary')) return hit;
  const body = instPost_(svc, 'getDashboardData', {}, 'ดึงข้อมูลแดชบอร์ดอุปกรณ์ไม่สำเร็จ');
  const out = { summary: instDashSummary_(body), fetchedAt: svc.clock.nowIso() };
  try { cachePutJson_(svc, INST_DASH_KEY, out, CONFIG.UPSTREAM_TTL_SEC); } catch (e) { /* caching is best effort */ }
  return out;
}

function instDashboard_(params, ctx, svc) {
  const loaded = instDashLoad_(svc);
  ctx.cachedAt = loaded.fetchedAt;
  return { summary: loaded.summary };
}

function instStr_(v) {
  return v === null || v === undefined ? '' : String(v);
}

function instTableRows_(svc) {
  const hit = cacheGetJson_(svc, INST_TABLE_KEY);
  if (hit && Array.isArray(hit.rows) && hit.fetchedAt) return hit;
  const res = instPost_(svc, 'searchSheet1Data', { code: '', name: '' }, 'ดึงตารางราคาอ้างอิงไม่สำเร็จ');
  if (!Array.isArray(res.data)) throw apiError_('UPSTREAM_FAILED', 'ดึงตารางราคาอ้างอิงไม่สำเร็จ');
  const rows = instRows_(res.data).map(function (r) {
    const o = { code: instStr_(r.code), name: instStr_(r.name), cat: instStr_(r.cat), unit: instStr_(r.unit) };
    INST_RIGHTS.forEach(function (k) { o[k] = instNum_(r[k]); });
    return o;
  });
  const out = { rows: rows, fetchedAt: svc.clock.nowIso() };
  try { cachePutJson_(svc, INST_TABLE_KEY, out, CONFIG.UPSTREAM_TTL_SEC); } catch (e) { /* caching is best effort */ }
  return out;
}

function instTable_(params, ctx, svc) {
  const p = params || {};
  const code = p.code === undefined ? '' : p.code;
  const name = p.name === undefined ? '' : p.name;
  if (typeof code !== 'string' || code.length > 30) throw apiError_('INVALID_INPUT');
  if (typeof name !== 'string' || name.length > 100) throw apiError_('INVALID_INPUT');
  const loaded = instTableRows_(svc);
  ctx.cachedAt = loaded.fetchedAt;
  const c = code.trim().toLowerCase();
  const n = name.trim().toLowerCase();
  const rows = loaded.rows.filter(function (r) {
    return (!c || r.code.toLowerCase().indexOf(c) !== -1) && (!n || r.name.toLowerCase().indexOf(n) !== -1);
  });
  return { rows: rows };
}

function instSearch_(params, ctx, svc) {
  const k = params && params.keyword;
  if (typeof k !== 'string' || k.trim() === '' || k.length > 100) throw apiError_('INVALID_INPUT');
  const res = instPost_(svc, 'searchEquipmentData', { keyword: k.trim() }, 'ค้นหาอุปกรณ์ไม่สำเร็จ');
  if (!Array.isArray(res.data)) throw apiError_('UPSTREAM_FAILED', 'ค้นหาอุปกรณ์ไม่สำเร็จ');
  return {
    rows: instRows_(res.data).map(function (r) {
      const o = { code: instStr_(r.code), name: instStr_(r.name), unitcost: instNum_(r.unitcost) };
      INST_RIGHTS.forEach(function (right) { o[right] = instNum_(r[right]); });
      return o;
    }),
  };
}

// The INST card ignores the fiscal year. Lets api errors propagate to the home summary.
function instHomeCard_(svc) {
  const s = instDashLoad_(svc).summary;
  if (!s) return { state: 'nodata' };
  return {
    state: 'ok',
    badge: null,
    metrics: [
      { label: 'ชดเชย OP', value: s.opComp, unit: 'บาท' },
      { label: 'ชดเชย IP', value: s.ipComp, unit: 'บาท' },
    ],
  };
}

// ---- patient-level analysis, AI proxy and price updates ----
// AN/HN never arrive here: the browser sends a reference number (ref) and the legacy system only ever sees that.

const INST_HN_RE = /^[0-9A-Za-z-]{1,20}$/;
const INST_CODE_RE = /^[A-Za-z0-9-]{1,20}$/;
const INST_RIGHT_STRS = ['UCS', 'OFC', 'LGO', 'BKK', 'BMT', 'NHS', 'SSS'];
const INST_AI_MAX = 5000;

function instIsObj_(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function instIsNum_(v, min) {
  return typeof v === 'number' && Number.isFinite(v) && v >= min;
}

function instIsStr_(v, max) {
  return typeof v === 'string' && v.length <= max;
}

function instBad_() {
  return apiError_('INVALID_INPUT');
}

function instRight_(params, ctx, svc) {
  const hn = params && params.hn;
  if (typeof hn !== 'string' || !INST_HN_RE.test(hn)) throw instBad_();
  const res = instPost_(svc, 'checkPatientRight', { hn: hn }, 'ตรวจสิทธิไม่สำเร็จ');
  const r = typeof res.right === 'string' ? res.right.trim().toLowerCase() : '';
  audit_(svc, ctx, 'view.individual', 'inst', '-', { page: 'calc', lookup: 'right' });
  return { right: INST_RIGHTS.indexOf(r) !== -1 ? r : null };
}

function instAnalyzeItems_(params, ctx, svc) {
  const items = params && params.items;
  if (!Array.isArray(items) || items.length < 1 || items.length > 500) throw instBad_();
  const clean = items.map(function (it) {
    if (!instIsObj_(it) || !instIsStr_(it.name, 300) || !instIsStr_(it.unit, 50) || !instIsStr_(it.adpCode, 30) ||
        INST_RIGHT_STRS.indexOf(it.rightStr) === -1 || !instIsNum_(it.qty, 0) || !instIsNum_(it.unitPrice, 0)) throw instBad_();
    return { name: it.name, unit: it.unit, rightStr: it.rightStr, qty: it.qty, unitPrice: it.unitPrice, adpCode: it.adpCode };
  });
  const res = instPost_(svc, 'analyzeUploadedData', { items: clean }, 'วิเคราะห์รายการไม่สำเร็จ');
  if (!Array.isArray(res.data)) throw apiError_('UPSTREAM_FAILED', 'วิเคราะห์รายการไม่สำเร็จ');
  if (!instIsObj_(res.summary)) throw apiError_('UPSTREAM_FAILED', 'วิเคราะห์รายการไม่สำเร็จ');
  const sum = res.summary;
  const rows = instRows_(res.data).map(function (r) {
    return {
      name: instStr_(r.name), adpCode: instStr_(r.adpCode), rightUsed: instStr_(r.rightUsed), qty: instNum_(r.qty),
      unit: instStr_(r.unit), unitPrice: instNum_(r.unitPrice), coveredUnitPrice: instNum_(r.coveredUnitPrice),
      totalPrice: instNum_(r.totalPrice), totalCovered: instNum_(r.totalCovered), excess: instNum_(r.excess),
    };
  });
  audit_(svc, ctx, 'view.individual', 'inst', '-', { page: 'verify', count: clean.length });
  return { rows: rows, summary: { totalCost: instNum_(sum.totalCost), totalCovered: instNum_(sum.totalCovered), totalExcess: instNum_(sum.totalExcess) } };
}

function instBatchDevice_(d) {
  if (!instIsObj_(d) || !instIsStr_(d.name, 300) || !instIsStr_(d.adpCode, 30) ||
      !instIsNum_(d.qty, 0) || !instIsNum_(d.unitPrice, 0) || !instIsNum_(d.totalPrice, 0)) throw instBad_();
  return { name: d.name, adpCode: d.adpCode, qty: d.qty, unitPrice: d.unitPrice, totalPrice: d.totalPrice };
}

function instBatchPatient_(p) {
  if (!instIsObj_(p) || 'an' in p || 'hn' in p) throw instBad_();
  if (typeof p.ref !== 'number' || !Number.isInteger(p.ref) || p.ref < 0) throw instBad_();
  if (!(instIsStr_(p.date, 30) || (typeof p.date === 'number' && Number.isFinite(p.date))) || !instIsStr_(p.rightStr, 100) || typeof p.isPorRorBor !== 'boolean' || !instIsNum_(p.totalClaim, 0)) throw instBad_();
  if (!Array.isArray(p.devices) || p.devices.length > 100) throw instBad_();
  return {
    an: String(p.ref), hn: '-', date: p.date, rightStr: p.rightStr, isPorRorBor: p.isPorRorBor, totalClaim: p.totalClaim,
    devices: p.devices.map(instBatchDevice_),
  };
}

function instAnalyzeBatch_(params, ctx, svc) {
  const patients = params && params.patients;
  if (!Array.isArray(patients) || patients.length < 1 || patients.length > 300) throw instBad_();
  const clean = patients.map(instBatchPatient_);
  const res = instPost_(svc, 'analyzeBatchData', { patients: clean }, 'ตรวจสอบรายเดือนไม่สำเร็จ');
  if (!Array.isArray(res.data)) throw apiError_('UPSTREAM_FAILED', 'ตรวจสอบรายเดือนไม่สำเร็จ');
  const rows = instRows_(res.data).filter(function (r) { return /^[0-9]+$/.test(instStr_(r.an)); }).map(function (r) {
    return {
      ref: Number(instStr_(r.an)), mappedRight: instStr_(r.mappedRight), status: instStr_(r.status), mismatchCount: instNum_(r.mismatchCount),
      isPorRorBor: r.isPorRorBor === true, totalClaim: instNum_(r.totalClaim), totalCost: instNum_(r.totalCost),
      totalCovered: instNum_(r.totalCovered), totalExcess: instNum_(r.totalExcess),
      devices: instRows_(r.devices).map(function (d) {
        return {
          name: instStr_(d.name), adpCode: instStr_(d.adpCode), qty: instNum_(d.qty), unitPrice: instNum_(d.unitPrice),
          totalPrice: instNum_(d.totalPrice), coveredUnitPrice: instNum_(d.coveredUnitPrice), isMismatch: d.isMismatch === true, excess: instNum_(d.excess),
        };
      }),
    };
  });
  audit_(svc, ctx, 'view.individual', 'inst', '-', { page: 'audit', count: clean.length });
  return { rows: rows };
}

function instAiResult_(res) {
  if (typeof res.result !== 'string') throw apiError_('UPSTREAM_FAILED', 'วิเคราะห์ด้วย AI ไม่สำเร็จ');
  return { result: res.result.slice(0, INST_AI_MAX) };
}

function instAiItem_(params, ctx, svc) {
  const devices = params && params.devices;
  if (!Array.isArray(devices) || devices.length < 1 || devices.length > 100) throw instBad_();
  const clean = devices.map(function (d) {
    if (!instIsObj_(d) || typeof d.adpCode !== 'string' || !/^[A-Za-z0-9-]{0,20}$/.test(d.adpCode) || typeof d.name !== 'string' ||
        !instIsNum_(d.qty, 0) || d.qty > 100000) throw instBad_();
    const name = d.name.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
    return { adpCode: d.adpCode, name: name, qty: d.qty };
  });
  return instAiResult_(instPost_(svc, 'analyzeAnomalyWithAI', { devices: clean }, 'วิเคราะห์ด้วย AI ไม่สำเร็จ'));
}

// The prompt is built here from two checked integers; nothing free-form from the caller reaches the AI.
function instAiBatch_(params, ctx, svc) {
  const total = params && params.total;
  const abnormal = params && params.abnormal;
  if (!Number.isInteger(total) || !Number.isInteger(abnormal) || abnormal < 0 || abnormal > total || total > 100000) throw instBad_();
  return instAiResult_(instPost_(svc, 'generateAIResponse', { prompt: 'วิเคราะห์ ' + total + ' ราย ผิดปกติ ' + abnormal + ' ราย' }, 'วิเคราะห์ด้วย AI ไม่สำเร็จ'));
}

function instUpdatePrices_(params, ctx, svc) {
  const updates = params && params.updates;
  const rights = params && params.rights;
  if (!Array.isArray(updates) || updates.length < 1 || updates.length > 200) throw instBad_();
  if (!Array.isArray(rights) || rights.length < 1 || rights.some(function (r, i) { return INST_RIGHTS.indexOf(r) === -1 || rights.indexOf(r) !== i; })) throw instBad_();
  const clean = updates.map(function (u) {
    if (!instIsObj_(u) || typeof u.code !== 'string' || !INST_CODE_RE.test(u.code)) throw instBad_();
    if (typeof u.newPrice !== 'number' || !Number.isFinite(u.newPrice) || u.newPrice <= 0 || u.newPrice > 10000000) throw instBad_();
    return { code: u.code, newPrice: u.newPrice };
  });
  const cleanRights = rights.slice();
  instPost_(svc, 'updateSheet1Prices', { updates: clean, rights: cleanRights }, 'แก้ไขราคาไม่สำเร็จ');
  clearUpstreamCache_(svc, 'INST:table');
  audit_(svc, ctx, 'inst.price.update', 'inst', '-', {
    count: clean.length, rights: cleanRights, codes: clean.slice(0, 50).map(function (u) { return u.code; }),
    prices: clean.slice(0, 50).map(function (u) { return u.newPrice; }),
  });
  return { updated: clean.length };
}
