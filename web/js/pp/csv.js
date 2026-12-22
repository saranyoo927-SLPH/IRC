// CSV for Excel: UTF-8 BOM, CRLF line ends, RFC 4180 quoting. null/undefined become empty.
const cell = (v) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// A text cell that starts with = + - @ (or a tab or carriage return before one) can run as a formula when the file
// is opened in a spreadsheet: it gets a leading quote. Numbers and other values pass through.
export const safeCell = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

export function toCsv(headers, rows) {
  return '\uFEFF' + [headers, ...rows].map((r) => r.map(cell).join(',') + '\r\n').join('');
}

export function downloadCsv(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
