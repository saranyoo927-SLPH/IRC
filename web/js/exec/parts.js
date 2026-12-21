// Markup builders for the EXEC page. Every sheet-sourced string goes through `html`; nothing is concatenated.
import { html } from '../html.js';
import { ST_COLOR } from '../fkpi/common.js';
import { specHasData } from '../fin/parts.js';
import { secNote } from './model.js';

const TONE_CLASS = { ok: 'badge-ok', warn: 'badge-warn', bad: 'badge-error', none: 'badge-muted' };
const NODATA = 'ยังไม่มีข้อมูล';

const toneClass = (t) => TONE_CLASS[t] || 'badge-muted';
const toneSt = (t) => (TONE_CLASS[t] ? t : 'none');
const clamp = (n) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0);

const badgeHtml = (b) => (b ? html`<span class="badge ${toneClass(b.tone)}" data-st="${toneSt(b.tone)}">${b.text}</span>` : '');

const rowHtml = (r) => html`<div class="exec-row"><span class="exec-l">${r.label}</span><strong class="exec-v">${r.value}</strong>${r.plan ? html`<span class="muted exec-plan">${r.plan}</span>` : ''}${r.diff ? html`<span class="badge ${toneClass(r.diff.tone)}" data-st="${toneSt(r.diff.tone)}">${r.diff.text}</span>` : ''}</div>`;

const footHtml = (f) => html`<div class="exec-foot-item" data-st="${toneSt(f.tone)}"><span class="muted">${f.label}</span><strong>${f.value}</strong></div>`;

const barHtml = (b) => html`<div class="fkpi-cat-row"><span>${b.label}</span>
  <div class="fund-bar" role="img" aria-label="${b.label} ${b.st === 'none' ? NODATA : clamp(b.pct) + '%'}"><i style="width:${clamp(b.pct)}%;background:${ST_COLOR[b.st] || ST_COLOR.none}"></i></div>
  <strong>${b.text}</strong></div>`;

export function execCardHtml(card) {
  const head = html`<h2><span class="ico" aria-hidden="true"><i data-lucide="${card.icon}"></i></span> ${card.title}${card.unit ? html` <small class="muted">(${card.unit})</small>` : ''}</h2>`;
  const note = card.note ? html`<p class="tlm-undated"><span class="badge badge-warn">${card.note}</span></p>` : '';
  if (card.state === 'error') return html`<div class="card exec-card" data-key="${card.key}" data-state="error">${head}${note}<p class="muted" role="alert">${card.message || ''}</p></div>`;
  if (card.state !== 'ok') return html`<div class="card exec-card" data-key="${card.key}" data-state="nodata">${head}${note}<p class="muted">${NODATA}</p></div>`;
  const bars = Array.isArray(card.bars) && card.bars.length ? html`<div class="exec-bars">${card.bars.map(barHtml)}</div>` : '';
  const foot = card.foot && card.foot.length ? html`<div class="exec-foot">${card.foot.map(footHtml)}</div>` : '';
  return html`<div class="card exec-card" data-key="${card.key}" data-state="ok">${head}${card.sub ? html`<p class="muted">${card.sub}</p>` : ''}${note}${badgeHtml(card.badge)}${card.rows.map(rowHtml)}${bars}${foot}</div>`;
}

const noteP = (note) => (note ? html`<p class="tlm-undated"><span class="badge badge-warn">${note}</span></p>` : '');

// Chart cards for the SMT-backed specs: the section's error text (not "no data") when it failed, and the fiscal-year note when it differs.
export function execChartsHtml(specs, sec, fy) {
  const note = noteP(sec && sec.state === 'ok' ? secNote(sec, fy) : '');
  return Object.entries(specs || {}).map(([id, s]) => {
    if (sec && sec.state === 'error') return html`<div class="card"><h2>${s.title}</h2><p class="muted" role="alert">${sec.message || ''}</p></div>`;
    if (!specHasData(s)) return html`<div class="card"><h2>${s.title}</h2>${note}<p class="muted">${NODATA}</p></div>`;
    return html`<div class="card"><h2>${s.title}</h2>${note}<div class="chart-box"><canvas id="${id}" role="img" aria-label="${'กราฟ ' + s.title}"></canvas></div></div>`;
  });
}

function listShell(title, sec, body, rows, fy) {
  if (sec && sec.state === 'error') return html`<div class="card"><h2>${title}</h2><p class="muted" role="alert">${sec.message || ''}</p></div>`;
  if (!rows.length) return html`<div class="card"><h2>${title}</h2><p class="muted">${NODATA}</p></div>`;
  return html`<div class="card"><h2>${title}</h2>${noteP(secNote(sec, fy))}${body}</div>`;
}

export function strategyListHtml(rows, sec, fy) {
  return listShell('สถานะ KPI 5 ยุทธศาสตร์', sec, rows.map((r) => html`<div class="fkpi-cat-row exec-rank-row"><span>${r.no}. ${r.name}</span>
    <div class="fund-bar" role="img" aria-label="${r.name} ${r.pct === null ? NODATA : r.pct + '%'}"><i style="width:${clamp(r.pct)}%;background:${r.color}"></i></div>
    <strong>${r.pct === null ? '—' : r.pass + ' / ' + r.total + ' (' + r.pct + '%)'}</strong></div>`), rows, fy);
}

export function topListHtml(rows, sec, fy) {
  return listShell('โครงการใช้งบสูงสุด (10 อันดับ)', sec, rows.map((r) => html`<div class="fkpi-cat-row exec-rank-row"><span>${r.rank}. ${r.name}</span>
    <div class="fund-bar" role="img" aria-label="${r.name} ${r.pctText}"><i style="width:${clamp(r.barPct)}%;background:${r.color}"></i></div>
    <strong>${r.spentText} · ${r.pctText}</strong></div>`), rows, fy);
}
