import { html, raw } from '../html.js';
import { createIcons } from '../icons.js';
import { cachedApi } from '../data-cache.js';
import { fmtBaht, fmtNum, fmtPct } from '../format.js';
import { getSession, getFy, hasCap } from '../session.js';
import { currentFyBE } from './home.js';
import { skeletonRows } from '../auth-ui.js';
import { pageHead } from '../ui/page.js';
import { fitStyle } from '../ui/fit.js';
import { mountIris } from '../iris/controller.js';
import { IRIS_TEXT } from '../iris/card.js';
import { dmisIrisReport } from '../iris/pages/dmis.js';

const has = (caps, c) => Array.isArray(caps) && caps.includes(c);

function actionsOf(code, caps) {
  return [
    { label: 'แดชบอร์ด →', href: `#/dmis/${code}/dashboard`, locked: false },
    { label: 'Summary', href: `#/dmis/${code}/summary`, locked: !has(caps, 'view.reports') },
    { label: 'รายบุคคล', href: `#/dmis/${code}/items`,
      locked: !has(caps, 'view.individual') || (code === 'DNAP' && !has(caps, 'dmis.dnap.individual')) },
  ];
}

// The thalassemia fund becomes three cards where it stands in the grid (funds come sorted by their `sort` setting):
// treatment (TLM, from tlm.summary, loaded on its own), then thalassemia and syphilis screening (both paid by the fund).
// NHSO sends the screening REP files as DTLM (they hold the syphilis tests done with it too). DTDT is the code the
// system was first set up with; no REP has come under it, so the cards stand in its place and it gets a card of its
// own only if it ever holds data. With neither fund in the list they go last.
export const THAL_FUND = 'DTLM';
const THAL_SEED = 'DTDT';
const TREAT = { code: 'TLM', name: 'รักษาธาลัสซีเมีย', description: 'ติดตามการเบิกและเงินชดเชยการรักษาผู้ป่วยธาลัสซีเมีย', icon: 'stethoscope' };
const SCREEN = { name: 'คัดกรองธาลัสซีเมีย', description: 'เงินชดเชยการคัดกรองธาลัสซีเมียจากกองทุน DMIS', icon: 'test-tube' };
const SYPHILIS = { name: 'คัดกรองซิฟิลิส(สามี)', description: 'เงินชดเชยการตรวจซิฟิลิส (VDRL และ TPHA) จากกองทุน DMIS', icon: 'shield-check' };
const SYPHILIS_WORD = 'ซิฟิลิส';
const THAL_WORD = 'ธาลัสซีเมีย';
const LOAD_FAILED = 'ไม่มีข้อมูลจากเซิร์ฟเวอร์';

// repData: this fiscal year has REP; the ค้างแก้, ได้คืน and REP rows follow it even when the hero has other money.
const fundCardOf = (c, caps) => ({
  code: c.code, name: c.name, description: c.description, icon: c.icon, state: 'ok', hasData: c.hasData === true,
  repData: c.hasData === true,
  repCount: c.repCount, itemCount: c.itemCount, claim: c.claim, pay: c.pay, deny: c.deny, pct: c.pct,
  openCount: c.openCount, openAmount: c.openAmount, recovered: c.recovered,
  actions: actionsOf(c.code, caps),
});

const OVERVIEW = 'OVERVIEW';
const round2 = (n) => Math.round(n * 100) / 100;

// The overview's claimed, paid and rate also count the treatment money (tlm.summary); its rows stay REP-only.
// treat: 'loading' until tlm.summary answers, 'error' when it failed, else the amounts added (null: none this year).
function overviewCardOf(c, caps, tlm, tlmError) {
  const card = fundCardOf(c, caps);
  if (tlmError) return { ...card, treat: 'error' };
  if (!tlm) return { ...card, treat: 'loading' };
  const s = tlm.stats;
  if (!s || !(s.totalRecords > 0)) return card;
  const add = { claim: Number(s.totalClaim) || 0, pay: Number(s.totalPaid) || 0 };
  const claim = round2((card.repData ? Number(card.claim) || 0 : 0) + add.claim);
  const pay = round2((card.repData ? Number(card.pay) || 0 : 0) + add.pay);
  return { ...card, hasData: true, claim, pay, pct: claim ? (pay / claim) * 100 : null, treat: add };
}

// 'loading' until tlm.summary answers, 'error' when it failed; the links work in every state.
function treatCardOf(tlm, tlmError, caps) {
  const s = tlm && tlm.stats;
  const card = { ...TREAT, state: tlmError ? 'error' : tlm ? 'ok' : 'loading', message: tlmError || '', hasData: !!s && s.totalRecords > 0,
    actions: [
      { label: 'แดชบอร์ด →', href: '#/tlm', locked: false },
      { label: 'รายชื่อผู้ป่วย', href: '#/tlm/patients', locked: !has(caps, 'view.individual') },
    ] };
  if (card.hasData) {
    Object.assign(card, { claim: s.totalClaim, pay: s.totalPaid, pct: s.claimAmountRate, patients: s.uniquePatientCount,
      errorCCount: s.errorCCount, errorCAmount: s.errorCAmount, pendingCount: s.pendingCount, pendingAmount: s.pendingAmount });
  }
  return card;
}

// The two screening cards of the fund. The syphilis figures are the fund's syphilis items (byItem of its dmis.dashboard,
// loaded on its own) and thalassemia is the rest, so the two always add up to the fund.
// Open cases and recovered money are known for the whole fund only: `shared` says so on the cards when there are any.
function screenCardsOf(c, caps, split, splitError) {
  const fund = fundCardOf(c, caps);
  const [dash, summary, items] = fund.actions;
  const card = (meta, word, over) => ({ ...fund, ...meta, shared: fund.openCount > 0 || fund.recovered > 0,
    actions: [dash, summary, { ...items, href: `${items.href}?item=${encodeURIComponent(word)}` }], ...over });
  const both = (thal, syph) => [card(SCREEN, THAL_WORD, thal), card(SYPHILIS, SYPHILIS_WORD, syph)];
  if (!fund.hasData) return both({}, {});
  if (splitError) return both({ state: 'error', message: splitError }, { state: 'error', message: splitError });
  if (!split) return both({ state: 'loading' }, { state: 'loading' });
  const rows = (split.byItem || []).filter((r) => String(r.key).includes(SYPHILIS_WORD));
  const sum = (k) => round2(rows.reduce((t, r) => t + (Number(r[k]) || 0), 0));
  const figures = (n, claim, pay, deny) => ({ hasData: n > 0, repData: n > 0, itemCount: n, claim, pay, deny, pct: claim ? (pay / claim) * 100 : null });
  const s = [sum('n'), sum('claim'), sum('pay'), sum('deny')];
  const all = [fund.itemCount, fund.claim, fund.pay, fund.deny];
  return both(figures(...all.map((v, i) => round2((Number(v) || 0) - s[i]))), figures(...s));
}

export function buildFundCards(data, caps, { filter = 'all', q = '', tlm = null, tlmError = '', split = null, splitError = '' } = {}) {
  const needle = String(q || '').trim().toLowerCase();
  const rows = (data && data.cards) || [];
  const thal = (c) => [treatCardOf(tlm, tlmError, caps), ...screenCardsOf(c, caps, split, splitError)];
  const one = (c) => (c.code === OVERVIEW ? overviewCardOf(c, caps, tlm, tlmError) : fundCardOf(c, caps));
  const group = thal(rows.find((c) => c.code === THAL_FUND) || { code: THAL_FUND });
  const slot = rows.findIndex((c) => c.code === THAL_FUND || c.code === THAL_SEED);
  const dropped = (c) => c.code === THAL_FUND || (c.code === THAL_SEED && !c.hasData && !c.openCount);
  let cards = rows.flatMap((c, i) => [...(i === slot ? group : []), ...(dropped(c) ? [] : [one(c)])]);
  if (slot < 0) cards.push(...group);
  if (needle) cards = cards.filter((c) => [c.code, c.name, c.description].some((s) => String(s ?? '').toLowerCase().includes(needle)));
  // A card still loading or failed has nothing to filter by, so it counts in "all" only.
  const withData = (c) => c.state === 'ok' && c.hasData;
  const noData = (c) => c.state === 'ok' && !c.hasData;
  const counts = { all: cards.length, has: cards.filter(withData).length, none: cards.filter(noData).length };
  if (filter === 'has') cards = cards.filter(withData);
  else if (filter === 'none') cards = cards.filter(noData);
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
  if (!c.repData && !c.openCount) return html`<strong class="fund-nil">ไม่มี</strong>`;
  return html`<strong>${fmtNum(c.openCount)} รายการ · ${fmtBaht(c.openAmount)}</strong>`;
}

const row = (label, value) => html`<div class="fund-row-kv"><dt>${label}</dt><dd>${value}</dd></div>`;
const NIL = html`<strong class="fund-nil">—</strong>`;

// Overview only: how much treatment money its figures hold, or a warning that they hold none because it failed to load.
function treatNoteHtml(c) {
  if (c.treat === 'error') return html`<p class="fund-note is-warn">ยังไม่รวมรักษาธาลัสซีเมีย (โหลดไม่สำเร็จ)</p>`;
  if (c.treat && typeof c.treat === 'object') {
    return html`<p class="fund-note"><span>รวมรักษาธาลัสซีเมีย</span> <span>เรียกเก็บ ${fmtBaht(c.treat.claim)}</span> · <span>ชดเชย ${fmtBaht(c.treat.pay)}</span></p>`;
  }
  return '';
}

function heroHtml(c) {
  if (c.treat === 'loading') return LOADING_BODY;
  if (!c.hasData) return html`<div class="fund-hero fund-hero-empty"><i data-lucide="folder"></i><span>${NO_FY}</span>${treatNoteHtml(c)}</div>`;
  const p = Number.isFinite(c.pct) ? Math.max(0, Math.min(100, c.pct)) : 0;
  return html`<div class="fund-hero">
    <div class="fund-pair">
      <div class="fund-fig"><span>เรียกเก็บ</span><strong style="${fitStyle(fmtBaht(c.claim))}">${fmtBaht(c.claim)}</strong></div>
      <div class="fund-fig"><span>ชดเชย</span><strong style="${fitStyle(fmtBaht(c.pay))}">${fmtBaht(c.pay)}</strong></div>
    </div>
    <div class="fund-bar" aria-hidden="true"><i style="width:${p.toFixed(1)}%"></i></div>
    <p class="fund-pct"><span>อัตราชดเชย</span><strong>${fmtPct(c.pct)}</strong></p>${treatNoteHtml(c)}
  </div>`;
}

function bodyHtml(c) {
  const recovered = c.repData || c.recovered > 0 ? html`<strong>${fmtBaht(c.recovered)}</strong>` : NIL;
  const rep = c.repData ? html`<strong>${fmtNum(c.repCount)} REP · ${fmtNum(c.itemCount)} รายการ</strong>` : NIL;
  const whole = c.shared ? ' (ธาลัสซีเมีย+ซิฟิลิส)' : '';
  return html`${heroHtml(c)}
  <dl class="fund-rows">${row('ค้างแก้' + whole, openLine(c))}${row('ได้คืน' + whole, recovered)}${row('REP', rep)}</dl>`;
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

function cardBodyHtml(c) {
  if (c.state === 'loading') return LOADING_BODY;
  if (c.state === 'error') return errorBodyHtml(c.message);
  return c.code === TREAT.code ? treatBodyHtml(c) : bodyHtml(c);
}

export function renderFundCards(model, { loggedIn } = {}) {
  const li = loggedIn === undefined ? !!getSession() : loggedIn;
  if (!model.cards.length) return html`<p class="muted">ไม่พบกองทุนที่ค้นหา</p>`;
  return html`${model.cards.map((c) => cardHtml(c, li, cardBodyHtml(c)))}`;
}

const FILTERS = [['all', 'ทั้งหมด'], ['has', 'มีข้อมูล'], ['none', 'ยังไม่มีข้อมูล']];

function chipsHtml(counts, filter) {
  return html`${FILTERS.map(([k, label]) =>
    html`<button type="button" class="btn chip" data-filter="${k}" aria-pressed="${k === filter ? 'true' : 'false'}">${label} ${counts[k]}</button>`)}`;
}

export async function mount(root) {
  const fy = getFy() ?? currentFyBE();
  const state = { q: '', filter: 'all', data: null, tlm: null, tlmError: '', split: null, splitError: '' };
  root.innerHTML = html`${pageHead({ eyebrow: 'Seamless For DMIS', title: `Seamless For DMIS · ปีงบ ${fy}`,
    actions: hasCap('dmis.import') ? html`<a class="btn btn-primary" href="#/dmis/import">นำเข้าไฟล์ REP</a>` : '' })}
    <section aria-labelledby="fund-h">
      <h2 id="fund-h" class="sec-head">กองทุน DMIS</h2>
      <div class="home-tools">
        <input id="dmis-q" type="search" placeholder="ค้นหากองทุน…" aria-label="ค้นหากองทุน">
        <div id="dmis-chips" class="home-chips" role="group" aria-label="กรองกองทุน"></div>
      </div>
      <div id="dmis-grid" class="home-grid" aria-busy="true">${skeletonRows(6)}</div>
    </section>`.toString();
  const iris = mountIris(root, {
    page: 'dmis', href: '#/dmis', params: () => (state.data ? { fy } : null), scopeLabel: () => 'ปีงบ ' + fy,
    asOfText: () => '', filterNote: () => (state.q.trim() !== '' || state.filter !== 'all' ? IRIS_TEXT.filterNote : ''),
    report: () => dmisIrisReport(state.data, state.tlm, state.tlmError, state),
  });
  const gridEl = root.querySelector('#dmis-grid');
  const chipsEl = root.querySelector('#dmis-chips');
  const qEl = root.querySelector('#dmis-q');
  const draw = () => {
    const caps = (getSession()?.caps) || ['view.summary'];
    const model = buildFundCards(state.data, caps, { filter: state.filter, q: state.q, tlm: state.tlm, tlmError: state.tlmError,
      split: state.split, splitError: state.splitError });
    chipsEl.innerHTML = chipsHtml(model.counts, state.filter).toString();
    gridEl.innerHTML = renderFundCards(model).toString();
    gridEl.removeAttribute('aria-busy');
    createIcons();
  };
  // Treatment numbers come from the legacy TLM sheet: loaded beside the funds, never holding them up.
  const tlmDone = cachedApi('tlm.summary', { fy })
    .then((d) => { state.tlm = d; }, (err) => { state.tlmError = (err && err.message) || LOAD_FAILED; })
    .then(() => { if (state.data) draw(); iris.scopeChanged(); });
  // The item figures that part the thalassemia fund into its two screening cards.
  const splitDone = cachedApi('dmis.dashboard', { fy, fund: THAL_FUND })
    .then((d) => { state.split = d || {}; }, (err) => { state.splitError = (err && err.message) || LOAD_FAILED; })
    .then(() => { if (state.data) draw(); iris.scopeChanged(); });
  qEl.addEventListener('input', () => { state.q = qEl.value; if (state.data) draw(); iris.scopeChanged(); });
  chipsEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    state.filter = b.dataset.filter;
    if (state.data) draw();
    iris.scopeChanged();
  });
  try {
    state.data = await cachedApi('dmis.funds', { fy });
    iris.scopeChanged();
    draw();
  } catch (err) {
    iris.scopeChanged();
    gridEl.removeAttribute('aria-busy');
    gridEl.innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${(err && err.message) || ''}</p></div>`.toString();
  }
  await Promise.all([tlmDone, splitDone]);
}
