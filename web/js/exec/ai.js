// AI analysis result markup for the EXEC page. The result is untrusted model text: every value goes through `html`
// (escaped), and status / level classes, icons and Thai labels come only from the literal tables below.
import { html } from '../html.js';
import { fmtDateTimeBE } from '../format.js';

export const AI_STATUS = {
  green: { st: 'ok', icon: '✅', text: 'สถานะดี' },
  yellow: { st: 'warn', icon: '⚠️', text: 'ควรติดตาม' },
  red: { st: 'bad', icon: '🚨', text: 'ต้องแก้ไขด่วน' },
};
export const AI_LEVEL = {
  high: { st: 'bad', text: '🔴 ความเสี่ยงสูง' },
  medium: { st: 'warn', text: '🟡 ปานกลาง' },
  low: { st: 'ok', text: '🟢 ต่ำ' },
  info: { st: 'info', text: '🔵 ข้อมูล' },
};
export const AI_DISCLAIMER = 'ผลการวิเคราะห์นี้สร้างโดย AI — กรุณาใช้วิจารณญาณประกอบการตัดสินใจ';

const own = (t, k) => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(t, k) ? t[k] : null);
const BAR_COLOR = { ok: 'var(--mint-ink)', warn: 'var(--amber-ink)', bad: 'var(--coral-ink)', none: 'var(--line)' };

export const scoreSt = (n) => (typeof n !== 'number' || !Number.isFinite(n) ? 'none' : n >= 75 ? 'ok' : n >= 50 ? 'warn' : 'bad');

const list = (items) => (items.length ? html`<ul>${items.map((x) => html`<li>${x}</li>`)}</ul>` : html`<p class="muted">—</p>`);
const strs = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x) : []);

function anomalyHtml(a) {
  const lv = own(AI_LEVEL, a && a.level) || AI_LEVEL.info;
  const rec = a && typeof a.recommendation === 'string' && a.recommendation ? html`<p class="ai-rec">💡 แนะนำ: ${a.recommendation}</p>` : '';
  return html`<div class="ai-anomaly" data-st="${lv.st}"><span class="badge" data-st="${lv.st}">${lv.text}</span> <strong>${a && a.title}</strong>
    <p>${a && a.description}</p>${rec}</div>`;
}

export function aiResultHtml(res, { at } = {}) {
  const r = (res && res.result) || {};
  const missing = strs(res && res.missing);
  const stat = own(AI_STATUS, r.overallStatus) || AI_STATUS.yellow;
  const statText = typeof r.overallStatusText === 'string' && r.overallStatusText ? r.overallStatusText : stat.text;
  const score = typeof r.scorePercent === 'number' && Number.isFinite(r.scorePercent) ? r.scorePercent : null;
  const sst = scoreSt(score);
  const anomalies = Array.isArray(r.anomalies) ? r.anomalies : [];
  const recs = strs(r.recommendations);
  return html`<div class="ai-result">
    <p class="muted ai-meta">รุ่น ${res && res.model || '—'} · วิเคราะห์เมื่อ ${at ? fmtDateTimeBE(at) : '—'}</p>
    <h3>📋 บทสรุปสำหรับผู้บริหาร (Executive Summary)</h3>
    <div class="ai-status" data-st="${stat.st}"><span aria-hidden="true">${stat.icon}</span> <strong>${statText}</strong></div>
    <div class="ai-score" data-st="${sst}"><span class="muted">Financial Health</span> <strong>${score === null ? 'ไม่มีคะแนน' : score + '/100'}</strong>
      ${score === null ? '' : html`<div class="fund-bar" role="img" aria-label="Financial Health ${score}/100"><i style="width:${Math.max(0, Math.min(100, score))}%;background:${BAR_COLOR[sst]}"></i></div>`}</div>
    <p>${r.executiveSummary}</p>
    <h3>การตรวจจับความผิดปกติ (Anomaly Detection)</h3>
    ${anomalies.length ? anomalies.map(anomalyHtml) : html`<p class="muted">✅ ไม่พบความผิดปกติที่มีนัยสำคัญ</p>`}
    <div class="ai-cols"><div><h3>✅ จุดแข็ง</h3>${list(strs(r.strengths))}</div><div><h3>⚠️ ความเสี่ยง</h3>${list(strs(r.risks))}</div></div>
    <h3>คำแนะนำสำหรับผู้บริหาร</h3>
    ${recs.length ? html`<ol>${recs.map((x) => html`<li>${x}</li>`)}</ol>` : html`<p class="muted">—</p>`}
    ${missing.length ? html`<p class="muted">หมวดที่ไม่มีข้อมูลขณะวิเคราะห์: ${missing.join(', ')}</p>` : ''}
    <p class="muted ai-disclaimer">${AI_DISCLAIMER}</p></div>`;
}

export const AI_NEED_TWO = 'ต้องมีข้อมูลอย่างน้อย 2 หมวดจึงจะวิเคราะห์ได้';

// The AI card by visitor state: logged out gets a login link, no view.reports gets nothing, otherwise the button.
export function aiCardHtml({ session, canReports, usable }) {
  if (!session) return html`<div class="card"><h2>AI วิเคราะห์</h2><p>เข้าสู่ระบบเพื่อใช้ AI วิเคราะห์ <a class="btn" href="${'#/login?returnTo=' + encodeURIComponent('#/exec')}">เข้าสู่ระบบ</a></p></div>`;
  if (!canReports) return '';
  const ok = usable >= 2;
  return html`<div class="card"><h2>AI วิเคราะห์</h2>
    <p><button class="btn btn-primary" type="button" id="ai-go" ${ok ? '' : html`disabled`}><i data-lucide="message-square"></i> AI วิเคราะห์</button></p>
    ${ok ? '' : html`<p class="muted">${AI_NEED_TWO}</p>`}
    <p class="muted" id="ai-status" role="status" aria-live="polite"></p>
    <div id="ai-out" aria-live="polite"></div></div>`;
}
