import { html } from '../html.js';
import { api } from '../api.js';
import { fmtDateTimeBE, currentFyBE } from '../format.js';
import { getSession, hasCap, getFy } from '../session.js';
import { pageHead } from '../ui/page.js';
import { loginBox, noteBox } from '../dmis/view-util.js';
import { createIcons } from '../icons.js';
import { billFyNote } from '../bill/model.js';
import { billReportModel, billChartSpecs, billReportFy, billReportHasData, NO_DATA } from '../bill/report.js';
import { loadDocx, buildBillDocx, renderChartPngs, downloadBlob } from '../bill/docx.js';
import { wordErrorText } from '../report/docx.js';

let loadSeq = 0;

export const BILL_AI_MODES = [['summary', 'สรุปผู้บริหาร'], ['detailed', 'รายงานเต็ม 13 หมวด'], ['compare', 'เปรียบเทียบรายเดือน']];

export const billReportModesHtml = (sel) => html`<div class="home-chips" role="group" aria-label="รูปแบบรายงาน AI">${BILL_AI_MODES.map(([k, label]) =>
  html`<button type="button" class="chip btn" data-mode="${k}" aria-pressed="${k === sel ? 'true' : 'false'}">${label}</button>`)}</div>`;

// AI text is shown as plain text: escaped, newlines kept by white-space, no markdown, no <br>.
export const billReportAiHtml = (text) => html`<div class="ai-box" id="ai-text" style="white-space:pre-wrap">${text}</div>`;

const TEXT_MIME = 'text/plain;charset=utf-8';

export async function mount(root) {
  if (!getSession()) { root.innerHTML = loginBox('#/bill/report'); return; }
  if (!hasCap('view.reports')) { root.innerHTML = noteBox('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  const fy = getFy() ?? currentFyBE();
  let mode = 'summary';
  let aiText = '';
  let data = null;
  let dataFy = fy; // the year the data is for; names the report and its files
  let aiBusy = false;
  let wordBusy = false;
  const mountId = ++loadSeq; // a newer mount (page left and re-entered) makes this one stale
  root.innerHTML = html`${pageHead({ eyebrow: 'รายได้-การเงิน', title: 'รายงานผู้บริหาร', desc: `ปีงบ ${fy} · รายงาน AI และรายงาน Word จากข้อมูลการเรียกเก็บ สปสช.` })}
    <div class="card"><h2>รายงานด้วย AI</h2>
      <div id="ai-modes">${billReportModesHtml(mode)}</div>
      <p><button class="btn btn-primary" type="button" id="ai-go"><i data-lucide="message-square"></i> สร้างรายงานด้วย AI</button></p>
      <p class="muted" id="ai-fynote" aria-live="polite"></p>
      <p class="muted" id="ai-status" role="status" aria-live="polite"></p>
      <div id="ai-out" hidden>
        ${billReportAiHtml('')}
        <p><button class="btn" type="button" id="ai-copy"><i data-lucide="clipboard-check"></i> คัดลอก</button>
        <button class="btn" type="button" id="ai-txt"><i data-lucide="file-text"></i> ดาวน์โหลด .txt</button></p>
      </div></div>
    <div class="card"><h2>รายงาน Word</h2>
      <p class="muted" id="w-info" aria-live="polite">กำลังโหลดข้อมูล…</p>
      <p><button class="btn" type="button" id="w-text" disabled><i data-lucide="file-text"></i> รายงาน Word (ข้อความ)</button>
      <button class="btn" type="button" id="w-chart" disabled><i data-lucide="bar-chart"></i> รายงาน Word (พร้อมกราฟ)</button></p>
      <p class="muted" id="w-status" role="status" aria-live="polite"></p></div>`.toString();
  createIcons(root);
  const $ = (s) => root.querySelector(s);
  const aiGo = $('#ai-go');

  $('#ai-modes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (!b || aiBusy) return;
    mode = b.getAttribute('data-mode');
    $('#ai-modes').innerHTML = billReportModesHtml(mode).toString();
    $('#ai-modes').querySelector(`[data-mode="${mode}"]`)?.focus();
  });

  aiGo.addEventListener('click', async () => {
    if (aiBusy) return;
    aiBusy = true;
    aiGo.disabled = true;
    $('#ai-out').hidden = true;
    $('#ai-status').textContent = 'กำลังให้ AI เขียนรายงาน… (อาจใช้เวลา 10–40 วินาที)';
    try {
      const res = await api('erp.ai', { kind: 'billReport', mode, fy });
      if (mountId !== loadSeq) return;
      const text = res && typeof res.text === 'string' ? res.text : '';
      if (!text.trim()) throw new Error('AI ไม่ส่งข้อความกลับมา กรุณาลองใหม่');
      aiText = text;
      $('#ai-text').textContent = text;
      $('#ai-out').hidden = false;
      $('#ai-status').textContent = '';
    } catch (err) {
      if (mountId !== loadSeq) return;
      $('#ai-status').textContent = (err && err.message) || 'สร้างรายงานไม่สำเร็จ';
    } finally {
      aiBusy = false;
      aiGo.disabled = false;
    }
  });

  $('#ai-copy').addEventListener('click', async () => {
    const status = $('#ai-status');
    try {
      if (!globalThis.navigator?.clipboard?.writeText) throw new Error('no clipboard');
      await globalThis.navigator.clipboard.writeText(aiText);
      status.textContent = 'คัดลอกแล้ว';
    } catch {
      status.textContent = 'คัดลอกไม่สำเร็จ กรุณาเลือกข้อความแล้วคัดลอกเอง';
    }
  });

  $('#ai-txt').addEventListener('click', () => {
    if (!aiText) return;
    downloadBlob(new Blob(['\uFEFF', aiText], { type: TEXT_MIME }), `รายงานAI_การเรียกเก็บ_ปีงบ${dataFy}.txt`);
  });

  const wordBtns = [$('#w-text'), $('#w-chart')];
  const makeWord = async (withCharts) => {
    if (wordBusy || !data) return;
    wordBusy = true;
    wordBtns.forEach((b) => { b.disabled = true; });
    const status = $('#w-status');
    try {
      status.textContent = 'กำลังสร้างไฟล์ Word…';
      const model = billReportModel(data, dataFy);
      const D = await loadDocx(); // before the charts, so a failed load wastes no work
      const images = withCharts ? await renderChartPngs(billChartSpecs(data)) : [];
      const blob = await buildBillDocx(model, images, D);
      downloadBlob(blob, withCharts ? model.fileNameCharts : model.fileName);
      status.textContent = 'สร้างไฟล์ Word เรียบร้อย';
    } catch (err) {
      status.textContent = wordErrorText(err);
    } finally {
      wordBusy = false;
      wordBtns.forEach((b) => { b.disabled = false; });
    }
  };
  $('#w-text').addEventListener('click', () => makeWord(false));
  $('#w-chart').addEventListener('click', () => makeWord(true));

  try {
    const { data: res, meta } = await api('erp.billing', { fy }, { withMeta: true });
    if (mountId !== loadSeq) return;
    const d = res && res.data;
    const info = $('#w-info');
    const fyNote = billFyNote(fy, res && res.fyReturned);
    dataFy = billReportFy(fy, res && res.fyReturned);
    $('#ai-fynote').textContent = fyNote;
    if (!billReportHasData(d)) { info.textContent = NO_DATA; return; }
    data = d;
    info.textContent = [
      fyNote,
      d.timestamp ? `ข้อมูล ณ ${fmtDateTimeBE(d.timestamp)} น.` : '',
      meta && meta.cachedAt ? `แคชเมื่อ ${fmtDateTimeBE(meta.cachedAt)} น.` : '',
    ].filter(Boolean).join(' · ');
    wordBtns.forEach((b) => { b.disabled = false; });
  } catch (err) {
    if (mountId !== loadSeq) return;
    $('#w-info').textContent = (err && err.message) || 'โหลดข้อมูลไม่สำเร็จ';
  }
}
