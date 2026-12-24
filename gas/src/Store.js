// Real Google Sheets adapter for svc.store(db). Pure helper sheetCell_ is unit-tested in Node.

// String value for a cell; a leading = + - @ gets an apostrophe so Sheets never treats it as a formula.
function sheetCell_(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

// Inverse of sheetCell_: drops the escape apostrophe if Sheets kept it literally.
function sheetValue_(s) {
  return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
}

// 0-based index of the first row whose keyCol display value (escape apostrophe removed) equals key, else -1.
function findRowIndex_(displayValues, keyCol, key) {
  const want = String(key);
  for (let i = 0; i < displayValues.length; i++) {
    if (sheetValue_(String(displayValues[i][keyCol])) === want) return i;
  }
  return -1;
}

// Text matrix for a sheet header: one row per object, cells escaped by sheetCell_, missing keys blank.
function rowsToValues_(head, rows) {
  return rows.map(function (r) {
    return head.map(function (h) { return sheetCell_(r[h]); });
  });
}

// Adds a sheet with header, '@' text format on the whole grid and frozen row 1.
// A new sheet has 26 columns, so it is widened first when the schema is wider. fit: the grid is cut to the schema
// width and to the header plus one row (Sheets keeps at least one row below the frozen one).
function createSheetWithHeader_(ss, name, columns, fit) {
  const sh = ss.insertSheet(name);
  if (columns.length > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), columns.length - sh.getMaxColumns());
  if (fit) fitSheet_(sh, columns.length, 2);
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).setNumberFormat('@');
  sh.getRange(1, 1, 1, columns.length).setValues([columns]);
  sh.setFrozenRows(1);
  return sh;
}

// Deletes the rows below `rows` and the columns right of `cols` (both at least 1).
function fitSheet_(sh, cols, rows) {
  if (sh.getMaxColumns() > cols) sh.deleteColumns(cols + 1, sh.getMaxColumns() - cols);
  if (sh.getMaxRows() > rows) sh.deleteRows(rows + 1, sh.getMaxRows() - rows);
}

// opts.fit (opt-in, the PP result slots): sheets are kept at their schema width and writeAll deletes the rows below
// the data, so sheets rewritten on every run hold no empty grid against the file's cell limit.
function makeSheetStore_(spreadsheetId, opts) {
  const fit = !!(opts && opts.fit);
  const ss = SpreadsheetApp.openById(spreadsheetId);
  function sheet_(name) {
    const sh = ss.getSheetByName(name);
    if (!sh) throw new Error('missing sheet: ' + name);
    return sh;
  }
  function header_(sh) {
    return sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(String);
  }
  return {
    read: function (name) {
      const sh = sheet_(name);
      const values = sh.getDataRange().getDisplayValues();
      if (values.length < 2) return [];
      const head = values[0];
      const out = [];
      for (let i = 1; i < values.length; i++) {
        const row = values[i];
        let empty = true;
        for (let c = 0; c < row.length; c++) if (row[c] !== '') { empty = false; break; }
        if (empty) continue;
        const o = {};
        for (let c = 0; c < head.length; c++) o[head[c]] = row[c] === undefined ? '' : sheetValue_(String(row[c]));
        out.push(o);
      }
      return out;
    },
    append: function (name, rows) {
      if (!rows || rows.length === 0) return;
      const sh = sheet_(name);
      const head = header_(sh);
      const data = rowsToValues_(head, rows);
      const start = sh.getLastRow() + 1;
      const need = start + data.length - 1 - sh.getMaxRows();
      if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need);
      const range = sh.getRange(start, 1, data.length, head.length);
      range.setNumberFormat('@');
      range.setValues(data);
    },
    writeAll: function (name, rows) {
      const sh = sheet_(name);
      const head = header_(sh);
      const data = rowsToValues_(head, rows || []);
      const oldLast = sh.getLastRow();
      if (data.length > 0) {
        const need = 1 + data.length - sh.getMaxRows();
        if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need);
        const range = sh.getRange(2, 1, data.length, head.length);
        range.setNumberFormat('@');
        range.setValues(data);
      }
      const from = 2 + data.length;
      if (oldLast >= from) sh.getRange(from, 1, oldLast - from + 1, head.length).clearContent();
      if (fit) fitSheet_(sh, head.length, Math.max(2, 1 + data.length));
    },
    // Makes the sheet with `columns` as its header when it is missing; returns whether it made one. An existing sheet
    // keeps its header, unless opts.exactHeader (a sheet rewritten whole on every write, such as a PP slot) and its
    // header is not exactly `columns`: it is then deleted, with its rows, and made again.
    ensureSheet: function (name, columns, opts) {
      const sh = ss.getSheetByName(name);
      if (sh) {
        if (!(opts && opts.exactHeader)) return false;
        const head = sh.getLastColumn() > 0 ? header_(sh) : [];
        if (head.length === columns.length && head.every(function (h, i) { return h === columns[i]; })) return false;
        ss.deleteSheet(sh);
      }
      createSheetWithHeader_(ss, name, columns, fit);
      return true;
    },
    cellCount: function () {
      return ss.getSheets().reduce(function (sum, sh) { return sum + sh.getMaxRows() * sh.getMaxColumns(); }, 0);
    },
    update: function (name, keyCol, key, patch) {
      const sh = sheet_(name);
      const head = header_(sh);
      const keyIdx = head.indexOf(keyCol);
      if (keyIdx === -1) throw new Error('missing column: ' + keyCol);
      const last = sh.getLastRow();
      if (last < 2) return false;
      const keys = sh.getRange(2, keyIdx + 1, last - 1, 1).getDisplayValues();
      const i = findRowIndex_(keys, 0, key);
      if (i === -1) return false;
      const rowNum = i + 2;
      Object.keys(patch).forEach(function (col) {
        const idx = head.indexOf(col);
        if (idx !== -1) sh.getRange(rowNum, idx + 1).setValue(sheetCell_(patch[col]));
      });
      return true;
    },
    // Patches the first row per key in one read and one setValues per touched column. Returns keys found.
    patchMany: function (name, keyCol, patches) {
      const sh = sheet_(name);
      const values = sh.getDataRange().getDisplayValues();
      if (values.length < 2) return 0;
      const head = values[0].map(String);
      const keyIdx = head.indexOf(keyCol);
      if (keyIdx === -1) throw new Error('missing column: ' + keyCol);
      const rowOf = {};
      for (let i = 1; i < values.length; i++) {
        const k = sheetValue_(String(values[i][keyIdx]));
        if (Object.prototype.hasOwnProperty.call(patches, k) && !Object.prototype.hasOwnProperty.call(rowOf, k)) rowOf[k] = i;
      }
      const keys = Object.keys(rowOf);
      if (keys.length === 0) return 0;
      const touched = {};
      keys.forEach(function (k) {
        Object.keys(patches[k]).forEach(function (col) {
          if (head.indexOf(col) !== -1) touched[col] = true;
        });
      });
      Object.keys(touched).forEach(function (col) {
        const idx = head.indexOf(col);
        const column = [];
        for (let i = 1; i < values.length; i++) column.push([sheetCell_(sheetValue_(String(values[i][idx] === undefined ? '' : values[i][idx])))]);
        keys.forEach(function (k) {
          if (Object.prototype.hasOwnProperty.call(patches[k], col)) column[rowOf[k] - 1][0] = sheetCell_(patches[k][col]);
        });
        const range = sh.getRange(2, idx + 1, column.length, 1);
        range.setNumberFormat('@');
        range.setValues(column);
      });
      return keys.length;
    },
  };
}
