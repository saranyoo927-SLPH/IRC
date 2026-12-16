// Seamless For DMIS — pure core (no Google APIs, no store).

const DMIS_REP_RE = /^([A-Z]{2,8})(\d{2})(\d{2})(\d{2})(\d{5})$/;
const DMIS_REP_NUM_FIELDS = ['normal_claim_n', 'normal_claim', 'normal_pay_n', 'normal_pay', 'normal_deny_n', 'normal_deny',
  'appeal_orig_claim_n', 'appeal_orig_claim', 'appeal_orig_pay_n', 'appeal_orig_pay', 'appeal_new_claim_n', 'appeal_new_claim',
  'appeal_new_pay_n', 'appeal_new_pay', 'appeal_add_n', 'appeal_add', 'appeal_recall_n', 'appeal_recall'];
const DMIS_ITEM_NUM_FIELDS = ['claim', 'pay', 'deny', 'add', 'recall'];

function dmisParseRepNo_(repNo) {
  const m = DMIS_REP_RE.exec(String(repNo === null || repNo === undefined ? '' : repNo));
  if (!m) return null;
  const year = 2500 + Number(m[2]) - 543;
  const month = Number(m[3]);
  const day = Number(m[4]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return null;
  const p2 = (n) => (n < 10 ? '0' : '') + n;
  return { fund: m[1], ymd: year + '-' + p2(month) + '-' + p2(day) };
}

function dmisNormItem_(s) {
  return String(s === null || s === undefined ? '' : s).trim().replace(/\s+/g, ' ');
}

function dmisCaseKey_(fund, pid, serviceDate, item) {
  return fund + '|' + pid + '|' + serviceDate + '|' + dmisNormItem_(item);
}

function dmisRound2_(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function dmisPct_(pay, claim) {
  const c = Number(claim);
  if (!c) return null;
  return (Number(pay) / c) * 100;
}

function dmisRepFromParams_(raw, hcode) {
  const r = raw || {};
  const parsed = dmisParseRepNo_(r.rep_no);
  if (!parsed) throw apiError_('INVALID_INPUT', 'เลข REP ไม่ถูกต้อง');
  if (String(r.rep_date || '') !== parsed.ymd) throw apiError_('INVALID_INPUT', 'วันที่ REP ไม่ตรงกับเลข REP');
  if (String(r.hcode === null || r.hcode === undefined ? '' : r.hcode).trim() !== String(hcode)) {
    throw apiError_('INVALID_INPUT', 'รหัสหน่วยบริการในไฟล์ไม่ตรงกับที่ตั้งไว้');
  }
  const out = {
    rep_no: String(r.rep_no),
    fund: parsed.fund,
    period: String(r.period === null || r.period === undefined ? '' : r.period).trim().slice(0, 500),
    rep_date: parsed.ymd,
    fy: fyOfYmd_(parsed.ymd),
    rep_month: parsed.ymd.slice(0, 7),
    hcode: String(hcode),
  };
  DMIS_REP_NUM_FIELDS.forEach((k) => {
    const v = r[k];
    const n = typeof v === 'number' ? v : toNumeric_(v);
    if (typeof n !== 'number' || !Number.isFinite(n)) throw apiError_('INVALID_INPUT', 'ยอดสรุป REP ไม่ถูกต้อง (' + k + ')');
    out[k] = n;
  });
  const rc = Number(r.row_count);
  if (!Number.isInteger(rc) || rc < 1 || rc > CONFIG.DMIS_MAX_ROWS) {
    throw apiError_('INVALID_INPUT', 'จำนวนแถวต้องอยู่ระหว่าง 1 ถึง ' + CONFIG.DMIS_MAX_ROWS);
  }
  out.row_count = rc;
  out.file_name = String(r.file_name === null || r.file_name === undefined ? '' : r.file_name).trim().slice(0, 500);
  return out;
}

function dmisNormalizeItemRow_(raw, repNo, index) {
  const at = (why) => apiError_('INVALID_INPUT', 'แถวที่ ' + (index + 1) + ': ' + why);
  const src = raw || {};
  const out = {};
  DMIS_ITEM_COLUMNS.forEach((c) => {
    if (c === 'case_key' || c === 'import_id') return;
    const v = src[c];
    out[c] = String(v === null || v === undefined ? '' : v).trim().slice(0, 500);
  });
  if (out.rep_no !== repNo) throw at('เลข REP ไม่ตรงกับชุดที่ส่ง');
  if (!out.trans_id) throw at('ไม่มีเลขรายการ');
  if (!out.pid) throw at('ไม่มีเลขผู้ป่วย');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(out.service_date)) throw at('วันที่รับบริการไม่ถูกต้อง');
  if (!out.item) throw at('ไม่มีชื่อรายการ');
  if (out.status !== 'ชดเชย' && out.status !== 'ไม่ชดเชย') throw at('สถานะต้องเป็น ชดเชย หรือ ไม่ชดเชย');
  DMIS_ITEM_NUM_FIELDS.forEach((k) => {
    if (out[k] === '') { out[k] = '0'; return; }
    if (toNumeric_(out[k]) === null) throw at('ค่าตัวเลขไม่ถูกต้อง (' + k + ')');
  });
  return out;
}

function dmisNum_(v) {
  const n = toNumeric_(v);
  return n === null ? 0 : n;
}

function dmisDeriveCase_(rows, repDates) {
  const groups = {};
  rows.forEach((r) => {
    (groups[r.rep_no] = groups[r.rep_no] || []).push(r);
  });
  const dateOf = (rep) => (repDates && repDates[rep]) || '';
  const reps = Object.keys(groups).sort((a, b) => {
    const da = dateOf(a);
    const db = dateOf(b);
    if (da !== db) return da < db ? -1 : 1;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  let d = null;
  for (let i = 0; i < reps.length; i++) {
    const rep = reps[i];
    const g = groups[rep];
    const date = dateOf(rep);
    const hasPaid = g.some((r) => r.status === 'ชดเชย' || dmisNum_(r.add) > 0);
    if (!d) {
      if (hasPaid) return null;
      d = {
        derived: 'OPEN', first_rep: rep, first_rep_date: date, first_code: g[0].deny_code || '',
        last_rep: rep, last_rep_date: date, last_code: g[0].deny_code || '', resubmit_count: 0,
        claim_amount: dmisNum_(g[0].claim), recovered_amount: 0, paid_rep: '', paid_rep_date: '', deny_rep_dates: [date],
      };
    } else if (hasPaid) {
      d.derived = 'PAID';
      d.recovered_amount = dmisRound2_(g.reduce((s, r) => s + dmisNum_(r.pay) + dmisNum_(r.add), 0));
      d.paid_rep = rep;
      d.paid_rep_date = date;
      break;
    } else {
      d.resubmit_count += 1;
      d.last_rep = rep;
      d.last_rep_date = date;
      d.last_code = g[0].deny_code || '';
      d.deny_rep_dates.push(date);
    }
  }
  return d;
}

function dmisCaseState_(derived, manual, fixable) {
  if (derived.derived === 'PAID') return { state: 'PAID', failed_n: 0 };
  const m = manual || {};
  const ms = m.manual_state || '';
  const failed = derived.resubmit_count;
  if (ms === 'WONT_FIX') return { state: 'WONT_FIX', failed_n: 0 };
  if (ms === 'RESUBMITTED' || ms === 'IN_PROGRESS') {
    const manualDate = String(m.manual_state_at || '').slice(0, 10);
    const failedAgain = (derived.deny_rep_dates || []).some((x) => x >= manualDate);
    return failedAgain ? { state: 'TODO', failed_n: failed } : { state: ms, failed_n: 0 };
  }
  if (ms === 'TODO') return { state: 'TODO', failed_n: failed };
  if (fixable === false) return { state: 'NO_ACTION', failed_n: 0 };
  return { state: 'TODO', failed_n: failed };
}

function dmisBuildAgg_(rep, rows) {
  const dims = ['right', 'status', 'item', 'deny_code'];
  const acc = { right: {}, status: {}, item: {}, deny_code: {} };
  const order = { right: [], status: [], item: [], deny_code: [] };
  const add = (dim, key, r) => {
    let a = acc[dim][key];
    if (!a) { a = acc[dim][key] = { n: 0, claim: 0, pay: 0, deny: 0 }; order[dim].push(key); }
    a.n += 1;
    a.claim += dmisNum_(r.claim);
    a.pay += dmisNum_(r.pay);
    a.deny += dmisNum_(r.deny);
  };
  rows.forEach((r) => {
    add('right', r.right ? r.right : '(ไม่ระบุ)', r);
    add('status', r.status, r);
    add('item', dmisNormItem_(r.item), r);
    if (r.status === 'ไม่ชดเชย' && r.deny_code) add('deny_code', r.deny_code, r);
  });
  const out = [];
  dims.forEach((dim) => {
    order[dim].forEach((key) => {
      const a = acc[dim][key];
      out.push({
        rep_no: rep.rep_no, fund: rep.fund, fy: rep.fy, rep_month: rep.rep_month, dimension: dim, key,
        n: a.n, claim: dmisRound2_(a.claim), pay: dmisRound2_(a.pay), deny: dmisRound2_(a.deny),
      });
    });
  });
  return out;
}
