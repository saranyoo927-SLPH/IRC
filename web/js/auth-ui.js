import { html } from './html.js';
import { getSession, hasCap } from './session.js';

export const ROLE_TH = {
  VIEWER: 'ผู้ดู',
  EXECUTIVE: 'ผู้บริหาร',
  AUDITOR: 'ผู้ตรวจสอบเวชระเบียน',
  CLAIM_STAFF: 'เจ้าหน้าที่ประกัน',
  ADMIN: 'ผู้ดูแลระบบ',
};
export const ROLES = Object.keys(ROLE_TH);
export const roleLabel = (r) => ROLE_TH[r] || r || '';

export const skeletonRows = (n = 4) => html`<div aria-busy="true">${Array.from({ length: n }, () => html`<div class="skeleton" style="height:1.4rem;margin:.5rem 0"></div>`)}</div>`;

// Client-side convenience gate only; the server enforces access. Returns true when the caller may proceed.
export function adminGate(root) {
  if (!getSession()) {
    globalThis.location.hash = '#/login?returnTo=' + encodeURIComponent(globalThis.location.hash || '#/');
    return false;
  }
  if (!hasCap('admin')) {
    root.innerHTML = html`<div class="card" role="alert"><p>บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้</p></div>`.toString();
    return false;
  }
  return true;
}

export async function refreshShellLazy() {
  const m = await import('./shell.js');
  m.refreshShell();
}
