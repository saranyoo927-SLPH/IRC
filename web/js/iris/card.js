// IRIS buttons and result card markup. Pure: the result is untrusted model text, so every value goes through `html` (escaped);
// status / level classes and Thai labels come only from the literal tables of exec/ai.js.
import { html } from '../html.js';
import { fmtDateTimeBE } from '../format.js';
import { AI_STATUS, AI_LEVEL } from '../exec/ai.js';

export const IRIS_TEXT = {
  button: 'น้อง IRIS วิเคราะห์ข้อมูล',
  report: 'สร้างรายงาน',
  login: 'เข้าสู่ระบบเพื่อใช้ IRIS',
  busy: 'น้อง IRIS กำลังวิเคราะห์ข้อมูลอยู่ค่ะ… (อาจใช้เวลา 10–40 วินาที)',
  done: 'น้อง IRIS วิเคราะห์ให้แล้วค่ะ',
  disclaimer: 'ผลการวิเคราะห์นี้สร้างโดย AI — กรุณาตรวจตัวเลขกับแดชบอร์ดก่อนใช้',
  filterNote: 'วิเคราะห์ตามปีงบที่เลือก ไม่รวมตัวกรองอื่นที่ตั้งไว้',
  copy: 'คัดลอกข้อความ',
  copyOk: 'คัดลอกแล้ว',
  copyFail: 'คัดลอกไม่สำเร็จ กรุณาเลือกข้อความแล้วคัดลอกเอง',
  settings: 'ไปหน้าตั้งค่า AI',
  close: 'ปิด',
};

const own = (t, k) => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(t, k) ? t[k] : null);
const str = (v) => (typeof v === 'string' ? v : '');

// "ข้อมูล ณ": the page's own line when it has one, else the time of the data the hub analysed (DMIS, IP charts).
export function irisAsOfText(asOfText, res) {
  if (asOfText) return asOfText;
  return res && typeof res.asOf === 'string' && res.asOf ? 'ข้อมูล ณ ' + fmtDateTimeBE(res.asOf) + ' น.' : '';
}

export function irisActionsHtml({ loggedIn, returnTo } = {}) {
  if (!loggedIn) return html`<a class="btn" href="${'#/login?returnTo=' + encodeURIComponent(returnTo || '#/')}">${IRIS_TEXT.login}</a>`;
  return html`<button class="btn btn-primary" type="button" id="iris-go"><img class="iris-mini" src="img/iris/iris-small.svg" alt=""> ${IRIS_TEXT.button}</button>
    <button class="btn" type="button" id="iris-report"><i data-lucide="file-text"></i> ${IRIS_TEXT.report}</button>`;
}

function findingHtml(f) {
  const lv = own(AI_LEVEL, f && f.level) || AI_LEVEL.info;
  const action = str(f && f.action);
  return html`<div class="ai-anomaly" data-st="${lv.st}"><span class="badge" data-st="${lv.st}">${lv.text}</span> <strong>${str(f && f.title)}</strong>
    <p>${str(f && f.detail)}</p>${action ? html`<p class="ai-rec">แนะนำ: ${action}</p>` : ''}</div>`;
}

export function irisCardHtml(res, { at, scopeLabel, asOfText, filterNote } = {}) {
  const r = (res && res.result) || {};
  const stat = own(AI_STATUS, r.status) || AI_STATUS.yellow;
  const statText = str(r.statusText) || stat.text;
  const findings = Array.isArray(r.findings) ? r.findings : [];
  const recs = Array.isArray(r.recommendations) ? r.recommendations.filter((x) => typeof x === 'string' && x) : [];
  const asOf = irisAsOfText(asOfText, res);
  const meta = ['รุ่น ' + (str(res && res.model) || '—'), 'วิเคราะห์เมื่อ ' + (at ? fmtDateTimeBE(at) : '—'), asOf, str(scopeLabel)].filter(Boolean).join(' · ');
  return html`<div class="ai-result iris-card">
    <div class="iris-card-head"><img class="iris-card-logo" src="img/iris/iris.svg" alt=""> <strong>${[IRIS_TEXT.done, str(scopeLabel)].filter(Boolean).join(' · ')}</strong></div>
    <div class="ai-status" data-st="${stat.st}"><span aria-hidden="true">${stat.icon}</span> <strong>${statText}</strong></div>
    <p>${str(r.summary)}</p>
    ${findings.length ? html`<h3>ข้อสังเกต</h3>${findings.map(findingHtml)}` : ''}
    ${recs.length ? html`<h3>ข้อเสนอแนะ</h3><ol>${recs.map((x) => html`<li>${x}</li>`)}</ol>` : ''}
    <p class="muted ai-meta">${meta}</p>
    <p class="muted" data-iris-note>${str(filterNote)}</p>
    <p class="muted ai-disclaimer">${IRIS_TEXT.disclaimer}</p>
    <p><button class="btn" type="button" data-iris-copy>${IRIS_TEXT.copy}</button> <button class="btn" type="button" data-iris-close>${IRIS_TEXT.close}</button></p></div>`;
}
