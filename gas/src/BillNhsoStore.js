// IRC-BILL: the versions of the figures pulled from the NHSO sites, which version is served, and the bill.nhso.* actions.
//
// SMT (transfers) and MIS (monthly figures) are saved, kept and rolled back apart. A save writes its rows first and turns the
// version on last, in one write of the IMPORTS state column, so a save that stops midway leaves the version before in use.

const BILL_NHSO_NOT_INSTALLED = 'ยังไม่ได้ติดตั้งส่วนอัปเดตจาก สปสช. กรุณารัน setup อีกครั้ง';
const BILL_NHSO_KEEP = 3; // versions kept per fiscal year and part, the one in use included
const BILL_NHSO_CHANGE_PCT = 5;
const BILL_NHSO_PARTS = { smt: 'SMT', mis: 'MIS' };
const BILL_NHSO_SHEET = { smt: 'SMT', mis: 'FIG' };

function billNhsoInstalled_(svc) { return !!svc.props.get('BILL_SPREADSHEET_ID'); }
function billNhsoVersion_(svc) { return svc.props.get('BILL_VER') || '0'; }
// Called after the last write: the new version number must not be seen before the rows it stands for.
function billNhsoBump_(svc) {
  if (typeof SpreadsheetApp !== 'undefined' && SpreadsheetApp.flush) SpreadsheetApp.flush();
  svc.props.set('BILL_VER', String((parseInt(billNhsoVersion_(svc), 10) || 0) + 1));
}

function billNhsoStore_(svc) {
  if (!billNhsoInstalled_(svc)) throw apiError_('INTERNAL', BILL_NHSO_NOT_INSTALLED);
  return svc.store('bill');
}

function billNhsoParseFy_(svc, v) {
  const fy = billParseFy_(svc, v);
  if (fy < BILL_NHSO_FIRST_FY) throw billBad_('ปีงบ ' + fy + ' ใช้ข้อมูลจากชีทเท่านั้น');
  return fy;
}

// Rows once per key, the first kept. A prune that stops between writing the kept rows and clearing the old tail leaves the
// last rows in the sheet twice; patchMany writes to the first.
function billNhsoOnce_(rows, keyOf) {
  const seen = Object.create(null);
  return rows.filter(function (r) { const k = keyOf(r); if (seen[k]) return false; seen[k] = true; return true; });
}
function billNhsoAllImports_(st) { return billNhsoOnce_(st.read('IMPORTS'), function (r) { return r.import_id; }); }
function billNhsoImports_(st, fy) {
  return billNhsoAllImports_(st).filter(function (r) { return r.fy === String(fy); });
}

function billNhsoActiveOf_(imports, part) {
  return imports.filter(function (r) { return r.part === BILL_NHSO_PARTS[part] && r.state === 'ACTIVE'; })[0] || null;
}

// The stored rows of one version, as they were saved. Fewer or more rows than the save wrote is an error, never a smaller total.
function billNhsoRows_(st, part, imp) {
  const rows = billNhsoOnce_(st.read(BILL_NHSO_SHEET[part]).filter(function (r) { return r.import_id === imp.import_id; }), function (r) { return r.row_no; });
  if (rows.length !== Number(imp.row_count)) throw apiError_('INTERNAL', 'ข้อมูลที่บันทึกจาก สปสช. ไม่ครบ กรุณาดึงข้อมูลใหม่ หรือกลับไปใช้ครั้งก่อน');
  if (part === 'smt') {
    return rows.map(function (r) {
      const o = { code: r.code };
      BILL_SMT_TEXT.forEach(function (k) { o[k] = r[k]; });
      BILL_SMT_NUM.forEach(function (k) { o[k] = Number(r[k]); });
      return o;
    });
  }
  return rows.map(function (r) { return { s: r.s, k: r.k, m: r.m, label: r.label, n: Number(r.n), v: Number(r.v) }; });
}

function billNhsoSourceOf_(st, fy) {
  const rows = st.read('SOURCES').filter(function (r) { return r.fy === String(fy); });
  return rows.length && rows[rows.length - 1].source === 'nhso' ? 'nhso' : 'sheet';
}

// { source: 'sheet' } or { source: 'nhso', smt, mis, smtAt, misAt, version }, cached per version of IRC-BILL.
function billNhsoActive_(svc, fy) {
  if (fy < BILL_NHSO_FIRST_FY || !billNhsoInstalled_(svc)) return { source: 'sheet' };
  const version = billNhsoVersion_(svc);
  if (version === '0') return { source: 'sheet' }; // nothing was ever saved
  const key = 'bill:nhso:' + fy + ':' + version;
  const hit = cacheGetJson_(svc, key);
  if (hit && hit.source) return hit;
  const st = billNhsoStore_(svc);
  let out = { source: billNhsoSourceOf_(st, fy) };
  if (out.source === 'nhso') {
    const imports = billNhsoImports_(st, fy);
    const smt = billNhsoActiveOf_(imports, 'smt');
    const mis = billNhsoActiveOf_(imports, 'mis');
    if (!smt || !mis) throw apiError_('INTERNAL', 'ไม่พบข้อมูลที่บันทึกจาก สปสช. กรุณาดึงข้อมูลใหม่');
    out = {
      source: 'nhso', version: version, smtAt: smt.at, misAt: mis.at,
      smt: billNhsoSmtBuild_(billNhsoRows_(st, 'smt', smt)),
      mis: billNhsoSections_(billNhsoRows_(st, 'mis', mis), fy),
    };
  }
  try { cachePutJson_(svc, key, out, CONFIG.UPSTREAM_TTL_SEC); } catch (e) { /* caching is best effort */ }
  return out;
}

// Metrics of raw parts on their own (either may be null), without the sheet.
function billNhsoPartMetrics_(smtRows, figs, fy) {
  const d = {};
  if (smtRows) d.smt = billNhsoSmtBuild_(smtRows).smt;
  if (figs) {
    const mis = billNhsoSections_(figs, fy);
    BILL_MIS_KEYS.forEach(function (k) { d[k] = mis[k]; });
    d.otherFunds = { summary: { totalBkk: billSum_(mis.other, 'bkk'), totalBmta: billSum_(mis.other, 'bmta'), totalTeacher: billSum_(mis.other, 'teacher'), totalSrt: billSum_(mis.other, 'srt') } };
  }
  return billNhsoMetrics_(d);
}

function billNhsoSheetMetrics_(svc, fy) {
  try {
    const l = billLoadSheet_(svc, fy);
    return typeof l.fyReturned === 'number' && l.fyReturned !== fy ? null : billNhsoMetrics_(l.data);
  } catch (e) { return null; }
}

// [{ key, label, unit, prev, now, sheet }]; prev, now, sheet are lists of metrics or null.
function billNhsoCompare_(prev, now, sheet) {
  const val = function (list, i) { return list ? list[i].value : null; };
  return billNhsoMetrics_({}).map(function (m, i) {
    return { key: m.key, label: m.label, unit: m.unit, prev: val(prev, i), now: val(now, i), sheet: val(sheet, i) };
  });
}

// Totals per table and month, for the "a past month changed" warning.
function billNhsoMonthTotals_(smtRows, figs, fy) {
  const out = {};
  const add = function (label, month, v) { const k = label + '|' + month; out[k] = (out[k] || 0) + v; };
  (smtRows || []).forEach(function (r) { add('เงินโอน SMT', billPostingDate_(r.postingDate).month, r.total); });
  const NAME = { op: 'OP', ip: 'IP (AdjRW)', anc: 'ANC', telemed: 'Telemedicine', hcDrug: 'HC-Drug', ofc: 'OFC', lgo: 'LGO', other: 'กองทุนอื่น' };
  (figs || []).forEach(function (f) {
    if (NAME[f.s] && !((f.s === 'ofc' || f.s === 'lgo') && f.k !== 'total')) add(NAME[f.s], billFyMonth_(fy, f.m), f.v);
    if (f.k === 'sent' || f.k === 'failed') add(NAME[f.s].slice(0, 2) + (f.k === 'sent' ? ' จำนวนส่ง' : ' จำนวนไม่ผ่าน'), billFyMonth_(fy, f.m), f.n);
  });
  return out;
}

// Months that had ended before `iso`, as labels of fiscal year fy.
function billNhsoEndedMonths_(fy, iso) {
  const ym = iso.slice(0, 7);
  const out = {};
  BILL_FY_MONTHS.forEach(function (m) {
    if ((Number(m) >= 10 ? fy - 544 : fy - 543) + '-' + m < ym) out[billFyMonth_(fy, m)] = true;
  });
  return out;
}

function billNhsoWarnings_(fy, next, prev) {
  const out = [];
  if (next.smt) {
    if (next.smt.duplicates) out.push('เว็บส่งรายการ SMT ที่เหมือนกันทุกช่อง ' + next.smt.duplicates + ' แถว ระบบนับทุกแถว');
    if (prev.smt) {
      if (next.smt.rows.length < prev.smt.rows.length) out.push('จำนวนรายการ SMT ลดลงจาก ' + prev.smt.rows.length + ' เป็น ' + next.smt.rows.length);
      if (next.smt.sums.total < billR2_(billSum_(prev.smt.rows, 'total'))) out.push('ยอดคงเหลือ SMT ลดลงจากครั้งก่อน');
    }
  }
  // Lists without months only grow during a year.
  if (next.mis && prev.mis) {
    [['kidney', 'ไตวาย'], ['ktp', 'KTP-Claim'], ['moph', 'MOPH-Claim']].forEach(function (x) {
      const sumOf = function (list) { return billR2_(billSum_(list.filter(function (f) { return f.s === x[0]; }), 'v')); };
      if (sumOf(next.mis.rows) < sumOf(prev.mis.rows)) out.push('ยอด ' + x[1] + ' ลดลงจากครั้งก่อน');
    });
  }
  ['smt', 'mis'].forEach(function (part) {
    if (prev.broken[part]) out.push('อ่านข้อมูล ' + BILL_NHSO_PARTS[part] + ' ครั้งก่อนไม่ได้ จึงเทียบไม่ได้');
    if (!next[part] || !prev[part]) return;
    const totals = function (x) { return part === 'smt' ? billNhsoMonthTotals_(x.rows, null, fy) : billNhsoMonthTotals_(null, x.rows, fy); };
    const a = totals(prev[part]), b = totals(next[part]);
    const ended = billNhsoEndedMonths_(fy, prev[part].at);
    const keys = Object.keys(a).concat(Object.keys(b).filter(function (k) { return !Object.prototype.hasOwnProperty.call(a, k); }));
    keys.forEach(function (k) {
      const p = k.split('|');
      const was = a[k] || 0, now = b[k] || 0;
      if (ended[p[1]] && Math.abs(now - was) > Math.max(0.01, Math.abs(was) * BILL_NHSO_CHANGE_PCT / 100)) out.push(p[0] + ' เดือน ' + p[1] + ' เปลี่ยนเกิน ' + BILL_NHSO_CHANGE_PCT + '%');
    });
  });
  return out;
}

// Checks the request against what is stored. params: { fy, smt?, mis?, codes?: [{ fund, sub, code }] }.
function billNhsoCheck_(params, svc) {
  const p = params || {};
  const st = billNhsoStore_(svc);
  const fy = billNhsoParseFy_(svc, p.fy);
  if (!p.smt && !p.mis) throw billBad_('ไม่มีข้อมูลที่จะบันทึก');
  const codes = p.codes === undefined ? [] : p.codes;
  if (!Array.isArray(codes) || codes.length > 200) throw billBad_('รหัสกองทุนไม่ถูกต้อง');
  codes.forEach(function (c) {
    if (!billIsObj_(c) || typeof c.fund !== 'string' || typeof c.sub !== 'string' || c.fund.length > BILL_STR_MAX || c.sub.length > BILL_STR_MAX || BILL_FUND_CODES.indexOf(c.code) === -1) throw billBad_('รหัสกองทุนไม่ถูกต้อง');
  });
  const saved = billCodeMap_(st.read('FUNDMAP'));
  const map = billCodeMap_(st.read('FUNDMAP').concat(codes));
  const next = { smt: p.smt ? billNhsoSmt_(p.smt, fy, map) : null, mis: p.mis ? { rows: billNhsoFigs_(p.mis) } : null };

  const imports = billNhsoImports_(st, fy);
  const prev = { smt: null, mis: null, broken: {} };
  ['smt', 'mis'].forEach(function (part) {
    const imp = billNhsoActiveOf_(imports, part);
    if (!imp) return;
    try { prev[part] = { rows: billNhsoRows_(st, part, imp), at: imp.at }; } catch (e) { prev.broken[part] = true; } // a bad version must not block its replacement
  });
  // Codes that differ from what is stored, once per pair.
  const fresh = {};
  if (next.smt) next.smt.pairs.forEach(function (x) { const k = billPairKey_(x.fund, x.sub); if (x.code && saved[k] !== x.code) fresh[k] = { fund: x.fund, sub: x.sub, code: x.code }; });
  return { st: st, fy: fy, next: next, prev: prev, imports: imports, freshCodes: Object.keys(fresh).map(function (k) { return fresh[k]; }), warnings: billNhsoWarnings_(fy, next, prev) };
}

function billNhsoPreview_(params, ctx, svc) {
  const c = billNhsoCheck_(params, svc);
  const rowsOf = function (x) { return x ? x.rows : null; };
  return {
    fy: c.fy,
    pairs: c.next.smt ? c.next.smt.pairs : [],
    warnings: c.warnings,
    compare: billNhsoCompare_(billNhsoPartMetrics_(rowsOf(c.prev.smt), rowsOf(c.prev.mis), c.fy), billNhsoPartMetrics_(rowsOf(c.next.smt), rowsOf(c.next.mis), c.fy), billNhsoSheetMetrics_(svc, c.fy)),
  };
}

// Versions beyond the kept ones, and saves that never finished, leave with their rows.
function billNhsoPrune_(st) {
  const imports = billNhsoAllImports_(st);
  const groups = {};
  imports.forEach(function (r) { const k = r.fy + '|' + r.part; (groups[k] || (groups[k] = [])).push(r); });
  const keep = {};
  Object.keys(groups).forEach(function (k) {
    const list = groups[k].filter(function (r) { return r.state === 'ACTIVE' || r.state === 'KEPT'; }).reverse();
    list.sort(function (a, b) { return (b.state === 'ACTIVE') - (a.state === 'ACTIVE') || (a.at < b.at ? 1 : a.at > b.at ? -1 : 0); });
    list.slice(0, BILL_NHSO_KEEP).forEach(function (r) { keep[r.import_id] = true; });
  });
  const kept = function (r) { return keep[r.import_id] === true; };
  ['SMT', 'FIG', 'IMPORTS'].forEach(function (name) {
    const rows = st.read(name);
    const left = billNhsoOnce_(rows.filter(kept), function (r) { return r.import_id + '|' + (r.row_no || ''); });
    if (left.length < rows.length) st.writeAll(name, left);
  });
}

function billNhsoSave_(params, ctx, svc) {
  const done = svc.lock.withLock(function () {
    const c = billNhsoCheck_(params, svc);
    if (c.next.smt && c.next.smt.unmapped.length) throw billBad_('มีกองทุนที่ยังไม่ได้เลือกรหัส ' + c.next.smt.unmapped.length + ' ชื่อ');
    if (c.warnings.length && params.ack !== true) throw apiError_('CONFLICT', 'มีคำเตือนที่ต้องรับทราบก่อนบันทึก กรุณาตรวจอีกครั้ง');
    const now = svc.clock.nowIso();
    const user = ctx.user.username;
    const patches = {};
    const saved = {};
    ['smt', 'mis'].forEach(function (part) {
      if (!c.next[part]) return;
      const id = svc.crypto.uuid();
      const rows = c.next[part].rows;
      const total = part === 'smt' ? c.next.smt.sums.total : billR2_(rows.reduce(function (a, r) { return a + (r.k === 'op' || r.k === 'ip' || r.k === 'adjrw' ? 0 : r.v); }, 0));
      c.st.append('IMPORTS', [{ import_id: id, fy: c.fy, part: BILL_NHSO_PARTS[part], state: 'WRITING', username: user, at: now, row_count: rows.length, total: total }]);
      c.st.append(BILL_NHSO_SHEET[part], rows.map(function (r, i) { return Object.assign({ import_id: id, row_no: i + 1, fy: c.fy }, r); }));
      const old = billNhsoActiveOf_(c.imports, part);
      if (old) patches[old.import_id] = { state: 'KEPT' };
      patches[id] = { state: 'ACTIVE' };
      saved[part] = { rows: rows.length, total: total };
    });
    if (c.freshCodes.length) c.st.append('FUNDMAP', c.freshCodes.map(function (x) { return { fund: x.fund, sub: x.sub, code: x.code, updated_at: now, updated_by: user }; }));
    c.st.patchMany('IMPORTS', 'import_id', patches);
    billNhsoBump_(svc);
    try { billNhsoPrune_(c.st); } catch (e) { console.error('bill.nhso prune', e && e.name); } // the save stands; the next one prunes again
    return { fy: c.fy, saved: saved, codes: c.freshCodes.length, warnings: c.warnings.length };
  });
  audit_(svc, ctx, 'bill.nhso.save', 'bill', String(done.fy), { saved: done.saved, codes: done.codes, warnings: done.warnings });
  return done;
}

function billNhsoActivate_(params, ctx, svc) {
  const done = svc.lock.withLock(function () {
    const st = billNhsoStore_(svc);
    const fy = billNhsoParseFy_(svc, params.fy);
    const imports = billNhsoImports_(st, fy);
    const imp = imports.filter(function (r) { return r.import_id === params.id && r.state === 'KEPT'; })[0];
    if (!imp) throw billBad_('ไม่พบข้อมูลครั้งที่เลือก');
    const part = imp.part === 'SMT' ? 'smt' : 'mis';
    billNhsoRows_(st, part, imp); // only a whole version may be served
    const patches = {};
    const old = billNhsoActiveOf_(imports, part);
    if (old) patches[old.import_id] = { state: 'KEPT' };
    patches[imp.import_id] = { state: 'ACTIVE' };
    st.patchMany('IMPORTS', 'import_id', patches);
    billNhsoBump_(svc);
    return { fy: fy, part: imp.part, at: imp.at };
  });
  audit_(svc, ctx, 'bill.nhso.activate', 'bill', String(done.fy), { part: done.part, at: done.at });
  return done;
}

function billNhsoSource_(params, ctx, svc) {
  const source = params.source;
  if (source !== 'sheet' && source !== 'nhso') throw billBad_('แหล่งข้อมูลไม่ถูกต้อง');
  const fy = billNhsoParseFy_(svc, params.fy);
  svc.lock.withLock(function () {
    const st = billNhsoStore_(svc);
    if (source === 'nhso') {
      const imports = billNhsoImports_(st, fy);
      ['smt', 'mis'].forEach(function (part) {
        const imp = billNhsoActiveOf_(imports, part);
        if (!imp) throw billBad_('ต้องบันทึกข้อมูล ' + BILL_NHSO_PARTS[part] + ' ก่อนจึงสลับแหล่งได้');
        billNhsoRows_(st, part, imp);
      });
    }
    st.append('SOURCES', [{ fy: fy, source: source, updated_at: svc.clock.nowIso(), updated_by: ctx.user.username }]);
    billNhsoBump_(svc);
  });
  audit_(svc, ctx, 'bill.nhso.source', 'bill', String(fy), { source: source });
  return { fy: fy, source: source };
}

function billNhsoGet_(params, ctx, svc) {
  const fy = billParseFy_(svc, params.fy);
  if (fy < BILL_NHSO_FIRST_FY) return { fy: fy, allowed: false };
  const st = billNhsoStore_(svc);
  const imports = billNhsoImports_(st, fy);
  const metrics = { smt: null, mis: null };
  const broken = [];
  ['smt', 'mis'].forEach(function (part) {
    const imp = billNhsoActiveOf_(imports, part);
    if (!imp) return;
    try { metrics[part] = billNhsoRows_(st, part, imp); } catch (e) { broken.push(BILL_NHSO_PARTS[part]); }
  });
  const history = function (part) {
    return imports.filter(function (r) { return r.part === BILL_NHSO_PARTS[part] && (r.state === 'ACTIVE' || r.state === 'KEPT'); })
      .reverse().map(function (r) { return { id: r.import_id, at: r.at, username: r.username, rows: Number(r.row_count), total: Number(r.total), active: r.state === 'ACTIVE' }; });
  };
  const any = metrics.smt || metrics.mis;
  return {
    fy: fy, allowed: true, source: billNhsoSourceOf_(st, fy), codes: BILL_FUND_CODES.slice(), broken: broken,
    history: { smt: history('smt'), mis: history('mis') },
    compare: any ? billNhsoCompare_(null, billNhsoPartMetrics_(metrics.smt, metrics.mis, fy), billNhsoSheetMetrics_(svc, fy)) : [],
  };
}
