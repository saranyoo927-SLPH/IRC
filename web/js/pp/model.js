import { fmtBaht, fmtNum, fmtPct } from '../format.js';
import { STATUS_LABEL } from './audit-model.js';

export const PP_EMPTY_TEXT = {
  'not-configured': 'ยังไม่ได้ตั้งค่าไฟล์ของปีงบ {fy}',
  'not-synced': 'ยังไม่ได้ซิงก์ข้อมูลของปีงบ {fy}',
};

export const PP_SYNC_FAILED_TEXT = 'ซิงก์ล่าสุดไม่สำเร็จ แสดงผลรอบก่อน';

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

// The settings link of an empty PP page: for an admin, when the FY has no files set.
export const settingsHref = (empty, caps) => (empty === 'not-configured' && Array.isArray(caps) && caps.includes('admin') ? '#/pp/settings' : '');

export function ppEmptyText(empty, fy) {
  return (PP_EMPTY_TEXT[empty] || PP_EMPTY_TEXT['not-synced']).replace('{fy}', String(fy));
}

// Dashboard data -> what the page shows. caps: the user's capabilities (the settings link is for admins only).
export function dashboardModel(data, fy, caps = []) {
  const d = data || {};
  if (d.empty) {
    return { empty: d.empty, emptyText: ppEmptyText(d.empty, fy),
      settingsHref: settingsHref(d.empty, caps),
      asOf: '', syncFailed: false, cards: [], months: [], funds: [], services: [] };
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
  };
}
