import { html } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtPct, fmtDateTimeBE, currentFyBE } from '../format.js';
import { getFy } from '../session.js';
import { pageHead } from '../ui/page.js';
import { createIcons } from '../icons.js';
import { billFyNote, isNum, clampPct } from '../bill/model.js';
import { billTables, billSelectTable, billHasData } from '../bill/tables.js';

let loadSeq = 0;

// One cell. `bar` draws a 0-100 width computed here from a number, never copied from upstream text.
function cellHtml(col, v) {
  if (col.kind === 'bar') {
    if (!isNum(v)) return html`<td></td>`;
    const w = clampPct(v).toFixed(1);
    return html`<td><div class="bill-bar" role="img" aria-label="${w}%"><span style="width:${w}%"></span></div></td>`;
  }
  const text = col.kind === 'int' || col.kind === 'baht' ? fmtNum(v) : col.kind === 'pct' ? fmtPct(v) : (v === null || v === undefined || v === '' ? '' : v);
  if (col.num) return html`<td class="num">${text}</td>`;
  return col.wrap ? html`<td class="cell-wrap">${text}</td>` : html`<td>${text}</td>`;
}

export function billTableHtml(t) {
  const row = (r) => html`<tr>${t.columns.map((c) => cellHtml(c, r[c.key]))}</tr>`;
  const figs = (t.figures || []).map((f) => html`<span class="badge">${f.label} ${fmtNum(f.value)}</span> `);
  return html`${figs.length ? html`<p>${figs}</p>` : ''}<div class="table-wrap"><table>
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
    const { data, meta } = await api('erp.billing', { fy }, { withMeta: true });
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
