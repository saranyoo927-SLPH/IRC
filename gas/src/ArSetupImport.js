// SETUP (HOSxP setup files, spec 6.3) and MIGRATE (the legacy register, spec 6.4) kinds of the staged import:
// row validators, previews and commits. See arImportKinds_ for the contract each function meets.

const AR_AN_RE = /^[0-9A-Za-z-]{1,20}$/;
const AR_CONFLICTS_MAX = 500;
const AR_RESETUP_REASON = 'ตั้งหนี้ใหม่ยอดเปลี่ยน';
const AR_RESETUP_CR_REASON = 'ใช้ยอด CR จากไฟล์แทนยอดที่แยกไว้';
const AR_REF_MAX = 64;
const AR_RECEIPT_MAX = 40;

// Row field readers: each throws INVALID_INPUT '<why> แถวที่ n' and never echoes the value.
function arRowError_(why, i) {
  return apiError_('INVALID_INPUT', why + ' แถวที่ ' + (i + 1));
}

// A string (or nothing, read as ''), trimmed, at most max characters.
function arRowText_(v, max, why, i) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string' || v.trim().length > max) throw arRowError_(why, i);
  return v.trim();
}

function arRowDate_(v, why, i) {
  const s = arRowText_(v, 10, why, i);
  if (s !== '' && !dmisValidYmd_(s)) throw arRowError_(why, i);
  return s;
}

function arRowMoney_(v, why, i) {
  if (typeof v !== 'number' || !isFinite(v)) throw arRowError_(why, i);
  return arRound2_(v);
}

function arRowAn_(v, i) {
  const s = arRowText_(v, 20, 'AN ไม่ถูกต้อง', i);
  if (!AR_AN_RE.test(s)) throw arRowError_('AN ไม่ถูกต้อง', i);
  return s;
}

function arRowObject_(raw, i) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw arRowError_('ข้อมูลไม่ถูกต้อง', i);
  return raw;
}

// A new CASES row: c gives the case fields, every other column is ''.
function arNewCaseRow_(svc, c, source, importId, now) {
  const row = {};
  SCHEMA.ar.CASES.forEach(function (k) { row[k] = c[k] === undefined || c[k] === null ? '' : String(c[k]); });
  row.case_id = arNewCaseId_(svc);
  row.source = source;
  row.import_id = importId;
  row.created_at = now;
  row.updated_at = now;
  return row;
}

// [{ right_name, n }] of the rows whose right_name has no MAPPING row, sorted by right_name.
function arUnmappedList_(rows, mapIdx) {
  const n = Object.create(null);
  rows.forEach(function (r) {
    if (!mapIdx[arNormRight_(r.right_name)]) n[r.right_name] = (n[r.right_name] || 0) + 1;
  });
  return Object.keys(n).sort().map(function (k) { return { right_name: k, n: n[k] }; });
}

// ---- SETUP ----

// IPD { an, hn, name, admit_date, disch_date, … } (staged as is: its base is the AN, arImportJob_); OPD { key, vn, hn, name,
// service_date, … } staged as { base: key, an: VN, hn, name, admit_date, disch_date, … } (arOpdSetupFields_). Both then
// right_name (may be blank: counted as unmapped), gross, cr (0 ≤ cr ≤ gross).
function arSetupValidate_(raw, i, rule) {
  const src = arRowObject_(raw, i);
  const r = rule === 'OPD' ? arOpdSetupFields_(src, i) : {
    an: arRowAn_(src.an, i),
    hn: arRowText_(src.hn, 20, 'HN ไม่ถูกต้อง', i),
    name: arRowText_(src.name, 120, 'ชื่อยาวเกินไป', i),
    admit_date: arRowDate_(src.admit_date, 'วันที่รับรักษาไม่ถูกต้อง', i),
    disch_date: arRowDate_(src.disch_date, 'วันที่จำหน่ายไม่ถูกต้อง', i),
  };
  r.right_name = arNormRight_(arRowText_(src.right_name, 120, 'ชื่อสิทธิไม่ถูกต้อง', i));
  r.gross = arRowMoney_(src.gross, 'ภาระหนี้ไม่ถูกต้อง', i);
  r.cr = arRowMoney_(src.cr, 'ยอด CR ไม่ถูกต้อง', i);
  if (r.cr < 0) throw arRowError_('ยอด CR ติดลบ', i);
  if (r.cr > 0 && r.cr > r.gross) throw arRowError_('ยอด CR มากกว่าภาระหนี้', i);
  return r;
}

// The CR an AN had at setup: gross_amount − setup_amount of its MAIN. CR and PRB rows can later carry staff or
// migrated splits (the MAIN's adj carries the minus), so the CR row's own setup is used only without a MAIN gross
// (legacy and migrated OPD rows) or without a MAIN. A staff "แยก CR" row (source SPLIT) is made only while the base has
// no CR row, so beside a MAIN without gross its setup-time cr is 0.
function arSetupTimeCr_(main, crRow) {
  if (main && String(main.gross_amount) !== '' && isFinite(Number(main.gross_amount))) {
    return arRound2_(Number(main.gross_amount) - (Number(main.setup_amount) || 0));
  }
  if (main && crRow && crRow.source === 'SPLIT') return 0;
  return crRow ? arRound2_(Number(crRow.setup_amount) || 0) : 0;
}

// Each SETUP row against CASES, keyed on its base (IPD the AN, OPD the visit key): new (neither base nor base:CR
// exists), same (MAIN has setup = gross − cr, the same HOSxP right, origin_right, and the same setup-time cr,
// arSetupTimeCr_, and crSplit is 0), else conflict. The MAIN's right_name is not compared: a staff right change
// (right_name only) must not turn an overlapping weekly file into conflicts. crSplit, for a CR row made by a staff
// "แยก CR" (source SPLIT, its minus in the MAIN's adj) when the file has a cr for the base, is what that row's setup,
// less any adj that lowers it, holds beyond the setup-time cr: the file's cr replaces it. A CR row staff already set
// right by hand thus has none, and a raise by hand stays on the CR row. A file without a cr leaves the split alone. A
// base repeated in the import is refused ('AN ซ้ำ', OPD 'ครั้งบริการซ้ำ').
function arSetupPlan_(rows, cases, rule) {
  const byKey = Object.create(null);
  cases.forEach(function (c) { byKey[c.case_key] = c; });
  const seen = Object.create(null);
  const dupWhy = rule === 'OPD' ? 'ครั้งบริการซ้ำ' : 'AN ซ้ำ';
  return rows.map(function (r, i) {
    if (seen[r.base]) throw apiError_('INVALID_INPUT', dupWhy + ' แถวที่ ' + (i + 1));
    seen[r.base] = true;
    const main = byKey[r.base] || null;
    const crRow = byKey[r.base + ':CR'] || null;
    const old = {
      right: main ? main.origin_right : '',
      setup: main ? arRound2_(Number(main.setup_amount) || 0) : 0,
      cr: arSetupTimeCr_(main, crRow),
    };
    const next = { right: r.right_name, setup: arRound2_(r.gross - r.cr), cr: r.cr };
    const crSetup = crRow ? Number(crRow.setup_amount) || 0 : 0;
    const crAdj = crRow ? Number(crRow.adj_amount) || 0 : 0;
    const split = main && crRow && crRow.source === 'SPLIT' ? arRound2_(crSetup + Math.min(crAdj, 0) - old.cr) : 0;
    const crSplit = r.cr > 0 && split > 0 ? split : 0;
    let status = 'conflict';
    if (!main && !crRow) status = 'new';
    else if (main && old.setup === next.setup && arNormRight_(old.right) === next.right && old.cr === next.cr && crSplit === 0) status = 'same';
    return { i: i, row: r, status: status, main: main, crRow: crRow, old: old, next: next, crSplit: crSplit };
  });
}

function arSetupPreview_(job) {
  const plan = arSetupPlan_(job.rows, job.store.read('CASES'), job.rule);
  const mapIdx = arMappingIndex_(job.store.read('MAPPING'));
  const fullId = can_(job.ctx.role, 'view.hn');
  const counts = { new: 0, same: 0, conflict: 0 };
  const accounts = Object.create(null);
  const conflicts = [];
  let zero = 0;
  let negative = 0;
  plan.forEach(function (p) {
    const r = p.row;
    counts[p.status]++;
    if (r.gross === 0) zero++;
    if (r.gross < 0) negative++;
    if (p.status === 'new') {
      const m = mapIdx[r.right_name];
      const acct = m ? m.ar_account : '';
      const group = m ? m.group : AR_UNMAPPED;
      const key = acct + '\u0001' + group;
      const a = accounts[key] || (accounts[key] = { ar_account: acct, group: group, n: 0, gross: 0, main: 0, cr: 0 });
      a.n++;
      a.gross += r.gross;
      a.main += p.next.setup;
      a.cr += r.cr;
    }
    if (p.status === 'conflict' && conflicts.length < AR_CONFLICTS_MAX) {
      conflicts.push({
        i: p.i, an: arPreviewId_(job.rule, r.base, fullId), name: job.ctx.unmasked ? r.name : maskName_(r.name), old: p.old, new: p.next,
        crSplit: p.crSplit,
      });
    }
  });
  const byAccount = Object.keys(accounts).sort().map(function (k) {
    const a = accounts[k];
    return { ar_account: a.ar_account, group: a.group, n: a.n, gross: arRound2_(a.gross), main: arRound2_(a.main), cr: arRound2_(a.cr) };
  });
  return {
    kind: 'SETUP', total: plan.length, counts: counts, byAccount: byAccount, unmapped: arUnmappedList_(job.rows, mapIdx),
    zero: zero, negative: negative, conflicts: conflicts, conflictTotal: counts.conflict,
  };
}

// Cases are keyed on the row's base (IPD the AN, OPD the visit key).
// new → MAIN (setup gross − cr) and, when cr > 0, base:CR (right cr_right). A chosen conflict sets the MAIN's setup,
// gross and origin_right, and its right_name only when the HOSxP right itself changed (old origin_right ≠ file right),
// so a staff right change stands when only amounts differ; the CR row moves by new cr − setup-time cr (created with the
// new cr when missing). adj_amount changes only to hand a replaced CR split back (arSetupPlan_ crSplit): the MAIN's adj
// gains crSplit and the CR row's setup loses it, so the CR row ends at the file's cr (plus any raise by hand). Each
// change is logged as 'resetup': when right_name changes, −due old under the old right_name and +due new under the new
// one (adj as it was); otherwise the setup difference under the current right_name; a handed-back split logs +crSplit
// (field adj_amount) under the MAIN's right_name after the change; a CR change logs its delta under cr_right.
function arSetupCommit_(job, apply) {
  const store = job.store;
  const plan = arSetupPlan_(job.rows, store.read('CASES'), job.rule);
  const crRight = arRegSettings_(store).cr_right;
  const now = job.svc.clock.nowIso();
  const importId = job.imp.import_id;
  const username = job.ctx.user.username;
  const added = [];
  const patches = {};
  const log = [];
  const res = { created: 0, crCreated: 0, same: 0, conflicts: 0, applied: 0 };
  let setupTotal = 0;
  const caseOf = function (r, key, kind, right, setup, gross) {
    return arNewCaseRow_(job.svc, {
      case_key: key, an: r.an, hn: r.hn, name: r.name, admit_date: r.admit_date, disch_date: r.disch_date, right_name: right,
      origin_right: r.right_name, kind: kind, setup_amount: setup, gross_amount: gross, adj_amount: 0, comp: 0,
    }, 'SETUP', importId, now);
  };
  const logOf = function (key, right, amount, before, after, field, reason) {
    return {
      ts: now, username: username, case_key: key, action: 'resetup', field: field || 'setup_amount', before: String(before),
      after: String(after), amount: String(arRound2_(amount)), right: right, ref: '', reason: reason || AR_RESETUP_REASON,
    };
  };
  plan.forEach(function (p) {
    const r = p.row;
    if (p.status === 'same') { res.same++; return; }
    if (p.status === 'new') {
      res.created++;
      setupTotal += r.gross;
      added.push(caseOf(r, r.base, 'MAIN', r.right_name, p.next.setup, r.gross));
      if (r.cr > 0) {
        res.crCreated++;
        added.push(caseOf(r, r.base + ':CR', 'CR', crRight, r.cr, ''));
      }
      return;
    }
    res.conflicts++;
    if (!apply(p.i)) return;
    res.applied++;
    if (p.main) {
      const adj = arRound2_(Number(p.main.adj_amount) || 0);
      const oldRight = p.main.right_name;
      // right_name follows the file only when the HOSxP right itself changed; otherwise a staff right change stands.
      const newRight = arNormRight_(p.old.right) !== r.right_name ? r.right_name : oldRight;
      patches[r.base] = { setup_amount: String(p.next.setup), gross_amount: String(r.gross), right_name: newRight, origin_right: r.right_name, updated_at: now };
      if (arNormRight_(oldRight) !== arNormRight_(newRight)) {
        log.push(logOf(r.base, oldRight, -(p.old.setup + adj), p.old.setup, p.next.setup));
        log.push(logOf(r.base, newRight, p.next.setup + adj, p.old.setup, p.next.setup));
      } else if (p.next.setup !== p.old.setup) {
        log.push(logOf(r.base, newRight, p.next.setup - p.old.setup, p.old.setup, p.next.setup));
      }
      if (p.crSplit > 0) {
        const nextAdj = arRound2_(adj + p.crSplit);
        patches[r.base].adj_amount = String(nextAdj);
        log.push(logOf(r.base, newRight, p.crSplit, adj, nextAdj, 'adj_amount', AR_RESETUP_CR_REASON));
      }
    } else {
      added.push(caseOf(r, r.base, 'MAIN', r.right_name, p.next.setup, r.gross));
      if (p.next.setup !== 0) log.push(logOf(r.base, r.right_name, p.next.setup, 0, p.next.setup));
    }
    // The CR row moves by the change of the setup-time cr, less a split the file's cr replaces (handed back above); a
    // split the file does not replace stays in it.
    const crKey = r.base + ':CR';
    const delta = arRound2_(p.next.cr - p.old.cr);
    if (p.crRow) {
      const before = arRound2_(Number(p.crRow.setup_amount) || 0);
      const after = arRound2_(before + delta - p.crSplit);
      if (after !== before || p.crRow.origin_right !== r.right_name) {
        patches[crKey] = { setup_amount: String(after), origin_right: r.right_name, updated_at: now };
      }
      if (after !== before) log.push(logOf(crKey, crRight, after - before, before, after));
    } else if (r.cr > 0) {
      res.crCreated++;
      added.push(caseOf(r, crKey, 'CR', crRight, r.cr, ''));
      if (delta !== 0) log.push(logOf(crKey, crRight, delta, 0, r.cr));
    }
  });
  if (Object.keys(patches).length) store.patchMany('CASES', 'case_key', patches);
  if (added.length) store.append('CASES', added);
  if (log.length) store.append('LOG', log);
  return { result: res, audit: Object.assign({}, res, { setupTotal: arRound2_(setupTotal) }) };
}

// ---- MIGRATE ----

// The kind a key demands: base → MAIN, base:CR → CR, base:PRB → PRB, base:<n> → any (''); null when the key is not the
// base's (base: IPD the AN, OPD the visit key).
function arMigrateKeyKind_(key, base) {
  if (key === base) return 'MAIN';
  if (key.indexOf(base + ':') !== 0) return null;
  const tail = key.slice(base.length + 1);
  if (tail === 'CR' || tail === 'PRB') return tail;
  return /^[0-9]{1,4}$/.test(tail) ? '' : null;
}

// IPD { key (≤ 30), an } with the key's tail fitting the kind. arMigrateValidate_ reads hn, name and the dates after refs,
// in R1's check order. Staged without base: its base is the AN (arImportJob_).
function arMigrateIpdFields_(src, i) {
  const an = arRowAn_(src.an, i);
  const key = arRowText_(src.key, 30, 'คีย์ไม่ถูกต้อง', i);
  if (AR_KINDS.indexOf(src.kind) === -1) throw arRowError_('ชนิดรายการไม่ถูกต้อง', i);
  const need = arMigrateKeyKind_(key, an);
  if (need === null || (need !== '' && need !== src.kind)) throw arRowError_('คีย์ไม่ตรงกับ AN หรือชนิดรายการ', i);
  return { key: key, an: an };
}

// IPD { key, an, hn, name, admit_date, disch_date, … }; OPD { key, vn, hn, name, service_date, … } staged as { key, base,
// an: VN, hn, name, admit_date, disch_date, … } (arOpdMigrateFields_). Both then right_name, origin_right, kind,
// setup_amount, gross_amount (number or ''), adj_amount, comp, refs (one ref, ≤ 64, no '|'; comp must be 0 without it),
// received_date, receipt_no (≤ 40).
function arMigrateValidate_(raw, i, rule) {
  const src = arRowObject_(raw, i);
  const r = rule === 'OPD' ? arOpdMigrateFields_(src, i) : arMigrateIpdFields_(src, i);
  const refs = arRowText_(src.refs, AR_REF_MAX, 'งวดไม่ถูกต้อง', i);
  if (/[|\u0000-\u001f\u007f]/.test(refs)) throw arRowError_('งวดไม่ถูกต้อง', i);
  if (rule !== 'OPD') {
    r.hn = arRowText_(src.hn, 20, 'HN ไม่ถูกต้อง', i);
    r.name = arRowText_(src.name, 120, 'ชื่อยาวเกินไป', i);
    r.admit_date = arRowDate_(src.admit_date, 'วันที่รับรักษาไม่ถูกต้อง', i);
    r.disch_date = arRowDate_(src.disch_date, 'วันที่จำหน่ายไม่ถูกต้อง', i);
  }
  r.right_name = arNormRight_(arRowText_(src.right_name, 120, 'ชื่อสิทธิไม่ถูกต้อง', i));
  r.origin_right = arNormRight_(arRowText_(src.origin_right, 120, 'ชื่อสิทธิ HOSxP ไม่ถูกต้อง', i));
  r.kind = src.kind;
  r.setup_amount = arRowMoney_(src.setup_amount, 'ยอดตั้งหนี้ไม่ถูกต้อง', i);
  r.gross_amount = src.gross_amount === '' ? '' : arRowMoney_(src.gross_amount, 'ภาระหนี้ไม่ถูกต้อง', i);
  r.adj_amount = arRowMoney_(src.adj_amount, 'ยอดปรับปรุงไม่ถูกต้อง', i);
  r.comp = arRowMoney_(src.comp, 'ยอดชดเชยไม่ถูกต้อง', i);
  r.refs = refs;
  r.received_date = arRowDate_(src.received_date, 'วันที่รับเงินไม่ถูกต้อง', i);
  r.receipt_no = arRowText_(src.receipt_no, AR_RECEIPT_MAX, 'เลขที่ใบเสร็จไม่ถูกต้อง', i);
  if (r.refs === '' && r.comp !== 0) throw arRowError_('มียอดชดเชยแต่ไม่มีงวด', i);
  return r;
}

function arMigrateCheckKeys_(rows) {
  const seen = Object.create(null);
  rows.forEach(function (r, i) {
    if (seen[r.key]) throw apiError_('INVALID_INPUT', 'คีย์ซ้ำ แถวที่ ' + (i + 1));
    seen[r.key] = true;
  });
}

// Totals per group under the register rules (arCaseCalc_) and the current MAPPING, to set against the sheet's own.
function arMigratePreview_(job) {
  arMigrateCheckKeys_(job.rows);
  const mapIdx = arMappingIndex_(job.store.read('MAPPING'));
  const today = job.svc.clock.today();
  const sums = ['due', 'comp', 'net', 'received', 'outstanding'];
  const groups = Object.create(null);
  job.rows.forEach(function (r) {
    const calc = arCaseCalc_(r, mapIdx, today, arRule_(job.reg));
    const g = groups[calc.group] || (groups[calc.group] = { group: calc.group, n: 0, due: 0, comp: 0, net: 0, received: 0, outstanding: 0 });
    g.n++;
    sums.forEach(function (k) { g[k] += calc[k]; });
  });
  const byGroup = Object.keys(groups).sort().map(function (k) {
    const g = groups[k];
    sums.forEach(function (s) { g[s] = arRound2_(g[s]); });
    return g;
  });
  return { kind: 'MIGRATE', total: job.rows.length, byGroup: byGroup, unmapped: arUnmappedList_(job.rows, mapIdx) };
}

// Appends rows in parts of AR_WRITE_ROWS: one setValues of a whole register can pass what Sheets takes in a call.
function arAppendParts_(store, sheet, rows) {
  for (let i = 0; i < rows.length; i += CONFIG.AR_WRITE_ROWS) store.append(sheet, rows.slice(i, i + CONFIG.AR_WRITE_ROWS));
}

// CASES (source MIGRATE), one RESULTS row per case with a ref (payer ''), one REFS row per ref (n_cases, total_comp,
// and the first non-blank received_date and receipt_no of its rows). No per-case LOG. Only into an empty register.
function arMigrateCommit_(job) {
  arMigrateCheckKeys_(job.rows);
  const store = job.store;
  if (store.read('CASES').length) throw apiError_('CONFLICT', AR_MIGRATE_ONCE);
  const now = job.svc.clock.nowIso();
  const importId = job.imp.import_id;
  const cases = [];
  const results = [];
  const refs = Object.create(null);
  const order = [];
  let setupTotal = 0;
  let compTotal = 0;
  job.rows.forEach(function (r) {
    cases.push(arNewCaseRow_(job.svc, Object.assign({ case_key: r.key }, r), 'MIGRATE', importId, now));
    setupTotal += r.setup_amount;
    compTotal += r.comp;
    if (r.refs === '') return;
    results.push({ case_key: r.key, ref: r.refs, payer: '', comp: String(r.comp), import_id: importId, created_at: now, void: '' });
    let x = refs[r.refs];
    if (!x) {
      x = refs[r.refs] = { n: 0, comp: 0, received_date: '', receipt_no: '' };
      order.push(r.refs);
    }
    x.n++;
    x.comp += r.comp;
    if (!x.received_date) x.received_date = r.received_date;
    if (!x.receipt_no) x.receipt_no = r.receipt_no;
  });
  const refRows = order.map(function (ref) {
    const x = refs[ref];
    return {
      ref: ref, payer: '', n_cases: String(x.n), total_comp: String(arRound2_(x.comp)), received_date: x.received_date,
      receipt_no: x.receipt_no, voucher_no: '', note: '', updated_at: now, updated_by: job.ctx.user.username,
    };
  });
  arAppendParts_(store, 'CASES', cases);
  arAppendParts_(store, 'RESULTS', results);
  if (refRows.length) store.append('REFS', refRows);
  const result = { cases: cases.length, results: results.length, refs: refRows.length };
  return { result: result, audit: Object.assign({}, result, { setupTotal: arRound2_(setupTotal), compTotal: arRound2_(compTotal) }) };
}
