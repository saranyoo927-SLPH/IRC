// The all-registers OPD setup import (spec 2026-12-21 sections 6.3–6.6): one set of HOSxP setup files (and CR files) is
// split into the five OPD registers by each register's MAPPING, then staged, checked and committed register by register.
// The file list reads and saves the templates of OPD_UC; CR rows go to OPD_UC only. The check and the import are the
// shared step of ar/opd-setup-step.js; this page puts the file list and the history around it.
import { html } from '../html.js';
import { api } from '../api.js';
import { fmtNum } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { loginBox, noteBox as note } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';
import { AR_REGS, regTabsHtml } from '../ar/registers.js';
import { importHistoryCells } from '../ar/view-util.js';
import { mountSetupFiles } from '../ar/setup-files.js';
import { mountOpdSetupStep } from '../ar/opd-setup-step.js';

// The drawing of the step, where it moved: tests and pages still import it from here.
export {
  STATE_TEXT, regSummaryHtml, regDetailsHtml, commitLabel, resultHtml, noOwnerHtml, unmappedRegsHtml, multiOwnerHtml, multiRightVisitsHtml,
  crUnusedHtml,
} from '../ar/opd-setup-step.js';

const HISTORY_MAX = 30;
const HISTORY_FAILED = 'โหลดประวัติการนำเข้าไม่สำเร็จ';
const short = (reg) => AR_REGS[reg].short;

const startedMs = (r) => { const t = Date.parse(r.started_at); return Number.isFinite(t) ? t : -Infinity; };

// The SETUP imports of every OPD register ([{ reg, ...ar.imports.list row }]), newest first, the first 30.
export function allHistoryHtml(list) {
  const all = [...(list || [])].sort((a, b) => (startedMs(b) - startedMs(a)) || 0);
  // the cells and result words of the per-register history (ar/view-util.js), with the register after the date
  const rows = all.slice(0, HISTORY_MAX).map((r) => html`<tr>${importHistoryCells(r, html`<td>${Object.hasOwn(AR_REGS, r.reg) ? short(r.reg) : '-'}</td>`)}</tr>`);
  return html`<h2>ประวัติการนำเข้า ตั้งหนี้ (ทุกทะเบียน OPD)</h2>${rows.length
    ? html`${all.length > HISTORY_MAX ? html`<p class="muted">แสดง ${fmtNum(HISTORY_MAX)} รายการล่าสุด</p>` : ''}
      <div class="table-wrap"><table><thead><tr><th>เมื่อ</th><th>ทะเบียน</th><th>ผู้นำเข้า</th><th>ไฟล์</th><th class="num">แถว</th><th>ผล</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`
    : html`<p class="muted">ยังไม่มีข้อมูล</p>`}`.toString();
}

export async function mount(root) {
  if (!getSession()) { root.innerHTML = loginBox('#/ar/OPD/setup'); return; }
  if (!hasCap('ar.import')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  root.innerHTML = html`${pageHead({ eyebrow: 'ลูกหนี้ค่ารักษาพยาบาล', title: 'นำเข้าข้อมูลตั้งหนี้ OPD ทุกกลุ่ม' })}${regTabsHtml('OPD', 'setup')}
    <div id="s-load"></div>
    <div id="ar-unmapped"></div>
    <div class="card">
      <div id="s-box"></div>
      <p id="s-msg" class="muted" aria-live="polite"></p>
      <div id="s-step"></div>
    </div>
    <div class="card" id="s-hist" aria-busy="true"><p class="muted">กำลังโหลด...</p></div>`.toString();
  const $ = (s) => root.querySelector(s);
  const msgEl = $('#s-msg'), histEl = $('#s-hist');
  // installed: the OPD registers of the MAPPING the step read last (when the page opened, then at the check of a commit)
  let installed = [], histSeq = 0;

  // Never rejects: a throw that is not an API error (those are handled per register) reads as a history that could
  // not be loaded, so the card does not stay busy.
  async function loadHistory() {
    const seq = ++histSeq;
    histEl.setAttribute('aria-busy', 'true');
    let out;
    try {
      const list = [];
      let answered = 0;
      for (const reg of installed) {
        try {
          const r = await api('ar.imports.list', { reg });
          answered++;
          for (const x of (r && r.imports) || []) if (x.kind === 'SETUP') list.push({ ...x, reg });
        } catch { /* a register that cannot answer is left out */ }
      }
      out = installed.length && !answered ? note(HISTORY_FAILED) : allHistoryHtml(list);
    } catch { out = note(HISTORY_FAILED); }
    if (seq !== histSeq) return; // a newer load is on its way
    histEl.innerHTML = out;
    histEl.removeAttribute('aria-busy');
  }

  // The file list and the step need each other: the list's changes redraw the step and its new files or template reset
  // it (every staged register cancelled, the plan dropped), and the step reads the list's files. Neither calls the other
  // before the step is mounted.
  let step = null;
  const files = mountSetupFiles($('#s-box'), {
    api, reg: 'OPD_UC', msgEl, onChange: () => step.refresh(),
    hint: 'ไฟล์ละไม่เกิน 25 MB ระบบอ่านไฟล์ในเบราว์เซอร์ แล้วแบ่งแถวเข้าทะเบียน OPD ตามสิทธิใน MAPPING ของแต่ละทะเบียน ไฟล์แถว CR ใช้กับทะเบียน UC เท่านั้น',
    beforeChange: (kind) => step.reset(kind),
  });
  step = mountOpdSetupStep($('#s-step'), {
    api, source: files, msgEl, loadEl: $('#s-load'), unmappedEl: $('#ar-unmapped'),
    // The history waits on MAPPING: if its load never started, it fails too.
    onLoaded: (regs) => {
      if (regs) { installed = regs; loadHistory(); return; }
      if (!histSeq) { histEl.innerHTML = note(HISTORY_FAILED); histEl.removeAttribute('aria-busy'); }
    },
    onCommitted: (regs) => { installed = regs; loadHistory(); },
  });
}
