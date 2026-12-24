// PP Claim human verification (spec 7.6): staff confirm which services an ambiguous Statement row paid, and an admin
// promotes a pattern confirmed often enough into a validated basket. Nothing here changes the engine's output at once:
// a verification or a pattern is read by the next sync (effective: 'next-sync').
// - The browser names rows by their random stm_id / svc_id. stm_key and svc_key hold HN/CID: they stay in VERIFY's
//   backend columns and never reach a response, an error, AUDIT or a log.
// - Pattern candidates are computed by the sync (the engine alone knows each service's rule) and read from AGG.

const PP_VERIFY_MAX_LINES = 50;
const PP_VERIFY_WINDOW_DAYS = 120;
const PP_VERIFY_SUPERSEDED_NOTE = 'แทนที่ด้วยการยืนยันใหม่';

function ppVerifyId_(v, label) {
  if (typeof v !== 'string' || !v || v.length > 32) throw apiError_('INVALID_INPUT', label);
  return v;
}

// A note trimmed, IDs masked, cut-off checked. Returns '' for a missing note.
function ppVerifyNote_(v) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw apiError_('INVALID_INPUT', 'หมายเหตุไม่ถูกต้อง');
  const note = maskIdsInText_(v.trim());
  if (note.length > CONFIG.PP_NOTE_MAX) throw apiError_('INVALID_INPUT', 'หมายเหตุต้องไม่เกิน ' + CONFIG.PP_NOTE_MAX + ' ตัวอักษร');
  return note;
}

function ppVerifyDayNo_(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000 : NaN;
}

function ppVerifyFind_(rows, col, id) {
  for (let i = 0; i < rows.length; i++) if (rows[i][col] === id) return rows[i];
  return null;
}

// pp.verify.save {fy, stmId, alloc: [{svcId, qty, amount}], note} (pp.verify)
function ppVerifySave_(params, ctx, svc) {
  const p = params || {};
  const fy = ppSetFy_(p.fy);
  const stmId = ppVerifyId_(p.stmId, 'ไม่พบแถว Statement');
  if (!Array.isArray(p.alloc) || !p.alloc.length || p.alloc.length > PP_VERIFY_MAX_LINES) throw apiError_('INVALID_INPUT', 'ต้องเลือกบริการอย่างน้อย 1 รายการ');
  const note = ppVerifyNote_(p.note);

  const stm = ppVerifyFind_(ppReadSlot_(svc, fy, 'STM'), 'stm_id', stmId);
  if (!stm) throw apiError_('INVALID_INPUT', 'ไม่พบแถว Statement');
  const svcRows = ppReadSlot_(svc, fy, 'SVC');
  const E = ppEngineBuild_({ fy: fy, nowMs: svc.clock.nowMs(), prices: [] });
  const stmPatient = { hn: stm.hn, cid: stm.cid };
  const stmDay = ppVerifyDayNo_(stm.date);
  const ppSatang = Math.round(ppNum_(stm.pp) * 100);

  const seen = Object.create(null);
  let sumSatang = 0, needNote = false;
  const alloc = p.alloc.map(function (a) {
    if (!a || typeof a !== 'object') throw apiError_('INVALID_INPUT', 'รายการจัดสรรไม่ถูกต้อง');
    const svcId = ppVerifyId_(a.svcId, 'ไม่พบบริการ');
    if (seen[svcId]) throw apiError_('INVALID_INPUT', 'เลือกบริการซ้ำ');
    seen[svcId] = true;
    const row = ppVerifyFind_(svcRows, 'svc_id', svcId);
    if (!row) throw apiError_('INVALID_INPUT', 'ไม่พบบริการ');
    // Only rows the engine matches to Statements: an excluded (route 'none') or KTB row never reaches it, so a
    // verification naming one would go stale at the next sync. A row of a slot written before routes existed is 'stm'.
    if ((row.route || 'stm') !== 'stm') throw apiError_('INVALID_INPUT', 'บริการนี้ไม่ได้จับคู่กับ Statement จึงยืนยันไม่ได้');
    if (typeof a.qty !== 'number' || !Number.isInteger(a.qty) || a.qty < 1) throw apiError_('INVALID_INPUT', 'จำนวนต้องเป็นจำนวนเต็มตั้งแต่ 1 ขึ้นไป');
    if (typeof a.amount !== 'number' || !isFinite(a.amount) || !(a.amount > 0)) throw apiError_('INVALID_INPUT', 'ยอดจัดสรรต้องมากกว่า 0');
    // The engine's own rule: ID numbers when both sides have one, else HNs.
    if (!E.sameStatementPatient({ hn: row.hn, cid: row.cid }, stmPatient)) throw apiError_('INVALID_INPUT', 'บริการไม่ใช่ของผู้ป่วยคนเดียวกับ Statement');
    const gap = Math.abs(ppVerifyDayNo_(row.date) - stmDay);
    if (!isFinite(gap) || gap > PP_VERIFY_WINDOW_DAYS) throw apiError_('INVALID_INPUT', 'บริการอยู่นอกช่วง ' + PP_VERIFY_WINDOW_DAYS + ' วันจากวันที่ Statement');
    const amountSatang = Math.round(a.amount * 100);
    sumSatang += amountSatang;
    // Only a line that is exactly the registry's expected value × qty explains itself; anything else needs a note.
    const exp = row.expected === '' || row.expected === null || row.expected === undefined ? NaN : Number(row.expected);
    if (!isFinite(exp) || amountSatang !== Math.round(exp * 100) * a.qty) needNote = true;
    return { svcKey: row.svc_key, qty: a.qty, amount: amountSatang / 100 };
  });
  if (sumSatang !== ppSatang) throw apiError_('INVALID_INPUT', 'ยอดรวมไม่เท่ากับ PP(AI)');
  if (needNote && !note) throw apiError_('INVALID_INPUT', 'ต้องระบุหมายเหตุ เมื่อยอดไม่เท่ามูลค่าตามทะเบียน × จำนวน');

  return svc.lock.withLock(function () {
    const store = svc.store('pp');
    const now = svc.clock.nowIso(), by = ctx.user.username;
    const verifyId = ppSyncNewId_(svc);
    const old = Object.create(null);
    store.read('VERIFY').forEach(function (v) {
      if (String(v.fy) === String(fy) && v.status === 'active' && v.stm_key === stm.stm_key && !old[v.verify_id]) {
        old[v.verify_id] = { status: 'revoked', revoked_by: by, revoked_at: now, revoke_note: PP_VERIFY_SUPERSEDED_NOTE };
      }
    });
    const superseded = Object.keys(old).length;
    if (superseded) store.patchMany('VERIFY', 'verify_id', old);
    store.append('VERIFY', [{
      verify_id: verifyId, fy: String(fy), stm_key: stm.stm_key, alloc_json: JSON.stringify(alloc), note: note, status: 'active',
      by: by, at: now, revoked_by: '', revoked_at: '', revoke_note: '',
    }]);
    audit_(svc, ctx, 'pp.verify', 'pp', verifyId, { lines: alloc.length, superseded: superseded > 0 });
    return { verifyId: verifyId, effective: 'next-sync' };
  });
}

// pp.verify.revoke {verifyId, note} (pp.verify)
function ppVerifyRevoke_(params, ctx, svc) {
  const p = params || {};
  const verifyId = ppVerifyId_(p.verifyId, 'ไม่พบการยืนยัน');
  const note = ppVerifyNote_(p.note);
  if (!note) throw apiError_('INVALID_INPUT', 'ต้องระบุหมายเหตุ');
  return svc.lock.withLock(function () {
    const store = svc.store('pp');
    const v = ppVerifyFind_(store.read('VERIFY'), 'verify_id', verifyId);
    if (!v) throw apiError_('INVALID_INPUT', 'ไม่พบการยืนยัน');
    if (v.status !== 'active' && v.status !== 'stale') throw apiError_('CONFLICT', 'การยืนยันนี้ไม่ได้ใช้งานอยู่');
    const patch = {};
    patch[verifyId] = { status: 'revoked', revoked_by: ctx.user.username, revoked_at: svc.clock.nowIso(), revoke_note: note };
    store.patchMany('VERIFY', 'verify_id', patch);
    audit_(svc, ctx, 'pp.verify.revoke', 'pp', verifyId, {});
    return { verifyId: verifyId, status: 'revoked' };
  });
}

// The sync's candidates of a FY: [{ patternId, components: [{rule, qty, amount}], total, count }]; [] before the
// first sync. The rows carry no service key, HN or CID.
function ppPatternCandidates_(svc, fy) {
  const list = ppAggOf_(ppReadSlot_(svc, fy, 'AGG'), 'patternCandidates', []);
  return Array.isArray(list) ? list : [];
}

// pp.patterns.promote {fy, patternId} (admin)
function ppPatternsPromote_(params, ctx, svc) {
  const p = params || {};
  const fy = ppSetFy_(p.fy);
  const patternId = ppVerifyPatternId_(p.patternId);
  return svc.lock.withLock(function () {
    const store = svc.store('pp');
    const cand = ppPatternCandidates_(svc, fy).filter(function (c) { return c.patternId === patternId; })[0];
    if (!cand) throw apiError_('CONFLICT', 'ไม่พบรูปแบบนี้ในผลซิงก์ล่าสุด');
    if (store.read('PATTERNS').some(function (r) { return String(r.fy) === String(fy) && r.pattern_id === patternId; })) {
      throw apiError_('CONFLICT', 'รูปแบบนี้เป็นตะกร้าแล้ว');
    }
    if (Number(cand.count) < CONFIG.PP_PATTERN_MIN_CASES) {
      throw apiError_('CONFLICT', 'ต้องมีการยืนยันอย่างน้อย ' + CONFIG.PP_PATTERN_MIN_CASES + ' ราย');
    }
    store.append('PATTERNS', [{
      pattern_id: patternId, fy: String(fy),
      components_json: JSON.stringify(cand.components.map(function (c) { return { rule: c.rule, qty: c.qty }; })),
      total: String(cand.total), cases_n: String(cand.count), active: 'TRUE', promoted_by: ctx.user.username, promoted_at: svc.clock.nowIso(),
    }]);
    audit_(svc, ctx, 'pp.patterns.promote', 'pp', patternId, { fy: fy, count: cand.count });
    return { patternId: patternId, fy: fy, count: cand.count, active: true };
  });
}

function ppVerifyPatternId_(v) {
  if (typeof v !== 'string' || !/^PAT-[A-Za-z0-9]{1,24}$/.test(v)) throw apiError_('INVALID_INPUT', 'รหัสรูปแบบไม่ถูกต้อง');
  return v;
}

// pp.patterns.setActive {patternId, active, fy?} (admin): every PATTERNS row of the id (of the FY when given).
function ppPatternsSetActive_(params, ctx, svc) {
  const p = params || {};
  const patternId = ppVerifyPatternId_(p.patternId);
  if (typeof p.active !== 'boolean') throw apiError_('INVALID_INPUT', 'สถานะไม่ถูกต้อง');
  const fy = p.fy === undefined ? null : ppSetFy_(p.fy);
  return svc.lock.withLock(function () {
    const store = svc.store('pp');
    const rows = store.read('PATTERNS').filter(function (r) {
      return r.pattern_id === patternId && (fy === null || String(r.fy) === String(fy));
    });
    if (!rows.length) throw apiError_('INVALID_INPUT', 'ไม่พบรูปแบบนี้');
    const value = p.active ? 'TRUE' : 'FALSE';
    store.writeAll('PATTERNS', store.read('PATTERNS').map(function (r) {
      return r.pattern_id === patternId && (fy === null || String(r.fy) === String(fy)) ? Object.assign({}, r, { active: value }) : r;
    }));
    audit_(svc, ctx, 'pp.patterns.setActive', 'pp', patternId, { active: p.active });
    return { patternId: patternId, active: p.active };
  });
}
