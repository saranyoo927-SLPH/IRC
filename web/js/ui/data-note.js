// The small note at the foot of the window about stored figures on the page (states: data-cache.js).
import { html } from '../html.js';
import { fmtDateTimeBE } from '../format.js';

const when = (at) => (at ? ` (ข้อมูลเมื่อ ${fmtDateTimeBE(at)} น.)` : '');

// state: { status, at }; null, 'same' -> '' (no note)
export function dataNoteHtml(state) {
  if (state?.status === 'checking') return html`<span>แสดงข้อมูลล่าสุดที่เก็บไว้${when(state.at)} กำลังตรวจข้อมูลใหม่…</span>`.toString();
  if (state?.status === 'changed') return html`<span>มีข้อมูลใหม่กว่าที่แสดงอยู่</span><button type="button" class="btn" data-reload>แสดงข้อมูลใหม่</button>`.toString();
  if (state?.status === 'failed') return html`<span>ตรวจข้อมูลใหม่ไม่สำเร็จ ตัวเลขที่เห็นเป็นข้อมูลที่เก็บไว้${when(state.at)}</span><button type="button" class="btn" data-reload>ลองใหม่</button>`.toString();
  return '';
}

let el = null;

export function showDataNote(state, onReload) {
  if (!el) {
    el = document.createElement('div');
    el.className = 'data-note';
    el.setAttribute('role', 'status');
    document.body.append(el);
    el.addEventListener('click', (e) => { if (e.target.closest('[data-reload]')) onReload(); });
  }
  const text = dataNoteHtml(state);
  el.innerHTML = text;
  el.hidden = !text;
  el.classList.toggle('warn', state?.status === 'failed');
}
