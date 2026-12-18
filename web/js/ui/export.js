// SheetJS (global XLSX) is loaded from the CDN by index.html; never touched at import time.
export function exportXlsx(filename, headers, rows) {
  exportXlsxSheets(filename, [{ name: 'data', headers, rows }]);
}

// One workbook, one sheet per { name, headers, rows } (names ≤ 31 characters, no []:*?/\).
export function exportXlsxSheets(filename, sheets) {
  const X = globalThis.XLSX;
  if (!X) throw new Error('ไม่พบไลบรารีส่งออก Excel');
  const wb = X.utils.book_new();
  sheets.forEach((s) => X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([s.headers, ...s.rows]), s.name));
  X.writeFile(wb, filename);
}
