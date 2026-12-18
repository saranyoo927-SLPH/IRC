import { html } from '../html.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { noteHtml, insightHtml, chartCard, emptyCard, tabsHtml, errorBox, specHasData } from '../fin/parts.js';
import { mountFkpi } from '../fkpi/page.js';
import { ST_COLOR, fmtVal, isNum } from '../fkpi/common.js';
import { TPS_TABS, TPS_GRADE_ROWS, tpsTabOf, tpsGradeInfo, tpsCatRows, tpsTiles, tpsAlert, tpsChartSpecs } from '../fkpi/tps.js';

const catBarsHtml = (rows) => html`<div class="card"><h2>คะแนนรายหมวด</h2>${rows.map((r) => html`<div class="fkpi-cat-row"><span>${r.label}</span>
  <div class="fund-bar" role="img" aria-label="${r.label} ${r.st === 'none' ? 'ยังไม่มีข้อมูล' : r.pct + '%'}"><i style="width:${Math.max(0, Math.min(100, r.pct))}%;background:${ST_COLOR[r.st]}"></i></div>
  <strong>${r.st === 'none' || !r.max ? '— / —' : fmtVal(r.score) + ' / ' + fmtVal(r.max)}</strong></div>`)}</div>`;

const gradeTableHtml = (t, g) => {
  const sm = t.summary || {};
  return html`<div class="card"><h2>เกณฑ์การประเมิน TPS</h2><div class="table-wrap"><table><thead><tr><th>ช่วงคะแนน</th><th>ระดับ</th><th>ความหมาย</th><th>ผลของโรงพยาบาล</th></tr></thead>
    <tbody>${TPS_GRADE_ROWS.map((r) => {
    const cur = !!g && g.grade === r[1];
    return html`<tr${cur ? html` aria-current="true"` : ''}><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td><td>${cur && isNum(sm.totalScore) ? '← ' + fmtVal(sm.totalScore) + ' คะแนน' : '—'}</td></tr>`;
  })}</tbody></table></div></div>`;
};

function ovHtml(t) {
  const sm = t.summary || {};
  const g = tpsGradeInfo(sm.grade);
  const both = isNum(sm.totalScore) && isNum(sm.totalMax);
  const tile = tlmKpiTileHtml({ icon: 'gauge', st: g ? g.st : 'none', label: 'ระดับการประเมิน', value: g ? g.grade + ' ' + g.label : '—', sub: both ? 'คะแนน ' + fmtVal(sm.totalScore) + ' / ' + fmtVal(sm.totalMax) : '—' });
  const spec = tpsChartSpecs(t, 'ov').tps_score;
  return html`<div class="kpi-grid">${tile}</div>${catBarsHtml(tpsCatRows(t))}
    ${specHasData(spec) ? chartCard('tps_score', spec.title, 'กราฟแท่งคะแนนได้เทียบคะแนนเต็ม') : emptyCard('คะแนนได้เทียบคะแนนเต็ม')}${gradeTableHtml(t, g)}`;
}

function subHtml(t, tab) {
  const specs = Object.entries(tpsChartSpecs(t, tab)).filter(([, s]) => specHasData(s));
  return html`${insightHtml(tpsAlert(t, tab))}<div class="kpi-grid">${tpsTiles(t, tab).map(tlmKpiTileHtml)}</div>
    ${specs.length ? specs.map(([id, s]) => chartCard(id, s.title, 'กราฟแท่ง' + s.title)) : emptyCard('ค่าจริงเทียบเกณฑ์')}`;
}

// Note bar + the chosen tab, from the TpsOut the hub returned. Pure (no DOM); charts are drawn after insertion.
export function tpsBodyHtml(t, tab, fy) {
  const o = t && typeof t === 'object' ? t : {};
  const note = noteHtml({ fyView: fy, fy: o.fy, period: o.period, warnings: o.warnings });
  if (o.state === 'error') return html`${note}${errorBox(o.message)}`;
  if (o.state !== 'ok') return html`${note}<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`;
  const k = tpsTabOf({ tab });
  return html`${note}${tabsHtml(TPS_TABS, k)}<div id="fkpi-tab">${k === 'ov' ? ovHtml(o) : subHtml(o, k)}</div>`;
}

export function mount(root, { query } = {}) {
  return mountFkpi(root, query, {
    section: 'tps', route: 'fkpi', eyebrow: 'ตัวชี้วัดการเงิน', title: 'Total Performance Score (TPS)', desc: 'คะแนนประเมินผลการดำเนินงานทางการเงิน',
    tabOf: tpsTabOf,
    bodyHtml: tpsBodyHtml,
    specsOf: tpsChartSpecs,
  });
}
