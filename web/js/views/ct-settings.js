import { html } from '../html.js';
import { api } from '../api.js';
import { fmtNum } from '../format.js';
import { pageHead } from '../ui/page.js';

const opts = (list, cur, blank) => html`${blank ? html`<option value="">${blank}</option>` : ''}${list.map((v) => html`<option value="${v}" ${v === cur ? html`selected` : ''}>${v}</option>`)}`;

export async function mount(root, { saved = '' } = {}) {
  root.innerHTML = html`${pageHead({ eyebrow: 'ระบบติดตาม CT Scan', title: 'ตั้งค่า CT', desc: 'ตารางสิทธิ (สิทธิหลักและการเรียกเก็บ) และต้นทุนต่อการตรวจของแต่ละชนิด CT' })}
    <div class="card" id="cs-body" aria-busy="true"><p class="muted">กำลังโหลดข้อมูล...</p></div>`.toString();
  const body = root.querySelector('#cs-body');
  let d;
  try {
    d = await api('ct.settings.get', {});
  } catch (err) {
    body.innerHTML = html`<div class="error-box" role="alert">${(err && err.message) || 'โหลดข้อมูลไม่สำเร็จ'}</div>`.toString();
    body.removeAttribute('aria-busy');
    return;
  }
  const mains = d.main_rights || [], bills = d.billings || [];
  // Whole tables as edited on screen. A missing right starts with empty selects the admin must fill.
  const rights = [
    ...(d.rights || []).map((r) => ({ right_name: r.right_name, main_right: r.main_right || '', billing: r.billing || '', fresh: false })),
    ...(d.missing_rights || []).map((r) => ({ right_name: r.right_name, main_right: '', billing: '', fresh: true })),
  ];
  const costs = (d.costs || []).map((c) => ({ ct_order: c.ct_order, cost: String(c.cost ?? ''), from_date: c.from_date || '' }));
  const missR = d.missing_rights || [], missC = d.missing_costs || [];

  body.innerHTML = html`
    ${missR.length ? html`<div id="cs-missing-rights" class="card"><p class="ct-warn">⚠ ชื่อสิทธิที่พบในข้อมูลแต่ยังไม่มีในตาราง ${fmtNum(missR.length)} ชื่อ</p><ul>${missR.map((r) => html`<li>${r.right_name} (${fmtNum(r.n)} รายการ)</li>`)}</ul><p class="muted">เลือกสิทธิหลักและการเรียกเก็บของชื่อเหล่านี้ในตารางด้านล่างแล้วกดบันทึก</p></div>` : ''}
    ${d.right_mixed_n ? html`<p class="ct-warn">⚠ มีแอดมิทที่ใช้หลายชื่อสิทธิ ${fmtNum(d.right_mixed_n)} ราย</p>` : ''}
    <h2>ตารางสิทธิ</h2>
    <div class="table-wrap"><table id="cs-rights"><thead><tr><th>ชื่อสิทธิ</th><th>สิทธิหลัก</th><th>การเรียกเก็บ</th></tr></thead><tbody id="cs-rights-body"></tbody></table></div>
    ${missC.length ? html`<div id="cs-missing-costs" class="card"><p class="ct-warn">⚠ ชนิด CT ที่ยังไม่มีต้นทุน ${fmtNum(missC.length)} ชนิด</p><ul>${missC.map((r) => html`<li>${r.ct_order} (${fmtNum(r.n)} รายการ)</li>`)}</ul></div>` : ''}
    <h2>ตารางต้นทุน</h2>
    <div class="table-wrap"><table id="cs-costs"><thead><tr><th>ชนิด CT</th><th>ต้นทุนต่อการตรวจ (บาท)</th><th>ใช้ตั้งแต่วันที่</th><th></th></tr></thead><tbody id="cs-costs-body"></tbody></table></div>
    <p><button class="btn" type="button" id="cs-cost-add">เพิ่มแถวต้นทุน</button></p>
    <p><button class="btn btn-primary" type="button" id="cs-save">บันทึก</button></p>
    <p id="cs-msg" role="alert"></p>`.toString();
  body.removeAttribute('aria-busy');
  const $ = (id) => body.querySelector('#' + id);
  const msgEl = $('cs-msg'), saveBtn = $('cs-save');
  const say = (text, bad) => { msgEl.textContent = text; msgEl.className = bad ? 'error-box' : ''; };
  if (saved) say(saved, false);

  $('cs-rights-body').innerHTML = rights.map((r, i) => html`<tr data-i="${i}"><td>${r.right_name}</td>
    <td><select class="cs-main" aria-label="สิทธิหลักของ ${r.right_name}">${opts(mains, r.main_right, '— เลือก —')}</select></td>
    <td><select class="cs-billing" aria-label="การเรียกเก็บของ ${r.right_name}">${opts(bills, r.billing, '— เลือก —')}</select></td></tr>`).join('');
  $('cs-rights-body').addEventListener('change', (e) => {
    const tr = e.target.closest('tr');
    if (!tr) return;
    const r = rights[Number(tr.dataset.i)];
    if (e.target.classList.contains('cs-main')) r.main_right = e.target.value;
    if (e.target.classList.contains('cs-billing')) r.billing = e.target.value;
  });

  const costBody = $('cs-costs-body');
  const drawCosts = () => {
    costBody.innerHTML = costs.map((c, i) => html`<tr data-i="${i}">
      <td><input class="cs-cost-order" type="text" maxlength="200" value="${c.ct_order}" aria-label="ชนิด CT"></td>
      <td><input class="cs-cost-amount" type="text" inputmode="decimal" value="${c.cost}" aria-label="ต้นทุนต่อการตรวจ"></td>
      <td><input class="cs-cost-date" type="date" value="${c.from_date}" aria-label="ใช้ตั้งแต่วันที่"></td>
      <td><button class="btn cs-cost-del" type="button" aria-label="ลบแถวต้นทุน">ลบ</button></td></tr>`).join('');
  };
  drawCosts();
  costBody.addEventListener('input', (e) => {
    const tr = e.target.closest('tr');
    if (!tr) return;
    const c = costs[Number(tr.dataset.i)];
    if (e.target.classList.contains('cs-cost-order')) c.ct_order = e.target.value;
    if (e.target.classList.contains('cs-cost-amount')) c.cost = e.target.value;
    if (e.target.classList.contains('cs-cost-date')) c.from_date = e.target.value;
  });
  costBody.addEventListener('click', (e) => {
    const b = e.target.closest('.cs-cost-del');
    if (!b) return;
    costs.splice(Number(b.closest('tr').dataset.i), 1);
    drawCosts();
  });
  $('cs-cost-add').addEventListener('click', () => {
    costs.push({ ct_order: '', cost: '', from_date: '' });
    drawCosts();
    const last = costBody.querySelectorAll('.cs-cost-order');
    if (last.length && last[last.length - 1].focus) last[last.length - 1].focus();
  });

  saveBtn.addEventListener('click', async () => {
    if (saveBtn.disabled) return;
    const unfilled = rights.filter((r) => !r.main_right || !r.billing);
    if (unfilled.length) {
      say(`กรุณาเลือกสิทธิหลักและการเรียกเก็บของ ${unfilled.map((r) => r.right_name).join(', ')} ก่อนบันทึก`, true);
      return;
    }
    const payload = {
      rights: rights.map((r) => ({ right_name: r.right_name, main_right: r.main_right, billing: r.billing })),
      costs: costs.map((c) => {
        const t = String(c.cost).replace(/[\s,]/g, '');
        return { ct_order: c.ct_order, cost: t !== '' && Number.isFinite(Number(t)) ? Number(t) : c.cost, from_date: c.from_date };
      }),
    };
    saveBtn.disabled = true; say('');
    try {
      const r = await api('ct.settings.save', payload);
      // Mount again: the missing-rights / missing-costs bars come from the server and must follow the save.
      await mount(root, { saved: `บันทึกแล้ว (สิทธิ ${fmtNum(r.rights)} ชื่อ ต้นทุน ${fmtNum(r.costs)} แถว)` });
      return;
    } catch (err) {
      say((err && err.message) || 'บันทึกไม่สำเร็จ', true);
    } finally { saveBtn.disabled = false; }
  });
}
