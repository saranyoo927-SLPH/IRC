// Shared constants and formatters for the FKPI pages. Pure: no DOM, no chart library.
export const GREEN = '#10b981';
export const AMBER = '#f59e0b';
export const RED = '#ef4444';
export const INDIGO = '#6366f1';
export const SLATE = '#94a3b8';
export const BENCH = 'rgba(245,158,11,.35)';
export const OTHER = 'rgba(99,102,241,.4)';
export const ST_COLOR = { ok: GREEN, warn: AMBER, bad: RED, info: SLATE, none: SLATE };

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
// Up to 2 decimals, Thai digit grouping; a missing value is a dash, never 0.
export const fmtVal = (v) => (isNum(v) ? v.toLocaleString('th-TH', { maximumFractionDigits: 2 }) : '—');
export const fmtInt = (v) => (isNum(v) ? v.toLocaleString('th-TH', { maximumFractionDigits: 0 }) : '—');
