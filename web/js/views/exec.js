// #/exec: executive overview. One erp.exec call; all decisions live in exec/model.js and exec/ai.js.
import { html } from '../html.js';
import { api } from '../api.js';
import { fmtDateTimeBE, currentFyBE } from '../format.js';
import { getSession, hasCap, getFy } from '../session.js';
import { pageHead } from '../ui/page.js';
import { chartRegistry } from '../ui/charts.js';
import { createIcons } from '../icons.js';
import { skeleton, errorBox } from '../fin/parts.js';
import { drawSpecs } from '../fkpi/page.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { secOf, usableCount, execTiles, planfinCard, financeCard, tpsCard, riskCard, ucCards, execChartSpecs, strategyRows, topProjectRows } from '../exec/model.js';
import { execCardHtml, execChartsHtml, strategyListHtml, topListHtml } from '../exec/parts.js';
import { aiResultHtml, aiCardHtml } from '../exec/ai.js';

let loadSeq = 0;
const charts = chartRegistry();
const label = (t) => html`<h2 class="exec-label">${t}</h2>`;

function bodyHtml(d, fy, specs) {
  const ucs = ucCards(secOf(d, 'uc'), fy);
  const stratSec = secOf(d, 'kpi');
  const budgetSec = secOf(d, 'budget');
  return html`${label('ตัวชี้วัดหลัก')}<div class="kpi-grid">${execTiles(d, fy).map(tlmKpiTileHtml)}</div>
    ${label('สรุปผู้บริหาร')}<div class="exec-grid">${[planfinCard(secOf(d, 'planfin'), fy), financeCard(secOf(d, 'fin'), fy), tpsCard(secOf(d, 'tps'), fy), riskCard(secOf(d, 'risk'), fy)].map(execCardHtml)}</div>
    ${label('Unit Cost — OPD และ IPD')}<div class="exec-grid">${ucs.map(execCardHtml)}</div>
    ${label('กราฟสรุป')}${execChartsHtml(specs, secOf(d, 'smt'), fy)}
    ${strategyListHtml(strategyRows(stratSec), stratSec, fy)}${topListHtml(topProjectRows(budgetSec), budgetSec, fy)}
    ${aiCardHtml({ session: getSession(), canReports: hasCap('view.reports'), usable: usableCount(d, fy) })}`;
}

export async function mount(root, { query } = {}) { // eslint-disable-line no-unused-vars
  const fy = getFy() ?? currentFyBE();
  const mine = ++loadSeq;
  charts.destroyAll();
  root.innerHTML = html`${pageHead({ eyebrow: 'ภาพรวม', title: 'ภาพรวมผู้บริหาร', desc: `ปีงบ ${fy} · รายรับ แผนการเงิน ตัวชี้วัด และงบโครงการ` })}
    <p class="muted" id="exec-asof" aria-live="polite"></p>
    <div id="exec-body" aria-busy="true">${skeleton(3)}</div>`.toString();
  const body = root.querySelector('#exec-body');
  try {
    const { data, meta } = await api('erp.exec', { fy }, { withMeta: true });
    if (mine !== loadSeq) return;
    const d = data && typeof data === 'object' ? data : {};
    root.querySelector('#exec-asof').textContent = meta && meta.cachedAt ? `แคชเมื่อ ${fmtDateTimeBE(meta.cachedAt)} น.` : '';
    body.removeAttribute('aria-busy');
    const specs = execChartSpecs(d);
    body.innerHTML = bodyHtml(d, fy, specs).toString();
    createIcons(root);
    if (mine !== loadSeq || !root.isConnected) return;
    drawSpecs(body, specs, charts);
    wireAi(root, mine, fy);
  } catch (err) {
    if (mine !== loadSeq) return;
    body.removeAttribute('aria-busy');
    body.innerHTML = errorBox(err && err.message).toString();
  }
}

function wireAi(root, mine, fy) {
  const go = root.querySelector('#ai-go');
  if (!go) return;
  const status = root.querySelector('#ai-status');
  const out = root.querySelector('#ai-out');
  let aiBusy = false;
  go.addEventListener('click', async () => {
    if (aiBusy) return;
    aiBusy = true;
    go.disabled = true;
    out.innerHTML = '';
    status.textContent = 'กำลังให้ AI วิเคราะห์… (อาจใช้เวลา 10–40 วินาที)';
    try {
      const res = await api('erp.ai', { kind: 'execAnalysis', fy });
      if (mine !== loadSeq) return;
      out.innerHTML = aiResultHtml(res, { at: new Date().toISOString() }).toString(); // every value inside is escaped by `html`
      status.textContent = '';
    } catch (err) {
      if (mine !== loadSeq) return;
      status.textContent = (err && err.message) || 'AI วิเคราะห์ไม่สำเร็จ';
    } finally {
      aiBusy = false;
      go.disabled = false;
    }
  });
}
