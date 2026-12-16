import { fmtBaht } from '../format.js';

// Series colours in order (Smart TB look): brand, ok, warn, bad, sky. A series may still name its own colour.
export const CHART_COLORS = ['#14776f', '#34b26a', '#ffb340', '#ff6f8b', '#5bb8d6'];
const FONT = "'IBM Plex Sans Thai', system-ui, sans-serif";
const GRID = '#e2ebea';
const INK = '#454c6b';

// Chart.js (global Chart) is loaded from the CDN; returns null when it is missing so the view can show the table only.
export function barChart(canvas, { labels, series }) {
  const C = globalThis.Chart;
  if (!C) return null;
  C.getChart(canvas)?.destroy();
  return new C(canvas, {
    type: 'bar',
    data: { labels, datasets: series.map((s, i) => ({ label: s.label, data: s.data, backgroundColor: s.color ?? CHART_COLORS[i % CHART_COLORS.length], borderRadius: 6 })) },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      font: { family: FONT },
      color: INK,
      scales: { x: { grid: { display: false }, ticks: { color: INK, font: { family: FONT } } }, y: { grid: { color: GRID }, ticks: { color: INK, font: { family: FONT } } } },
      plugins: { legend: { labels: { color: INK, font: { family: FONT } } }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${fmtBaht(c.parsed.y)}` } } },
    },
  });
}
