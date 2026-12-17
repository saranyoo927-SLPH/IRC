import { html } from '../html.js';
import { api } from '../api.js';
import { fmtNum } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { pageHead } from '../ui/page.js';
import { loginBox, noteBox } from '../dmis/view-util.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { instReadRows, instParseVerify, instRightFromFileName, INST_MAX_VERIFY_ITEMS } from '../inst/excel.js';

let seq = 0;

// rows = hub rows of inst.analyzeItems; every string is escaped.
export function instVerifyTableHtml(rows, summary) {
  const tiles = [
    { icon: 'wallet', st: 'info', label: 'ยอดรวมที่เรียกเก็บ (บาท)', value: fmtNum(summary.totalCost), sub: 'ราคาตามที่ใช้จริง' },
    { icon: 'wallet', st: 'ok', label: 'ยอดที่เบิกได้ (บาท)', value: fmtNum(summary.totalCovered), sub: 'ตามราคาอ้างอิงของสิทธิ' },
    { icon: 'wallet', st: 'warn', label: 'ส่วนเกิน (บาท)', value: fmtNum(summary.totalExcess), sub: 'ส่วนที่เกินราคาอ้างอิง' },
  ];
  return html`<div class="kpi-grid">${tiles.map(tlmKpiTileHtml)}</div>
    <div class="card"><h2>รายการอุปกรณ์ <span class="muted">${fmtNum(rows.length)} รายการ</span></h2>
    <div class="table-wrap"><table><thead><tr><th>รายการ</th><th>จำนวน</th><th>หน่วย</th><th class="num">ราคาต่อหน่วย</th><th class="num">รวม</th><th class="num">เบิกได้</th><th class="num">ส่วนเกิน</th></tr></thead>
    <tbody>${rows.map((it) => {
      const mis = it.unitPrice !== it.coveredUnitPrice && it.coveredUnitPrice > 0;
      return html`<tr class="${mis ? 'row-warn' : ''}"><td>${it.name}<br><small class="muted">รหัส: ${it.adpCode} | สิทธิ: ${it.rightUsed}</small></td><td>${fmtNum(it.qty)}</td><td>${it.unit}</td>
        <td class="num">${fmtNum(it.unitPrice)}${mis ? html`<br><span class="badge badge-error">อ้างอิง: ${fmtNum(it.coveredUnitPrice)}</span>` : ''}</td>
        <td class="num">${fmtNum(it.totalPrice)}</td><td class="num">${fmtNum(it.totalCovered)}</td><td class="num">${fmtNum(it.excess)}</td></tr>`;
    })}</tbody></table></div></div>`;
}

export async function mount(root) {
  if (!getSession()) { root.innerHTML = loginBox('#/inst/verify'); return; }
  if (!hasCap('view.individual')) { root.innerHTML = noteBox('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  root.innerHTML = html`${pageHead({ eyebrow: 'เรียกเก็บ/ลูกหนี้', title: 'วิเคราะห์ Excel รายคน', desc: 'เลือกไฟล์รายงานของผู้ป่วยหนึ่งราย ระบบอ่านไฟล์ในเบราว์เซอร์และส่งเฉพาะรายการอุปกรณ์หมวด 02 ไปเทียบราคา',
    actions: html`<a class="btn" href="#/inst">← แดชบอร์ด</a>` })}
    <div class="card"><div class="filters">
      <div class="field"><label for="v-file">ไฟล์ Excel (ระบบดูสิทธิจากชื่อไฟล์ เช่น OFC, LGO)</label><input id="v-file" type="file" accept=".xlsx,.xls"></div>
      <button class="btn btn-primary" type="button" id="v-go">วิเคราะห์</button></div>
      <p class="muted" id="v-msg" role="status" aria-live="polite"></p></div>
    <div id="v-out"></div>`.toString();
  const $ = (s) => root.querySelector(s);
  const msgEl = $('#v-msg'), outEl = $('#v-out'), goBtn = $('#v-go');
  goBtn.addEventListener('click', async () => {
    const file = $('#v-file').files[0];
    if (!file) { msgEl.textContent = 'กรุณาเลือกไฟล์ก่อน'; return; }
    const mine = ++seq;
    goBtn.disabled = true; outEl.innerHTML = ''; msgEl.textContent = 'กำลังวิเคราะห์...';
    try {
      const items = instParseVerify(await instReadRows(file), instRightFromFileName(file.name));
      if (items.length > INST_MAX_VERIFY_ITEMS) throw new Error(`ไฟล์มีรายการอุปกรณ์ ${fmtNum(items.length)} รายการ เกินที่วิเคราะห์ได้ครั้งละ ${INST_MAX_VERIFY_ITEMS} รายการ`);
      const res = await api('inst.analyzeItems', { items });
      if (mine !== seq) return;
      msgEl.textContent = '';
      outEl.innerHTML = instVerifyTableHtml(res?.rows || [], res?.summary || {}).toString();
    } catch (err) {
      if (mine !== seq) return;
      msgEl.textContent = '';
      outEl.innerHTML = html`<div class="card error-box" role="alert"><p>${(err && err.message) || 'วิเคราะห์ไม่สำเร็จ'}</p></div>`.toString();
    } finally { if (mine === seq) goBtn.disabled = false; }
  });
}
