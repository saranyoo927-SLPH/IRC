// How many characters wide a figure is. The markup passes it to CSS as --fit-len, and CSS shrinks a KPI figure
// (.kpi-tile .v, .fund-fig strong) just enough to fit its card on one line: a short figure keeps its full size.
// Thai vowel and tone marks above or below a letter take no width of their own.
const MARKS = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g;

export const fitLen = (text) => Math.max(1, String(text ?? '').replace(MARKS, '').length);
export const fitStyle = (text) => `--fit-len:${fitLen(text)}`;
