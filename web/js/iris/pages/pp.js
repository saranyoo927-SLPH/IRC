// IRIS report of the PP Claim dashboard: the five tiles, the monthly chart and the fund and service tables, built from
// the model the page shows (dashboardModel) for the month it shows ('' = the whole fiscal year).
import { fmtBaht, fmtNum, fmtPct } from '../../format.js';
import { CHART_COLORS } from '../../ui/charts.js';
import { alertCell, priceText, statusText, monthName, shownMonths, paidIneligibleText } from '../../pp/model.js';
import { irisChart } from '../report.js';

// "PP(AI) ที่ได้รับ" with the money paid for items outside the criteria, as the page shows it under the amount
const paidCell = (o) => { const note = paidIneligibleText(o); return note ? `${fmtBaht(o.paid)} (${note})` : fmtBaht(o.paid); };

// m is dashboardModel(...); month is '' or 'yyyy-mm'
export function ppIrisReport(m, month) {
  const shown = shownMonths(m, month);
  const charts = shown.length ? [irisChart({ id: 'pp-chart', title: 'รายเดือน (มูลค่าตามสิทธิ / PP(AI) ที่ได้รับ)', type: 'group', unit: 'บาท', labels: shown.map((x) => monthName(x.month)), datasets: [
    { label: 'มูลค่าตามสิทธิ (บาท)', data: shown.map((x) => x.expected), color: CHART_COLORS[0] },
    { label: 'PP(AI) ที่ได้รับ (บาท)', data: shown.map((x) => x.paid), color: CHART_COLORS[1] }] })] : [];
  return {
    title: 'PP Claim',
    shortName: 'PPClaim',
    tiles: m.cards.map((c) => ({ label: c.label, value: c.value, sub: c.unit })),
    charts,
    tables: [
      { title: 'รายกองทุน', columns: ['หมวดบริการ', 'รายการ', 'จำนวนคน', 'มูลค่าตามสิทธิ', 'PP(AI) ที่ได้รับ', 'ค้างรับ', '% ได้รับ', 'Executive Alert'],
        rows: m.funds.map((f) => [String(f.fund), fmtNum(f.count), fmtNum(f.people), fmtBaht(f.expected), fmtBaht(f.paid), fmtBaht(f.outstanding), fmtPct(f.recovery), alertCell(f.alert).text]), moreHref: '#/pp' },
      { title: 'PP(AI) รายบริการ', columns: ['บริการ', 'ราคา PPFS', 'รายการ', 'อัตราจับคู่', 'มูลค่าตามสิทธิ', 'PP(AI) ที่ได้รับ', 'สถานะเด่น'],
        rows: m.services.map((s) => [String(s.service), priceText(s.price), fmtNum(s.count), fmtPct(s.rate), fmtBaht(s.expected), paidCell(s), statusText(s.topStatus)]), moreHref: '#/pp' },
    ],
  };
}
