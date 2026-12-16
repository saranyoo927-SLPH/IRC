import { fmtBaht } from '../format.js';

const tooltip = { callbacks: { label: (c) => `${c.dataset.label}: ${fmtBaht(c.parsed.y)}` } };

// Chart.js (global Chart) is loaded from the CDN; returns null when it is missing so the view can show the table only.
export function barChart(canvas, { labels, series, stacked = false }) {
  const C = globalThis.Chart;
  if (!C) return null;
  C.getChart(canvas)?.destroy();
  const options = { responsive: true, maintainAspectRatio: false, plugins: { tooltip } };
  if (stacked) options.scales = { x: { stacked: true }, y: { stacked: true } };
  return new C(canvas, {
    type: 'bar',
    data: { labels, datasets: series.map((s) => ({ label: s.label, data: s.data, backgroundColor: s.color })) },
    options,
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
      datasets: series.map((s) => ({ label: s.label, data: s.data, borderColor: s.color, backgroundColor: s.color, spanGaps: false, tension: 0.2 })),
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { tooltip } },
  });
}
