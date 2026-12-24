// IRIS report of the Claim Center dashboard: tiles, the monthly SMT chart and the fund table, all from the page's own model.
import { fmtBaht } from '../../format.js';
import { CHART_COLORS } from '../../ui/charts.js';
import { billHeroTiles, billSmtSeries } from '../../bill/model.js';
import { billFundSummary, BILL_GROUP_LABEL } from '../../bill/summary.js';
import { irisChart } from '../report.js';

const sourceText = (c) => (c.source === 'smt' ? 'ยอด SMT คงเหลือ' : `ตามตาราง${c.months === null ? '' : ` · ${c.months} เดือน`}`);

export function billIrisReport(d) {
  const s = billSmtSeries(d);
  return {
    title: 'รายงานการเรียกเก็บชดเชยค่าบริการทางการแพทย์',
    shortName: 'ClaimCenter',
    tiles: billHeroTiles(d).map((t) => ({ label: t.label, value: t.value, sub: t.sub })),
    charts: [irisChart({ id: 'bill-smt', title: 'แนวโน้ม SMT รายเดือน', type: 'line', labels: s.labels, datasets: [
      { label: 'ยอดรวม', data: s.amount, color: CHART_COLORS[0] },
      { label: 'ชะลอ', data: s.deferred, color: CHART_COLORS[2] },
      { label: 'หักชำระ', data: s.deducted, color: CHART_COLORS[3] },
      { label: 'คงเหลือ', data: s.remain, color: CHART_COLORS[1] }] })],
    tables: [{
      title: 'สรุปการชดเชยตามรายกองทุน',
      columns: ['กองทุน', 'ชื่อกองทุน', 'กลุ่ม', 'ยอด (บาท)', 'ที่มา', 'สัดส่วน (%)'],
      rows: billFundSummary(d).map((c) => [c.label, c.name ?? '', BILL_GROUP_LABEL[c.group], fmtBaht(c.amount), sourceText(c), c.pct === null ? '—' : c.pct.toFixed(2)]),
      moreHref: '#/bill',
    }],
  };
}
