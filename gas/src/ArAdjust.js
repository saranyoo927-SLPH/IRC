// Per-case adjustments of the receivable register (spec 6.6): right change, amount adjustment, PRB/CR splits,
// a manual REP result and notes. Every change is logged per right; AUDIT carries the action and amount only.

const AR_ADJUST_ACTIONS = ['right', 'amount', 'splitPrb', 'splitCr', 'result', 'note'];
const AR_REASON_MAX = 200;
const AR_NOTE_MAX = 500;

function arAdjustMoney_(v, why) {
  if (typeof v !== 'number' || !isFinite(v)) throw apiError_('INVALID_INPUT', why);
  return arRound2_(v);
}

function arAdjustLog_(now, username, key, action, field, before, after, amount, right, ref, reason) {
  return {
    ts: now, username: username, case_key: key, action: action, field: field, before: String(before), after: String(after),
    amount: amount === '' ? '' : String(arRound2_(amount)), right: right, ref: ref, reason: reason,
  };
}

// The validated request: { reg, id, action, reason, ... } with the fields its action needs.
function arAdjustParse_(p, mapIdx) {
  const reg = arParseReg_(p.reg);
  if (typeof p.id !== 'string' || !p.id || p.id.length > 32) throw apiError_('INVALID_INPUT', 'ไม่พบรายการนี้');
  if (AR_ADJUST_ACTIONS.indexOf(p.op) === -1) throw apiError_('INVALID_INPUT', 'รายการปรับปรุงไม่ถูกต้อง');
  const q = { reg: reg, id: p.id, action: p.op, reason: '' };
  if (p.op !== 'note') {
    if (typeof p.reason !== 'string' || !p.reason.trim() || p.reason.trim().length > AR_REASON_MAX) {
      throw apiError_('INVALID_INPUT', 'กรุณาระบุเหตุผล (ไม่เกิน ' + AR_REASON_MAX + ' ตัวอักษร)');
    }
    q.reason = p.reason.trim();
  }
  if (p.op === 'right') {
    if (typeof p.right_name !== 'string') throw apiError_('INVALID_INPUT', 'สิทธิไม่ถูกต้อง');
    q.right = arNormRight_(p.right_name);
    if (!q.right || !mapIdx[q.right]) throw apiError_('INVALID_INPUT', 'สิทธินี้ยังไม่มีในการจับคู่สิทธิ');
    q.amount = p.amount === undefined || p.amount === null ? null : arAdjustMoney_(p.amount, 'ยอดไม่ถูกต้อง');
  } else if (p.op === 'amount') {
    q.amount = arAdjustMoney_(p.amount, 'ยอดไม่ถูกต้อง');
    if (q.amount === 0) throw apiError_('INVALID_INPUT', 'ยอดปรับต้องไม่เป็นศูนย์');
  } else if (p.op === 'splitPrb' || p.op === 'splitCr') {
    if (p.op === 'splitPrb' && arRule_(reg) === 'OPD') throw apiError_('INVALID_INPUT', 'ทะเบียนนี้ไม่มีส่วน พ.ร.บ.');
    q.amount = arAdjustMoney_(p.amount, 'ยอดไม่ถูกต้อง');
    if (q.amount <= 0) throw apiError_('INVALID_INPUT', 'ยอดแยกต้องมากกว่าศูนย์');
  } else if (p.op === 'result') {
    if (typeof p.ref !== 'string' || !p.ref || p.ref.length > AR_REF_MAX || AR_REP_REF_RE.test(p.ref)) throw apiError_('INVALID_INPUT', 'เลขงวดไม่ถูกต้อง');
    if (AR_PAYERS.indexOf(p.payer) === -1) throw apiError_('INVALID_INPUT', 'ผู้จ่ายไม่ถูกต้อง');
    q.ref = p.ref;
    q.payer = p.payer;
    q.amount = arAdjustMoney_(p.amount, 'ยอดไม่ถูกต้อง');
    if (q.amount === 0) throw apiError_('INVALID_INPUT', 'ยอดต้องไม่เป็นศูนย์');
  } else {
    if (typeof p.note !== 'string' || !p.note.trim() || p.note.trim().length > AR_NOTE_MAX) {
      throw apiError_('INVALID_INPUT', 'หมายเหตุต้องมี 1–' + AR_NOTE_MAX + ' ตัวอักษร');
    }
    q.note = p.note.trim();
  }
  return q;
}

function arCasesAdjust_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  const store0 = arStore_(svc, reg);
  const q = arAdjustParse_(p, arMappingIndex_(store0.read('MAPPING')));
  return svc.lock.withLock(function () {
    const L = arLoadCases_(svc, reg);
    const store = L.store;
    const c = L.cases.filter(function (x) { return x.case_id === q.id; })[0];
    if (!c) throw apiError_('INVALID_INPUT', 'ไม่พบรายการนี้');
    const now = svc.clock.nowIso();
    const username = ctx.user.username;
    const key = c.case_key;
    const calc = arCaseCalc_(c, L.mapIdx, L.today, L.rule);
    const adj = arRound2_(Number(c.adj_amount) || 0);
    const log = [];
    const L_ = function (action, field, before, after, amount, right, ref, logKey) {
      return arAdjustLog_(now, username, logKey || key, action, field, before, after, amount, right, ref, q.reason);
    };
    let createdId = '';
    if (q.action === 'right') {
      if (q.right === arNormRight_(c.right_name)) throw apiError_('INVALID_INPUT', 'สิทธิใหม่ตรงกับสิทธิเดิม');
      const nextAdj = q.amount === null ? adj : arRound2_(adj + q.amount - calc.due);
      const nextDue = arRound2_((Number(c.setup_amount) || 0) + nextAdj);
      store.patchMany('CASES', 'case_key', { [key]: { right_name: q.right, adj_amount: String(nextAdj), updated_at: now } });
      log.push(L_('right', 'right_name', c.right_name, q.right, -calc.due, c.right_name, ''));
      log.push(L_('right', 'right_name', c.right_name, q.right, nextDue, q.right, ''));
    } else if (q.action === 'amount') {
      const nextAdj = arRound2_(adj + q.amount);
      store.patchMany('CASES', 'case_key', { [key]: { adj_amount: String(nextAdj), updated_at: now } });
      log.push(L_('amount', 'adj_amount', adj, nextAdj, q.amount, c.right_name, ''));
    } else if (q.action === 'splitPrb' || q.action === 'splitCr') {
      const isPrb = q.action === 'splitPrb';
      if (c.kind !== 'MAIN') throw apiError_('INVALID_INPUT', 'แยกยอดได้เฉพาะแถวหลัก');
      if (q.amount > calc.due) throw apiError_('INVALID_INPUT', 'ยอดแยกเกินยอดลูกหนี้');
      const newKey = key + (isPrb ? ':PRB' : ':CR');
      if (L.cases.some(function (x) { return x.case_key === newKey; })) {
        throw apiError_('CONFLICT', isPrb ? 'มีแถว พ.ร.บ. แล้ว' : 'มีแถว CR แล้ว');
      }
      const right = isPrb ? L.settings.prb_right : L.settings.cr_right;
      const row = arNewCaseRow_(svc, {
        case_key: newKey, an: c.an, hn: c.hn, name: c.name, admit_date: c.admit_date, disch_date: c.disch_date,
        right_name: right, origin_right: c.origin_right, kind: isPrb ? 'PRB' : 'CR', setup_amount: q.amount, gross_amount: '',
        adj_amount: 0, comp: 0,
      }, 'SPLIT', '', now);
      createdId = row.case_id;
      const nextAdj = arRound2_(adj - q.amount);
      store.patchMany('CASES', 'case_key', { [key]: { adj_amount: String(nextAdj), updated_at: now } });
      store.append('CASES', [row]);
      log.push(L_(q.action, 'adj_amount', adj, nextAdj, -q.amount, c.right_name, ''));
      log.push(L_(q.action, 'setup_amount', '', q.amount, q.amount, right, '', newKey));
    } else if (q.action === 'result') {
      const dup = store.read('RESULTS').some(function (r) { return r.case_key === key && r.ref === q.ref && r.void !== 'Y'; });
      if (dup) throw apiError_('CONFLICT', 'มีผลของงวดนี้แล้ว');
      store.append('RESULTS', [{ case_key: key, ref: q.ref, payer: q.payer, comp: String(q.amount), import_id: '', created_at: now, void: '' }]);
      arRefreshRefs_(store, [q.ref], q.payer, now, username);
      const patches = arRecomputeFromResults_(store, [key], arRefMap_(store), now);
      store.patchMany('CASES', 'case_key', patches);
      log.push(L_('result', 'comp', c.comp, patches[key].comp, '', '', q.ref));
    } else {
      store.patchMany('CASES', 'case_key', { [key]: { note: q.note, updated_at: now } });
      log.push(L_('note', 'note', c.note, q.note, '', '', ''));
    }
    store.append('LOG', log);
    audit_(svc, ctx, 'adjust', 'ar', c.case_id, { action: q.action, amount: q.amount === undefined || q.amount === null ? 0 : q.amount });
    arBumpVersion_(svc, reg);
    const fresh = store.read('CASES');
    const shape = function (id) {
      const x = fresh.filter(function (r) { return r.case_id === id; })[0];
      return arMaskCase_(x, arCaseCalc_(x, L.mapIdx, L.today, L.rule), ctx);
    };
    const out = { case: shape(c.case_id) };
    if (createdId) out.created = shape(createdId);
    return out;
  });
}
