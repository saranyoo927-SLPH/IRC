import { html } from '../html.js';
import { api } from '../api.js';
import { getSession, hasCap, getFy } from '../session.js';
import { currentFyBE } from './home.js';
import { toast } from '../ui/toast.js';
import { pageHead } from '../ui/page.js';
import { loginBox, noteBox } from '../dmis/view-util.js';

const THAI_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const cv = (v) => (v === null || v === undefined || v === '' ? '-' : String(v));

const fyLabel = (fy) => { const y = Number(fy); return `ปีงบ ${y} (ต.ค.${String(y - 1).slice(-2)}–ก.ย.${String(y).slice(-2)})`; };

// "17 ธันวาคม 2569" in Bangkok time.
function thaiToday(today) {
  const d = new Date((today instanceof Date ? today : new Date(today)).getTime() + 7 * 3600 * 1000);
  return `${d.getUTCDate()} ${THAI_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear() + 543}`;
}

// Report text for the LINE group. Names and ID numbers are exactly what the backend sent (chart.overdue always masks them, even during an unmask).
export function lineReportText({ rows, fy, month, today }) {
  const list = Array.isArray(rows) ? rows : [];
  let t = `🚨 รายงานติดตามชาร์ทค้างส่ง (เกินกำหนด)\nประจำวันที่: ${thaiToday(today)}\n`;
  if (fy !== 'all' && fy != null) t += `${fyLabel(fy)}\n`;
  if (month && month !== 'all') t += `ข้อมูลเฉพาะเดือน: ${month}\n`;
  t += `=====================\n📌 จำนวนที่ค้างส่ง: ${list.length} ราย\n=====================\n\n`;
  if (!list.length) return t + '✅ ยอดเยี่ยม! วันนี้ไม่มีชาร์ทค้างส่งครับ';
  list.forEach((p, i) => {
    const late = Number(p.lateDays) || 0;
    t += `${i + 1}. HN: ${cv(p.hn)} | AN: ${cv(p.an)}\n`;
    t += `   ชื่อ: ${cv(p.name)} | เลขบัตร: ${cv(p.cid)}\n`;
    t += `   Admit: ${cv(p.admitDate)} | DC: ${cv(p.dcDate)} | กำหนดส่ง: ${cv(p.dueDate)}\n`;
    t += `   สถานะ: ค้างส่ง${late > 0 ? ` (เกินกำหนด ${late} วัน)` : ' (เกินกำหนด)'}\n\n`;
  });
  return t;
}

// Clipboard API where allowed (https), else a hidden-selection execCommand copy. Resolves true when copied.
export async function copyText(text, textarea) {
  try {
    if (globalThis.navigator?.clipboard && globalThis.isSecureContext) {
      await globalThis.navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to the old way */ }
  try {
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return !!globalThis.document?.execCommand('copy');
  } catch { return false; }
}

export async function mount(root) {
  if (!getSession()) { root.innerHTML = loginBox('#/chart/report'); return; }
  if (!hasCap('view.individual')) { root.innerHTML = noteBox('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  const fy = getFy() ?? currentFyBE();
  root.innerHTML = html`${pageHead({ eyebrow: 'เรียกเก็บ/ลูกหนี้', title: `รายงานส่งกลุ่ม LINE · ปีงบ ${fy}`, desc: 'ชาร์ตค้างส่งเรียงตามจำนวนวันที่เกินกำหนด',
    actions: html`<a class="btn" href="#/chart">← แดชบอร์ด</a>` })}
    <div class="card">
      <div class="filters">
        <div class="field"><label for="r-month">เดือน</label><select id="r-month"><option value="all">ทุกเดือน</option></select></div>
        <button class="btn btn-primary" type="button" id="r-copy" disabled>คัดลอกข้อความ</button>
      </div>
      <p id="r-state" class="muted" aria-live="polite">กำลังโหลด…</p>
      <label for="r-text" class="muted">ข้อความรายงาน</label>
      <textarea id="r-text" rows="18" readonly></textarea>
    </div>`.toString();
  const $ = (id) => root.querySelector(id);
  const monthEl = $('#r-month'), textEl = $('#r-text'), copyBtn = $('#r-copy'), stateEl = $('#r-state');
  let seq = 0;

  const load = async () => {
    const my = ++seq;
    const month = monthEl.value || 'all';
    copyBtn.disabled = true;
    textEl.value = '';
    stateEl.textContent = 'กำลังโหลด…';
    try {
      const d = await api('chart.overdue', { fy, month });
      if (my !== seq) return;
      textEl.value = lineReportText({ rows: d.rows || [], fy, month, today: new Date() });
      stateEl.textContent = '';
      copyBtn.disabled = false;
    } catch (err) {
      if (my !== seq) return;
      stateEl.textContent = (err && err.message) || 'โหลดข้อมูลไม่สำเร็จ';
    }
  };

  monthEl.addEventListener('change', load);
  copyBtn.addEventListener('click', async () => {
    if (!textEl.value) { toast('ยังไม่มีข้อความรายงาน', 'error'); return; }
    if (await copyText(textEl.value, textEl)) toast('คัดลอกข้อความเรียบร้อยแล้ว นำไปวางในกลุ่ม LINE ได้เลย');
    else toast('คัดลอกไม่สำเร็จ กรุณาเลือกข้อความแล้วคัดลอกเอง', 'error');
  });

  load();
  api('chart.summary', { fy }).then((s) => {
    const months = Array.isArray(s.months) ? s.months : [];
    monthEl.innerHTML = html`<option value="all">ทุกเดือน</option>${months.map((m) => html`<option value="${m}">${m}</option>`)}`.toString();
  }).catch(() => { /* stays at "ทุกเดือน" */ });
}
