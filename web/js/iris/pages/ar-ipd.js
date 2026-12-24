// IRIS report of the IPD receivables dashboard: the four tiles, five charts and the fund table, from the rows of the
// chosen fiscal year only (arApplyFilters(rows, { fy })); the five filters never cut the report.
import { fmtNum, fmtPct } from '../../format.js';
import { CHART_COLORS } from '../../ui/charts.js';
import { arTotals, arAgg, arFundTable, parseMonthYear, AGE_ORDER } from '../../views/ar-dashboard.js';
import { irisChart } from '../report.js';

const cut = (s, k) => (String(s).length > k ? String(s).slice(0, k) + '…' : String(s));
const pct1 = (a, b) => (b > 0 ? Number(((a / b) * 100).toFixed(1)) : null);
const ageRank = (v) => {
  const i = AGE_ORDER.indexOf(String(v ?? '').replace(/\s+/g, ' ').trim());
  return i >= 0 ? i : AGE_ORDER.length;
};
const sub = (p, tail) => (p === null ? 'ยังคำนวณไม่ได้' : `คิดเป็น ${fmtPct(p)} ${tail}`);

export function arIrisReport(rows) {
  const t = arTotals(rows);
  const fund = arAgg(rows, 'fn', 10);
  const age = arAgg(rows, 'ag').sort((a, b) => ageRank(a.name) - ageRank(b.name) || String(a.name).localeCompare(String(b.name), 'th'));
  const claim = arAgg(rows, 'cl', 10);
  const month = arAgg(rows, 'md').sort((a, b) => parseMonthYear(a.name) - parseMonthYear(b.name));
  const ft = arFundTable(rows);
  const line = (d) => [String(d.name), fmtNum(d.count), fmtNum(d.db), fmtNum(d.cp), fmtNum(d.pd), fmtNum(d.ou), d.rate === null ? '–' : fmtPct(d.rate)];
  return {
    title: 'ลูกหนี้ค่ารักษาพยาบาลผู้ป่วยใน (IPD)',
    shortName: 'ลูกหนี้IPD',
    tiles: [
      { label: 'ภาระหนี้ (เรียกเก็บ)', value: fmtNum(t.db), sub: '100% ของยอดตั้งต้นทั้งหมด' },
      { label: 'ประมาณการชดเชย', value: fmtNum(t.cp), sub: sub(t.pComp, 'ของยอดเรียกเก็บ') },
      { label: 'รับชำระแล้ว', value: fmtNum(t.pd), sub: sub(t.pPaid, 'ของประมาณการชดเชย') },
      { label: 'ลูกหนี้คงเหลือ', value: fmtNum(t.ou), sub: sub(t.pOut, 'ของยอดเรียกเก็บ') },
    ],
    charts: [
      irisChart({ id: 'ar-fund', title: 'กลุ่มสิทธิ (Top 10)', type: 'group', unit: 'บาท', labels: fund.map((d) => cut(d.name, 20)), datasets: [
        { label: 'ภาระหนี้', data: fund.map((d) => d.db), color: CHART_COLORS[0] },
        { label: 'ประมาณการชดเชย', data: fund.map((d) => d.cp), color: CHART_COLORS[4] },
        { label: 'รับชำระ', data: fund.map((d) => d.pd), color: CHART_COLORS[1] },
        { label: 'คงเหลือ', data: fund.map((d) => d.ou), color: CHART_COLORS[2] }] }),
      irisChart({ id: 'ar-rate', title: 'อัตราจัดเก็บตามกลุ่มสิทธิ (%)', type: 'hbar', unit: '%', labels: fund.map((d) => cut(d.name, 15)), datasets: [
        { label: 'อัตราจัดเก็บ (%)', data: fund.map((d) => pct1(d.pd, d.cp)), color: CHART_COLORS[1] }] }),
      irisChart({ id: 'ar-age', title: 'ยอดคงเหลือแยกตามช่วงอายุหนี้', type: 'bar', unit: 'บาท', labels: age.map((d) => d.name), datasets: [
        { label: 'ยอดคงเหลือ', data: age.map((d) => d.ou), color: CHART_COLORS[2] }] }),
      irisChart({ id: 'ar-claim', title: 'ยอดคงเหลือตามสถานะการเคลม (Top 10)', type: 'bar', unit: 'บาท', labels: claim.map((d) => cut(d.name, 15)), datasets: [
        { label: 'คงเหลือ (รอเคลม)', data: claim.map((d) => d.ou), color: CHART_COLORS[3] }] }),
      irisChart({ id: 'ar-month', title: 'แนวโน้มรายเดือน', type: 'line', unit: 'บาท', labels: month.map((d) => d.name), datasets: [
        { label: 'ภาระหนี้ตั้งต้น', data: month.map((d) => d.db), color: CHART_COLORS[0] },
        { label: 'ยอดคงเหลือปัจจุบัน', data: month.map((d) => d.ou), color: CHART_COLORS[2] }] }),
    ],
    tables: [{
      title: 'ตารางสรุปรายกลุ่มสิทธิ',
      columns: ['กลุ่มสิทธิการเงิน', 'จำนวนราย', 'ภาระหนี้ (เรียกเก็บ)', 'ประมาณการชดเชย', 'รับชำระแล้ว', 'ลูกหนี้คงเหลือ', 'อัตราจัดเก็บ (%)'],
      rows: [...ft.rows.map(line), line(ft.total)],
      moreHref: '#/ar',
    }],
  };
}
