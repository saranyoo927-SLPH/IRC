// Shared mount for the FKPI pages (TPS, Risk Score, Unit Cost): one erp.fkpi call, one section each.
import { html } from '../html.js';
import { cachedApi } from '../data-cache.js';
import { fmtDateTimeBE, currentFyBE } from '../format.js';
import { getFy } from '../session.js';
import { barChart, lineChart, doughnutChart, chartRegistry } from '../ui/charts.js';
import { pageHead } from '../ui/page.js';
import { createIcons } from '../icons.js';
import { skeleton, errorBox, chartCard, emptyCard, specHasData } from '../fin/parts.js';
import { AMBER } from './common.js';

// Series flagged `line: true` are drawn as a dashed line over a bar chart (like the FIN plan-mean line).
const lineDataset = (s, i = 0) => ({ type: 'line', label: s.label, data: s.data, borderColor: s.color || AMBER, borderDash: s.dash || [6, 3], borderWidth: 2, pointRadius: 0, fill: false, stack: '_line' + i });

// One chart card, or the empty card when the spec has nothing to draw.
export const cardOf = (id, s) => (specHasData(s) ? chartCard(id, s.title, 'กราฟ ' + s.title) : emptyCard(s.title));

export function drawSpecs(body, specs, registry) {
  registry.destroyAll();
  for (const [id, s] of Object.entries(specs || {})) {
    const canvas = body.querySelector('#' + id);
    if (!canvas) continue;
    if (s.type === 'doughnut') {
      const d = registry.track(doughnutChart(canvas, { labels: s.labels, values: s.values, colors: s.colors }));
      if (!d) { const box = canvas.closest('.chart-box'); if (box) box.remove(); }
      continue;
    }
    const isLine = s.type === 'line';
    const bars = isLine ? s.series : s.series.filter((x) => !x.line);
    const opts = { labels: s.labels, series: bars, ...s.options };
    const chart = registry.track(isLine ? lineChart(canvas, opts) : barChart(canvas, opts));
    if (!chart) { const box = canvas.closest('.chart-box'); if (box) box.remove(); continue; }
    const extra = isLine ? [] : s.series.filter((x) => x.line);
    if (extra.length) { chart.data.datasets.push(...extra.map((x, i) => lineDataset(x, i))); chart.update(); }
  }
}

let loadSeq = 0;
const charts = chartRegistry();

// cfg = { section, route, eyebrow, title, desc, tabOf, bodyHtml(sec, tab, fy), specsOf(sec, tab) }
export async function mountFkpi(root, query, cfg) {
  charts.destroyAll();
  const fy = getFy() ?? currentFyBE();
  let tab = cfg.tabOf(query);
  root.innerHTML = html`${pageHead({ eyebrow: cfg.eyebrow, title: cfg.title, desc: `ปีงบ ${fy} · ${cfg.desc}` })}
    <p class="muted" id="fkpi-asof" aria-live="polite"></p>
    <div id="fkpi-body" aria-busy="true">${skeleton(4)}</div>`.toString();
  const body = root.querySelector('#fkpi-body');
  let sec = null;
  const draw = () => {
    body.innerHTML = cfg.bodyHtml(sec, tab, fy).toString();
    createIcons(body);
    if (sec && sec.state === 'ok') drawSpecs(body, cfg.specsOf(sec, tab), charts); else charts.destroyAll();
  };
  body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b || !sec || sec.state !== 'ok') return;
    tab = cfg.tabOf({ tab: b.getAttribute('data-tab') });
    draw();
    const again = body.querySelector(`[data-tab="${tab}"]`);
    if (again) again.focus();
    try { globalThis.history.replaceState(null, '', `#/${cfg.route}?tab=${encodeURIComponent(tab)}`); } catch { /* hash stays as is */ }
  });
  const mine = ++loadSeq;
  try {
    const { data, meta } = await cachedApi('erp.fkpi', { fy }, { withMeta: true });
    if (mine !== loadSeq) return;
    sec = data && data[cfg.section] && typeof data[cfg.section] === 'object' ? data[cfg.section] : { state: 'nodata' };
    root.querySelector('#fkpi-asof').textContent = meta && meta.cachedAt ? `แคชเมื่อ ${fmtDateTimeBE(meta.cachedAt)} น.` : '';
    body.removeAttribute('aria-busy');
    draw();
  } catch (err) {
    if (mine !== loadSeq) return;
    sec = null;
    charts.destroyAll();
    body.removeAttribute('aria-busy');
    body.innerHTML = errorBox(err && err.message).toString();
  }
}
