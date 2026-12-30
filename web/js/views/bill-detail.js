import { html } from '../html.js';
import { cachedApi } from '../data-cache.js';
import { fmtNum, fmtPct, fmtDateTimeBE, currentFyBE } from '../format.js';
import { getFy } from '../session.js';
import { pageHead } from '../ui/page.js';
import { createIcons } from '../icons.js';
import { billFyNote, isNum, clampPct } from '../bill/model.js';
import { billTables, billSelectTable, billHasData } from '../bill/tables.js';

let loadSeq = 0;

const cellText = (col, v) => (col.kind === 'int' || col.kind === 'baht' ? fmtNum(v) : col.kind === 'pct' ? fmtPct(v) : (v === null || v === undefined || v === '' ? '' : String(v)));

// One cell. `bar` draws a 0-100 width computed here from a number, never copied from upstream text.
function cellHtml(col, v) {
  if (col.kind === 'bar') {
    if (!isNum(v)) return html`<td></td>`;
    const w = clampPct(v).toFixed(1);
    return html`<td><div class="bill-bar" role="img" aria-label="${w}%"><span style="width:${w}%"></span></div></td>`;
  }
  const text = cellText(col, v);
  if (col.num) return html`<td class="num">${text}</td>`;
  return col.wrap ? html`<td class="cell-wrap">${text}</td>` : html`<td>${text}</td>`;
}

// Width a number-only table needs, in em of its font: 0.6em a character (the site fonts measure at most 0.56),
// headers at 0.93em, 0.5em padding each side of a column but 1em at the table's outer edges (app.css .bill-fit),
// which shrinks the font, 14px down to 11px, so this width fits the card. Tables with a wrapping column fit by wrapping instead: null.
const CH_EM = 0.6, TH_EM = 0.93, PAD_EM = 0.5, EDGE_EM = 1, BAR_EM = 6;
export function billTableFit(t) {
  if (!t || !Array.isArray(t.columns) || t.columns.some((c) => c.wrap)) return null;
  const cells = [...(t.rows || []), ...(t.total ? [t.total] : [])];
  const em = t.columns.reduce((a, c) => a + 2 * PAD_EM + (c.kind === 'bar' ? BAR_EM
    : CH_EM * Math.max(String(c.label).length * TH_EM, ...cells.map((r) => cellText(c, r[c.key]).length))), 2 * (EDGE_EM - PAD_EM));
  return Math.round(em * 10) / 10;
}

export function billTableHtml(t) {
  const row = (r) => html`<tr>${t.columns.map((c) => cellHtml(c, r[c.key]))}</tr>`;
  const figs = (t.figures || []).map((f) => html`<span class="badge">${f.label} ${fmtNum(f.value)}</span> `);
  const fit = billTableFit(t);
  const wrap = fit ? html`<div class="table-wrap bill-fit" style="--fit:${fit}">` : html`<div class="table-wrap">`;
  return html`${figs.length ? html`<p>${figs}</p>` : ''}${wrap}<table>
    <thead><tr>${t.columns.map((c) => (c.num ? html`<th class="num">${c.label}</th>` : html`<th>${c.label}</th>`))}</tr></thead>
    <tbody>${t.rows.map(row)}</tbody>
    ${t.total ? html`<tfoot>${row(t.total)}</tfoot>` : ''}
  </table></div>`;
}

export const billTabsHtml = (tables, selId) => html`<div class="home-chips" role="group" aria-label="เลือกชุดตาราง">${tables.map((t) =>
  html`<button type="button" class="chip btn" data-t="${t.id}" aria-pressed="${t.id === selId ? 'true' : 'false'}">${t.title}</button>`)}</div>`;

export function billDetailBodyHtml(tables, selId, fyNote) {
  const note = fyNote ? html`<p class="tlm-undated"><span class="badge badge-warn">${fyNote}</span></p>` : '';
  if (!billHasData(tables)) return html`${note}<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`;
  const sel = billSelectTable(tables, selId);
  return html`${note}<div class="card">${billTabsHtml(tables, sel.id)}<h2>${sel.title}</h2><div id="bill-table">${billTableHtml(sel)}</div></div>`;
}

export async function mount(root, { query } = {}) {
  const fy = getFy() ?? currentFyBE();
  let selId = query && typeof query.t === 'string' ? query.t : '';
  root.innerHTML = html`${pageHead({ eyebrow: 'รายได้-การเงิน', title: 'ตารางรายกองทุน', desc: `ปีงบ ${fy} · ตารางรายละเอียดการเรียกเก็บ สปสช.` })}
    <p class="muted" id="bill-asof" aria-live="polite"></p>
    <div id="bill-body" aria-busy="true"><div class="card"><div class="skeleton" style="height:12rem"></div></div></div>`.toString();
  const body = root.querySelector('#bill-body');
  let tables = [];
  let fyNote = '';
  const draw = () => {
    body.innerHTML = billDetailBodyHtml(tables, selId, fyNote).toString();
    createIcons(body);
  };
  body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-t]');
    if (!b || !tables.length) return;
    selId = b.getAttribute('data-t');
    draw();
    const again = [...body.querySelectorAll('[data-t]')].find((x) => x.getAttribute('data-t') === selId);
    if (again) again.focus();
    try { globalThis.history.replaceState(null, '', `#/bill/detail?t=${encodeURIComponent(selId)}`); } catch { /* hash stays as is */ }
  });
  const mine = ++loadSeq;
  try {
    const { data, meta } = await cachedApi('erp.billing', { fy }, { withMeta: true });
    if (mine !== loadSeq) return;
    const d = data && data.data;
    fyNote = billFyNote(fy, data && data.fyReturned);
    root.querySelector('#bill-asof').textContent = [d && d.timestamp ? `ข้อมูล ณ ${fmtDateTimeBE(d.timestamp)} น.` : '', meta && meta.cachedAt ? `แคชเมื่อ ${fmtDateTimeBE(meta.cachedAt)} น.` : ''].filter(Boolean).join(' · ');
    tables = billTables(d);
    body.removeAttribute('aria-busy');
    draw();
  } catch (err) {
    if (mine !== loadSeq) return;
    body.removeAttribute('aria-busy');
    body.innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${(err && err.message) || ''}</p></div>`.toString();
  }
}
