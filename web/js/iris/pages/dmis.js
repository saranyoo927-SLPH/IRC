// IRIS report of the DMIS fund overview: tiles from the OVERVIEW card, a claimed-vs-paid chart per fund and the fund table.
// Always built from the unfiltered cards, so the search box and the filter chips never cut the report.
import { fmtBaht, fmtNum, fmtPct } from '../../format.js';
import { CHART_COLORS } from '../../ui/charts.js';
import { buildFundCards } from '../../views/dmis-funds.js';
import { irisChart } from '../report.js';

const NIL = '—';
const OVERVIEW = 'OVERVIEW';

// The two screening cards share one fund's open cases: the table says so instead of showing the count twice as if separate.
const openText = (c) => (c.shared ? `${fmtNum(c.openCount)} รายการ · ${fmtBaht(c.openAmount)} (ธาลัสซีเมีย+ซิฟิลิส)` : c.repData || c.openCount > 0 ? `${fmtNum(c.openCount)} รายการ · ${fmtBaht(c.openAmount)}` : NIL);

export function dmisIrisReport(data, tlm, tlmError, { split = null, splitError = '' } = {}) {
  const model = buildFundCards(data, ['view.summary'], { filter: 'all', q: '', tlm, tlmError, split, splitError });
  const o = model.cards.find((c) => c.code === OVERVIEW);
  const funds = model.cards.filter((c) => c.code !== OVERVIEW);
  const shown = funds.filter((c) => c.state === 'ok' && c.hasData);
  const has = !!o && o.hasData;
  const tiles = o ? [
    { label: 'เรียกเก็บ', value: has ? fmtBaht(o.claim) : NIL },
    { label: 'ชดเชย', value: has ? fmtBaht(o.pay) : NIL },
    { label: 'อัตราชดเชย', value: has ? fmtPct(o.pct) : NIL },
    { label: 'ค้างแก้', value: openText(o) },
    { label: 'ได้คืน', value: o.repData || o.recovered > 0 ? fmtBaht(o.recovered) : NIL },
  ] : [];
  return {
    title: 'Seamless For DMIS',
    shortName: 'DMIS',
    tiles,
    charts: shown.length === 0 ? [] : [irisChart({ id: 'dmis-funds', title: 'ยอดเรียกเก็บเทียบยอดชดเชย แยกตามกองทุน', type: 'group',
      labels: shown.map((c) => c.name), unit: 'บาท', datasets: [
        { label: 'เรียกเก็บ', data: shown.map((c) => Number(c.claim) || 0), color: CHART_COLORS[0] },
        { label: 'ชดเชย', data: shown.map((c) => Number(c.pay) || 0), color: CHART_COLORS[1] }] })],
    tables: [{
      title: 'รายกองทุน',
      columns: ['รหัส', 'กองทุน', 'เรียกเก็บ', 'ชดเชย', 'ไม่ชดเชย', 'อัตราชดเชย (%)', 'รายการค้างแก้'],
      rows: funds.map((c) => {
        const d = c.state === 'ok' && c.hasData;
        const isTlm = c.code === 'TLM';
        return [c.code, c.name, d ? fmtBaht(c.claim) : NIL, d ? fmtBaht(c.pay) : NIL, d && !isTlm ? fmtBaht(c.deny) : NIL,
          d && Number.isFinite(c.pct) ? c.pct.toFixed(2) : NIL, isTlm ? NIL : openText(c)];
      }),
      moreHref: '#/dmis',
    }],
  };
}
