// Turns a SheetJS workbook into a plain Model so the REP parser stays pure and testable in Node.
// Model = { sheetNames: string[], sheets: { [name]: { rows: any[][], merges: {s:{r,c}, e:{r,c}}[] } } }
// rows[r][c] matches the absolute Excel position (r = 0 is row 1, c = 0 is column A); empty = null.
// An error cell (#N/A, #DIV/0!...) is its error text, never SheetJS's numeric error code (#N/A is 42), so no reader can
// take it for a number.
// Only XLSX.utils.decode_range and XLSX.utils.encode_cell are used.

export function workbookToModel(XLSX, wb) {
  // A name without a sheet object (SheetJS read with a `sheets` filter) is skipped.
  const sheetNames = wb.SheetNames.filter((n) => wb.Sheets && wb.Sheets[n]);
  const sheets = {};
  for (const name of sheetNames) {
    const ws = wb.Sheets[name];
    const rows = [];
    if (ws['!ref']) {
      const range = XLSX.utils.decode_range(ws['!ref']);
      for (let r = 0; r <= range.e.r; r++) {
        const row = new Array(range.e.c + 1);
        for (let c = 0; c <= range.e.c; c++) {
          const cell = ws[XLSX.utils.encode_cell({ r, c })];
          row[c] = !cell ? null : cell.t === 'e' ? cell.w || '#ERROR' : cell.v !== undefined ? cell.v : null;
        }
        rows.push(row);
      }
    }
    const merges = (ws['!merges'] || []).map((m) => ({ s: { r: m.s.r, c: m.s.c }, e: { r: m.e.r, c: m.e.c } }));
    sheets[name] = { rows, merges };
  }
  return { sheetNames, sheets };
}
