import { html } from './html.js';
import { createIcons } from './icons.js';
import { bus } from './bus.js';
import { api } from './api.js';
import { startRouter, matchRoute, parseHash } from './router.js';
import { renderShell, refreshShell, setShellConfig, getContentEl } from './shell.js';
import { getFy, unmaskRemainingSec } from './session.js';
import { confirmSession } from './boot.js';
import { beginView, enableDataCache } from './data-cache.js';
import { showDataNote } from './ui/data-note.js';

// One line per page. `view` loads a module exporting `async function mount(root, {params, query})`.
const ROUTES = [
  { pattern: 'login', view: () => import('./views/login.js') },
  { pattern: 'account', view: () => import('./views/account.js') },
  { pattern: 'tlm', view: () => import('./views/tlm-dashboard.js') },
  { pattern: 'tlm/patients', view: () => import('./views/tlm-patients.js') },
  { pattern: 'ar', view: () => import('./views/ar-dashboard.js') },
  { pattern: 'ar/OPD', view: () => import('./views/ar-opd-dashboard.js') },
  { pattern: 'ar/:reg/cases', view: () => import('./views/ar-cases.js') },
  { pattern: 'ar/OPD/setup', view: () => import('./views/ar-opd-setup-all.js') },
  { pattern: 'ar/:reg/setup', view: () => import('./views/ar-setup.js') },
  { pattern: 'ar/:reg/rep', view: () => import('./views/ar-rep.js') },
  { pattern: 'ar/:reg/receipts', view: () => import('./views/ar-receipts.js') },
  { pattern: 'ar/:reg/reports', view: () => import('./views/ar-reports.js') },
  { pattern: 'ar/settings', view: () => import('./views/ar-settings.js') },
  { pattern: 'ar/:reg/settings', view: () => import('./views/ar-settings.js') },
  { pattern: 'import', view: () => import('./views/import-hub.js') },
  { pattern: 'chart', view: () => import('./views/chart-dashboard.js') },
  { pattern: 'chart/patients', view: () => import('./views/chart-patients.js') },
  { pattern: 'chart/report', view: () => import('./views/chart-report.js') },
  { pattern: 'ct', view: () => import('./views/ct-dashboard.js') },
  { pattern: 'ct/items', view: () => import('./views/ct-items.js') },
  { pattern: 'ct/import', view: () => import('./views/ct-import.js') },
  { pattern: 'ct/settings', view: () => import('./views/ct-settings.js') },
  { pattern: 'bill', view: () => import('./views/bill-dashboard.js') },
  { pattern: 'bill/detail', view: () => import('./views/bill-detail.js') },
  { pattern: 'bill/report', view: () => import('./views/bill-report.js') },
  { pattern: 'bill/nhso', view: () => import('./views/bill-nhso.js') },
  { pattern: 'exec', view: () => import('./views/exec.js') },
  { pattern: 'fin', view: () => import('./views/fin-dashboard.js') },
  { pattern: 'fin/planfin', view: () => import('./views/fin-planfin.js') },
  { pattern: 'fkpi', view: () => import('./views/fkpi-tps.js') },
  { pattern: 'fkpi/risk', view: () => import('./views/fkpi-risk.js') },
  { pattern: 'fkpi/unitcost', view: () => import('./views/fkpi-unitcost.js') },
  { pattern: 'pp', view: () => import('./views/pp-dashboard.js') },
  { pattern: 'pp/work', view: () => import('./views/pp-work.js') },
  { pattern: 'pp/audit', view: () => import('./views/pp-audit.js') },
  { pattern: 'pp/settings', view: () => import('./views/pp-settings.js') },
  { pattern: 'inst', view: () => import('./views/inst-dashboard.js') },
  { pattern: 'inst/table', view: () => import('./views/inst-table.js') },
  { pattern: 'inst/calc', view: () => import('./views/inst-calc.js') },
  { pattern: 'inst/verify', view: () => import('./views/inst-verify.js') },
  { pattern: 'inst/audit', view: () => import('./views/inst-audit.js') },
  { pattern: 'inst/report', view: () => import('./views/inst-report.js') },
  { pattern: 'inst/sync', view: () => import('./views/inst-sync.js') },
  { pattern: 'dmis', view: () => import('./views/dmis-funds.js') },
  { pattern: 'dmis/compare', view: () => import('./views/dmis-compare.js') },
  { pattern: 'dmis/cases', view: () => import('./views/dmis-cases.js') },
  { pattern: 'dmis/import', view: () => import('./views/dmis-import.js') },
  { pattern: 'dmis/settings', view: () => import('./views/dmis-settings.js') },
  { pattern: 'dmis/guide', view: () => import('./views/dmis-guide.js') },
  { pattern: 'dmis/:fund/dashboard', view: () => import('./views/dmis-dashboard.js') },
  { pattern: 'dmis/:fund/summary', view: () => import('./views/dmis-summary.js') },
  { pattern: 'dmis/:fund/items', view: () => import('./views/dmis-items.js') },
  { pattern: 'admin/users', view: () => import('./views/admin-users.js') },
  { pattern: 'admin/audit', view: () => import('./views/admin-audit.js') },
  { pattern: 'admin/ai', view: () => import('./views/admin-ai.js') },
  { pattern: 'help', view: () => import('./views/help.js') },
  { pattern: 'help/:topic', view: () => import('./views/help.js') },
  { pattern: '', view: () => import('./views/home.js') },
];

const NOT_FOUND = { mount: (root) => { root.innerHTML = '<div class="card"><h1>ไม่พบหน้านี้</h1><p><a href="#/">กลับหน้าแรก</a></p></div>'; } };

let current = null; // last parsed location, for re-mounting
let touched = false; // the user has clicked or typed in the page since it was mounted

function errorBox(err) {
  const detail = err && err.name === 'ApiError' && err.message ? html`<p class="muted">${err.message}</p>` : '';
  return html`<div class="card error-box" role="alert"><h2>โหลดหน้านี้ไม่สำเร็จ</h2>${detail}</div>`.toString();
}

async function mountRoute(loc, { afterCheck = false } = {}) {
  current = loc;
  touched = false;
  beginView({ afterCheck });
  showDataNote(null, reloadPage);
  const content = getContentEl();
  const box = document.createElement('div'); // fresh node: a stale async mount writes into a detached one
  box.className = 'view';
  content.replaceChildren(box);
  const hit = matchRoute(ROUTES, loc.path);
  try {
    const mod = hit ? await hit.route.view() : NOT_FOUND;
    await mod.mount(box, { params: hit ? hit.params : {}, query: loc.query });
  } catch (err) {
    box.innerHTML = errorBox(err);
  }
  createIcons();
}

const here = () => parseHash(globalThis.location.hash);
function reloadPage() { mountRoute(here()); }

// Newer figures than the stored ones on the page: shown at once while the user has only looked at the page; after a
// click or a key press the page is left alone (filters, open tables) and the note offers them.
async function onDataState(state) {
  if (state.status !== 'changed' || touched) { showDataNote(state, reloadPage); return; }
  const y = globalThis.scrollY;
  const loc = here();
  await mountRoute(loc, { afterCheck: true });
  if (!touched && current === loc) globalThis.scrollTo(0, y);
}

function start() {
  enableDataCache();
  renderShell(document.getElementById('app')); // the stored session; the year list from the device's date
  // All re-mount triggers go through one microtask-coalesced scheduler.
  let queued = false;
  const scheduleRemount = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; if (current) reloadPage(); });
  };
  let lastUnmasked = unmaskRemainingSec() > 0;
  bus.addEventListener('unmask-changed', () => {
    const now = unmaskRemainingSec() > 0;
    if (now === lastUnmasked) return; // only a masked/unmasked flip changes what a view shows
    lastUnmasked = now;
    scheduleRemount();
  });
  bus.addEventListener('fy-changed', scheduleRemount);
  bus.addEventListener('data-state', (e) => onDataState(e.detail));
  for (const type of ['pointerdown', 'keydown', 'input', 'change']) getContentEl().addEventListener(type, () => { touched = true; });
  startRouter((loc) => mountRoute(loc));

  // The page above does not wait for these two; it is mounted again only when one of them proves it wrong.
  api('meta.config').then((c) => {
    const fy = getFy();
    setShellConfig(c);
    refreshShell();
    if (getFy() !== fy) scheduleRemount();
  }, () => { /* the shell already runs on the device's date */ });
  confirmSession().then((wrong) => { if (wrong) { refreshShell(); scheduleRemount(); } });
}

start();
