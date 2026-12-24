import { fmtBaht, fmtNum, fmtPct, monthLabelBE } from '../format.js';
import { STATUS_LABEL } from './audit-model.js';

// Why an FY shows nothing (pp.dashboard / list pages `empty`): no imported visits yet, or imported but never synced.
export const PP_EMPTY_TEXT = {
  'no-data': 'ยังไม่มีข้อมูลนำเข้าของปีงบ {fy}',
  'not-synced': 'ยังไม่ได้ซิงก์ข้อมูลของปีงบ {fy}',
};

export const PP_SYNC_FAILED_TEXT = 'ซิงก์ล่าสุดไม่สำเร็จ แสดงผลรอบก่อน';

// A month key as the PP pages name it ('พ.ย. 2569'); a key with no readable month as it is (ไม่ทราบเดือน), '—' when empty.
export const monthName = (k) => { const l = monthLabelBE(k); return l === '—' ? String(k || '—') : l; };
// The note under a month's or service's "PP(AI) ที่ได้รับ": money paid for items outside the criteria, which the backend
// keeps out of paid (they expect nothing, so it would look paid over what they should get). '' when there is none.
export const paidIneligibleText = (o) => (Number(o?.paidIneligible) > 0 ? `ได้เงินแม้เกินเกณฑ์ ${fmtBaht(o.paidIneligible)}` : '');
// The months a dashboard view shows (the page and its IRIS report): the picked one, or the whole FY.
export const shownMonths = (m, month) => (month ? m.months.filter((x) => x.month === month) : m.months);

const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

// ISO instant -> "21 ธ.ค. 69 02:14" in Asia/Bangkok (UTC+7); '' when unparseable.
export function ppDateTimeBE(iso) {
  const t = typeof iso === 'string' ? new Date(iso).getTime() : NaN;
  if (!Number.isFinite(t)) return '';
  const d = new Date(t + 7 * 3600 * 1000);
  const p = (v) => String(v).padStart(2, '0');
  return `${d.getUTCDate()} ${TH_MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear() + 543).slice(-2)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

const BY_TEXT = { nightly: ' (ซิงก์อัตโนมัติ)', manual: ' (ซิงก์โดยผู้ดูแล)' };

export function asOfText(syncedAt, syncedBy) {
  const at = ppDateTimeBE(syncedAt);
  return at ? `ข้อมูล ณ ${at}${BY_TEXT[syncedBy] || ''}` : '';
}

// Executive Alert levels: the texts of the legacy executiveAlertData.
export const ALERT_LABEL = { critical: 'วิกฤต', high: 'ต้องติดตาม', watch: 'เฝ้าระวัง', normal: 'ปกติ' };
const ALERT_BADGE = { critical: 'badge-error', high: 'badge-warn', watch: 'badge-warn', normal: 'badge-ok' };

// A fund's alert as its table cell shows it; '—' when there is none (a month view has no alerts).
export function alertCell(alert) {
  if (!alert || !alert.level) return { text: '—', badge: '', reasons: '' };
  return { text: ALERT_LABEL[alert.level] || String(alert.level), badge: ALERT_BADGE[alert.level] || 'badge-muted',
    reasons: Array.isArray(alert.reasons) ? alert.reasons.join(' · ') : '' };
}

// A service's PPFS price; '—' when its rows bind to no single price.
export const priceText = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? '—' : fmtBaht(Number(v)));

// The match status most of a service's rows have, as the audit page names it.
export const statusText = (s) => (s ? STATUS_LABEL[s] || String(s) : '—');

// The link of an empty PP page: with no imported data, the import hub for a user who may import; imported but not
// synced, the settings page (where the sync button is) for an admin; '' otherwise.
export function emptyHref(empty, caps) {
  const has = (c) => Array.isArray(caps) && caps.includes(c);
  if (empty === 'no-data' && has('pp.import')) return '#/import';
  if (empty === 'not-synced' && has('admin')) return '#/pp/settings';
  return '';
}

export function ppEmptyText(empty, fy) {
  return (PP_EMPTY_TEXT[empty] || PP_EMPTY_TEXT['not-synced']).replace('{fy}', String(fy));
}

// The banner of a live result whose FY has no imported visits any more (pp.dashboard `staleSource`).
export const ppStaleSourceText = (fy) => `${ppEmptyText('no-data', fy)} ผลที่เห็นเป็นของรอบก่อนย้าย`;

// The banner of a live result whose FY holds no Statement row (pp.dashboard `stmN` 0): nothing can be matched as paid.
export const ppNoStatementText = (fy) => `ปีงบ ${fy} ยังไม่มีแถว Statement ใน PP Claim ยอด PP(AI) ที่ได้รับจึงเป็น 0 นำเข้าไฟล์ STM ที่การ์ด PP Claim ในศูนย์นำเข้าไฟล์ (กด "ตรวจ PP" แล้ว "นำเข้า PP")`;

const NO_CRITERIA = () => ({ total: 0, byReason: [], unknown: [] });

// pp.dashboard `criteria` ({ total, byReason:[{reason, count}], unknown }) with safe defaults.
function criteriaOf(c) {
  if (!c || typeof c !== 'object') return NO_CRITERIA();
  return { total: Number(c.total) || 0, byReason: Array.isArray(c.byReason) ? c.byReason : [], unknown: Array.isArray(c.unknown) ? c.unknown : [] };
}

const list = (v) => (Array.isArray(v) ? v : []);

// Whether the "ผ่าน KTB" group has anything to show: a KTB warning or any non-zero count or amount.
export function ktbShown(k) {
  if (!k || typeof k !== 'object') return false;
  if (k.warning) return true;
  const g = (o) => o || {};
  return [g(k.paid).count, g(k.paid).amount, g(k.denied).count, g(k.sso).count, g(k.waiting).count, g(k.waiting).amount,
    g(k.missing).count, g(k.missing).amount, k.hosxpMissed, k.noRegistryMonth].some((v) => (Number(v) || 0) !== 0);
}

// Dashboard data -> what the page shows. An empty FY keeps only `empty` and `dataFys` (the page draws emptyStateHtml
// from them) and the same lists, empty. noStatementText: the no-Statement banner (ppNoStatementText), '' when the FY holds
// Statement rows, the backend does not say (no stmN) or the stale banner already says the FY holds no visits.
export function dashboardModel(data, fy) {
  const d = data || {};
  if (d.empty) {
    return { empty: d.empty, dataFys: list(d.dataFys), asOf: '', syncFailed: false, cards: [], months: [], funds: [], services: [],
      criteria: NO_CRITERIA(), ktb: null, staleText: '', noStatementText: '', missingMonths: [], warnings: [] };
  }
  const c = d.cards || {};
  const status = d.lastRun && d.lastRun.status;
  return {
    asOf: asOfText(d.syncedAt, d.syncedBy),
    syncFailed: status === 'failed' || status === 'timeout',
    cards: [
      { key: 'expected', label: 'มูลค่าตามสิทธิ', value: fmtBaht(c.expected), unit: '' },
      { key: 'paid', label: 'PP(AI) ที่ได้รับ', value: fmtBaht(c.paid), unit: '' },
      { key: 'atRisk', label: 'Revenue at Risk', value: fmtBaht(c.atRisk), unit: '' },
      { key: 'matchRate', label: 'อัตราจับคู่', value: fmtPct(c.matchRate), unit: '' },
      { key: 'critical', label: 'งานวิกฤต', value: fmtNum(c.critical), unit: 'งาน' },
    ],
    months: d.months || [],
    funds: d.funds || [],
    services: d.services || [],
    criteria: criteriaOf(d.criteria),
    ktb: d.ktb && typeof d.ktb === 'object' ? d.ktb : null,
    staleText: d.staleSource === true ? ppStaleSourceText(fy) : '',
    noStatementText: d.stmN === 0 && d.staleSource !== true ? ppNoStatementText(fy) : '',
    missingMonths: list(d.missingMonths),
    warnings: list(d.warnings),
  };
}
