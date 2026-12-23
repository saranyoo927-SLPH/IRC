// Test-only in-memory SpreadsheetApp that enforces grid bounds like Google Sheets does.
export function makeSheetsStub() {
  const calls = [];
  const books = new Map();
  let seq = 0;

  function makeSheet(book, name) {
    const sh = { name, maxRows: 1000, maxCols: 26, cells: new Map(), formats: new Map(), frozen: 0 };
    const key = (r, c) => r + ',' + c;
    const check = (r, c, nr, nc, what) => {
      if (r < 1 || c < 1 || nr < 1 || nc < 1 || r + nr - 1 > sh.maxRows || c + nc - 1 > sh.maxCols) {
        throw new Error('The coordinates or dimensions of the range are invalid (' + what + ' ' + name + ' r' + r + ' c' + c + ' ' + nr + 'x' + nc + ' of ' + sh.maxRows + 'x' + sh.maxCols + ')');
      }
    };
    const used = () => {
      let lr = 0, lc = 0;
      sh.cells.forEach((v, k) => {
        if (v === '') return;
        const [r, c] = k.split(',').map(Number);
        if (r > lr) lr = r; if (c > lc) lc = c;
      });
      return { lr, lc };
    };
    const range = (r, c, nr = 1, nc = 1) => {
      check(r, c, nr, nc, 'getRange');
      return {
        setNumberFormat(f) { calls.push({ op: 'setNumberFormat', sheet: name, r, c, nr, nc, f }); for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) sh.formats.set(key(r + i, c + j), f); return this; },
        setValues(vals) {
          if (vals.length !== nr || vals.some((row) => row.length !== nc)) throw new Error('setValues dimension mismatch');
          calls.push({ op: 'setValues', sheet: name, r, c, nr, nc, formatsAt: vals.length ? sh.formats.get(key(r, c)) : undefined });
          vals.forEach((row, i) => row.forEach((v, j) => sh.cells.set(key(r + i, c + j), String(v))));
          return this;
        },
        setValue(v) { sh.cells.set(key(r, c), String(v)); return this; },
        getDisplayValues() {
          const out = [];
          for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) row.push(sh.cells.get(key(r + i, c + j)) || ''); out.push(row); }
          return out;
        },
        clearContent() { calls.push({ op: 'clearContent', sheet: name, r, c, nr, nc }); for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) sh.cells.delete(key(r + i, c + j)); return this; },
      };
    };
    Object.assign(sh, {
      getName: () => name,
      getMaxRows: () => sh.maxRows,
      getMaxColumns: () => sh.maxCols,
      getLastRow: () => used().lr,
      getLastColumn: () => used().lc,
      insertRowsAfter(after, n) { calls.push({ op: 'insertRowsAfter', sheet: name, after, n }); sh.maxRows += n; },
      insertColumnsAfter(after, n) { calls.push({ op: 'insertColumnsAfter', sheet: name, after, n }); sh.maxCols += n; },
      // Like Sheets: later rows/columns move up/left, and the non-frozen rows (or all columns) cannot all go.
      deleteRows(at, n) {
        calls.push({ op: 'deleteRows', sheet: name, at, n });
        check(at, 1, n, 1, 'deleteRows');
        if (sh.maxRows - n <= sh.frozen) throw new Error('Sorry, it is not possible to delete all non-frozen rows.');
        const moved = new Map();
        sh.cells.forEach((v, k) => { const [r, c] = k.split(',').map(Number); if (r < at) moved.set(k, v); else if (r >= at + n) moved.set(key(r - n, c), v); });
        sh.cells = moved;
        sh.maxRows -= n;
      },
      deleteColumns(at, n) {
        calls.push({ op: 'deleteColumns', sheet: name, at, n });
        check(1, at, 1, n, 'deleteColumns');
        if (sh.maxCols - n < 1) throw new Error('Sorry, it is not possible to delete all columns.');
        const moved = new Map();
        sh.cells.forEach((v, k) => { const [r, c] = k.split(',').map(Number); if (c < at) moved.set(k, v); else if (c >= at + n) moved.set(key(r, c - n), v); });
        sh.cells = moved;
        sh.maxCols -= n;
      },
      getRange: range,
      getDataRange() { const { lr, lc } = used(); return range(1, 1, Math.max(lr, 1), Math.max(lc, 1)); },
      setFrozenRows(n) { sh.frozen = n; },
    });
    return sh;
  }

  function makeBook(title) {
    const id = 'stub-' + (++seq);
    const book = { id, title, sheets: [] };
    const api = {
      getId: () => id,
      getSheets: () => book.sheets.slice(),
      getSheetByName: (n) => book.sheets.find((s) => s.name === n) || null,
      insertSheet(n) { const s = makeSheet(book, n); book.sheets.push(s); return s; },
      deleteSheet(s) {
        if (book.sheets.length < 2) throw new Error('cannot delete the only sheet');
        const i = book.sheets.indexOf(s);
        if (i === -1) throw new Error('sheet does not belong to this spreadsheet');
        book.sheets.splice(i, 1);
      },
    };
    book.sheets.push(makeSheet(book, 'Sheet1'));
    book.api = api;
    books.set(id, book);
    return book;
  }

  return {
    calls, books,
    SpreadsheetApp: {
      create: (title) => makeBook(title).api,
      openById: (id) => { const b = books.get(id); if (!b) throw new Error('no spreadsheet ' + id); return b.api; },
    },
  };
}
