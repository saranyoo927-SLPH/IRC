// Page pieces shared by the FIN (#/fin) and PlanFin (#/fin/planfin) views. All sheet text goes through `html`.
import { html } from '../html.js';
import { billFyNote } from '../bill/model.js';
import { isNum, arr } from './model.js';
export { isNum, arr, round2 } from './model.js';

// True when a chart spec has at least one numeric value to draw (threshold reference lines do not count).
export const specHasData = (spec) => !!spec && (spec.type === 'doughnut'
  ? arr(spec.values).some((v) => isNum(v) && v > 0)
  : arr(spec.series).some((x) => !x.ref && arr(x.data).some(isNum)));

// FY-mismatch note and warnings as warn badges; the period is plain muted text.
export const noteHtml = ({ fyView, fy, period, warnings }) => {
  const fyNote = billFyNote(fyView, fy);
  const warns = (Array.isArray(warnings) ? warnings : []).filter(Boolean);
  return html`${fyNote ? html`<p class="tlm-undated"><span class="badge badge-warn">${fyNote}</span></p>` : ''}${period ? html`<p class="muted">${period}</p>` : ''}${warns.map((w) => html`<p class="tlm-undated"><span class="badge badge-warn">${w}</span></p>`)}`;
};

export const insightHtml = (i) => (i ? html`<div class="card"><p><span class="badge badge-${i.tone === 'good' ? 'ok' : 'warn'}">${i.tone === 'good' ? 'ปกติ' : 'ควรติดตาม'}</span> <strong>${i.strong}</strong> ${i.text}</p></div>` : '');

export const chartCard = (id, title, label) => html`<div class="card"><h2>${title}</h2><div class="chart-box"><canvas id="${id}" role="img" aria-label="${label}"></canvas></div></div>`;
export const emptyCard = (title) => html`<div class="card"><h2>${title}</h2><p class="muted">ยังไม่มีข้อมูล</p></div>`;

export const tabsHtml = (tabs, tab) => html`<div class="home-chips" role="group" aria-label="เลือกแท็บ">${tabs.map((t) =>
  html`<button type="button" class="chip btn" data-tab="${t.key}" aria-pressed="${t.key === tab ? 'true' : 'false'}">${t.label}</button>`)}</div>`;

export const skeleton = (n) => html`<div aria-busy="true"><div class="kpi-grid">${Array.from({ length: n }, () =>
  html`<div class="card kpi-tile"><div class="skeleton" style="height:1rem;width:60%"></div><div class="skeleton" style="height:1.8rem;margin:.5rem 0"></div><div class="skeleton" style="height:.9rem"></div></div>`)}</div></div>`;

export const errorBox = (message) => html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${message || ''}</p></div>`;
