import { html } from '../html.js';
import { api } from '../api.js';
import { openModal } from '../ui/modal.js';
import { pageHead } from '../ui/page.js';
import { fmtDateTimeBE } from '../format.js';
import { adminGate, skeletonRows } from '../auth-ui.js';

// The status line under the title; the key itself never comes back from the server, only its last 4 characters.
// A key put in Script Properties by hand has no time or name: those parts are left out, not shown as "—".
export function aiStatusText(info) {
  if (!info || !info.hasKey) return 'ยังไม่ได้ตั้งค่า';
  const parts = ['ตั้งค่าแล้ว', `ลงท้าย …${info.keyTail}`];
  if (info.setAt) parts.push(`ตั้งเมื่อ ${fmtDateTimeBE(info.setAt)} น.${info.setBy ? ` โดย ${info.setBy}` : ''}`);
  else if (info.setBy) parts.push(`ตั้งโดย ${info.setBy}`);
  return parts.join(' · ');
}

// admin.ai.save params. An empty key is left out so the server keeps the old key.
export function aiSaveParams({ key, modelChoice, modelOther }) {
  const model = modelChoice === 'other' ? String(modelOther ?? '').trim() : modelChoice;
  const k = String(key ?? '').trim();
  return k ? { key: k, model } : { model };
}

function formHtml(info) {
  const models = info.models || [];
  const known = models.includes(info.model);
  const other = !!info.model && !known;
  return html`<form id="ai-form" class="card" novalidate>
    <div class="field"><label for="ai-key">คีย์ Gemini</label>
      <input id="ai-key" name="key" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" value="" placeholder="เว้นว่างไว้ = ใช้คีย์เดิม">
      <p class="muted">กรอกได้อย่างเดียว ระบบไม่แสดงคีย์กลับ</p></div>
    <div class="field"><label for="ai-model">รุ่น</label>
      <select id="ai-model" name="model">${models.map((m) => html`<option value="${m}" ${m === info.model || (!known && !other && m === info.defaultModel) ? html`selected` : ''}>${m}</option>`)}
        <option value="other" ${other ? html`selected` : ''}>อื่น ๆ</option></select></div>
    <div class="field" id="ai-other-wrap" ${other ? '' : html`hidden`}><label for="ai-model-other">ชื่อรุ่น</label>
      <input id="ai-model-other" name="modelOther" autocomplete="off" value="${other ? info.model : ''}"></div>
    <div class="modal-actions">
      <button type="button" class="btn btn-primary" id="ai-save">บันทึก</button>
      <button type="button" class="btn" id="ai-test">ทดสอบการเชื่อมต่อ</button>
      <button type="button" class="btn" id="ai-clear">ลบคีย์</button>
    </div>
  </form>`;
}

export async function mount(root) {
  if (!adminGate(root)) return;
  root.innerHTML = html`${pageHead({ eyebrow: 'ผู้ดูแลระบบ', title: 'ตั้งค่า AI' })}
    <div class="card"><p id="ai-status" role="status" aria-live="polite"></p></div><div id="ai-body">${skeletonRows(3)}</div>`.toString();
  const statusEl = root.querySelector('#ai-status');
  const bodyEl = root.querySelector('#ai-body');
  const show = (text) => { statusEl.textContent = text; };
  let busy = false;

  const run = async (fn) => {
    if (busy) return;
    busy = true;
    try { await fn(); } catch (err) { show(err.message || 'ทำรายการไม่สำเร็จ'); } finally { busy = false; }
  };

  function render(info) {
    show(aiStatusText(info));
    bodyEl.innerHTML = formHtml(info).toString();
    const choice = bodyEl.querySelector('#ai-model');
    const wrap = bodyEl.querySelector('#ai-other-wrap');
    choice.addEventListener('change', () => { wrap.hidden = choice.value !== 'other'; });
    bodyEl.querySelector('#ai-save').addEventListener('click', () => run(async () => {
      const keyEl = bodyEl.querySelector('#ai-key');
      const params = aiSaveParams({ key: keyEl.value, modelChoice: choice.value, modelOther: bodyEl.querySelector('#ai-model-other').value });
      keyEl.value = '';
      render(await api('admin.ai.save', params));
    }));
    bodyEl.querySelector('#ai-test').addEventListener('click', () => run(async () => {
      show('กำลังทดสอบ…');
      const r = await api('admin.ai.test');
      show(r.message || (r.ok ? 'เชื่อมต่อได้' : 'เชื่อมต่อไม่สำเร็จ'));
    }));
    bodyEl.querySelector('#ai-clear').addEventListener('click', () => openModal({
      title: 'ลบคีย์ AI',
      bodyHtml: html`<p>ลบคีย์แล้ว IRIS, รายงาน AI ของ Claim Center และภาพรวมผู้บริหารจะใช้งานไม่ได้จนกว่าจะตั้งคีย์ใหม่ ปุ่ม "ถาม IRIS" ก็จะหยุดด้วย ถ้าไม่ได้ตั้งคีย์แยกไว้ให้ ต้องการลบหรือไม่</p>
        <div class="modal-actions"><button type="button" class="btn" data-cancel>ยกเลิก</button>
        <button type="button" class="btn btn-primary" data-confirm>ลบคีย์</button></div>`.toString(),
      onMount: (box, close) => {
        box.querySelector('[data-cancel]').addEventListener('click', close);
        box.querySelector('[data-confirm]').addEventListener('click', () => { close(); run(async () => render(await api('admin.ai.clear'))); });
      },
    }));
  }

  try {
    render(await api('admin.ai.get'));
  } catch (err) {
    bodyEl.innerHTML = html`<p class="form-error" role="alert">${err.message || 'โหลดข้อมูลไม่สำเร็จ'}</p>`.toString();
    show('');
  }
}
