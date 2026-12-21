// Pure view logic for the strategic KPI page (no DOM). Pass/fail status comes from the hub; this only filters and counts.
import { isNum } from '../fkpi/common.js';
import { STRAT_NAMES, STRAT_COLORS, ST_PASS, ST_FAIL, ST_WAIT } from './common.js';

const items = (kpi) => (kpi && Array.isArray(kpi.items) ? kpi.items : []);

export function kpiMonthOptions(kpi) {
  const months = kpi && Array.isArray(kpi.months) ? kpi.months : [];
  return [{ value: 'latest', label: 'ผลงานล่าสุด' }, ...months.map((label, i) => ({ value: String(i), label }))];
}

export function kpiRows(kpi, { strategy = 'all', q = '', month = 'latest' } = {}) {
  const want = strategy === 'all' || strategy === '' || strategy == null ? null : Number(strategy);
  const needle = String(q || '').trim().toLowerCase();
  const m = month === 'latest' ? -1 : Number(month);
  return items(kpi)
    .filter((it) => (want === null || it.strategy === want) && (!needle || String(it.name || '').toLowerCase().includes(needle)))
    .map((item) => {
      if (m < 0) return { item, value: Array.isArray(item.monthly) && isNum(item.latestIdx) && isNum(item.monthly[item.latestIdx]) ? item.monthly[item.latestIdx] : null, st: item.latestSt };
      const v = Array.isArray(item.monthly) ? item.monthly[m] : null;
      return { item, value: isNum(v) ? v : null, st: Array.isArray(item.st) && item.st[m] ? item.st[m] : 'wait' };
    });
}

// One counter for the tiles and the doughnut so they cannot disagree (wait and notarget both count as waiting).
const statusCounts = (rows) => ({
  pass: rows.filter((r) => r.st === 'pass').length,
  fail: rows.filter((r) => r.st === 'fail').length,
  wait: rows.filter((r) => r.st === 'wait' || r.st === 'notarget').length,
});

export function kpiTiles(rows, kpi) {
  const c = statusCounts(rows);
  const withT = rows.filter((r) => isNum(r.item.target));
  const lyH = withT.filter((r) => isNum(r.item.lastYear)).length;
  const lyP = withT.filter((r) => r.item.lastYearSt === 'pass').length;
  const label = (kpi && kpi.lastYearLabel) || 'ก่อน';
  return [
    { icon: 'target', st: 'info', label: 'KPI ทั้งหมด', value: rows.length, sub: 'ตัวชี้วัด' },
    { icon: 'check-circle', st: 'ok', label: 'ผ่านเกณฑ์', value: c.pass, sub: 'ตัวชี้วัด' },
    { icon: 'x-circle', st: 'bad', label: 'ไม่ผ่านเกณฑ์', value: c.fail, sub: 'ตัวชี้วัด' },
    { icon: 'clock', st: 'warn', label: 'รอข้อมูล', value: c.wait, sub: 'รอผลงานหรือยังไม่กำหนดเป้า' },
    { icon: 'calendar-check', st: 'info', label: `ผลงานปี ${label} ผ่านเป้าปีนี้`, value: lyH ? `${lyP}/${lyH}` : '—', sub: `${rows.length - withT.length} ตัวยังไม่กำหนดเป้า` },
  ];
}

// One row per strategy over all items (filters ignored), using each KPI's latest status.
export function kpiStrategyRows(kpi) {
  return STRAT_NAMES.map((name, i) => {
    const mine = items(kpi).filter((it) => it.strategy === i + 1);
    const pass = mine.filter((it) => it.latestSt === 'pass').length;
    return { no: i + 1, name, n: mine.length, pass, pct: mine.length ? Math.round((pass / mine.length) * 100) : null };
  });
}

const BADGES = {
  pass: { text: '✓ ผ่าน', tone: 'ok' },
  fail: { text: '✗ ไม่ผ่าน', tone: 'bad' },
  notarget: { text: 'ยังไม่กำหนดเป้า', tone: 'warn' },
};
export const kpiBadge = (st) => ({ ...(BADGES[st] || { text: 'รอข้อมูล', tone: 'none' }) });

export function kpiChartSpecs(rows, kpi) {
  const c = statusCounts(rows);
  return {
    kpi_pie: {
      type: 'doughnut', title: 'สัดส่วนผลการดำเนินงาน', labels: ['ผ่านเกณฑ์', 'ไม่ผ่าน', 'รอข้อมูล'],
      values: [c.pass, c.fail, c.wait],
      colors: [ST_PASS, ST_FAIL, ST_WAIT],
    },
    kpi_bar: {
      type: 'bar', title: 'ผลงานตามยุทธศาสตร์', labels: STRAT_NAMES.slice(),
      series: [{ label: '% ผ่านเกณฑ์', data: kpiStrategyRows(kpi).map((r) => r.pct), colors: STRAT_COLORS.slice() }],
      options: { horizontal: true, yMax: 100, yUnit: '%' },
    },
  };
}
