import { html } from '../html.js';
import { createIcons } from '../icons.js';
import { capOf } from '../nav.js';
import { getSession } from '../session.js';
import { ROLES, roleLabel, skeletonRows } from '../auth-ui.js';
import { pageHead } from '../ui/page.js';
import { HELP_TOPICS, HELP_HUB, ROLE_START, helpTopic } from '../help/menu.js';
import { whoCanOpen } from '../help/access.js';
import { loadTopic } from '../help/content.js';

const EYEBROW = 'คู่มือการใช้งาน';
const has = (caps, cap) => Array.isArray(caps) && caps.includes(cap);

export function renderHub(caps) {
  const roleRows = ROLES.filter((r) => ROLE_START[r]).map((r) => html`<tr><td><strong>${roleLabel(r)}</strong></td>
    <td>${ROLE_START[r].map((k) => helpTopic(k)).filter(Boolean).map((t) => html`<a class="help-chip" href="${t.href}">${t.title}</a> `)}</td></tr>`);
  return html`${pageHead({ eyebrow: EYEBROW, title: HELP_HUB.title, desc: 'วิธีใช้ทุกหน้าของระบบ เลือกหัวข้อที่ต้องการ หรือเริ่มจากหัวข้อที่เหมาะกับบทบาทของคุณ' })}
    <div class="card"><h2>เริ่มอ่านตามบทบาท</h2><div class="table-wrap"><table>
      <thead><tr><th>บทบาท</th><th>หัวข้อที่ควรอ่าน</th></tr></thead><tbody>${roleRows}</tbody></table></div></div>
    <div class="home-grid">${HELP_TOPICS.map((t) => html`<div class="card home-card">
      <div class="home-card-head"><i data-lucide="${t.icon}"></i><div><h2 class="home-card-title">${t.title}</h2>${has(caps, t.cap) ? '' : html`<span class="badge badge-muted">${'เฉพาะ' + whoCanOpen(t.cap)}</span>`}</div></div>
      <p class="muted">${t.desc}</p><p><a class="btn" href="${t.href}">อ่านคู่มือ</a></p></div>`)}</div>`;
}

// "เปิดหน้านี้" as the home cards draw a page the reader cannot open: a lock, disabled when signed in, else a sign-in
// link that comes back to the page.
function openHtml(href, caps, loggedIn) {
  const cap = capOf(href);
  if (cap === null || has(caps, cap)) return html`<a class="btn" href="${href}">เปิดหน้านี้</a>`;
  const lock = html`<i data-lucide="lock"></i>`;
  return loggedIn
    ? html`<button class="btn" type="button" disabled title="บัญชีนี้ไม่มีสิทธิ์">${lock} เปิดหน้านี้</button>`
    : html`<a class="btn" href="${'#/login?returnTo=' + encodeURIComponent(href)}">${lock} เปิดหน้านี้</a>`;
}

const pageCard = (p, caps, loggedIn, i) => {
  const who = p.href ? whoCanOpen(capOf(p.href)) : '';
  return html`<div class="card help-page" id="${'help-card-' + i}"><h2>${p.title}</h2><p>${p.what}</p>
    ${who ? html`<p class="muted">เปิดได้: ${who}</p>` : ''}
    <ol>${p.steps.map((s) => html`<li>${s}</li>`)}</ol>
    ${p.notes && p.notes.length ? html`<h3>ข้อควรระวัง</h3><ul>${p.notes.map((n) => html`<li>${n}</li>`)}</ul>` : ''}
    ${p.href ? html`<p>${openHtml(p.href, caps, loggedIn)}</p>` : ''}</div>`;
};

export function renderTopic(meta, topic, caps, loggedIn) {
  const i = HELP_TOPICS.findIndex((t) => t.key === meta.key);
  const prev = i > 0 ? HELP_TOPICS[i - 1] : null;
  const next = i >= 0 && i < HELP_TOPICS.length - 1 ? HELP_TOPICS[i + 1] : null;
  return html`${pageHead({ eyebrow: EYEBROW, title: meta.title, desc: topic.intro })}
    ${topic.pages.map((p, n) => pageCard(p, caps, loggedIn, n))}
    <div class="help-nav"><a href="${HELP_HUB.href}">← สารบัญคู่มือ</a>
      ${prev ? html`<a href="${prev.href}">← ${prev.title}</a>` : ''}${next ? html`<a href="${next.href}">${next.title} →</a>` : ''}</div>`;
}

export const renderMissing = () => html`${pageHead({ eyebrow: EYEBROW, title: HELP_HUB.title })}
  <div class="card"><p>ไม่พบหัวข้อนี้</p><p><a class="btn" href="${HELP_HUB.href}">← สารบัญคู่มือ</a></p></div>`;

export const renderLocked = (meta) => html`${pageHead({ eyebrow: EYEBROW, title: meta.title })}
  <div class="card" role="alert"><p>${'หัวข้อนี้สำหรับ ' + whoCanOpen(meta.cap)}</p></div>`;

let loadSeq = 0;

export async function mount(root, { params = {}, query = {} } = {}, deps = {}) {
  const {
    load = loadTopic,
    caps = () => getSession()?.caps ?? ['view.summary'],
    signedIn = () => !!getSession(),
    go = (h) => { globalThis.location.hash = h; },
  } = deps;
  const seq = ++loadSeq;
  const paint = (h) => { root.innerHTML = h.toString(); createIcons(root); };
  const key = params.topic;
  if (!key) return paint(renderHub(caps()));
  const meta = helpTopic(key);
  if (!meta) return paint(renderMissing());
  if (!has(caps(), meta.cap)) {
    if (!signedIn()) return go('#/login?returnTo=' + encodeURIComponent('#/help/' + key));
    return paint(renderLocked(meta));
  }
  paint(html`${pageHead({ eyebrow: EYEBROW, title: meta.title })}${skeletonRows(5)}`);
  let topic = null;
  try { topic = await load(key); } catch { topic = null; }
  if (seq !== loadSeq) return;
  if (!topic) return paint(html`${pageHead({ eyebrow: EYEBROW, title: meta.title })}<div class="card" role="alert"><p>โหลดคู่มือไม่สำเร็จ</p></div>`);
  paint(renderTopic(meta, topic, caps(), signedIn()));
  const card = query && query.card;
  // a plain card number, as IRIS writes it: "0", "7" (never "007")
  if (typeof card === 'string' && /^(?:0|[1-9]\d*)$/.test(card) && Number(card) < topic.pages.length) {
    const el = root.querySelector?.('#help-card-' + Number(card));
    if (el) { el.classList.add('help-card-hit'); if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'start' }); }
  }
}
