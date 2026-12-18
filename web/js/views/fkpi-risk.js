import { html } from '../html.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { noteHtml, insightHtml, chartCard, emptyCard, tabsHtml, errorBox, specHasData } from '../fin/parts.js';
import { mountFkpi } from '../fkpi/page.js';
import { RISK_TABS, riskTabOf, riskTiles, riskInsight, riskChartSpecs } from '../fkpi/risk.js';

const cardsHtml = (specs) => Object.entries(specs).filter(([, s]) => specHasData(s)).map(([id, s]) => chartCard(id, s.title, 'กราฟ ' + s.title));

function tabHtml(r, k) {
  const specs = riskChartSpecs(r, k);
  const cards = cardsHtml(specs);
  if (k === 'ov') {
    const yearly = specHasData(specs.risk_yearly) ? chartCard('risk_yearly', specs.risk_yearly.title, 'กราฟ ' + specs.risk_yearly.title) : emptyCard('Risk Score รายปี');
    const monthlyCard = specHasData(specs.risk_monthly) ? chartCard('risk_monthly', specs.risk_monthly.title, 'กราฟ ' + specs.risk_monthly.title) : emptyCard('Risk Score รายเดือน');
    return html`<div class="kpi-grid">${riskTiles(r).map(tlmKpiTileHtml)}</div>${insightHtml(riskInsight(r, k))}${monthlyCard}${yearly}`;
  }
  return html`${insightHtml(riskInsight(r, k))}${cards.length ? cards : emptyCard('ข้อมูลรายปี')}`;
}

// Note bar + the chosen tab, from the RiskOut the hub returned. Pure (no DOM); charts are drawn after insertion.
export function riskBodyHtml(r, tab, fy) {
  const o = r && typeof r === 'object' ? r : {};
  const note = noteHtml({ fyView: fy, fy: o.fy, period: o.period, warnings: o.warnings });
  if (o.state === 'error') return html`${note}${errorBox(o.message)}`;
  if (o.state !== 'ok') return html`${note}<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`;
  const k = riskTabOf({ tab });
  return html`${note}${tabsHtml(RISK_TABS, k)}<div id="fkpi-tab">${tabHtml(o, k)}</div>`;
}

export function mount(root, { query } = {}) {
  return mountFkpi(root, query, {
    section: 'risk', route: 'fkpi/risk', eyebrow: 'ตัวชี้วัดการเงิน', title: 'Risk Score', desc: 'ระดับความเสี่ยงทางการเงินและสภาพคล่องรายเดือน',
    tabOf: riskTabOf,
    bodyHtml: riskBodyHtml,
    specsOf: riskChartSpecs,
  });
}
