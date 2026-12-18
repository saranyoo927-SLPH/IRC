import { html } from '../html.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { noteHtml, insightHtml, chartCard, emptyCard, tabsHtml, errorBox, specHasData } from '../fin/parts.js';
import { mountFkpi } from '../fkpi/page.js';
import { UC_TABS, ucTabOf, ucDerived, ucTiles, ucInsights, ucSummary, ucChartSpecs } from '../fkpi/unitcost.js';

const cardOf = (id, s) => (specHasData(s) ? chartCard(id, s.title, 'กราฟ ' + s.title) : emptyCard(s.title));

function tabHtml(u, k) {
  if (k === 'ov') {
    const o = ucDerived(u).own || {};
    const head = (o.name || '—') + (o.province ? ' · ' + o.province : '');
    return html`<div class="card"><h2>${head}</h2></div><div class="kpi-grid">${ucTiles(u).map(tlmKpiTileHtml)}</div>${ucInsights(u).map(insightHtml)}`;
  }
  if (k === 'sum') {
    const s = ucSummary(u);
    return html`<div class="card"><h2>จุดแข็ง</h2><ul>${s.good.map((x) => html`<li>${x}</li>`)}</ul></div><div class="card"><h2>ต้องติดตาม</h2><ul>${s.warn.map((x) => html`<li>${x}</li>`)}</ul></div>`;
  }
  return html`${Object.entries(ucChartSpecs(u, k)).map(([id, s]) => cardOf(id, s))}`;
}

// Note bar + the chosen tab, from the UcOut the hub returned. Pure (no DOM); charts are drawn after insertion.
export function ucBodyHtml(u, tab, fy) {
  const o = u && typeof u === 'object' ? u : {};
  const note = noteHtml({ fyView: fy, fy: o.fy, period: o.period, warnings: o.warnings });
  if (o.state === 'error') return html`${note}${errorBox(o.message)}`;
  if (o.state !== 'ok') return html`${note}<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`;
  const k = ucTabOf({ tab });
  return html`${note}${tabsHtml(UC_TABS, k)}<div id="fkpi-tab">${tabHtml(o, k)}</div>`;
}

export function mount(root, { query } = {}) {
  return mountFkpi(root, query, {
    section: 'uc', route: 'fkpi/unitcost', eyebrow: 'ตัวชี้วัดการเงิน', title: 'Unit Cost', desc: 'ต้นทุนต่อหน่วย OPD / IPD เทียบ Mean+1SD',
    tabOf: ucTabOf,
    bodyHtml: ucBodyHtml,
    specsOf: ucChartSpecs,
  });
}
