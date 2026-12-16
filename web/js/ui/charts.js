import { fmtBaht } from '../format.js';

// Series colours in order (Smart TB look): brand, ok, warn, bad, sky. A series may still name its own colour.
export const CHART_COLORS = ['#14776f', '#34b26a', '#ffb340', '#ff6f8b', '#5bb8d6'];
const FONT = "'IBM Plex Sans Thai', system-ui, sans-serif";
const GRID = '#e2ebea';
const INK = '#454c6b';

const tooltip = { callbacks: { label: (c) => `${c.dataset.label}: ${fmtBaht(c.parsed.y)}` } };
const colorOf = (s, i) => s.color ?? CHART_COLORS[i % CHART_COLORS.length];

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
export function barChart(canvas, { labels, series, stacked = false }) {
  const C = globalThis.Chart;
  if (!C) return null;
  C.getChart(canvas)?.destroy();
  return new C(canvas, {
    type: 'bar',
    data: { labels, datasets: series.map((s, i) => ({ label: s.label, data: s.data, backgroundColor: colorOf(s, i), borderRadius: 6 })) },
    options: baseOptions(stacked),
  });
}

// null in data = no point drawn there (the line breaks instead of dropping to 0).
export function lineChart(canvas, { labels, series }) {
  const C = globalThis.Chart;
  if (!C) return null;
  C.getChart(canvas)?.destroy();
  return new C(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: series.map((s, i) => ({ label: s.label, data: s.data, borderColor: colorOf(s, i), backgroundColor: colorOf(s, i), spanGaps: false, tension: 0.2 })),
    },
    options: baseOptions(),
  });
}
