import { fmtBaht, fmtNum, fmtPct } from '../format.js';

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

export function ppEmptyText(empty, fy) {
  return (PP_EMPTY_TEXT[empty] || PP_EMPTY_TEXT['not-synced']).replace('{fy}', String(fy));
}

// Dashboard data -> what the page shows. caps: the user's capabilities (the settings link is for admins only).
export function dashboardModel(data, fy, caps = []) {
  const d = data || {};
  if (d.empty) {
    return { empty: d.empty, emptyText: ppEmptyText(d.empty, fy),
      settingsHref: d.empty === 'not-configured' && Array.isArray(caps) && caps.includes('admin') ? '#/pp/settings' : '',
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
