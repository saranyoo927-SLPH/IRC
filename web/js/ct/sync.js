// The "ดึงเงินชดเชยล่าสุด" button, shared by the dashboard and the list: one click calls ct.sync, a failure shows in the notice
// box, a success runs onDone (the page reloads its figures).
import { html } from '../html.js';
import { api } from '../api.js';

export function bindCtSync(button, notice, onDone) {
  if (!button) return;
  let syncing = false;
  button.addEventListener('click', async () => {
    if (syncing) return;
    syncing = true; button.disabled = true;
    try {
      await api('ct.sync', {});
    } catch (err) {
      notice.innerHTML = html`<div class="card error-box" role="alert"><p>${(err && err.message) || 'ดึงเงินชดเชยไม่สำเร็จ'}</p></div>`.toString();
      syncing = false; button.disabled = false;
      return;
    }
    syncing = false; button.disabled = false;
    await onDone();
  });
}
