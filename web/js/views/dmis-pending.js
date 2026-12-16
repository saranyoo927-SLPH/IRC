import { html } from '../html.js';

// Placeholder for DMIS pages that are built in later tasks.
export function mount(root) {
  root.innerHTML = html`<div class="card"><h1>กำลังพัฒนา</h1><p class="muted">หน้านี้ยังไม่เปิดใช้งาน</p><p><a href="#/dmis">กลับหน้า Seamless For DMIS</a></p></div>`.toString();
}
