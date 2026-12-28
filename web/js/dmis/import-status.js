// The status card of the REP import page: one line per file of the running import.
// file = { name, repNo, rows, state: 'queued'|'sending'|'saving'|'done'|'failed', sent, error }
import { html } from '../html.js';
import { fmtNum } from '../format.js';

const BADGE = {
  queued: ['badge-muted', 'รอคิว'],
  sending: ['badge-muted', 'กำลังนำเข้า'],
  saving: ['badge-muted', 'กำลังบันทึก'],
  done: ['badge-ok', 'สำเร็จ'],
  failed: ['badge-error', 'นำเข้าไม่ได้'],
};
const ended = (f) => f.state === 'done' || f.state === 'failed';

function rowHtml(f) {
  // Rounded down: 100% only when every row is sent.
  const pct = f.rows ? Math.floor((f.sent / f.rows) * 100) : 0;
  const [cls, text] = BADGE[f.state];
  return html`<li><strong>${f.repNo || f.name}</strong>
    <span class="badge ${cls}">${text}${f.state === 'sending' ? ` ${pct}%` : ''}</span>
    ${f.state === 'sending' || f.state === 'saving' ? html`<progress max="100" value="${pct}" aria-label="ความคืบหน้า ${f.repNo}"></progress>` : ''}
    ${f.state === 'sending' ? html`<span class="muted">${fmtNum(f.sent)} / ${fmtNum(f.rows)} แถว</span>` : ''}
    ${f.state === 'done' ? html`<span class="muted">${fmtNum(f.rows)} แถว</span>` : ''}
    ${f.state === 'failed' ? html`<span class="imp-stat-err">${f.error}</span>` : ''}</li>`;
}

export const statusRowsHtml = (files) => files.map((f) => rowHtml(f).toString()).join('');

// el: the card, hidden while there is nothing to show. The heading is its own live region, so a screen reader hears
// which file is on, not every percent.
export function createStatusCard(el) {
  el.innerHTML = html`<h2 id="i-stat-h" aria-live="polite"></h2><ul class="imp-stat"></ul>
    <button type="button" class="btn" id="i-stat-close" hidden>ปิด</button>`.toString();
  const head = el.querySelector('#i-stat-h'), list = el.querySelector('ul'), closeBtn = el.querySelector('#i-stat-close');
  let files = [];
  const setHead = (text) => { if (head.textContent !== text) head.textContent = text; };
  const render = () => {
    // Files refused before the import do not count as progress.
    const todo = files.filter((f) => !f.refused);
    setHead(`กำลังนำเข้า ${fmtNum(Math.min(todo.length, todo.filter(ended).length + 1))} จาก ${fmtNum(todo.length)} ไฟล์`);
    list.innerHTML = statusRowsHtml(files);
  };
  closeBtn.addEventListener('click', () => { el.hidden = true; });
  return {
    start(list0) {
      files = list0.map((f) => ({ sent: 0, error: '', ...f, refused: f.state === 'failed' }));
      closeBtn.hidden = true;
      el.hidden = false;
      render();
    },
    update(i, patch) { Object.assign(files[i], patch); render(); },
    // Closes the card when every file went in; otherwise it stays until ปิด. Returns how many files did not go in.
    finish() {
      const failed = files.filter((f) => f.state === 'failed').length;
      el.hidden = failed === 0;
      closeBtn.hidden = failed === 0;
      if (failed) setHead(`นำเข้าไม่ได้ ${fmtNum(failed)} จาก ${fmtNum(files.length)} ไฟล์`);
      return failed;
    },
  };
}
