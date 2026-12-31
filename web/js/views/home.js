import { html, raw } from '../html.js';
import { createIcons } from '../icons.js';
import { cachedApi } from '../data-cache.js';
import { MODULES, isHttpUrl } from '../nav.js';
import { LEGACY_URLS } from '../config.js';
import { fmtPct, fmtBaht, fmtNum, fmtNum2, currentFyBE } from '../format.js';
import { getSession, hasCap, getFy } from '../session.js';
import { pageHead } from '../ui/page.js';
import { fitStyle } from '../ui/fit.js';

const FALLBACK_ERROR = 'ไม่มีข้อมูลจากเซิร์ฟเวอร์';
export { currentFyBE };

function actionsOf(m, state, url, caps) {
  const has = (c) => Array.isArray(caps) && caps.includes(c);
  if (!m.live) return state === 'legacy' ? [{ label: 'ระบบเดิม ↗', href: url, external: true, locked: false }] : [];
  const out = [];
  if (m.routes.dashboard) out.push({ label: 'แดชบอร์ด →', href: m.routes.dashboard, locked: false, external: false });
  if (m.routes.summary) out.push({ label: 'สรุป', href: m.routes.summary, locked: !has('view.reports'), external: false });
  if (m.routes.individual) out.push({ label: 'รายบุคคล', href: m.routes.individual, locked: !has('view.individual'), external: false });
  return out;
}

function cardOf(m, summary, legacyUrls, caps, loadError) {
  const base = { code: m.code, title: m.title, desc: m.desc, icon: m.icon, scope: m.scope || '' };
  const url = legacyUrls && legacyUrls[m.code];
  if (!m.live) {
    const state = isHttpUrl(url) ? 'legacy' : 'soon';
    return { ...base, state, actions: actionsOf(m, state, url, caps) };
  }
  const src = summary && summary.cards && summary.cards[m.code];
  const known = src && ['ok', 'nodata', 'error'].includes(src.state);
  const state = known ? src.state : 'error';
  const card = { ...base, state, actions: actionsOf(m, state, url, caps) };
  if (state === 'ok') { card.badge = src.badge; card.metrics = Array.isArray(src.metrics) ? src.metrics : []; }
  if (state === 'error') card.message = (known && src.message) || loadError || '';
  return card;
}

// Home page sections, in page order; cards inside a section follow `codes`. This order is the home page's own:
// the sidebar groups modules by NAV_GROUPS and MODULES order instead. A module listed nowhere goes to "อื่น ๆ" last.
// A module with cardOn (see nav.js) has its card on that page (TLM: the DMIS fund overview), so it gets none here.
export const HOME_SECTIONS = [
  { key: 'overview', title: 'ภาพรวม', codes: ['EXEC'] },
  { key: 'claim', title: 'การเรียกเก็บและเงินชดเชย', codes: ['BILL', 'DMIS', 'PP'] },
  { key: 'finance', title: 'การเงินการคลัง', codes: ['FIN', 'FKPI'] },
  { key: 'ar', title: 'ลูกหนี้และชาร์ตผู้ป่วยใน', codes: ['AR', 'AROPD', 'CHART', 'CT'] },
  { key: 'inst', title: 'อุปกรณ์และอวัยวะเทียม', codes: ['INST'] },
];
const OTHER_SECTION = { key: 'other', title: 'อื่น ๆ' };
const LISTED = new Set(HOME_SECTIONS.flatMap((s) => s.codes));

function sectionsOf(cards) {
  const byCode = new Map(cards.map((c) => [c.code, c]));
  const out = HOME_SECTIONS.map((s) => ({ key: s.key, title: s.title, cards: s.codes.map((code) => byCode.get(code)).filter(Boolean) }));
  out.push({ ...OTHER_SECTION, cards: cards.filter((c) => !LISTED.has(c.code)) });
  return out.filter((s) => s.cards.length);
}

export function buildHomeModel(modules, summary, legacyUrls, caps, { filter = 'all', q = '' } = {}, loadError = '') {
  const needle = String(q || '').trim().toLowerCase();
  let cards = modules.filter((m) => !m.cardOn).map((m) => cardOf(m, summary, legacyUrls, caps, loadError));
  if (needle) cards = cards.filter((c) => [c.code, c.title, c.desc].some((s) => String(s).toLowerCase().includes(needle)));
  const counts = {
    all: cards.length,
    has: cards.filter((c) => c.state === 'ok').length,
    none: cards.filter((c) => c.state === 'nodata').length,
  };
  if (filter === 'has') cards = cards.filter((c) => c.state === 'ok');
  else if (filter === 'none') cards = cards.filter((c) => c.state === 'nodata');
  const sections = sectionsOf(cards);
  return { counts, cards: sections.flatMap((s) => s.cards), sections };
}

function oneMetric(value, unit, dp, signed) {
  if (unit === 'บาท') return fmtBaht(value);
  if (unit === '%') return signed === true && Number.isFinite(value) && value > 0 ? '+' + fmtPct(value) : fmtPct(value);
  return (dp === 2 ? fmtNum2(value) : fmtNum(value)) + (unit ? ' ' + unit : '');
}

function badgeText(b) {
  if (!b) return '';
  if (typeof b.value === 'string') return b.value + (b.unit ? ' ' + b.unit : '');
  return b.unit === '%' ? fmtPct(b.value) : fmtNum(b.value) + (b.unit ? ' ' + b.unit : '');
}

function actionHtml(a, loggedIn) {
  const icon = raw('<i data-lucide="lock"></i>');
  if (a.locked) {
    return loggedIn
      ? html`<button class="btn" type="button" disabled title="บัญชีนี้ไม่มีสิทธิ์">${icon} ${a.label}</button>`
      : html`<a class="btn" href="${'#/login?returnTo=' + encodeURIComponent(a.href)}">${icon} ${a.label}</a>`;
  }
  return a.external
    ? html`<a class="btn" href="${a.href}" target="_blank" rel="noopener">${a.label}</a>`
    : html`<a class="btn btn-primary" href="${a.href}">${a.label}</a>`;
}

const EMPTY = {
  nodata: ['folder', 'ยังไม่มีข้อมูล'],
  legacy: ['external-link', 'ระบบเดิม'],
  soon: ['wall-clock', 'เร็ว ๆ นี้'],
};

function figHtml(x) {
  const sub = x.value2 === undefined || x.value2 === null ? '' : html`<small>${oneMetric(x.value2, x.unit2, x.dp)}</small>`;
  const fig = oneMetric(x.value, x.unit, x.dp, x.signed);
  return html`<div class="fund-fig"><span>${x.label}</span><strong style="${fitStyle(fig)}">${fig}</strong>${sub}</div>`;
}

function rateHtml(b) {
  if (!b) return '';
  const isPct = b.unit === '%' && Number.isFinite(b.value);
  const p = isPct ? Math.max(0, Math.min(100, b.value)) : 0;
  return html`${isPct ? html`<div class="fund-bar" aria-hidden="true"><i style="width:${p.toFixed(1)}%"></i></div>` : ''}
    <p class="fund-pct"><span>${b.label}</span><strong>${badgeText(b)}</strong></p>`;
}

function bodyHtml(c) {
  if (c.state === 'ok') {
    return html`<div class="fund-hero">${c.scope ? html`<p class="fund-scope">${c.scope}</p>` : ''}<div class="fund-pair">${(c.metrics || []).slice(0, 2).map(figHtml)}</div>${rateHtml(c.badge)}</div>`;
  }
  if (c.state === 'error') {
    return html`<div class="fund-hero fund-hero-empty home-error"><i data-lucide="alert-circle"></i><span>โหลดไม่สำเร็จ</span>${
      c.message ? html`<small>${c.message}</small>` : ''}</div>`;
  }
  const [icon, text] = EMPTY[c.state] || EMPTY.soon;
  return html`<div class="fund-hero fund-hero-empty"><i data-lucide="${icon}"></i><span>${text}</span></div>`;
}

function cardHtml(c, loggedIn) {
  return html`<article class="card home-card${c.state === 'ok' ? '' : ' is-empty'}" data-code="${c.code}">
    <header class="home-card-head"><i data-lucide="${c.icon}"></i>
      <div class="fund-title"><h3 class="home-card-title">${c.title}</h3><p class="muted home-desc" title="${c.desc}">${c.desc}</p></div>
      <span class="badge badge-muted">${c.code}</span></header>
    ${bodyHtml(c)}
    <footer class="home-actions">${c.actions.map((a) => actionHtml(a, loggedIn))}</footer>
  </article>`;
}

export function renderHome(model, { loggedIn } = {}) {
  const li = loggedIn === undefined ? !!getSession() : loggedIn;
  if (!model.sections.length) return html`<p class="muted">ไม่พบระบบที่ค้นหา</p>`;
  return html`${model.sections.map((s) => html`<section aria-labelledby="home-sec-${s.key}"><h2 class="sec-head" id="home-sec-${s.key}">${s.title}</h2><div class="home-grid">${
    s.cards.map((c) => cardHtml(c, li))}</div></section>`)}`;
}

const SKELETON_CARD = html`<div class="card home-card" aria-hidden="true"><div class="skeleton" style="height:1.2rem;width:40%"></div>
    <div class="skeleton" style="height:1.5rem;margin:.6rem 0"></div><div class="skeleton" style="height:3rem"></div></div>`;

// The loading page in the loaded page's shape: the same section headings, one placeholder card per card, so nothing
// moves when the numbers arrive.
export function skeletonHtml(model) {
  return html`${model.sections.map((s) => html`<section><h2 class="sec-head">${s.title}</h2><div class="home-grid">${
    s.cards.map(() => SKELETON_CARD)}</div></section>`)}`;
}

const FILTERS = [['all', 'ทั้งหมด'], ['has', 'มีข้อมูล'], ['none', 'ยังไม่มีข้อมูล']];

function chipsHtml(counts, filter) {
  return html`${FILTERS.map(([k, label]) =>
    html`<button type="button" class="btn chip" data-filter="${k}" aria-pressed="${k === filter ? 'true' : 'false'}">${label} ${counts[k]}</button>`)}`;
}

export async function mount(root, { query } = {}) {
  const state = { q: (query && query.q) || '', filter: 'all', summary: null, loadError: '' };
  const modelNow = () => {
    const caps = (getSession()?.caps) || (hasCap('view.summary') ? ['view.summary'] : []);
    return buildHomeModel(MODULES, state.summary, LEGACY_URLS, caps, { filter: state.filter, q: state.q }, state.loadError);
  };
  root.innerHTML = html`${pageHead({ eyebrow: 'หน้าหลัก', title: 'Intelligent Revenue Insight System' })}
    <div id="home-banner"></div>
    <div class="home-tools">
      <input id="home-q" type="search" placeholder="ค้นหาระบบ…" aria-label="ค้นหาระบบ" value="${state.q}">
      <div id="home-chips" class="home-chips" role="group" aria-label="กรองระบบ"></div>
    </div>
    <div id="home-sections" class="home-sections" aria-busy="true">${skeletonHtml(modelNow())}</div>`.toString();
  const sectionsEl = root.querySelector('#home-sections');
  const chipsEl = root.querySelector('#home-chips');
  const qEl = root.querySelector('#home-q');
  chipsEl.innerHTML = '';

  const draw = () => {
    const model = modelNow();
    chipsEl.innerHTML = chipsHtml(model.counts, state.filter).toString();
    sectionsEl.innerHTML = renderHome(model).toString();
    sectionsEl.removeAttribute('aria-busy');
    createIcons();
  };

  qEl.addEventListener('input', () => { state.q = qEl.value; if (!sectionsEl.hasAttribute('aria-busy')) draw(); });
  chipsEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    state.filter = b.dataset.filter;
    if (!sectionsEl.hasAttribute('aria-busy')) draw();
  });

  const fy = getFy() ?? currentFyBE();
  try {
    state.summary = await cachedApi('home.summary', { fy });
  } catch (err) {
    state.loadError = (err && err.message) || FALLBACK_ERROR;
    root.querySelector('#home-banner').innerHTML = html`<div class="card error-box" role="alert">
      <strong>โหลดตัวเลขไม่สำเร็จ</strong> <span class="muted">${state.loadError}</span></div>`.toString();
  }
  draw();
}
