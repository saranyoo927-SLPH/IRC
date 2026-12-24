// CT Scan tracking import: validates rows the browser parsed, replaces ORDERS by date range, fills LEGACY / RIGHTS / COSTS.

const CT_NO_ROWS = 'ไม่พบแถวข้อมูลที่นำเข้าได้';
const CT_TOO_MANY = 'ไฟล์มีมากกว่า 20,000 แถว กรุณาแบ่งไฟล์เป็นรายเดือน';

function ctIsText_(v, max) {
  return typeof v === 'string' && v.length <= max;
}

function ctIsDate_(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(Date.UTC(+v.slice(0, 4), +v.slice(5, 7) - 1, +v.slice(8, 10)));
  return d.toISOString().slice(0, 10) === v;
}

function ctIsNum_(v) {
  return typeof v === 'number' && isFinite(v);
}

// Rows -> clean rows. Errors name the row number and the field, never a value.
function ctValidateRows_(params) {
  const p = params || {};
  if (!ctIsText_(p.fileName, 200)) throw apiError_('INVALID_INPUT', 'ชื่อไฟล์ไม่ถูกต้อง');
  if (!ctIsText_(p.sheet, 200)) throw apiError_('INVALID_INPUT', 'ชื่อชีตไม่ถูกต้อง');
  if (!Array.isArray(p.rows)) throw apiError_('INVALID_INPUT', CT_NO_ROWS);
  if (p.rows.length === 0) throw apiError_('INVALID_INPUT', CT_NO_ROWS);
  if (p.rows.length > CONFIG.CT_MAX_ROWS) throw apiError_('INVALID_INPUT', CT_TOO_MANY);
  return p.rows.map(function (raw, i) {
    const n = raw && Number.isInteger(raw.n) && raw.n > 0 ? raw.n : i + 1;
    const fail = function (what) { return apiError_('INVALID_INPUT', 'แถวที่ ' + n + ': ' + what); };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw fail('ข้อมูลแถวไม่ถูกต้อง');
    Object.keys(raw).forEach(function (k) {
      if (CT_ROW_KEYS.indexOf(k) === -1) throw fail('มีคอลัมน์ที่ระบบไม่รับ');
    });
    if (!(Number.isInteger(raw.n) && raw.n > 0)) throw fail('เลขแถวไม่ถูกต้อง');
    if (raw.type !== 'IP' && raw.type !== 'OP') throw fail('ประเภทไม่ถูกต้อง');
    if (typeof raw.ep !== 'string' || !/^[0-9A-Za-z-]{1,20}$/.test(raw.ep)) throw fail('เลข AN/VN ไม่ถูกต้อง');
    if (typeof raw.hn !== 'string' || !/^[0-9A-Za-z-]{1,20}$/.test(raw.hn)) throw fail('HN ไม่ถูกต้อง');
    if (!ctIsDate_(raw.date)) throw fail('วันที่ไม่ถูกต้อง');
    const time = raw.time === undefined ? '' : raw.time;
    if (time !== '' && !(typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time))) throw fail('เวลาไม่ถูกต้อง');
    if (!ctIsText_(raw.order, 200) || !ctNorm_(raw.order)) throw fail('ชนิด CT ไม่ถูกต้อง');
    if (!ctIsText_(raw.right, 200) || !ctNorm_(raw.right)) throw fail('สิทธิไม่ถูกต้อง');
    [['qty', 'จำนวน'], ['price', 'ราคา'], ['billed', 'เรียกเก็บ']].forEach(function (f) {
      if (!ctIsNum_(raw[f[0]]) || raw[f[0]] < 0) throw fail(f[1] + 'ไม่ถูกต้อง');
    });
    const out = {
      n: raw.n, type: raw.type, ep: raw.ep, hn: raw.hn, date: raw.date, time: time,
      order: raw.order, right: raw.right, qty: raw.qty, price: raw.price, billed: raw.billed,
    };
    ['main_right', 'billing'].forEach(function (k) {
      if (raw[k] === undefined) return;
      if (!ctIsText_(raw[k], 200)) throw fail((k === 'main_right' ? 'สิทธิหลัก' : 'การเรียกเก็บ') + 'ไม่ถูกต้อง');
      out[k] = raw[k];
    });
    [['cost', 'ต้นทุน'], ['comp', 'จ่ายชดเชย'], ['total', 'ค่าใช้จ่ายรวม']].forEach(function (f) {
      if (raw[f[0]] === undefined) return;
      if (raw[f[0]] !== '' && !ctIsNum_(raw[f[0]])) throw fail(f[1] + 'ไม่ถูกต้อง');
      out[f[0]] = raw[f[0]];
    });
    return out;
  });
}

function ctPickListed_(list, v) {
  const t = ctNorm_(v);
  for (let i = 0; i < list.length; i++) if (ctNorm_(list[i]) === t) return list[i];
  return null;
}

// Pure. data = { orders, legacy, rights, costs, importId }. Returns the sheets as they will be and the report.
function ctPlan_(rows, data) {
  const importId = data.importId || '';
  const hasKey = function (k) { return rows.some(function (r) { return Object.prototype.hasOwnProperty.call(r, k); }); };

  // ORDERS: per type present in the file, drop the stored rows of that type inside the file's date range.
  const byType = {};
  rows.forEach(function (r) {
    const t = byType[r.type] || (byType[r.type] = { n: 0, min: r.date, max: r.date, replaced: 0 });
    t.n++;
    if (r.date < t.min) t.min = r.date;
    if (r.date > t.max) t.max = r.date;
  });
  const kept = data.orders.filter(function (o) {
    const t = byType[o.type];
    if (!t || o.ct_date < t.min || o.ct_date > t.max) return true;
    t.replaced++;
    return false;
  });
  const ordersAfter = kept.concat(rows.map(function (r) {
    return {
      type: r.type, ep_key: r.ep, hn: r.hn, ct_date: r.date, ct_time: r.time, ct_order: ctNorm_(r.order),
      qty: String(r.qty), price: String(r.price), billed: String(r.billed), right_name: ctNorm_(r.right), import_id: importId,
    };
  }));

  // LEGACY: only when the file has the comp column; first numeric comp of each ep.
  let legacyAfter = data.legacy;
  let legacyN = 0;
  if (hasKey('comp')) {
    const seen = {};
    const fresh = [];
    rows.forEach(function (r) {
      if (seen[r.ep] || !ctIsNum_(r.comp)) return;
      seen[r.ep] = true;
      fresh.push({ ep_key: r.ep, comp: String(r.comp), total: ctIsNum_(r.total) ? String(r.total) : '', import_id: importId });
    });
    legacyN = fresh.length;
    legacyAfter = data.legacy.filter(function (l) { return !seen[l.ep_key]; }).concat(fresh);
  }

  // RIGHTS: names new to the table, from rows that carry both a main right and a billing kind.
  const known = {};
  data.rights.forEach(function (r) { known[ctNorm_(r.right_name)] = true; });
  const names = {};
  const nameOrder = [];
  rows.forEach(function (r) {
    const name = ctNorm_(r.right);
    if (!names[name]) { names[name] = { n: 0, pairs: {}, pairList: [] }; nameOrder.push(name); }
    const g = names[name];
    g.n++;
    if (ctNorm_(r.main_right) && ctNorm_(r.billing)) {
      const key = ctNorm_(r.main_right) + '\u0001' + ctNorm_(r.billing);
      if (!g.pairs[key]) { g.pairs[key] = true; g.pairList.push([r.main_right, r.billing]); }
    }
  });
  const rightsAdd = [];
  const rightsConflicts = [];
  const rightsUnknown = [];
  nameOrder.forEach(function (name) {
    if (known[name]) return;
    const g = names[name];
    let added = false;
    if (g.pairList.length > 1) rightsConflicts.push(name);
    else if (g.pairList.length === 1) {
      const main = ctPickListed_(CT_MAIN_RIGHTS, g.pairList[0][0]);
      const bill = ctPickListed_(CT_BILLINGS, g.pairList[0][1]);
      if (main !== null && bill !== null) { rightsAdd.push({ right_name: name, main_right: main, billing: bill }); added = true; }
    }
    if (!added) rightsUnknown.push({ right_name: name, n: g.n });
  });

  // COSTS: per CT order with no COSTS row yet, when the file has the cost column and every row agrees on one number.
  const costed = {};
  data.costs.forEach(function (c) { costed[ctNorm_(c.ct_order)] = true; });
  const orders = {};
  const orderList = [];
  rows.forEach(function (r) {
    const name = ctNorm_(r.order);
    if (!orders[name]) { orders[name] = { n: 0, values: {}, valueList: [] }; orderList.push(name); }
    const g = orders[name];
    g.n++;
    const v = r.cost === undefined ? '' : String(r.cost);
    if (!Object.prototype.hasOwnProperty.call(g.values, v)) { g.values[v] = true; g.valueList.push(v); }
  });
  const costsAdd = [];
  const costsConflicts = [];
  const costsMissing = [];
  const fileHasCost = hasKey('cost');
  orderList.forEach(function (name) {
    if (costed[name]) return;
    const g = orders[name];
    if (fileHasCost) {
      if (g.valueList.length === 1 && g.valueList[0] !== '') {
        costsAdd.push({ ct_order: name, cost: g.valueList[0], from_date: '' });
        return;
      }
      if (g.valueList.filter(function (v) { return v !== ''; }).length > 1) costsConflicts.push(name);
    }
    costsMissing.push({ ct_order: name, n: g.n });
  });

  return {
    byType: byType,
    ordersAfter: ordersAfter,
    legacyAfter: legacyAfter,
    hasLegacy: hasKey('comp'),
    rightsAdd: rightsAdd,
    costsAdd: costsAdd,
    report: {
      byType: byType,
      legacy: { n: legacyN },
      rights: { add: rightsAdd.length, conflicts: rightsConflicts, unknown: rightsUnknown },
      costs: { add: costsAdd.length, conflicts: costsConflicts, missing: costsMissing },
    },
  };
}

function ctImportRange_(byType) {
  return ['IP', 'OP'].filter(function (t) { return byType[t]; })
    .map(function (t) { return t + ' ' + byType[t].min + '..' + byType[t].max; }).join('; ');
}

function ctImportPreview_(params, ctx, svc) {
  ctStore_(svc);
  const rows = ctValidateRows_(params);
  const all = ctReadAll_(svc);
  return ctPlan_(rows, { orders: all.orders, legacy: all.legacy, rights: all.rights, costs: all.costs, importId: '' }).report;
}

function ctImportCommit_(params, ctx, svc) {
  const st = ctStore_(svc);
  const rows = ctValidateRows_(params);
  const username = ctx.user.username;
  const done = svc.lock.withLock(function () {
    const all = ctReadAll_(svc);
    const importId = svc.crypto.uuid();
    const now = svc.clock.nowIso();
    const plan = ctPlan_(rows, { orders: all.orders, legacy: all.legacy, rights: all.rights, costs: all.costs, importId: importId });
    st.writeAll('ORDERS', plan.ordersAfter);
    if (plan.hasLegacy) st.writeAll('LEGACY', plan.legacyAfter);
    if (plan.rightsAdd.length) {
      st.append('RIGHTS', plan.rightsAdd.map(function (r) {
        return { right_name: r.right_name, main_right: r.main_right, billing: r.billing, updated_at: now, updated_by: username };
      }));
    }
    if (plan.costsAdd.length) {
      st.append('COSTS', plan.costsAdd.map(function (c) {
        return { ct_order: c.ct_order, cost: c.cost, from_date: c.from_date, updated_at: now, updated_by: username };
      }));
    }
    const range = ctImportRange_(plan.byType);
    st.append('IMPORTS', [{
      import_id: importId, username: username, started_at: now, finished_at: now, file_names: params.fileName,
      kind: plan.hasLegacy ? 'LEGACY' : 'HOSXP', row_count: String(rows.length), range: range, result: JSON.stringify(plan.report),
    }]);
    ctBumpVersion_(svc);
    return { importId: importId, range: range, plan: plan };
  });
  audit_(svc, ctx, 'ct.import', 'ct', params.fileName, {
    rows: rows.length, range: done.range, legacy: done.plan.report.legacy.n,
    rightsAdded: done.plan.rightsAdd.length, costsAdded: done.plan.costsAdd.length,
  });
  let sync;
  try {
    const s = ctSync_(svc, ctx, 'import');
    sync = { ok: true, episodes: s && s.episodes !== undefined ? s.episodes : 0 };
  } catch (e) {
    sync = { ok: false, message: isApiError_(e) ? e.apiMessage : ERROR_MESSAGES.INTERNAL };
  }
  return Object.assign({}, done.plan.report, { importId: done.importId, sync: sync });
}
