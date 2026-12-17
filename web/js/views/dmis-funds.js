import { html, raw } from '../html.js';
import { createIcons } from '../icons.js';
import { api } from '../api.js';
import { fmtBaht, fmtNum, fmtPct } from '../format.js';
import { getSession, getFy, hasCap } from '../session.js';
import { currentFyBE } from './home.js';
import { skeletonRows } from '../auth-ui.js';
import { pageHead } from '../ui/page.js';

const has = (caps, c) => Array.isArray(caps) && caps.includes(c);

function actionsOf(code, caps) {
  return [
    { label: 'แดชบอร์ด →', href: `#/dmis/${code}/dashboard`, locked: false },
    { label: 'Summary', href: `#/dmis/${code}/summary`, locked: !has(caps, 'view.reports') },
    { label: 'รายบุคคล', href: `#/dmis/${code}/items`,
      locked: !has(caps, 'view.individual') || (code === 'DNAP' && !has(caps, 'dmis.dnap.individual')) },
  ];
}

// The thalassemia fund pays for screening: it has its own card above the grid, so the grid leaves it out.
export const THAL_FUND = 'DTDT';

const fundCardOf = (c, caps) => ({
  code: c.code, name: c.name, description: c.description, icon: c.icon, hasData: c.hasData === true,
  repCount: c.repCount, itemCount: c.itemCount, claim: c.claim, pay: c.pay, deny: c.deny, pct: c.pct,
  openCount: c.openCount, openAmount: c.openAmount, recovered: c.recovered,
  actions: actionsOf(c.code, caps),
});

export function buildFundCards(data, caps, { filter = 'all', q = '' } = {}) {
  const needle = String(q || '').trim().toLowerCase();
  let cards = ((data && data.cards) || []).filter((c) => c.code !== THAL_FUND).map((c) => fundCardOf(c, caps));
  if (needle) cards = cards.filter((c) => [c.code, c.name, c.description].some((s) => String(s ?? '').toLowerCase().includes(needle)));
  const counts = { all: cards.length, has: cards.filter((c) => c.hasData).length, none: cards.filter((c) => !c.hasData).length };
  if (filter === 'has') cards = cards.filter((c) => c.hasData);
  else if (filter === 'none') cards = cards.filter((c) => !c.hasData);
  return { counts, cards };
}

function actionHtml(a, loggedIn) {
  const icon = raw('<i data-lucide="lock"></i>');
  if (a.locked) {
    return loggedIn
      ? html`<button class="btn" type="button" disabled title="บัญชีนี้ไม่มีสิทธิ์">${icon} ${a.label}</button>`
      : html`<a class="btn" href="${'#/login?returnTo=' + encodeURIComponent(a.href)}">${icon} ${a.label}</a>`;
  }
  return html`<a class="btn btn-primary" href="${a.href}">${a.label}</a>`;
}

const NO_FY = 'ยังไม่มีข้อมูลปีงบนี้';

// ค้างแก้ is not filtered by fiscal year (spec 8.5): it shows even when the selected year has no REP, but never as a fake ฿0.
function openLine(c) {
  if (!c.hasData && !c.openCount) return html`<strong class="fund-nil">ไม่มี</strong>`;
  return html`<strong>${fmtNum(c.openCount)} รายการ · ${fmtBaht(c.openAmount)}</strong>`;
}

const row = (label, value) => html`<div class="fund-row-kv"><dt>${label}</dt><dd>${value}</dd></div>`;
const NIL = html`<strong class="fund-nil">—</strong>`;

function heroHtml(c) {
  if (!c.hasData) return html`<div class="fund-hero fund-hero-empty"><i data-lucide="folder"></i><span>${NO_FY}</span></div>`;
  const p = Number.isFinite(c.pct) ? Math.max(0, Math.min(100, c.pct)) : 0;
  return html`<div class="fund-hero">
    <div class="fund-pair">
      <div class="fund-fig"><span>เรียกเก็บ</span><strong>${fmtBaht(c.claim)}</strong></div>
      <div class="fund-fig"><span>ชดเชย</span><strong>${fmtBaht(c.pay)}</strong></div>
    </div>
    <div class="fund-bar" aria-hidden="true"><i style="width:${p.toFixed(1)}%"></i></div>
    <p class="fund-pct"><span>อัตราชดเชย</span><strong>${fmtPct(c.pct)}</strong></p>
  </div>`;
}

function bodyHtml(c) {
  const recovered = c.hasData || c.recovered > 0 ? html`<strong>${fmtBaht(c.recovered)}</strong>` : NIL;
  const rep = c.hasData ? html`<strong>${fmtNum(c.repCount)} REP · ${fmtNum(c.itemCount)} รายการ</strong>` : NIL;
  return html`${heroHtml(c)}
  <dl class="fund-rows">${row('ค้างแก้', openLine(c))}${row('ได้คืน', recovered)}${row('REP', rep)}</dl>`;
}

// Cards sit under a section heading (h2), so their titles are h3. A loading card is not greyed out.
function cardHtml(c, li, body) {
  const empty = c.state !== 'loading' && (c.state === 'error' || !c.hasData);
  return html`<article class="card home-card${empty ? ' is-empty' : ''}" data-code="${c.code}">
    <header class="home-card-head"><i data-lucide="${c.icon || 'file-check'}"></i>
      <div class="fund-title"><h3>${c.name}</h3><p class="muted home-desc" title="${c.description}">${c.description}</p></div>
      <span class="badge badge-muted">${c.code}</span></header>
    ${body}
    <footer class="home-actions">${c.actions.map((a) => actionHtml(a, li))}</footer>
  </article>`;
}

export function renderFundCards(model, { loggedIn } = {}) {
  const li = loggedIn === undefined ? !!getSession() : loggedIn;
  if (!model.cards.length) return html`<p class="muted">ไม่พบกองทุนที่ค้นหา</p>`;
  return html`${model.cards.map((c) => cardHtml(c, li, bodyHtml(c)))}`;
}

const LOAD_FAILED = 'ไม่มีข้อมูลจากเซิร์ฟเวอร์';
const TREAT = { code: 'TLM', name: 'รักษาธาลัสซีเมีย', description: 'ติดตามการเบิกและเงินชดเชยการรักษาผู้ป่วยธาลัสซีเมีย', icon: 'stethoscope' };
const SCREEN = { code: THAL_FUND, name: 'คัดกรองธาลัสซีเมีย', description: 'เงินชดเชยการคัดกรองธาลัสซีเมียจากกองทุน DMIS', icon: 'test-tube' };

// Treatment (TLM, from tlm.summary) and screening (the thalassemia fund, from dmis.funds), one card each.
// A card is 'loading' until its answer arrives and 'error' when its request failed; the links work in every state.
export function buildThalCards({ funds, fundsError, tlm, tlmError } = {}, caps) {
  const stateOf = (data, err) => (err ? 'error' : data ? 'ok' : 'loading');
  const s = tlm && tlm.stats;
  const treat = { ...TREAT, state: stateOf(tlm, tlmError), message: tlmError || '', hasData: !!s && s.totalRecords > 0,
    actions: [
      { label: 'แดชบอร์ด →', href: '#/tlm', locked: false },
      { label: 'รายชื่อผู้ป่วย', href: '#/tlm/patients', locked: !has(caps, 'view.individual') },
    ] };
  if (treat.hasData) {
    Object.assign(treat, { claim: s.totalClaim, pay: s.totalPaid, pct: s.claimAmountRate, patients: s.uniquePatientCount,
      errorCCount: s.errorCCount, errorCAmount: s.errorCAmount, pendingCount: s.pendingCount, pendingAmount: s.pendingAmount });
  }
  const fund = ((funds && funds.cards) || []).find((c) => c.code === THAL_FUND) || { code: THAL_FUND };
  const screen = { ...fundCardOf(fund, caps), ...SCREEN, state: stateOf(funds, fundsError), message: fundsError || '' };
  return [treat, screen];
}

const countLine = (n, amount) => (n ? html`<strong>${fmtNum(n)} รายการ · ${fmtBaht(amount)}</strong>` : html`<strong class="fund-nil">ไม่มี</strong>`);

function treatBodyHtml(c) {
  const v = (x) => (c.hasData ? x() : NIL);
  return html`${heroHtml(c)}
  <dl class="fund-rows">${row('ติด C', v(() => countLine(c.errorCCount, c.errorCAmount)))}${row('รอรับชดเชย', v(() => countLine(c.pendingCount, c.pendingAmount)))}${
    row('ผู้ป่วย', v(() => html`<strong>${fmtNum(c.patients)} ราย</strong>`))}</dl>`;
}

const LOADING_BODY = html`<div class="fund-hero" aria-hidden="true"><div class="skeleton" style="height:1.6rem;width:70%"></div>
  <div class="skeleton" style="height:6px"></div><div class="skeleton" style="height:1rem;width:45%"></div></div>`;

const errorBodyHtml = (message) => html`<div class="fund-hero fund-hero-empty home-error"><i data-lucide="alert-circle"></i><span>โหลดไม่สำเร็จ</span>${
  message ? html`<small>${message}</small>` : ''}</div>`;

export function renderThalCards(cards, { loggedIn } = {}) {
  const li = loggedIn === undefined ? !!getSession() : loggedIn;
  const body = (c) => {
    if (c.state === 'loading') return LOADING_BODY;
    if (c.state === 'error') return errorBodyHtml(c.message);
    return c.code === TREAT.code ? treatBodyHtml(c) : bodyHtml(c);
  };
  return html`${cards.map((c) => cardHtml(c, li, body(c)))}`;
}

const FILTERS = [['all', 'ทั้งหมด'], ['has', 'มีข้อมูล'], ['none', 'ยังไม่มีข้อมูล']];

function chipsHtml(counts, filter) {
  return html`${FILTERS.map(([k, label]) =>
    html`<button type="button" class="btn chip" data-filter="${k}" aria-pressed="${k === filter ? 'true' : 'false'}">${label} ${counts[k]}</button>`)}`;
}

export async function mount(root) {
  const fy = getFy() ?? currentFyBE();
  const state = { q: '', filter: 'all', data: null, dataError: '', tlm: null, tlmError: '' };
  root.innerHTML = html`${pageHead({ eyebrow: 'Seamless For DMIS', title: `Seamless For DMIS · ปีงบ ${fy}`,
    actions: hasCap('dmis.import') ? html`<a class="btn btn-primary" href="#/dmis/import">นำเข้าไฟล์ REP</a>` : '' })}
    <section class="page-sec" aria-labelledby="thal-h">
      <h2 id="thal-h" class="sec-head">ธาลัสซีเมีย</h2>
      <div id="thal-grid" class="home-grid"></div>
    </section>
    <section class="page-sec" aria-labelledby="fund-h">
      <h2 id="fund-h" class="sec-head">กองทุน DMIS</h2>
      <div class="home-tools">
        <input id="dmis-q" type="search" placeholder="ค้นหากองทุน…" aria-label="ค้นหากองทุน">
        <div id="dmis-chips" class="home-chips" role="group" aria-label="กรองกองทุน"></div>
      </div>
      <div id="dmis-grid" class="home-grid" aria-busy="true">${skeletonRows(6)}</div>
    </section>`.toString();
  const gridEl = root.querySelector('#dmis-grid');
  const thalEl = root.querySelector('#thal-grid');
  const chipsEl = root.querySelector('#dmis-chips');
  const qEl = root.querySelector('#dmis-q');
  const caps = () => (getSession()?.caps) || ['view.summary'];
  const draw = () => {
    const model = buildFundCards(state.data, caps(), { filter: state.filter, q: state.q });
    chipsEl.innerHTML = chipsHtml(model.counts, state.filter).toString();
    gridEl.innerHTML = renderFundCards(model).toString();
    gridEl.removeAttribute('aria-busy');
    createIcons();
  };
  const drawThal = () => {
    const cards = buildThalCards({ funds: state.data, fundsError: state.dataError, tlm: state.tlm, tlmError: state.tlmError }, caps());
    thalEl.innerHTML = renderThalCards(cards).toString();
    thalEl.toggleAttribute('aria-busy', cards.some((c) => c.state === 'loading'));
    createIcons();
  };
  const failText = (err) => (err && err.message) || LOAD_FAILED;
  drawThal();
  // Treatment numbers come from the legacy TLM sheet: loaded beside the funds, never holding them up.
  const tlmDone = api('tlm.summary', { fy }).then((d) => { state.tlm = d; }, (err) => { state.tlmError = failText(err); }).then(drawThal);
  qEl.addEventListener('input', () => { state.q = qEl.value; if (state.data) draw(); });
  chipsEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    state.filter = b.dataset.filter;
    if (state.data) draw();
  });
  try {
    state.data = await api('dmis.funds', { fy });
    draw();
  } catch (err) {
    state.dataError = failText(err);
    gridEl.removeAttribute('aria-busy');
    gridEl.innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${(err && err.message) || ''}</p></div>`.toString();
  }
  drawThal();
  await tlmDone;
}
