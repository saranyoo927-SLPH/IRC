// IRIS report of the IPD receivables dashboard: the four tiles, five charts and the fund table, from the rows of the
// chosen fiscal year only (arApplyFilters(rows, { fy })); the five filters never cut the report.
import { fmtNum, fmtPct } from '../../format.js';
import { CHART_COLORS } from '../../ui/charts.js';
import { arTotals, arAgg, arFundTable, parseMonthYear, ageCompare, cut, arFundSeries, arMonthSeries } from '../../views/ar-dashboard.js';
import { irisChart } from '../report.js';

const pct1 = (a, b) => (b > 0 ? Number(((a / b) * 100).toFixed(1)) : null);
const sub = (p, tail) => (p === null ? 'ยังคำนวณไม่ได้' : `คิดเป็น ${fmtPct(p)} ${tail}`);

const IPD = { title: 'ลูกหนี้ค่ารักษาพยาบาลผู้ป่วยใน (IPD)', shortName: 'ลูกหนี้IPD', moreHref: '#/ar', unit: 'จำนวนราย' };

// info.byReg adds the per-register table (the OPD dashboard, whose rows carry `reg`).
export function arIrisReport(rows, info = IPD) {
  const t = arTotals(rows);
  const fund = arAgg(rows, 'fn', 10);
  const age = arAgg(rows, 'ag').sort((a, b) => ageCompare(a.name, b.name));
  const claim = arAgg(rows, 'cl', 10);
  const month = arAgg(rows, 'md').sort((a, b) => parseMonthYear(a.name) - parseMonthYear(b.name));
  const line = (d) => [String(d.name), fmtNum(d.count), fmtNum(d.db), fmtNum(d.cp), fmtNum(d.pd), fmtNum(d.ou), d.rate === null ? '–' : fmtPct(d.rate)];
  const table = (title, head, key) => {
    const ft = arFundTable(rows, key);
    return {
      title,
      columns: [head, info.unit, 'ภาระหนี้ (เรียกเก็บ)', 'ประมาณการชดเชย', 'รับชำระแล้ว', 'ลูกหนี้คงเหลือ', 'อัตราจัดเก็บ (%)'],
      rows: [...ft.rows.map(line), line(ft.total)],
      moreHref: info.moreHref,
    };
  };
  return {
    title: info.title,
    shortName: info.shortName,
    tiles: [
      { label: 'ภาระหนี้ (เรียกเก็บ)', value: fmtNum(t.db), sub: '100% ของยอดตั้งต้นทั้งหมด' },
      { label: 'ประมาณการชดเชย', value: fmtNum(t.cp), sub: sub(t.pComp, 'ของยอดเรียกเก็บ') },
      { label: 'รับชำระแล้ว', value: fmtNum(t.pd), sub: sub(t.pPaid, 'ของประมาณการชดเชย') },
      { label: 'ลูกหนี้คงเหลือ', value: fmtNum(t.ou), sub: sub(t.pOut, 'ของยอดเรียกเก็บ') },
    ],
    charts: [
      irisChart({ id: 'ar-fund', title: 'กลุ่มสิทธิ (Top 10)', type: 'group', unit: 'บาท', labels: fund.map((d) => cut(d.name, 20)), datasets: arFundSeries(fund) }),
      irisChart({ id: 'ar-rate', title: 'อัตราจัดเก็บตามกลุ่มสิทธิ (%)', type: 'hbar', unit: '%', labels: fund.map((d) => cut(d.name, 15)), datasets: [
        { label: 'อัตราจัดเก็บ (%)', data: fund.map((d) => pct1(d.pd, d.cp)), color: CHART_COLORS[1] }] }),
      irisChart({ id: 'ar-age', title: 'ยอดคงเหลือแยกตามช่วงอายุหนี้', type: 'bar', unit: 'บาท', labels: age.map((d) => d.name), datasets: [
        { label: 'ยอดคงเหลือ', data: age.map((d) => d.ou), color: CHART_COLORS[2] }] }),
      irisChart({ id: 'ar-claim', title: 'ยอดคงเหลือตามสถานะการเคลม (Top 10)', type: 'bar', unit: 'บาท', labels: claim.map((d) => cut(d.name, 15)), datasets: [
        { label: 'คงเหลือ (รอเคลม)', data: claim.map((d) => d.ou), color: CHART_COLORS[3] }] }),
      irisChart({ id: 'ar-month', title: 'แนวโน้มรายเดือน', type: 'line', unit: 'บาท', labels: month.map((d) => d.name), datasets: arMonthSeries(month) }),
    ],
    tables: [...(info.byReg ? [table('ตารางสรุปรายทะเบียน', 'ทะเบียน', 'reg')] : []), table('ตารางสรุปรายกลุ่มสิทธิ', 'กลุ่มสิทธิการเงิน', 'fn')],
  };
}
