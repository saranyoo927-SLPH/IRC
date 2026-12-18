import { fmtBaht } from '../format.js';

// Series colours in order (Smart TB look): brand, ok, warn, bad, sky. A series may still name its own colour.
export const CHART_COLORS = ['#14776f', '#34b26a', '#ffb340', '#ff6f8b', '#5bb8d6'];
const FONT = "'IBM Plex Sans Thai', system-ui, sans-serif";
const GRID = '#e2ebea';
const INK = '#454c6b';

// Chart.js keeps every chart in Chart.instances until destroy(); a page that redraws via innerHTML must destroy the old ones.
// track() returns its argument (null passes through), destroyAll() destroys and forgets everything tracked.
export function chartRegistry() {
  let list = [];
  return {
    track(c) { if (c) list.push(c); return c; },
    destroyAll() { const old = list; list = []; old.forEach((c) => { try { c.destroy(); } catch { /* already gone */ } }); },
  };
}

const tooltip = { callbacks: { label: (c) => `${c.dataset.label}: ${fmtBaht(c.parsed.y)}` } };
const colorOf = (s, i) => s.color ?? CHART_COLORS[i % CHART_COLORS.length];

// s.colors (bar only) = one colour per bar, replacing s.color.
// Shared look: theme font and ink, light grid on y only. `stacked` stacks both axes.
function baseOptions(stacked = false) {
  const axis = (extra) => ({ ...extra, ticks: { color: INK, font: { family: FONT } }, ...(stacked ? { stacked: true } : {}) });
  return {
    responsive: true,
    maintainAspectRatio: false,
    font: { family: FONT },
    color: INK,
    scales: { x: axis({ grid: { display: false } }), y: axis({ grid: { color: GRID } }) },
    plugins: { legend: { labels: { color: INK, font: { family: FONT } } }, tooltip },
  };
}

// Chart.js (global Chart) is loaded from the CDN; returns null when it is missing so the view can show the table only.
// horizontal: bars run sideways (value axis = x). yMax caps the value axis; yUnit (e.g. '%') suffixes ticks and tooltips
// and replaces the baht tooltip, so counts and percentages are not shown as money.
export function barChart(canvas, { labels, series, stacked = false, horizontal = false, yMax, yUnit }) {
  const C = globalThis.Chart;
  if (!C) return null;
  C.getChart(canvas)?.destroy();
  const options = baseOptions(stacked);
  const v = horizontal ? 'x' : 'y';
  if (horizontal) options.indexAxis = 'y';
  if (typeof yMax === 'number') options.scales[v].max = yMax;
  const val = (c) => (horizontal ? c.parsed.x : c.parsed.y);
  if (yUnit !== undefined) {
    options.scales[v].ticks.callback = (value) => value + yUnit;
    options.plugins.tooltip = { callbacks: { label: (c) => `${c.dataset.label}: ${val(c)}${yUnit}` } };
  } else if (horizontal) {
    options.plugins.tooltip = { callbacks: { label: (c) => `${c.dataset.label}: ${fmtBaht(val(c))}` } };
  }
  return new C(canvas, {
    type: 'bar',
    data: { labels, datasets: series.map((s, i) => ({ label: s.label, data: s.data, backgroundColor: s.colors ?? colorOf(s, i), borderRadius: 6 })) },
    options,
  });
}

// Share chart (e.g. on time vs late). Tooltip shows the plain count.
export function doughnutChart(canvas, { labels, values, colors }) {
  const C = globalThis.Chart;
  if (!C) return null;
  C.getChart(canvas)?.destroy();
  return new C(canvas, {
    type: 'doughnut',
    data: { labels, datasets: [{ data: values, backgroundColor: colors ?? CHART_COLORS, borderWidth: 2, borderColor: '#fff' }] },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      font: { family: FONT },
      color: INK,
      plugins: { legend: { position: 'bottom', labels: { color: INK, font: { family: FONT } } } },
    },
  });
}

// null in data = no point drawn there (the line breaks instead of dropping to 0). s.dash = borderDash; s.pointRadius = marker size (0 = none);
// yUnit suffixes ticks and tooltips (and replaces the baht tooltip).
export function lineChart(canvas, { labels, series, yUnit }) {
  const C = globalThis.Chart;
  if (!C) return null;
  C.getChart(canvas)?.destroy();
  const options = baseOptions();
  if (yUnit !== undefined) {
    options.scales.y.ticks.callback = (value) => value + yUnit;
    options.plugins.tooltip = { callbacks: { label: (c) => `${c.dataset.label}: ${c.parsed.y}${yUnit}` } };
  }
  return new C(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: series.map((s, i) => ({ label: s.label, data: s.data, borderColor: colorOf(s, i), backgroundColor: colorOf(s, i), spanGaps: false, tension: 0.2, ...(s.dash ? { borderDash: s.dash } : {}), ...(typeof s.pointRadius === 'number' ? { pointRadius: s.pointRadius } : {}) })),
    },
    options,
  });
}

// Half-circle gauge for a percentage (0-100, clamped). Tooltip off; the number is drawn by the view over the canvas.
export function gaugeChart(canvas, pct) {
  const C = globalThis.Chart;
  if (!C) return null;
  C.getChart(canvas)?.destroy();
  const val = Math.min(Math.max(Number(pct) || 0, 0), 100);
  return new C(canvas, {
    type: 'doughnut',
    data: { datasets: [{ data: [val, 100 - val], backgroundColor: [CHART_COLORS[1], GRID], borderWidth: 0 }] },
    options: { responsive: true, maintainAspectRatio: false, rotation: -90, circumference: 180, cutout: '75%', plugins: { tooltip: { enabled: false }, legend: { display: false } } },
  });
}
