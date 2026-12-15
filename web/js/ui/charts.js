import { fmtBaht } from '../format.js';

// Chart.js (global Chart) is loaded from the CDN; returns null when it is missing so the view can show the table only.
export function barChart(canvas, { labels, series }) {
  const C = globalThis.Chart;
  if (!C) return null;
  C.getChart(canvas)?.destroy();
  return new C(canvas, {
    type: 'bar',
    data: { labels, datasets: series.map((s) => ({ label: s.label, data: s.data, backgroundColor: s.color })) },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${fmtBaht(c.parsed.y)}` } } },
    },
  });
}
