import { html } from '../html.js';
import { api } from '../api.js';
import { getSession, setSession } from '../session.js';
import { refreshShellLazy } from '../auth-ui.js';

export const PIN_MESSAGE = 'PIN ต้องเป็นตัวเลข 6–12 หลัก';
const LOCKED_MESSAGE = 'บัญชีถูกล็อกชั่วคราว กรุณาลองใหม่ภายหลัง';

export function validatePinInput(pin) {
  return typeof pin === 'string' && /^\d{6,12}$/.test(pin) ? null : PIN_MESSAGE;
}

// Mirrors CONFIG.USERNAME_RE in gas/src/Config.js.
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;

// Usernames are stored lowercase; the login box trims and lowercases before sending.
export function normalizeUsername(s) {
  return String(s ?? '').trim().toLowerCase();
}

// Open-redirect guard: only in-app hash routes, never the login page itself.
export function safeReturnTo(q) {
  return typeof q === 'string' && q.startsWith('#/') && !q.startsWith('#/login') ? q : '#/';
}

export async function mount(root, { query = {} } = {}) {
  const s = getSession();
  if (s?.user) {
    root.innerHTML = html`<div class="card form-narrow login-card"><img class="login-logo" src="img/logo-full.png" alt="Intelligent Revenue Insight System ระบบบริหารศูนย์จัดเก็บรายได้อัจฉริยะ โรงพยาบาลเสลภูมิ" width="840" height="630"><h1>เข้าสู่ระบบ</h1>
      <p>เข้าสู่ระบบแล้วในชื่อ ${s.user.displayName}</p>
      <p><a class="btn btn-primary" href="#/">ไปหน้าแรก</a> <a class="btn" href="#/account">บัญชีของฉัน</a></p></div>`.toString();
    return;
  }
  root.innerHTML = html`<div class="card form-narrow login-card"><img class="login-logo" src="img/logo-full.png" alt="Intelligent Revenue Insight System ระบบบริหารศูนย์จัดเก็บรายได้อัจฉริยะ โรงพยาบาลเสลภูมิ" width="840" height="630"><h1>เข้าสู่ระบบ</h1>
    <form id="login-form" novalidate>
      <div class="field"><label for="lg-user">ชื่อผู้ใช้</label>
        <input id="lg-user" name="username" type="text" autocomplete="username" autocapitalize="none" required></div>
      <div class="field"><label for="lg-pin">PIN</label>
        <input id="lg-pin" name="pin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="12" required></div>
      <p class="form-error" id="lg-err" role="alert" aria-live="polite"></p>
      <button class="btn btn-primary" type="submit">เข้าสู่ระบบ</button>
    </form></div>`.toString();
  const form = root.querySelector('#login-form');
  const userEl = root.querySelector('#lg-user');
  const pinEl = root.querySelector('#lg-pin');
  const errEl = root.querySelector('#lg-err');
  const btn = form.querySelector('button');
  userEl.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = normalizeUsername(userEl.value);
    const pin = pinEl.value;
    const bad = validatePinInput(pin);
    if (!username) { errEl.textContent = 'กรุณากรอกชื่อผู้ใช้'; return; }
    if (bad) { errEl.textContent = bad; return; }
    errEl.textContent = '';
    btn.disabled = true;
    try {
      const data = await api('auth.login', { username, pin });
      setSession(data);
      await refreshShellLazy();
      globalThis.location.hash = safeReturnTo(query.returnTo);
    } catch (err) {
      pinEl.value = '';
      errEl.textContent = err.code === 'LOCKED' ? LOCKED_MESSAGE : (err.message || 'เข้าสู่ระบบไม่สำเร็จ');
      pinEl.focus();
    } finally {
      btn.disabled = false;
    }
  });
}
