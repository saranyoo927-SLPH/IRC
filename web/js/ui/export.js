// SheetJS (global XLSX) is loaded from the CDN by index.html; never touched at import time.
export function exportXlsx(filename, headers, rows) {
  const X = globalThis.XLSX;
  if (!X) throw new Error('ไม่พบไลบรารีส่งออก Excel');
  const ws = X.utils.aoa_to_sheet([headers, ...rows]);
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, ws, 'data');
  X.writeFile(wb, filename);
}
