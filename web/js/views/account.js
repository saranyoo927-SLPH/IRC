import { html } from '../html.js';
import { api } from '../api.js';
import { getSession } from '../session.js';
import { toast } from '../ui/toast.js';
import { roleLabel } from '../auth-ui.js';
import { validatePinInput } from './login.js';

export async function mount(root) {
  const s = getSession();
  if (!s?.user) {
    root.innerHTML = html`<div class="card"><p>กรุณาเข้าสู่ระบบก่อน</p>
      <p><a class="btn btn-primary" href="#/login?returnTo=%23%2Faccount">เข้าสู่ระบบ</a></p></div>`.toString();
    return;
  }
  const u = s.user;
  root.innerHTML = html`<div class="card form-narrow"><h1>บัญชีของฉัน</h1>
    <p>ชื่อผู้ใช้: <strong>${u.username}</strong></p>
    <p>ชื่อที่แสดง: <strong>${u.displayName}</strong></p>
    <p>บทบาท: <strong>${roleLabel(u.role)}</strong></p>
    <h2>เปลี่ยน PIN</h2>
    <form id="pin-form" novalidate>
      <div class="field"><label for="ac-old">PIN เดิม</label>
        <input id="ac-old" type="password" inputmode="numeric" autocomplete="current-password" maxlength="12"></div>
      <div class="field"><label for="ac-new">PIN ใหม่</label>
        <input id="ac-new" type="password" inputmode="numeric" autocomplete="new-password" maxlength="12"></div>
      <div class="field"><label for="ac-cf">ยืนยัน PIN ใหม่</label>
        <input id="ac-cf" type="password" inputmode="numeric" autocomplete="new-password" maxlength="12"></div>
      <p class="form-error" id="ac-err" role="alert" aria-live="polite"></p>
      <button class="btn btn-primary" type="submit">เปลี่ยน PIN</button>
    </form></div>`.toString();
  const form = root.querySelector('#pin-form');
  const [oldEl, newEl, cfEl] = ['#ac-old', '#ac-new', '#ac-cf'].map((q) => root.querySelector(q));
  const errEl = root.querySelector('#ac-err');
  const btn = form.querySelector('button');
  const clearPins = () => { oldEl.value = newEl.value = cfEl.value = ''; };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const bad = validatePinInput(oldEl.value) || validatePinInput(newEl.value);
    if (bad) { errEl.textContent = bad; return; }
    if (newEl.value !== cfEl.value) { errEl.textContent = 'PIN ทั้งสองช่องไม่ตรงกัน'; clearPins(); return; }
    errEl.textContent = '';
    btn.disabled = true;
    try {
      await api('auth.changePin', { oldPin: oldEl.value, newPin: newEl.value });
      clearPins();
      toast('เปลี่ยน PIN เรียบร้อย', 'info');
    } catch (err) {
      clearPins();
      errEl.textContent = err.message || 'เปลี่ยน PIN ไม่สำเร็จ';
    } finally {
      btn.disabled = false;
    }
  });
}
