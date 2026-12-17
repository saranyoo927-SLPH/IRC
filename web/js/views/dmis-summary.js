import { html } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht, fmtPct, fmtDateBE } from '../format.js';
import { getSession, hasCap, getFy } from '../session.js';
import { currentFyBE } from './home.js';
import { toast } from '../ui/toast.js';
import { exportXlsx } from '../ui/export.js';
import { skeletonRows } from '../auth-ui.js';
import { pageSlice, pagerHtml } from '../dmis/view-util.js';
import { SUMMARY_FIELDS } from '../dmis/rep-parse.js';
import { pageHead } from '../ui/page.js';

const FUND_RE = /^(OVERVIEW|[A-Z]{2,8})$/;
const Q_MAX = 40;
const APPEAL_FIELDS = [
  'appeal_orig_claim_n', 'appeal_orig_claim', 'appeal_orig_pay_n', 'appeal_orig_pay',
  'appeal_new_claim_n', 'appeal_new_claim', 'appeal_new_pay_n', 'appeal_new_pay',
  'appeal_add_n', 'appeal_add', 'appeal_recall_n', 'appeal_recall',
];
const NORMAL_FIELDS = ['normal_claim_n', 'normal_claim', 'normal_pay_n', 'normal_pay', 'normal_deny_n', 'normal_deny'];
const appealHeader = (f) => SUMMARY_FIELDS.find((s) => s.field === f).header; // names as in the REP Summary sheet

export const SUMMARY_HEADERS = [
  'เลข REP', 'กองทุน', 'งวด', 'วันที่ REP',
  'เรียกเก็บ (รายการ)', 'เรียกเก็บ (บาท)', 'ชดเชย (รายการ)', 'ชดเชย (บาท)', 'ไม่ชดเชย (รายการ)', 'ไม่ชดเชย (บาท)',
  ...APPEAL_FIELDS.map(appealHeader),
  '% ชดเชย', 'ชดเชยสุทธิ',
];

const numOrBlank = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : ''));

export function summaryExportRows(rows) {
  return (rows || []).map((r) => [
    r.rep_no ?? '', r.fund ?? '', r.period ?? '', r.rep_date ? fmtDateBE(r.rep_date) : '',
    ...NORMAL_FIELDS.map((f) => numOrBlank(r[f])), ...APPEAL_FIELDS.map((f) => numOrBlank(r[f])),
    numOrBlank(r.pct), numOrBlank(r.netPay),
  ]);
}

export function filterReps(rows, text) {
  const t = String(text || '').trim().toUpperCase();
  if (!t) return rows;
  return rows.filter((r) => String(r.rep_no || '').toUpperCase().includes(t) || String(r.period || '').toUpperCase().includes(t));
}

const note = (msg) => html`<div class="card" role="alert"><p>${msg}</p></div>`.toString();

function tableHtml(rows) {
  if (rows.length === 0) return '<p class="muted">ยังไม่มีข้อมูล</p>';
  return html`<div class="table-wrap"><table><thead><tr>${SUMMARY_HEADERS.map((h) => html`<th>${h}</th>`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr><td>${r.rep_no}</td><td>${r.fund}</td><td>${r.period || '-'}</td><td>${r.rep_date ? fmtDateBE(r.rep_date) : '-'}</td>
      ${NORMAL_FIELDS.map((f) => html`<td>${f.endsWith('_n') ? fmtNum(r[f]) : fmtBaht(r[f])}</td>`)}
      ${APPEAL_FIELDS.map((f) => html`<td>${f.endsWith('_n') ? fmtNum(r[f]) : fmtBaht(r[f])}</td>`)}
      <td>${fmtPct(r.pct)}</td><td>${fmtBaht(r.netPay)}</td></tr>`)}</tbody></table></div>`.toString();
}

let loadSeq = 0;

export async function mount(root, { params = {}, query = {} } = {}) {
  const fund = params.fund;
  if (!FUND_RE.test(String(fund ?? ''))) {
    root.innerHTML = html`<div class="card"><h1>ไม่พบกองทุนนี้</h1><p><a href="#/dmis">กลับหน้ากองทุน</a></p></div>`.toString();
    return;
  }
  if (!getSession()) {
    root.innerHTML = html`<div class="card" role="alert"><p>กรุณาเข้าสู่ระบบเพื่อดูรายงาน</p>
      <a class="btn btn-primary" href="${'#/login?returnTo=' + encodeURIComponent('#/dmis/' + fund + '/summary')}">เข้าสู่ระบบ</a></div>`.toString();
    return;
  }
  if (!hasCap('view.reports')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }

  const fy = getFy() ?? currentFyBE();
  const seq = ++loadSeq;
  const initial = typeof query.rep === 'string' ? query.rep.slice(0, Q_MAX) : '';
  root.innerHTML = html`${pageHead({ eyebrow: fund === 'OVERVIEW' ? 'Seamless For DMIS' : fund,
    title: `รายงาน Summary · ${fund === 'OVERVIEW' ? 'ภาพรวมทุกกองทุน' : fund} · ปีงบ ${fy}`,
    actions: html`<a class="btn" href="#/dmis">← กองทุนทั้งหมด</a>` })}
    <div class="card"><div class="filters">
      <div class="field"><label for="s-q">ค้นหาเลข REP / งวด</label><input id="s-q" type="search" maxlength="${Q_MAX}" value="${initial}" autocomplete="off"></div>
      <button class="btn" type="button" id="s-export" disabled>ส่งออก Excel</button></div>
      <div id="s-list">${skeletonRows(6)}</div><div id="s-pager"></div></div>`.toString();
  const listEl = root.querySelector('#s-list'), qEl = root.querySelector('#s-q'), exportBtn = root.querySelector('#s-export');
  let all = null;
  const visible = () => filterReps(all || [], qEl.value);
  const pagerEl = root.querySelector('#s-pager');
  let page = 1;
  // The table shows 100 rows a page; the export still writes every row that matches the search.
  const render = () => {
    if (!all) return;
    const rows = visible();
    const cut = pageSlice(rows, page);
    page = cut.page;
    listEl.innerHTML = tableHtml(cut.rows);
    pagerEl.innerHTML = cut.pages > 1 ? pagerHtml(cut.page, cut.pages) : '';
    exportBtn.disabled = rows.length === 0;
  };
  qEl.addEventListener('input', () => { page = 1; render(); });
  pagerEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pg]');
    if (!b || b.disabled) return;
    page += Number(b.dataset.pg);
    render();
  });

  exportBtn.addEventListener('click', async () => {
    if (!all) return;
    if (!globalThis.XLSX) { toast('ไม่พบไลบรารีส่งออก Excel', 'error'); return; }
    const rows = visible();
    exportBtn.disabled = true;
    try {
      await api('audit.export', { module: 'dmis.reps', rowCount: rows.length, masked: true }); // audit first: no file without a record
      exportXlsx(`dmis-summary-${fund}-${fy}.xlsx`, SUMMARY_HEADERS, summaryExportRows(rows));
    } catch (err) {
      toast(err.message || 'ส่งออกไม่สำเร็จ', 'error');
    } finally {
      exportBtn.disabled = visible().length === 0;
    }
  });

  try {
    const d = await api('dmis.reps', { fy, fund });
    if (seq !== loadSeq) return;
    all = Array.isArray(d.rows) ? d.rows : [];
    render();
  } catch (err) {
    if (seq !== loadSeq) return;
    listEl.innerHTML = html`<div class="card error-box" role="alert">${(err && err.message) || 'โหลดข้อมูลไม่สำเร็จ'}</div>`.toString();
  }
}
