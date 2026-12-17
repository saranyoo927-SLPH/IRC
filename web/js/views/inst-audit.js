import { html } from '../html.js';
import { api } from '../api.js';
import { fmtNum } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { pageHead } from '../ui/page.js';
import { openModal } from '../ui/modal.js';
import { loginBox, noteBox } from '../dmis/view-util.js';
import { instReadRows, instParseAudit, instBatchPayload, instChunk, instJoinBatch, instAiDevices, maskHnWeb, instAssertDeviceCap, instDateBE, instAuditCountText } from '../inst/excel.js';

let seq = 0;

const hnOf = (hn, canHn) => (canHn ? String(hn) : maskHnWeb(hn));

// AI text is shown as text; line breaks come from CSS white-space: pre-wrap.
export const instAiBoxHtml = (label, text) => html`<div class="ai-box"><strong>${label}</strong>${'\n'}${text}</div>`;

export const instDetailTitle = (p, canHn) => `รายละเอียดผู้ป่วย: AN ${p.an} | HN ${hnOf(p.hn, canHn)}${p.isPorRorBor ? ' (สิทธิ พรบ.)' : ''}`;

export function instAuditRowsHtml(list, canHn) {
  if (!list.length) return html`<tr><td colspan="8" class="muted">ไม่มีผลการตรวจ ระบบไม่ได้ส่งผลกลับมา กรุณาตรวจไฟล์แล้วลองใหม่</td></tr>`;
  return html`${list.map((p, i) => html`<tr><td>${i + 1}</td><td>${p.an}</td><td>${hnOf(p.hn, canHn)}</td><td>${instDateBE(p.date)}</td>
    <td>${p.rightStr}<br><small class="muted">${p.mappedRight}</small></td><td class="num">${fmtNum(p.totalClaim)}</td>
    <td>${p.status === 'ปกติ' ? html`<span class="badge badge-ok">ปกติ</span>` : html`<span class="badge badge-error">ผิดปกติ (${p.mismatchCount})</span>`}</td>
    <td><button class="btn" type="button" data-view="${i}">ดู</button></td></tr>`)}`;
}

// Everything the result card shows for one run: count line, body rows, and whether the AI overview may be used.
export function instAuditView(sent, results, canHn) {
  return { count: instAuditCountText(sent, results.length), bodyHtml: instAuditRowsHtml(results, canHn), aiHidden: results.length === 0 };
}

export function instDetailBodyHtml(p) {
  return html`<p class="muted">ระบบเปรียบเทียบราคากับคอลัมน์สิทธิ: <strong>${String(p.mappedRight).toUpperCase()}</strong>${p.isPorRorBor ? html` <span class="badge badge-error">(อ้างอิงราคา OFC)</span>` : ''}</p>
    <div class="table-wrap"><table><thead><tr><th>รายการ</th><th>จำนวน</th><th class="num">ราคาต่อหน่วย</th><th class="num">รวม</th><th class="num">เบิกได้</th><th class="num">ส่วนเกิน</th></tr></thead>
    <tbody>${p.devices.map((d) => html`<tr class="${d.isMismatch ? 'row-warn' : ''}"><td>${d.name}</td><td>${fmtNum(d.qty)}</td>
      <td class="num">${fmtNum(d.unitPrice)}${d.isMismatch ? html`<br><span class="badge badge-error">อ้างอิง: ${fmtNum(d.coveredUnitPrice)}</span>` : ''}</td>
      <td class="num">${fmtNum(d.totalPrice)}</td><td class="num">${fmtNum(d.coveredUnitPrice * d.qty)}</td><td class="num">${fmtNum(d.excess)}</td></tr>`)}</tbody>
    <tfoot><tr><td colspan="3">รวม</td><td class="num">${fmtNum(p.totalCost)}</td><td class="num">${fmtNum(p.totalCovered)}</td><td class="num">${fmtNum(p.totalExcess)}</td></tr></tfoot></table></div>
    <p><button class="btn btn-primary" type="button" id="ai-go">วิเคราะห์ด้วย AI</button></p><div id="ai-out" aria-live="polite"></div>`;
}

export async function mount(root) {
  if (!getSession()) { root.innerHTML = loginBox('#/inst/audit'); return; }
  if (!hasCap('view.individual')) { root.innerHTML = noteBox('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  const canHn = hasCap('view.hn');
  root.innerHTML = html`${pageHead({ eyebrow: 'เรียกเก็บ/ลูกหนี้', title: 'ตรวจกลุ่มรายเดือน', desc: 'เลือกไฟล์รายงานรายเดือน ระบบอ่านในเบราว์เซอร์และส่งเฉพาะรายการอุปกรณ์กับเลขอ้างอิงไปตรวจ ไม่ส่ง AN/HN',
    actions: html`<a class="btn" href="#/inst">← แดชบอร์ด</a>` })}
    <div class="card"><div class="filters">
      <div class="field"><label for="a-file">ไฟล์ Excel รายเดือน</label><input id="a-file" type="file" accept=".xlsx,.xls"></div>
      <button class="btn btn-primary" type="button" id="a-go">เริ่มตรวจ</button></div>
      <p class="muted" id="a-msg" role="status" aria-live="polite"></p></div>
    <div class="card" id="a-sec" hidden>
      <h2>ผลการตรวจ <span class="muted" id="a-count"></span></h2>
      <p id="a-aibar"><button class="btn" type="button" id="a-ai">วิเคราะห์ AI ภาพรวม</button></p><div id="a-aiout" aria-live="polite"></div>
      <div class="table-wrap"><table><thead><tr><th>ลำดับ</th><th>AN</th><th>HN</th><th>วันที่</th><th>สิทธิ</th><th class="num">ยอดรวมเบิก</th><th>สถานะ</th><th><span class="sr-only">ดู</span></th></tr></thead>
      <tbody id="a-body"></tbody></table></div></div>`.toString();
  const $ = (s) => root.querySelector(s);
  const msgEl = $('#a-msg'), secEl = $('#a-sec'), goBtn = $('#a-go'), aiBtn = $('#a-ai'), aiOut = $('#a-aiout');
  let results = [];

  goBtn.addEventListener('click', async () => {
    const file = $('#a-file').files[0];
    if (!file) { msgEl.textContent = 'กรุณาเลือกไฟล์ก่อน'; return; }
    const mine = ++seq;
    goBtn.disabled = true; secEl.hidden = true; aiOut.innerHTML = ''; results = [];
    msgEl.textContent = 'กำลังอ่านไฟล์...';
    try {
      const patients = instParseAudit(await instReadRows(file));
      instAssertDeviceCap(patients);
      const chunks = instChunk(instBatchPayload(patients), 300);
      const rows = [];
      let sentCount = 0;
      for (const chunk of chunks) {
        msgEl.textContent = `ตรวจแล้ว ${fmtNum(sentCount)} จาก ${fmtNum(patients.length)} ราย`;
        const res = await api('inst.analyzeBatch', { patients: chunk });
        if (mine !== seq) return;
        rows.push(...(res?.rows || []));
        sentCount += chunk.length;
      }
      results = instJoinBatch(patients, rows);
      msgEl.textContent = '';
      const view = instAuditView(patients.length, results, canHn);
      $('#a-count').textContent = view.count;
      $('#a-body').innerHTML = view.bodyHtml.toString();
      $('#a-aibar').hidden = view.aiHidden;
      secEl.hidden = false;
    } catch (err) {
      if (mine !== seq) return;
      msgEl.textContent = (err && err.message) || 'ตรวจไม่สำเร็จ';
    } finally { if (mine === seq) goBtn.disabled = false; }
  });

  aiBtn.addEventListener('click', async () => {
    const mine = seq;
    aiBtn.disabled = true;
    try {
      const abnormal = results.filter((r) => r.status === 'ผิดปกติ').length;
      const res = await api('inst.aiBatch', { total: results.length, abnormal });
      if (mine !== seq) return;
      aiOut.innerHTML = instAiBoxHtml('AI ภาพรวม', res?.result ?? '').toString();
    } catch (err) {
      if (mine !== seq) return;
      aiOut.innerHTML = html`<p class="muted" role="alert">${(err && err.message) || 'วิเคราะห์ด้วย AI ไม่สำเร็จ'}</p>`.toString();
    } finally { aiBtn.disabled = false; }
  });

  $('#a-body').addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-view]');
    const p = b && results[Number(b.dataset.view)];
    if (!p) return;
    openModal({ title: instDetailTitle(p, canHn), bodyHtml: instDetailBodyHtml(p).toString(), onMount: (box) => {
      const go = box.querySelector('#ai-go'), out = box.querySelector('#ai-out');
      go.addEventListener('click', async () => {
        go.disabled = true;
        try {
          const res = await api('inst.aiItem', { devices: instAiDevices(p.devices) });
          out.innerHTML = instAiBoxHtml('AI', res?.result ?? '').toString();
        } catch (err) {
          out.innerHTML = html`<p class="muted" role="alert">${(err && err.message) || 'วิเคราะห์ด้วย AI ไม่สำเร็จ'}</p>`.toString();
        } finally { go.disabled = false; }
      });
    } });
  });
}
