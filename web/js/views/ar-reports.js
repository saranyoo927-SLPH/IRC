import { html } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht, fmtDateBE, monthLabelBE } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { toast } from '../ui/toast.js';
import { exportXlsxSheets } from '../ui/export.js';
import { skeletonRows } from '../auth-ui.js';
import { loginBox, noteBox as note } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';
import { arRegOf } from '../ar/view-util.js';
import { AR_REGS, figureLabels, regTabsHtml } from '../ar/registers.js';

const msgOf = (e, fallback) => (e && e.message) || fallback;
const AGE_LABELS = ['30 วัน', '90 วัน', 'ไม่เกิน 1 ปี', 'เกิน 1 ปี', 'ไม่ระบุ'];
const N = (v) => Number(v) || 0;

export const REPORT_KINDS = [
  { kind: 'setup', label: 'ตั้งลูกหนี้ตามผังบัญชี' },
  { kind: 'outstanding', label: 'คงเหลือตามเดือน' },
  { kind: 'aging', label: 'อายุลูกหนี้' },
  { kind: 'receipt', label: 'ตัดลูกหนี้ตามใบเสร็จ' },
  { kind: 'adjust', label: 'ปรับปรุงประจำเดือน' },
];

// ar.report data -> { headers, rows } for the table and the Excel export alike. Money and counts stay numbers.
export function reportTable(kind, data, rule = 'IPD') {
  const d = data || {};
  const opd = rule === 'OPD', lab = figureLabels(rule);
  if (kind === 'setup' && opd) {
    const rows = (d.rows || []).map((r) => [r.ar_account ?? '', r.group ?? '', r.right ?? '', N(r.n), N(r.gross), N(r.main), N(r.cr)]);
    if (d.totals) rows.push(['', 'รวม', '', N(d.totals.n), N(d.totals.gross), N(d.totals.main), N(d.totals.cr)]);
    return { headers: ['บัญชี', 'กลุ่ม', 'สิทธิ', 'ราย', 'ยอดตั้งหนี้รวม', 'หลัก', 'ยอด CR'], rows };
  }
  if (kind === 'setup') {
    const rows = (d.rows || []).map((r) => [r.ar_account ?? '', r.group ?? '', r.right ?? '', N(r.n), N(r.gross), N(r.main), N(r.cr), N(r.prb)]);
    if (d.totals) rows.push(['', 'รวม', '', N(d.totals.n), N(d.totals.gross), N(d.totals.main), N(d.totals.cr), N(d.totals.prb)]);
    return { headers: ['บัญชี', 'กลุ่ม', 'สิทธิ', 'ราย', 'ยอดตั้งหนี้รวม', 'หลัก', 'ยอด CR', 'พ.ร.บ.'], rows };
  }
  if (kind === 'outstanding' && opd) {
    return { headers: ['กลุ่ม', 'เดือนตั้งหนี้', 'ราย', 'ภาระหนี้', 'ประมาณการชดเชย', lab.high, lab.low, 'ลูกหนี้รอชำระ', 'รับชำระลูกหนี้', 'ลูกหนี้คงเหลือ'],
      rows: (d.rows || []).map((r) => [r.group ?? '', r.month ? monthLabelBE(r.month) : 'ไม่ระบุ', N(r.n), N(r.due), N(r.comp), N(r.high), N(r.low), N(r.net), N(r.received), N(r.outstanding)]) };
  }
  if (kind === 'outstanding') {
    return { headers: ['กลุ่ม', 'เดือนตั้งหนี้', 'ราย', 'ภาระหนี้', 'ประมาณการชดเชย', 'ส่วนสูง', 'ส่วนต่ำ', 'ลูกหนี้รอชำระ', 'รายได้ค้างรับ', 'รับชำระลูกหนี้', 'รับรายได้ค้างรับ', 'ลูกหนี้คงเหลือ', 'รายได้ค้างรับคงเหลือ'],
      rows: (d.rows || []).map((r) => [r.group ?? '', r.month ? monthLabelBE(r.month) : 'ไม่ระบุ', N(r.n), N(r.due), N(r.comp), N(r.high), N(r.low), N(r.net), N(r.accrued), N(r.received), N(r.accruedReceived), N(r.outstanding), N(r.accruedLeft)]) };
  }
  if (kind === 'aging') {
    return { headers: ['บัญชี', 'กลุ่ม', ...AGE_LABELS.flatMap((l) => [`${l} (ราย)`, `${l} (บาท)`])],
      rows: (d.rows || []).map((r) => [r.ar_account ?? '', r.group ?? '', ...AGE_LABELS.flatMap((l) => [N(r.buckets?.[l]?.n), N(r.buckets?.[l]?.amount)])]) };
  }
  if (kind === 'receipt') {
    // A ref not yet received shows what is waiting; otherwise what the receipt cut.
    if (opd) {
      return d.pending === true
        ? { headers: ['บัญชี', 'กลุ่ม', 'ราย', 'ลูกหนี้รอชำระ'], rows: (d.totals || []).map((r) => [r.ar_account ?? '', r.group ?? '', N(r.n), N(r.net)]) }
        : { headers: ['บัญชี', 'กลุ่ม', 'ราย', 'รับชำระลูกหนี้'], rows: (d.totals || []).map((r) => [r.ar_account ?? '', r.group ?? '', N(r.n), N(r.received)]) };
    }
    return d.pending === true
      ? { headers: ['บัญชี', 'กลุ่ม', 'ราย', 'ลูกหนี้รอชำระ', 'รายได้ค้างรับ'],
        rows: (d.totals || []).map((r) => [r.ar_account ?? '', r.group ?? '', N(r.n), N(r.net), N(r.accrued)]) }
      : { headers: ['บัญชี', 'กลุ่ม', 'ราย', 'รับชำระลูกหนี้', 'รับรายได้ค้างรับ'],
        rows: (d.totals || []).map((r) => [r.ar_account ?? '', r.group ?? '', N(r.n), N(r.received), N(r.accruedReceived)]) };
  }
  return { headers: ['บัญชี', 'กลุ่ม', 'เพิ่ม', 'ลด', 'สุทธิ'], rows: (d.rows || []).map((r) => [r.ar_account ?? '', r.group ?? '', N(r.increase), N(r.decrease), N(r.net)]) };
}

const KIND_LABEL = { MAIN: 'หลัก', CR: 'CR', PRB: 'พ.ร.บ.', EXTRA: 'เพิ่มเติม' };

// Receipt report's individual cases (ar.report returns them already masked) -> { headers, rows }. Cut cases show the
// receivable and accrued income received (a paid case's accrued income is all received); pending ones what is waiting.
export function receiptCaseTable(data, rule = 'IPD') {
  const d = data || {};
  const pending = d.pending === true, opd = rule === 'OPD';
  const rows = (d.rows || []).map((r) => [r.an ?? '', r.hn ?? '', r.name ?? '', r.right_name ?? '', r.group ?? '', KIND_LABEL[r.kind] || r.kind || '',
    N(r.due), N(r.comp),
    ...(pending ? [N(r.net), ...(opd ? [] : [N(r.accrued)])] : [N(r.received), ...(opd ? [] : [r.status === 'ชำระแล้ว' ? N(r.accrued) : 0])]),
    (r.refs || []).join(', ')]);
  return { headers: [opd ? 'VN' : 'AN', 'HN', 'ชื่อ-สกุล', 'สิทธิ', 'กลุ่ม', 'ชนิด', 'ภาระหนี้', 'ประมาณการชดเชย',
    ...(pending ? ['ลูกหนี้รอชำระ', ...(opd ? [] : ['รายได้ค้างรับ'])] : ['รับชำระลูกหนี้', ...(opd ? [] : ['รับรายได้ค้างรับ'])]), 'งวด'], rows };
}

// Receipt report data -> { summary (one line above the totals), cases (heading of the case table) }; plain text.
export function receiptTitles(data) {
  const d = data || {};
  if (d.pending === true) return { summary: `งวด ${d.ref ?? ''} ยังไม่ลงรับเงิน — แสดงรายที่รอตัดลูกหนี้`, cases: 'รายตัวที่รอตัดลูกหนี้ (งวดนี้ยังไม่ลงรับเงิน)' };
  const when = d.received_date ? ` วันที่ ${fmtDateBE(d.received_date)}` : '';
  const summary = d.ref !== undefined
    ? `งวด ${d.ref} ลงรับแล้ว ใบเสร็จ ${d.receipt_no ?? ''}${when}`
    : `ใบเสร็จ ${d.receipt_no ?? ''} งวด ${(d.refs || []).join(', ') || '-'}`;
  return { summary, cases: 'รายตัวที่ตัดลูกหนี้' };
}

// Distinct receipt numbers of the received refs (ar.refs.list rows), sorted.
export function receiptOptions(refRows) {
  return [...new Set((refRows || []).map((r) => r && r.receipt_no).filter(Boolean))].sort();
}

// Sheets of the Excel export: the totals alone, or the totals and the case rows on two sheets.
export function reportExportSheets(table, cases) {
  return cases && cases.rows.length ? [{ name: 'สรุป', ...table }, { name: 'รายตัว', ...cases }] : [{ name: 'data', ...table }];
}

const isCountHeader = (h) => h === 'ราย' || /\(ราย\)$/.test(String(h));
const cell = (v, count) => (typeof v === 'number' ? html`<td class="num">${count ? fmtNum(v) : fmtBaht(v)}</td>` : html`<td>${v === '' ? '-' : v}</td>`);

export function tableHtml({ headers, rows }) {
  if (!rows.length) return '<p class="muted">ยังไม่มีข้อมูล</p>';
  const numCol = headers.map((_, i) => rows.some((r) => typeof r[i] === 'number'));
  return html`<div class="table-wrap"><table><thead><tr>${headers.map((h, i) => html`<th class="${numCol[i] ? 'num' : ''}">${h}</th>`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr>${r.map((v, i) => cell(v, isCountHeader(headers[i])))}</tr>`)}</tbody></table></div>`.toString();
}

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export async function mount(root, { params = {} } = {}) {
  const reg = arRegOf(params);
  if (!reg) { root.innerHTML = note('ไม่พบทะเบียนนี้'); return; }
  const rule = AR_REGS[reg].rule;
  if (!getSession()) { root.innerHTML = loginBox(`#/ar/${reg}/reports`); return; }
  if (!hasCap('view.reports')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  const now = new Date();
  const first = ymd(new Date(now.getFullYear(), now.getMonth(), 1)), last = ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  const month = first.slice(0, 7);
  root.innerHTML = html`${pageHead({ eyebrow: 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', title: 'รายงานลูกหนี้' + (rule === 'OPD' ? ' ' + AR_REGS[reg].short : '') })}${regTabsHtml(reg, 'reports')}
    <div class="card"><div class="filters" role="tablist" aria-label="รายงาน">${REPORT_KINDS.map((k, i) => html`<button type="button" role="tab" class="btn rp-tab ${i ? '' : 'btn-primary'}" data-kind="${k.kind}" aria-selected="${i ? 'false' : 'true'}">${k.label}</button>`)}</div>
      <form id="rp-form" class="filters">
        <div class="field" data-for="setup"><label for="rp-from">ตั้งแต่</label><input id="rp-from" type="date" value="${first}"></div>
        <div class="field" data-for="setup"><label for="rp-to">ถึง</label><input id="rp-to" type="date" value="${last}"></div>
        <div class="field" data-for="adjust" hidden><label for="rp-month">เดือน</label><input id="rp-month" type="month" value="${month}"></div>
        <div class="field" data-for="receipt" hidden><label for="rp-by">เลือกตาม</label><select id="rp-by"><option value="ref">งวด</option><option value="receipt">เลขที่ใบเสร็จ</option></select></div>
        <div class="field" data-for="receipt" data-by="ref" hidden><label for="rp-ref">งวด</label><select id="rp-ref"><option value="">เลือกงวด</option></select></div>
        <div class="field" data-for="receipt" data-by="receipt" hidden><label for="rp-receipt">เลขที่ใบเสร็จ</label><select id="rp-receipt"><option value="">เลือกเลขที่ใบเสร็จ</option></select></div>
        <button type="submit" class="btn btn-primary">ดูรายงาน</button>
        <button type="button" class="btn" id="rp-export" disabled>ส่งออก Excel</button>
      </form>
      <div id="rp-out" aria-live="polite"><p class="muted">กด "ดูรายงาน"</p></div></div>`.toString();
  const $ = (s) => root.querySelector(s);
  const outEl = $('#rp-out'), exportBtn = $('#rp-export'), refEl = $('#rp-ref'), byEl = $('#rp-by'), receiptEl = $('#rp-receipt');
  let kind = 'setup', table = null, cases = null, masked = true, seq = 0, exporting = false;

  const showFields = () => root.querySelectorAll('[data-for]').forEach((el) => { el.hidden = el.dataset.for !== kind || (!!el.dataset.by && el.dataset.by !== byEl.value); });
  const paramsOf = () => {
    if (kind === 'setup') return { from: $('#rp-from').value, to: $('#rp-to').value };
    if (kind === 'adjust') return { month: $('#rp-month').value };
    if (kind === 'receipt') return byEl.value === 'receipt' ? { receipt: receiptEl.value } : { ref: refEl.value };
    return {};
  };
  async function run() {
    const my = ++seq;
    const p = paramsOf();
    if (kind === 'receipt' && !p.ref && !p.receipt) { outEl.innerHTML = `<p class="muted">${byEl.value === 'receipt' ? 'เลือกเลขที่ใบเสร็จก่อน' : 'เลือกงวดก่อน'}</p>`; return; }
    outEl.innerHTML = skeletonRows(5).toString(); table = null; cases = null; masked = true; exportBtn.disabled = true;
    try {
      const res = await api('ar.report', { reg, kind, ...p }, { withMeta: true });
      if (my !== seq) return;
      const data = res.data;
      table = reportTable(kind, data, rule);
      masked = res.meta?.masked !== false;
      outEl.innerHTML = tableHtml(table);
      if (kind === 'receipt') {
        const t = receiptTitles(data);
        outEl.insertAdjacentHTML('afterbegin', html`<p class="${data.pending ? 'imp-warn' : 'muted'}">${t.summary}</p>`.toString());
        if (data.rows) {
          cases = receiptCaseTable(data, rule);
          outEl.insertAdjacentHTML('beforeend', html`<h2>${t.cases}</h2>`.toString() + tableHtml(cases));
        } else outEl.insertAdjacentHTML('beforeend', '<p class="muted">รายละเอียดรายตัวแสดงเฉพาะผู้มีสิทธิ์ดูข้อมูลรายบุคคล</p>');
      }
      exportBtn.disabled = !table.rows.length && !cases?.rows.length;
    } catch (e) {
      if (my === seq) outEl.innerHTML = note(msgOf(e, 'โหลดรายงานไม่สำเร็จ'));
    }
  }
  root.querySelectorAll('.rp-tab').forEach((b) => b.addEventListener('click', () => {
    kind = b.dataset.kind; seq++; table = null; cases = null;
    root.querySelectorAll('.rp-tab').forEach((x) => { const on = x === b; x.classList.toggle('btn-primary', on); x.setAttribute('aria-selected', String(on)); });
    showFields(); exportBtn.disabled = true;
    outEl.innerHTML = '<p class="muted">กด "ดูรายงาน"</p>';
  }));
  $('#rp-form').addEventListener('submit', (e) => { e.preventDefault(); run(); });
  exportBtn.addEventListener('click', async () => {
    if (!table || exporting) return;
    if (!globalThis.XLSX) { toast('ไม่พบไลบรารีส่งออก Excel', 'error'); return; }
    exporting = true; exportBtn.disabled = true;
    try {
      const sheets = reportExportSheets(table, cases), flag = cases?.rows.length ? masked : true;
      const rowCount = sheets.reduce((n, s) => n + s.rows.length, 0);
      await api('audit.export', { module: 'ar.report', rowCount, masked: flag }); // audit first: no file without a record
      exportXlsxSheets(`ar-${reg}-${kind}-${ymd(new Date())}.xlsx`, sheets);
    } catch (e) { toast(msgOf(e, 'ส่งออกไม่สำเร็จ'), 'error'); } finally { exporting = false; exportBtn.disabled = !table?.rows.length && !cases?.rows.length; }
  });
  byEl.addEventListener('change', () => {
    seq++; table = null; cases = null; exportBtn.disabled = true; showFields();
    outEl.innerHTML = '<p class="muted">กด "ดูรายงาน"</p>';
  });
  api('ar.refs.list', { reg }).then(({ rows }) => {
    refEl.insertAdjacentHTML('beforeend', rows.map((r) => html`<option value="${r.ref}">${r.ref} · ${r.payer || '-'}${r.receipt_no ? '' : ' (ยังไม่ลงรับ)'}</option>`).join(''));
    receiptEl.insertAdjacentHTML('beforeend', receiptOptions(rows).map((n) => html`<option value="${n}">${n}</option>`).join(''));
  }).catch((e) => toast(msgOf(e, 'โหลดรายการงวดไม่สำเร็จ'), 'error'));
}
