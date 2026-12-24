// KTB evidence for PP: the item → PPFS code map, the DKTP rows of Seamless For DMIS grouped per (ID, date, code),
// the per-item KTB status and the "through KTB" aggregates. FPG and TC/HDL are claimed as PP items but paid through
// Krungthai DKTP REPs, so their money is read from DMIS and never from the Statement. Pure parts (group result, map,
// resolve, agg) take plain data; ppKtbRead_ is the only one that touches a store.

// The two exact item texts of the REP, normalised the way dmisNormItem_ writes them.
const PP_KTB_MAP_SEED_ = [
  { item: 'ค่าบริการเจาะเลือดจากหลอดเลือดดำ ภายหลังอดอาหาร 8 ชั่วโมง ส่งตรวจวัดระดับน้ำตาล (FPG)', ppfs_code: 'PPFS-062' },
  { item: 'ค่าบริการเจาะเลือดจากหลอดเลือดดำ ภายหลังอดอาหาร 8 ชั่วโมง ส่งตรวจ Total Cholesterol และ HDL ความดันโลหิตสูง ปัจจัยเสี่ยงต่อการเกิดโรคโรคหัวใจและหลอดเลือด ความเครียดและซึมเศร้า ความเสี่ยงต่อการใช้บุหรี่ แอลกอฮอล์และสารเสพติด และการให้คำปรึกษาแนะนำ', ppfs_code: 'PPFS-063' }
];

const PP_KTB_STATUS_TEXT_ = {
  'ktb-paid': 'จ่ายแล้วทาง KTB',
  'ktb-denied': 'KTB ไม่ชดเชย · ติดตามที่ DMIS',
  'ktb-sso': 'ประกันสังคมจ่าย (KT099)',
  'ktb-waiting': 'รอผล KTB',
  'ktb-missing': 'ยังไม่พบใน KTB'
};

const PP_KTB_WARN_NONE_ = 'ยังไม่มี REP DKTP ใน Seamless For DMIS';
const PP_KTB_WARN_STALE_ = 'REP DKTP ล่าสุดใน Seamless For DMIS เก่ากว่า 1 เดือน ควรนำเข้า REP ใหม่ก่อนเชื่อผล ยังไม่พบใน KTB';
const PP_KTB_WARN_UNREADABLE_ = 'อ่านข้อมูล KTB จาก Seamless For DMIS ไม่ได้ รอบนี้จึงไม่สร้างงาน ยังไม่พบใน KTB';

function ppKtbSeedRows_() {
  return PP_KTB_MAP_SEED_.map(function (r) { return { item: r.item, ppfs_code: r.ppfs_code, active: 'Y', updated_at: '', updated_by: 'setup' }; });
}

// normItem → code, active pairs only.
function ppKtbMapOf_(rows) {
  const m = new Map();
  (rows || []).forEach(function (r) {
    if (r.active === 'N') return;
    const k = dmisNormItem_(r.item);
    if (k && r.ppfs_code) m.set(k, String(r.ppfs_code).trim());
  });
  return m;
}

// The codes whose items are claimed through KTB: active pairs whose code is in the price table.
function ppKtbCodesFor_(mapRows, prices) {
  const have = new Set((prices || []).map(function (p) { return p.code; }));
  const out = new Set();
  ppKtbMapOf_(mapRows).forEach(function (code) { if (have.has(code)) out.add(code); });
  return out;
}

// Same rules as dmisDeriveCase_: walk the REPs by (rep_date, rep_no); the first REP holding a paid row (status
// ชดเชย or add > 0) is the payment, otherwise the last REP decides: KT099 → sso, any other code → denied.
function ppKtbGroupResult_(rows, repDates) {
  const byRep = {};
  rows.forEach(function (r) { (byRep[r.rep_no] = byRep[r.rep_no] || []).push(r); });
  const dateOf = function (rep) { return (repDates && repDates[rep]) || ''; };
  const reps = Object.keys(byRep).sort(function (a, b) {
    const da = dateOf(a);
    const db = dateOf(b);
    if (da !== db) return da < db ? -1 : 1;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  for (let i = 0; i < reps.length; i++) {
    const g = byRep[reps[i]];
    if (g.some(function (r) { return r.status === 'ชดเชย' || dmisNum_(r.add) > 0; })) {
      const amount = g.reduce(function (s, r) { return s + dmisNum_(r.pay) + dmisNum_(r.add); }, 0);
      return { result: 'paid', amount: dmisRound2_(amount), rep: reps[i], denyCode: '' };
    }
  }
  const last = reps[reps.length - 1];
  const withCode = (byRep[last] || []).filter(function (r) { return r.deny_code; })[0];
  const code = withCode ? withCode.deny_code : '';
  return { result: code === 'KT099' ? 'sso' : 'denied', amount: 0, rep: last || '', denyCode: code };
}

// Whole calendar days from an ISO date to the Bangkok date of nowMs (UTC+7, no daylight saving); null for a bad date.
// The nightly sync runs at 02:00 and 03:00 Bangkok time, so a day counted from UTC midnight (07:00 Bangkok) would
// reach a limit one run late.
function ppKtbDaysSince_(iso, nowMs) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso == null ? '' : iso));
  if (!m) return null;
  const today = Math.floor((nowMs + 7 * 3600000) / 86400000);
  return today - Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000;
}

function ppKtbAddDays_(iso, days) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + days * 86400000);
  const p2 = function (n) { return (n < 10 ? '0' : '') + n; };
  return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate());
}

// Reads the DKTP evidence of Seamless For DMIS. Never throws: a missing DMIS, one with no active DKTP REP yet and a
// failed read are `skipped` values ('not-installed' | 'no-rep' | 'unreadable'): such a run cannot judge KTB items.
// unmapped and warning never carry an ID, a name, an HN or a sheet ID. mapRows: the KTB_MAP rows when the caller has
// read them already (the sync reads the sheet once per run); without them the sheet is read here.
function ppKtbRead_(svc, nowMs, mapRows) {
  const out = { groups: [], unmapped: [], latestRepDate: '', stale: false, skipped: '', warning: '' };
  if (!svc.props.get('DMIS_SPREADSHEET_ID')) { out.skipped = 'not-installed'; return out; }
  try {
    const dmis = svc.store('dmis');
    const repDates = Object.create(null);
    let latest = '';
    dmis.read('REPS').forEach(function (r) {
      if (r.state !== 'active' || r.fund !== 'DKTP') return;
      repDates[r.rep_no] = r.rep_date;
      if (r.rep_date > latest) latest = r.rep_date;
    });
    out.latestRepDate = latest;
    if (!latest) { out.stale = true; out.skipped = 'no-rep'; out.warning = PP_KTB_WARN_NONE_; return out; }
    const age = ppKtbDaysSince_(latest, nowMs);
    out.stale = age === null || age > CONFIG.PP_KTB_STALE_DAYS;
    if (out.stale) out.warning = PP_KTB_WARN_STALE_;

    const map = ppKtbMapOf_(mapRows || svc.store('pp').read('KTB_MAP'));
    const denyText = Object.create(null);
    dmis.read('DENY_CODES').forEach(function (d) { if (!denyText[d.code]) denyText[d.code] = d.description || ''; });
    const byKey = new Map();
    const unmapped = new Map();
    dmis.read('ITEMS_DKTP').forEach(function (r) {
      if (!(r.rep_no in repDates)) return;
      const item = dmisNormItem_(r.item);
      const code = map.get(item);
      if (!code) {
        const u = unmapped.get(item) || { item: item, rows: 0, amount: 0 };
        u.rows += 1;
        u.amount += dmisNum_(r.pay) + dmisNum_(r.add);
        unmapped.set(item, u);
        return;
      }
      const cid = ppCid13_(r.pid);
      if (!cid || !r.service_date) return;
      const k = cid + '|' + r.service_date + '|' + code;
      const g = byKey.get(k);
      if (g) g.rows.push(r); else byKey.set(k, { cid: cid, date: r.service_date, code: code, rows: [r] });
    });
    byKey.forEach(function (g) {
      const res = ppKtbGroupResult_(g.rows, repDates);
      const first = g.rows[0];
      out.groups.push({
        cid: g.cid, date: g.date, code: g.code, result: res.result, amount: res.amount, rep: res.rep, denyCode: res.denyCode,
        denyText: res.denyCode ? (denyText[res.denyCode] || '') : '', name: first.name || '', right: first.right || ''
      });
    });
    out.unmapped = Array.from(unmapped.values()).map(function (u) { return { item: u.item, rows: u.rows, amount: dmisRound2_(u.amount) }; });
  } catch (e) {
    return { groups: [], unmapped: [], latestRepDate: '', stale: false, skipped: 'unreadable', warning: PP_KTB_WARN_UNREADABLE_ };
  }
  return out;
}

// The KTB status of each registry item of a KTB code. Pure. Items the criteria excluded (status 'excluded') are not
// judged and get no row. opts.skipped (the read's): an item without a group waits, with the reason of the skip, and
// makes no job. Returns rows [{item, status, reason, paid}] and a job for each ktb-missing item.
function ppKtbResolve_(items, opts) {
  const nowMs = opts.nowMs;
  const rows = [];
  const jobs = [];
  items.forEach(function (it) {
    if (it.status === 'excluded') return;
    const g = it.ktb;
    const ineligible = it.status === 'ineligible';
    if (g) {
      if (g.result === 'paid') rows.push({ item: it, status: 'ktb-paid', reason: ineligible ? it.reason : '', paid: g.amount });
      else if (g.result === 'sso') rows.push({ item: it, status: 'ktb-sso', reason: '', paid: 0 });
      else rows.push({ item: it, status: 'ktb-denied', reason: 'KTB ไม่ชดเชย · ' + g.denyCode + ' ' + g.denyText, paid: 0 });
      return;
    }
    if (ineligible) { rows.push({ item: it, status: 'ineligible', reason: it.reason, paid: 0 }); return; }
    if (!ppCid13_(it.cid)) { rows.push({ item: it, status: 'ineligible', reason: 'ไม่มีเลขบัตร จับคู่ KTB ไม่ได้', paid: 0 }); return; }
    if (opts.skipped) {
      rows.push({ item: it, status: 'ktb-waiting', reason: opts.skipped === 'no-rep' ? PP_KTB_WARN_NONE_ : 'ยังอ่านข้อมูล KTB จาก DMIS ไม่ได้', paid: 0 });
      return;
    }
    const age = ppKtbDaysSince_(it.date, nowMs);
    if (age === null || age <= CONFIG.PP_KTB_WAIT_DAYS) { rows.push({ item: it, status: 'ktb-waiting', reason: '', paid: 0 }); return; }
    rows.push({ item: it, status: 'ktb-missing', reason: '', paid: 0 });
    jobs.push({ item: it, risk: dmisRound2_(it.rate * it.qty), anchorDate: ppKtbAddDays_(it.date, CONFIG.PP_KTB_WAIT_DAYS) });
  });
  return { rows: rows, jobs: jobs };
}

// The "through KTB" counters, empty: ppKtbAgg_ fills them for a FY, ppMonthKtb_ (PpRead.js) for one month.
function ppKtbBlank_() {
  return {
    paid: { count: 0, amount: 0 }, denied: { count: 0 }, sso: { count: 0 }, waiting: { count: 0, amount: 0 }, missing: { count: 0, amount: 0 },
    hosxpMissed: 0, noRegistryMonth: 0
  };
}

// Counts one KTB row into a = ppKtbBlank_(): paid = the money KTB paid, money = its PPFS money (what waits or is missing).
// ktbOnly: a KTB group with no HOSxP visit, counted as missed by HOSxP when its month holds a registry service.
function ppKtbCount_(a, status, paid, money, ktbOnly, registryMonth) {
  if (status === 'ktb-paid') { a.paid.count += 1; a.paid.amount += paid; }
  else if (status === 'ktb-denied') a.denied.count += 1;
  else if (status === 'ktb-sso') a.sso.count += 1;
  else if (status === 'ktb-waiting') { a.waiting.count += 1; a.waiting.amount += money; }
  else if (status === 'ktb-missing') { a.missing.count += 1; a.missing.amount += money; }
  if (ktbOnly) { if (registryMonth) a.hosxpMissed += 1; else a.noRegistryMonth += 1; }
}

function ppKtbRoundAgg_(a) {
  a.paid.amount = dmisRound2_(a.paid.amount);
  a.waiting.amount = dmisRound2_(a.waiting.amount);
  a.missing.amount = dmisRound2_(a.missing.amount);
  return a;
}

// "Through KTB" numbers of one fiscal year. registryMonths = Set of 'yyyy-mm' that hold at least one registry service.
function ppKtbAgg_(rows, fy, registryMonths, read) {
  const a = ppKtbBlank_();
  rows.forEach(function (r) {
    const it = r.item;
    if (ppFyOfDate_(it.date) !== fy) return;
    const month = !!(registryMonths && registryMonths.has(String(it.date).slice(0, 7)));
    ppKtbCount_(a, r.status, r.paid, it.rate * it.qty, it.src === 'KTB', month);
  });
  ppKtbRoundAgg_(a);
  const rd = read || {};
  a.latestRepDate = rd.latestRepDate || '';
  a.stale = !!rd.stale;
  a.skipped = rd.skipped || '';
  a.warning = rd.warning || '';
  a.unmapped = rd.unmapped || [];
  return a;
}

// pp.ktbMap.save {rows:[{item, code, active}]}: validates and rewrites the whole KTB_MAP sheet.
function ppKtbMapSave_(params, ctx, svc) {
  const p = params || {};
  if (!Array.isArray(p.rows) || p.rows.length > 500) throw apiError_('INVALID_INPUT', 'รายการจับคู่ KTB ไม่ถูกต้อง');
  const seen = new Set();
  const username = ctx.user.username;
  const rows = p.rows.map(function (r) {
    if (!r || typeof r !== 'object') throw apiError_('INVALID_INPUT', 'รายการจับคู่ KTB ไม่ถูกต้อง');
    const item = typeof r.item === 'string' ? dmisNormItem_(r.item) : '';
    if (!item || item.length > 500) throw apiError_('INVALID_INPUT', 'ชื่อรายการ KTB ต้องยาว 1–500 ตัวอักษร');
    const code = typeof r.code === 'string' ? r.code.trim() : '';
    if (!/^PPFS-\d{3}$/.test(code)) throw apiError_('INVALID_INPUT', 'รหัส PPFS ไม่ถูกต้อง');
    if (seen.has(item)) throw apiError_('INVALID_INPUT', 'ชื่อรายการ KTB ซ้ำ');
    seen.add(item);
    return { item: item, ppfs_code: code, active: (r.active === 'N' || r.active === false) ? 'N' : 'Y' };
  });
  return svc.lock.withLock(function () {
    const now = svc.clock.nowIso();
    const saved = rows.map(function (r) { return { item: r.item, ppfs_code: r.ppfs_code, active: r.active, updated_at: now, updated_by: username }; });
    svc.store('pp').writeAll('KTB_MAP', saved);
    audit_(svc, ctx, 'pp.ktbMap', 'pp', 'KTB_MAP', { rows: saved.length });
    return { rows: saved };
  });
}
