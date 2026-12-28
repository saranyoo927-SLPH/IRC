import { html } from '../html.js';
import { api } from '../api.js';
import { skeletonRows } from '../auth-ui.js';
import { pageHead } from '../ui/page.js';

// Meanings follow spec 8.6 (state table).
export const STATES = [
  { state: 'TODO', label: 'รอแก้', meaning: 'ค่าเริ่มต้นของงานที่รหัสแก้ได้', by: 'ระบบ' },
  { state: 'IN_PROGRESS', label: 'กำลังแก้', meaning: 'เจ้าหน้าที่กำลังแก้ไขข้อมูล', by: 'เจ้าหน้าที่' },
  { state: 'RESUBMITTED', label: 'ส่งใหม่แล้ว', meaning: 'แก้และส่งแล้ว รอ REP รอบหน้า', by: 'เจ้าหน้าที่' },
  { state: 'PAID', label: 'ได้ชดเชยแล้ว', meaning: 'REP รอบหลังจ่ายแล้ว', by: 'ระบบเท่านั้น' },
  { state: 'WONT_FIX', label: 'ไม่แก้', meaning: 'ต้องใส่เหตุผล', by: 'เจ้าหน้าที่' },
  { state: 'NO_ACTION', label: 'ไม่ต้องแก้', meaning: 'รหัสอยู่ในกลุ่มแก้ไม่ได้ (เจ้าหน้าที่เปิดกลับเป็น รอแก้ ได้)', by: 'ระบบ' },
];

const codeRow = (c, hl) => html`<tr data-code-row id="${'code-' + c.code}" class="${c.code === hl ? 'code-hl' : ''}">
  <td>${c.code}</td><td>${c.description}</td><td>${c.fixable ? 'แก้ได้' : 'แก้ไม่ได้'}</td></tr>`;

export function renderGuide(data, highlight = '', failed = false) {
  const codes = (data && data.codes) || [];
  return html`<div class="card"><h2>1. ดาวน์โหลดไฟล์ REP จากเว็บ Seamless For DMIS</h2>
      <ol>
        <li>เข้าเว็บ Seamless For DMIS แล้วเลือกกองทุนและช่วงวันที่ของ REP ที่ต้องการ</li>
        <li>ดาวน์โหลดไฟล์ REP แบบเต็ม คือไฟล์ Excel ที่มีชีต <strong>Individual</strong> (ไฟล์ที่ไม่มีชีตนี้นำเข้าไม่ได้)</li>
        <li>เก็บไฟล์ไว้ในเครื่อง ชื่อไฟล์ขึ้นต้นด้วยเลข REP เช่น DMTB69103100115</li>
      </ol></div>
    <div class="card"><h2>2. นำเข้าไฟล์ REP</h2>
      <ol>
        <li>เปิดหน้า นำเข้าไฟล์ REP แล้วลากไฟล์มาวาง (ได้หลายไฟล์ ไฟล์ละไม่เกิน 25 MB)</li>
        <li>ระบบตรวจไฟล์ในเบราว์เซอร์และแสดงตารางสรุปของแต่ละไฟล์ก่อนนำเข้า</li>
        <li>ตรวจตัวเลขให้ตรงกับไฟล์ แล้วกดนำเข้า ระบบส่งข้อมูลเป็นชุด ห้ามปิดหน้าจอระหว่างนำเข้า</li>
      </ol>
      <p>ความหมายของสถานะในตารางตรวจไฟล์</p>
      <ul>
        <li><strong>ใหม่</strong> REP ที่ยังไม่เคยนำเข้า</li>
        <li><strong>ซ้ำ</strong> REP ที่นำเข้าแล้ว ต้องลบของเดิมก่อนจึงนำเข้าใหม่ได้</li>
        <li><strong>ผิดรูปแบบ</strong> เลข REP หรือหัวคอลัมน์ไม่ตรงรูปแบบที่ระบบรู้จัก นำเข้าไม่ได้</li>
        <li><strong>ค้าง</strong> การนำเข้าครั้งก่อนหยุดกลางทาง REP นี้ยังไม่ถูกนับในรายงาน นำเข้าไฟล์เดิมอีกครั้ง ระบบล้างของค้างให้เอง ไม่ต้องลบก่อน</li>
      </ul></div>
    <div class="card"><h2>3. สถานะของงานติดตามรายการไม่ชดเชย</h2><div class="table-wrap"><table>
      <thead><tr><th>สถานะ</th><th>ความหมาย</th><th>ใครตั้ง</th></tr></thead>
      <tbody>${STATES.map((s) => html`<tr><td><strong>${s.label}</strong> <span class="muted">${s.state}</span></td><td>${s.meaning}</td><td>${s.by}</td></tr>`)}</tbody></table></div></div>
    <div class="card"><h2>รหัสไม่ชดเชย</h2>${failed ? html`<p class="muted" role="alert">โหลดตารางรหัสไม่สำเร็จ</p>` : codes.length === 0 ? html`<p class="muted">ยังไม่มีข้อมูล</p>` : html`<div class="table-wrap"><table>
      <thead><tr><th>รหัส</th><th>ความหมาย</th><th>การแก้ไข</th></tr></thead>
      <tbody>${codes.map((c) => codeRow(c, highlight))}</tbody></table></div>`}</div>`;
}

let loadSeq = 0;

export async function mount(root, { query = {} } = {}) {
  const seq = ++loadSeq;
  const code = String(query.code || '');
  root.innerHTML = html`${pageHead({ eyebrow: 'Seamless For DMIS', title: 'คู่มือ DMIS' })}<div id="dmis-guide-body">${skeletonRows(5)}</div>`.toString();
  const body = root.querySelector('#dmis-guide-body');
  let data = null;
  let failed = false;
  try { data = await api('dmis.codes'); } catch { failed = true; }
  if (seq !== loadSeq) return;
  body.innerHTML = renderGuide(data, code, failed).toString();
  const row = code ? body.querySelector('.code-hl') : null;
  if (row && row.scrollIntoView) row.scrollIntoView({ block: 'center' });
}
