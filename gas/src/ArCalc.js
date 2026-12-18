// Receivable register calculation rules (spec 6.2). Pure: no Google calls, no svc.

const AR_UNMAPPED = 'ยังไม่จับคู่สิทธิ';
const AR_AGE_LABELS = ['30 วัน', '90 วัน', 'ไม่เกิน 1 ปี', 'เกิน 1 ปี'];
const AR_AGE_NONE = 'ไม่ระบุ';

// MAPPING rows -> { normalised right_name: { group, ar_account, rev_account } }.
function arMappingIndex_(rows) {
  const idx = Object.create(null);
  (rows || []).forEach(function (r) {
    idx[arNormRight_(r.right_name)] = { group: r.group, ar_account: r.ar_account, rev_account: r.rev_account };
  });
  return idx;
}

// Days since discharge -> age label; negative counts as the first bucket, null as none.
function arAgeBucket_(days) {
  if (days === null || days === undefined) return AR_AGE_NONE;
  if (days <= 30) return AR_AGE_LABELS[0];
  if (days <= 90) return AR_AGE_LABELS[1];
  if (days <= 365) return AR_AGE_LABELS[2];
  return AR_AGE_LABELS[3];
}

// 'R1|R2' -> ['R1', 'R2']; empty -> [].
function arRefList_(s) {
  return s === null || s === undefined || s === '' ? [] : String(s).split('|');
}

// 'YYYY-MM' -> 'MM/BBBB' (Buddhist year); empty -> 'ไม่ระบุ'.
function arMonthBE_(ym) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
  return m ? m[2] + '/' + (Number(m[1]) + 543) : AR_AGE_NONE;
}

// Receipt of a case from its refs: only when every ref has a receipt_no; the latest received_date wins (ties: last in list).
function arReceiptOf_(refs, refMap) {
  const none = { received_date: '', receipt_no: '' };
  if (!refs || !refs.length) return none;
  let best = null;
  for (let i = 0; i < refs.length; i++) {
    const r = refMap[refs[i]];
    if (!r || !r.receipt_no) return none;
    if (best === null || String(r.received_date || '') >= best.received_date) {
      best = { received_date: String(r.received_date || ''), receipt_no: r.receipt_no };
    }
  }
  return best;
}

function arMonthOf_(ymd) {
  const m = /^(\d{4}-\d{2})-\d{2}$/.exec(String(ymd || ''));
  return m ? m[1] : '';
}

// OPD visit key: HN|YYYY-MM-DD|HHMM. Extra parts hang after ':' (':CR', ':2'); the base is the text before the first ':'.
const AR_VISIT_RE = /^[0-9A-Za-z-]{1,20}\|\d{4}-\d{2}-\d{2}\|([01]\d|2[0-3])[0-5]\d$/;

function arVisitKey_(hn, ymd, hhmm) {
  return hn + '|' + ymd + '|' + hhmm;
}

function arBaseOf_(caseKey) {
  const k = String(caseKey);
  const i = k.indexOf(':');
  return i === -1 ? k : k.slice(0, i);
}

// All figures of one CASES row (text columns) under the register rules; rule 'OPD' lowers or raises the receivable by the
// REP difference and carries no accrued revenue. Default 'IPD'.
function arCaseCalc_(c, mapIdx, today, rule) {
  const due = arRound2_((Number(c.setup_amount) || 0) + (Number(c.adj_amount) || 0));
  const comp = arRound2_(Number(c.comp) || 0);
  const hasRep = c.refs !== '';
  const high = hasRep ? arRound2_(Math.max(due - comp, 0)) : 0;
  const low = hasRep ? arRound2_(Math.max(comp - due, 0)) : 0;
  const opd = rule === 'OPD';
  const net = arRound2_(opd ? due - high + low : due - high);
  const paid = c.receipt_no !== '';
  const received = paid ? net : 0;
  const m = mapIdx[arNormRight_(c.right_name)];
  const t = dmisDayNum_(today);
  const d = dmisDayNum_(c.disch_date);
  const ageDays = t === null || d === null ? null : t - d;
  return {
    due: due, comp: comp, hasRep: hasRep, high: high, low: low, net: net, paid: paid,
    received: received, outstanding: arRound2_(net - received),
    accrued: opd ? 0 : low, accruedLeft: opd ? 0 : paid ? 0 : low,
    group: m ? m.group : AR_UNMAPPED, arAccount: m ? m.ar_account : '', revAccount: m ? m.rev_account : '', mapped: !!m,
    setupMonth: arMonthOf_(c.disch_date), paidMonth: arMonthOf_(c.received_date),
    ageDays: ageDays, ageBucket: arAgeBucket_(ageDays),
  };
}
