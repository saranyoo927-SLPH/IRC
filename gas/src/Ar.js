// AR (IPD receivables register): ported from the legacy page. Only 9 non-personal fields per row ever leave the backend.

const AR_HEADER_SIGNALS = ['ภาระหนี้ รอชำระ', 'ประมาณการชดเชย', 'ลูกหนี้คงเหลือ', 'เดือนตั้งหนี้'];
const AR_PAYLOAD_KEYS = ['rows', 'data', 'items', 'values', 'records', 'result'];
const AR_NONE = 'ไม่ระบุ';
const AR_REF_ERROR = 'ต้องตรวจสอบสูตรอายุหนี้';

function arCanon_(v) {
  return String(v === null || v === undefined ? '' : v)
    .replace(/\u00A0/g, ' ')
    .replace(/[\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function arNum_(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const s = String(v === null || v === undefined ? '' : v)
    .replace(/,/g, '')
    .replace(/[฿บาท\s]/g, '')
    .replace(/^\((.*)\)$/, '-$1');
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

function arExtract_(raw) {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== 'object') return [];
  for (let i = 0; i < AR_PAYLOAD_KEYS.length; i++) {
    if (Array.isArray(raw[AR_PAYLOAD_KEYS[i]])) return raw[AR_PAYLOAD_KEYS[i]];
  }
  return [];
}

function arFindHeader_(rows) {
  const signals = AR_HEADER_SIGNALS.map(arCanon_);
  const limit = Math.min(rows.length, 15);
  for (let i = 0; i < limit; i++) {
    if (!Array.isArray(rows[i])) continue;
    const cells = rows[i].map(arCanon_);
    const hits = signals.filter(function (x) { return cells.indexOf(x) !== -1; }).length;
    if (hits >= 3) return i;
  }
  return -1;
}

function arRow_(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const keyMap = new Map(Object.keys(row).map(function (k) { return [arCanon_(k), k]; }));
  const get = function (keys, fallback) {
    for (let i = 0; i < keys.length; i++) {
      const actual = keyMap.get(arCanon_(keys[i]));
      if (actual !== undefined) {
        const v = row[actual];
        if (v !== null && v !== undefined && String(v).trim() !== '') return v;
      }
    }
    return fallback;
  };
  const fn = get(['สิทธรักษา', 'กลุ่มสิทธิการเงิน', 'กลุ่มสิทธิ', 'สิทธิ HOSxP', 'fn', 'fund'], AR_NONE);
  const db = arNum_(get(['ภาระหนี้ รอชำระ', 'ภาระหนี้ (ภาระหนี้ รอชำระ)', 'ภาระหนี้(ภาระหนี้ รอชำระ)', 'ภาระหนี้', 'เรียกเก็บ', 'db'], 0));
  const cp = arNum_(get(['ประมาณการชดเชย', 'ชดเชย', 'cp'], 0));
  const pd = arNum_(get(['รับชำระลูกหนี้', 'รับชำระแล้ว', 'รับชำระ', 'pd'], 0));
  const ou = arNum_(get(['ลูกหนี้คงเหลือ', 'คงเหลือ', 'ou'], 0));
  const md = get(['เดือนตั้งหนี้', 'md'], AR_NONE);
  const st = get(['สถานะการชำระเงิน', 'สถานะการชำระ', 'สถานะ', 'st'], AR_NONE);
  let ag = get(['จำนวนวัน', 'ช่วงอายุหนี้', 'อายุหนี้', 'ag'], AR_NONE);
  const cl = get(['สถานะการเคลม (ส่งผ่าน eclaim.)', 'สถานะการเคลม', 'สถานะเคลม', 'cl', 'c1'], AR_NONE);
  if (String(ag).trim() === '#REF!') ag = AR_REF_ERROR;
  const meaningful = [fn, md, st, ag, cl].some(function (v) { return v && v !== AR_NONE; }) ||
    [db, cp, pd, ou].some(function (v) { return v !== 0; });
  if (!meaningful) return null;
  const text = function (v) { return String(v).trim() || AR_NONE; };
  return { fn: text(fn), db: db, cp: cp, pd: pd, ou: ou, md: text(md), st: text(st), ag: text(ag), cl: text(cl) };
}

// Body from the legacy endpoint -> { asOf, rows }. Rows carry exactly the 9 fields; every other column is dropped here.
function arNormalize_(body) {
  let arr = arExtract_(body);
  if (arr.length > 0 && Array.isArray(arr[0])) {
    const h = arFindHeader_(arr);
    if (h < 0) {
      arr = [];
    } else {
      const heads = arr[h].map(function (x) { return String(x === null || x === undefined ? '' : x).trim(); });
      arr = arr.slice(h + 1).map(function (cells) {
        const obj = {};
        if (!Array.isArray(cells)) return obj;
        heads.forEach(function (name, i) { if (name) obj[name] = cells[i]; });
        return obj;
      });
    }
  }
  const rows = arr.map(arRow_).filter(Boolean);
  let asOf = null;
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const v = body.asOf || body.updatedAt || body.timestamp;
    if (typeof v === 'string' && v.trim() !== '') asOf = v.trim();
  }
  return { asOf: asOf, rows: rows };
}

// Loads and reduces the legacy register. Only the reduced rows (no person data) are cached, never the body, a failure or
// an empty answer.
function arLoad_(svc) {
  const hit = cacheGetJson_(svc, 'up:AR');
  if (hit && Array.isArray(hit.rows) && hit.fetchedAt) return hit;
  const up = fetchUpstreamLive_(svc, 'AR');
  const body = up.body;
  if (body && typeof body === 'object' && !Array.isArray(body) && body.ok === false) throw apiError_('UPSTREAM_FAILED');
  const out = arNormalize_(body);
  out.fetchedAt = up.fetchedAt;
  if (out.rows.length) {
    try { cachePutJson_(svc, 'up:AR', out, CONFIG.UPSTREAM_TTL_SEC); } catch (e) { /* caching is best effort */ }
  }
  return out;
}

function arRowsKey_(svc, reg) {
  return 'ar:' + reg + ':rows:' + arVersion_(svc, reg);
}

// The 9 non-personal fields of every register case, cached per register version.
function arIrcRows_(svc, reg) {
  const key = arRowsKey_(svc, reg);
  const hit = cacheGetJson_(svc, key);
  if (hit) return hit;
  const L = arLoadCases_(svc, reg);
  const rows = L.cases.map(function (c) {
    const calc = arCaseCalc_(c, L.mapIdx, L.today);
    return {
      fn: calc.group, db: calc.due, cp: calc.comp, pd: calc.received, ou: calc.outstanding,
      md: arMonthBE_(calc.setupMonth), st: calc.paid ? 'ชำระแล้ว' : 'ค้างชำระ', ag: calc.ageBucket,
      cl: calc.hasRep ? 'ได้รับ REP แล้ว' : 'รอ REP',
    };
  });
  const out = { builtAt: svc.clock.nowIso(), rows: rows };
  cachePutJson_(svc, key, out, CONFIG.AR_CACHE_TTL_SEC);
  return out;
}

// 'YYYY-MM-DD' -> 'd/m/yyyy' (CE): the legacy asOf shape the dashboard shows in BE.
function arAsOfText_(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  return m ? Number(m[3]) + '/' + Number(m[2]) + '/' + m[1] : String(ymd || '');
}

function arData_(params, ctx, svc) {
  if (arSource_(svc, 'IPD') === 'irc') {
    const built = arIrcRows_(svc, 'IPD');
    ctx.cachedAt = built.builtAt;
    return { asOf: arAsOfText_(svc.clock.today()), rows: built.rows };
  }
  const loaded = arLoad_(svc);
  ctx.cachedAt = loaded.fetchedAt;
  return { asOf: loaded.asOf, rows: loaded.rows };
}

// Receivables are cumulative, so the card ignores the fiscal year. Lets api errors propagate to the home summary.
// Its figures are the IPD register's only (OPD has its own card, arOpdHomeCard_): each label says IPD.
function arHomeCard_(svc) {
  const rows = arSource_(svc, 'IPD') === 'irc' ? arIrcRows_(svc, 'IPD').rows : arLoad_(svc).rows;
  if (rows.length === 0) return { state: 'nodata' };
  let cp = 0;
  let pd = 0;
  let ou = 0;
  rows.forEach(function (r) { cp += r.cp; pd += r.pd; ou += r.ou; });
  return {
    state: 'ok',
    badge: cp !== 0 ? { label: 'เก็บได้ (IPD)', value: (pd / cp) * 100, unit: '%' } : null,
    metrics: [
      { label: 'ลูกหนี้คงเหลือ (IPD)', value: ou, unit: 'บาท' },
      { label: 'จำนวนราย (IPD)', value: rows.length, unit: 'ราย' },
    ],
  };
}
