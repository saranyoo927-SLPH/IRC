import { html } from '../html.js';
import { api } from '../api.js';
import { fmtNum } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { pageHead } from '../ui/page.js';
import { toast } from '../ui/toast.js';
import { loginBox, noteBox } from '../dmis/view-util.js';
import { instPdfPrices, instSheetPrices, instSyncDiff, instSyncSkipped, INST_SYNC_GROUPS } from '../inst/sync.js';
import { instReadRows } from '../inst/excel.js';

const PDFJS_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const PDFJS_WORKER_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';

let seq = 0;

// Loaded only when a PDF is checked.
async function loadPdfJs() {
  try {
    const pdfjs = await import(PDFJS_URL);
    pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
    return pdfjs;
  } catch {
    throw new Error('โหลดตัวอ่าน PDF ไม่สำเร็จ กรุณาตรวจการเชื่อมต่ออินเทอร์เน็ต');
  }
}

async function readPdfText(file) {
  const pdfjs = await loadPdfJs();
  let pdf;
  try {
    pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  } catch {
    throw new Error('อ่านไฟล์ไม่ได้ ไฟล์อาจเสียหรือไม่ใช่ไฟล์ PDF');
  }
  let text = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const tc = await (await pdf.getPage(i)).getTextContent();
    text += tc.items.map((x) => String(x.str).trim()).filter(Boolean).join(' ') + ' \n ';
  }
  return text;
}

// diffs = instSyncDiff output; done = Set of codes already updated. Every string is escaped.
export function instSyncTableHtml(diffs, done, skipped = 0) {
  const skipNote = skipped > 0 ? html`<p class="muted" role="status">ข้าม ${fmtNum(skipped)} รายการที่รหัสไม่ตรงรูปแบบ</p>` : '';
  if (!diffs.length) return html`${skipped > 0 ? '' : html`<p class="muted">ราคาในตารางตรงกับประกาศแล้ว</p>`}${skipNote}`;
  return html`${skipNote}<div class="table-wrap"><table><thead><tr><th>รหัส</th><th>ชื่ออุปกรณ์</th><th class="num">ราคาเดิม</th><th class="num">ราคาใหม่</th><th></th></tr></thead>
    <tbody>${diffs.map((d) => html`<tr><td>${d.code}</td><td>${d.name}</td><td class="num"><s>${fmtNum(d.oldPrice)}</s></td><td class="num"><strong>${fmtNum(d.newPrice)}</strong></td>
      <td>${done.has(d.code) ? html`<button class="btn" type="button" disabled>สำเร็จ</button>` : html`<button class="btn btn-primary" type="button" data-code="${d.code}">อัปเดต</button>`}</td></tr>`)}</tbody></table></div>
    <p class="muted">พบ ${fmtNum(diffs.length)} รายการที่ราคาต่างจากตาราง</p>`;
}

export async function mount(root) {
  if (!getSession()) { root.innerHTML = loginBox('#/inst/sync'); return; }
  if (!hasCap('inst.price.edit')) { root.innerHTML = noteBox('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  root.innerHTML = html`${pageHead({ eyebrow: 'เรียกเก็บ/ลูกหนี้', title: 'ซิงก์ราคาจากประกาศ', desc: 'อ่านราคาจากไฟล์ประกาศ PDF หรือ Excel เทียบกับตารางอ้างอิง แล้วอัปเดตทีละรายการ',
    actions: html`<a class="btn" href="#/inst">← แดชบอร์ด</a>` })}
    <div class="card"><div class="filters">
      <div class="field"><label for="s-file">ไฟล์ประกาศ (.pdf .xls .xlsx)</label><input id="s-file" type="file" accept=".pdf,.xls,.xlsx"></div>
      <div class="field"><label for="s-group">กลุ่มสิทธิ</label><select id="s-group">${INST_SYNC_GROUPS.map((g) => html`<option value="${g.value}">${g.label}</option>`)}</select></div>
      <button class="btn btn-primary" type="button" id="s-go">ตรวจสอบ</button></div>
      <p class="muted" id="s-msg" role="status" aria-live="polite"></p></div>
    <div id="s-out"></div>`.toString();
  const $ = (s) => root.querySelector(s);
  const msgEl = $('#s-msg'), outEl = $('#s-out'), goBtn = $('#s-go');
  let diffs = [], rights = [], skipped = 0;
  const done = new Set();
  const render = () => { outEl.innerHTML = html`<div class="card">${instSyncTableHtml(diffs, done, skipped)}</div>`.toString(); };

  goBtn.addEventListener('click', async () => {
    const file = $('#s-file').files[0];
    if (!file) { msgEl.textContent = 'กรุณาเลือกไฟล์ก่อน'; return; }
    const mine = ++seq;
    goBtn.disabled = true; outEl.innerHTML = ''; msgEl.textContent = 'กำลังอ่านไฟล์…';
    try {
      rights = INST_SYNC_GROUPS.find((g) => g.value === $('#s-group').value)?.rights || [];
      const prices = /\.pdf$/i.test(file.name) ? instPdfPrices(await readPdfText(file)) : instSheetPrices(await instReadRows(file));
      if (mine !== seq) return;
      if (!prices.length) { msgEl.textContent = 'ไม่พบราคาในไฟล์'; return; }
      const data = await api('inst.table', {});
      if (mine !== seq) return;
      const table = Array.isArray(data?.rows) ? data.rows : [];
      diffs = instSyncDiff(prices, table, rights);
      skipped = instSyncSkipped(prices, table, rights);
      done.clear();
      msgEl.textContent = '';
      render();
    } catch (err) {
      if (mine !== seq) return;
      msgEl.textContent = '';
      outEl.innerHTML = html`<div class="card error-box" role="alert"><p>${(err && err.message) || 'ตรวจสอบไม่สำเร็จ'}</p></div>`.toString();
    } finally { if (mine === seq) goBtn.disabled = false; }
  });

  outEl.addEventListener('click', async (e) => {
    const btn = e.target.closest?.('button[data-code]');
    if (!btn) return;
    const d = diffs.find((x) => x.code === btn.dataset.code);
    if (!d) return;
    btn.disabled = true;
    try {
      await api('inst.updatePrices', { updates: [{ code: d.code, newPrice: d.newPrice }], rights });
      btn.className = 'btn';
      btn.textContent = 'สำเร็จ';
      done.add(d.code);
    } catch (err) {
      btn.disabled = false;
      toast((err && err.message) || 'อัปเดตราคาไม่สำเร็จ', 'error');
    }
  });
}
