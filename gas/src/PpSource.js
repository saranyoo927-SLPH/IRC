function ppRowVal_(row, i) { return i >= 0 && i < row.length ? row[i] : ''; }

function ppExtractTime_(E, v) {
  const s = E.normText(v);
  if (!s) return '';
  const m = s.match(/(?:^|[ T])(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return s;
  return String(m[1]).padStart(2, '0') + ':' + m[2] + ':' + (m[3] || '00');
}

function ppHeaderIdx_(E, headers, tests, fallback) {
  if (fallback === undefined) fallback = -1;
  for (let i = 0; i < headers.length; i++) { const h = E.normText(headers[i]); if (tests.some((re) => re.test(h))) return i; }
  return fallback;
}

function ppHeaderRow_(E, rows, tests) {
  for (let r = 0; r < rows.length; r++) {
    const cells = (rows[r] || []).map((c) => E.normText(c));
    let score = 0;
    for (const re of tests) if (cells.some((v) => re.test(v))) score++;
    if (score >= Math.min(2, tests.length)) return r;
  }
  return -1;
}

function ppServiceNameFromSheet_(E, sheetName) {
  const s = E.normText(sheetName);
  const map = [
    [/เคลือบฟลูออไรด์/i, 'เคลือบฟลูออไรด์'],
    [/ทันตกรรม\s*ในเขต/i, 'ทันตกรรมในเขต'],
    [/ทันตกรรม\s*นอกเขต/i, 'ทันตกรรมนอกเขต'],
    [/ทดสอบการตั้งครรภ์/i, 'ทดสอบการตั้งครรภ์'],
    [/CAปากมดลูก|มะเร็งปากมดลูก/i, 'คัดกรองมะเร็งปากมดลูก'],
    [/วางแผนครอบครัว/i, 'วางแผนครอบครัว'],
    [/ยาเม็ดเสริมธาตุเหล็ก/i, 'ยาเม็ดเสริมธาตุเหล็ก'],
    [/HepC/i, 'ไวรัสตับอักเสบซี'],
    [/ขูดและขัดฟัน/i, 'ตรวจสุขภาพช่องปากและขัดทำความสะอาดฟัน'],
    [/Triferdine/i, 'Triferdine / ยาเสริมหลังคลอด'],
    [/ย้ายหน่วย/i, 'ย้ายหน่วยบริการ'],
    [/HDL/i, 'Total Cholesterol & HDL'],
    [/ฝากครรภ์/i, 'ฝากครรภ์'],
    [/หลังคลอด/i, 'ตรวจหลังคลอด'],
    [/ยุติการตั้งครรภ์/i, 'ยุติการตั้งครรภ์'],
    [/FPG/i, 'FPG'],
    [/HepB/i, 'ไวรัสตับอักเสบบี'],
  ];
  for (const [re, name] of map) if (re.test(s)) return name;
  return s || 'ไม่ระบุรายการ';
}

function ppExcelColumnName_(n) {
  let s = '';
  while (n > 0) { n--; s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26); }
  return s;
}

function ppTabRows_(tab, width) {
  return (tab.values || []).map((r) => (r || []).slice(0, width));
}

function ppParseServiceTabs_(E, file) {
  const all = [];
  let read = 0, skipped = 0;
  const tabsSkipped = [], warnings = [];
  for (const p of file.tabs || []) {
    if (Number(p.rowCount || 0) < 2) { skipped++; tabsSkipped.push(p.title); continue; }
    const rows = ppTabRows_(p, 52);
    const preview = rows.slice(0, 12);
    const hr = ppHeaderRow_(E, preview, [/^(vn|visit no\.?)$/i, /^hn$/i, /วันที่ตรวจ|วันที่รับบริการ/i]);
    if (hr < 0) { skipped++; tabsSkipped.push(p.title); continue; }
    const h = (rows[hr] || []).map((c) => E.normText(c));
    const m = {
      vn: ppHeaderIdx_(E, h, [/^VN$/i, /^Visit No\.?$/i]),
      hn: ppHeaderIdx_(E, h, [/^HN$/i]),
      cid: ppHeaderIdx_(E, h, [/^CID$/i, /เลขบัตร/i, /ปปช/i]),
      name: ppHeaderIdx_(E, h, [/ชื่อผู้ป่วย/i, /ชื่อ-สกุล/i, /ชื่อ.*สกุล/i]),
      date: ppHeaderIdx_(E, h, [/วันที่ตรวจ/i, /วันที่รับบริการ/i]),
      time: ppHeaderIdx_(E, h, [/^เวลา$/i, /เวลาตรวจ/i, /เวลา.*บริการ/i]),
      rep: ppHeaderIdx_(E, h, [/เลขที่หนังสือ/i, /เลขหนังสือ/i, /REP No/i, /^REP$/i]),
      seq: ppHeaderIdx_(E, h, [/^SEQ(?: NO)?$/i, /NHSO SEQ/i, /SEQ รับบริการ/i]),
      amount: ppHeaderIdx_(E, h, [/^เรียกเก็บ$/i, /ประมาณการชดเชย/i, /^ค่าใช้จ่าย$/i, /เรียกเก็บ/i]),
      detail: ppHeaderIdx_(E, h, [/ชื่อรายการ/i, /รายการย่อย/i, /รายละเอียดรายการ/i]),
    };
    if (m.hn < 0 && m.cid < 0) { skipped++; tabsSkipped.push(p.title); continue; }
    const auxStart = Math.max.apply(null, Object.values(m).filter((v) => Number.isInteger(v) && v >= 0)) + 1;
    const svc = ppServiceNameFromSheet_(E, p.title);
    for (let j = hr + 1; j < rows.length; j++) {
      const row = rows[j] || [];
      const hn = E.normHN(ppRowVal_(row, m.hn)), cid = E.normCID(ppRowVal_(row, m.cid));
      if (!hn && !cid) continue;
      const rawVN = E.normText(ppRowVal_(row, m.vn));
      const date = E.correctServiceDateByVN(E.thaiDateToISO(ppRowVal_(row, m.date)), rawVN);
      if (!date) continue;
      const detail = E.normText(ppRowVal_(row, m.detail));
      const item = detail ? svc + ' — ' + detail : svc;
      const amount = E.num(ppRowVal_(row, m.amount));
      const auxServiceText = row.slice(auxStart).map((c) => E.normText(c)).filter(Boolean).join(' | ');
      all.push({
        row: j + 1, date, time: ppExtractTime_(E, ppRowVal_(row, m.time)), hn, cid,
        name: E.normText(ppRowVal_(row, m.name)), fund_sub: svc, right_main: '', right_sub: '',
        rep_ref: E.normREP(ppRowVal_(row, m.rep)), seq: E.normText(ppRowVal_(row, m.seq)).replace(/\.0$/, ''),
        ppfs: item, items: [item], service_type: svc, source_sheet: p.title,
        claim_expected: amount > 0 ? amount : null, claim_reference: rawVN, item_detail: detail, aux_service_text: auxServiceText,
      });
    }
    read++;
  }
  if (skipped) warnings.push('service registry skipped ' + skipped + ' tabs that are not service tabs');
  return { rows: all, tabsRead: read, tabsSkipped, warnings };
}

function ppParseStatementTabs_(E, file) {
  const all = [];
  let read = 0, skipped = 0;
  const tabsSkipped = [], warnings = [], seen = new Set();
  for (const p of file.tabs || []) {
    const rowCount = Number(p.rowCount || 0), columnCount = Number(p.colCount || 0);
    if (rowCount < 2 || columnCount < 6) { skipped++; tabsSkipped.push(p.title); continue; }
    const rows = ppTabRows_(p, 42);
    const preview = rows.slice(0, 12);
    const hr = ppHeaderRow_(E, preview, [/^REP$/i, /^HN$/i, /^PID$/i]);
    if (hr < 0) { skipped++; tabsSkipped.push(p.title); continue; }
    const h1 = (rows[hr] || []).map((c) => E.normText(c)), h2 = (rows[hr + 1] || []).map((c) => E.normText(c));
    const m = {
      rep: ppHeaderIdx_(E, h1, [/^REP$/i], 0), tran: ppHeaderIdx_(E, h1, [/TRAN_ID/i], 2),
      hn: ppHeaderIdx_(E, h1, [/^HN$/i], 3), cid: ppHeaderIdx_(E, h1, [/^PID$/i, /ประชาชน/i], 5),
      name: ppHeaderIdx_(E, h1, [/ชื่อ.*สกุล/i], 6), date: ppHeaderIdx_(E, h1, [/วันเข้ารักษา/i], 7),
      right: ppHeaderIdx_(E, h1, [/MAININSCL/i], 9), total: ppHeaderIdx_(E, h1, [/ยอดชดเชยทั้งสิ้น|ยอดชดเชย$/], 37),
      source: ppHeaderIdx_(E, h1, [/แหล่งข้อมูล/i], -1), seq: ppHeaderIdx_(E, h1, [/^SEQ(?:\s*NO)?$/i, /NHSO SEQ/i], 38),
    };
    let ppIndex = 34, ppSource = 'AI';
    if (columnCount < 35) {
      const cand = [];
      for (let i = 0; i < Math.max(h1.length, h2.length); i++) {
        if (/^PP$/i.test(E.normText(h1[i])) || /^PP$/i.test(E.normText(h2[i]))) cand.push(i);
      }
      if (!cand.length) { skipped++; tabsSkipped.push(p.title); warnings.push('tab ' + p.title + ': no AI/PP column'); continue; }
      ppIndex = cand[cand.length - 1]; ppSource = ppExcelColumnName_(ppIndex + 1) + '(PP)';
    }
    for (let j = hr + 1; j < rows.length; j++) {
      const row = rows[j] || [];
      const hn = E.normHN(ppRowVal_(row, m.hn)), cid = E.normCID(ppRowVal_(row, m.cid));
      if (!hn && !cid) continue;
      const item = {
        file: file.title, sheet: p.title, type: 'normal',
        rep: E.normREP(ppRowVal_(row, m.rep)), tran: E.normText(ppRowVal_(row, m.tran)).replace(/\.0$/, ''),
        hn, cid, name: E.normText(ppRowVal_(row, m.name)), date: E.thaiDateToISO(ppRowVal_(row, m.date)),
        maininscl: E.normText(ppRowVal_(row, m.right)), pp_paid: E.num(ppRowVal_(row, ppIndex)),
        pp_col_index: ppIndex, pp_col_excel: ppIndex === 34 ? 'AI' : ppExcelColumnName_(ppIndex + 1), pp_source: ppSource,
        total_paid: E.num(ppRowVal_(row, m.total)), source: E.normText(ppRowVal_(row, m.source)),
        seq: E.normText(ppRowVal_(row, m.seq)).replace(/\.0$/, ''),
      };
      const key = [item.rep, item.tran, item.hn, item.cid, item.date, Math.round(item.pp_paid * 100), item.seq].join('|');
      if (!seen.has(key)) { seen.add(key); all.push(item); }
    }
    read++;
  }
  if (skipped) warnings.push('statement skipped ' + skipped + ' tabs that are not statement detail tabs');
  return { rows: all, tabsRead: read, tabsSkipped, warnings };
}

function ppServiceKeyBase_(r) {
  return [r.hn || 'C' + r.cid, r.date, r.time, r.claim_reference, r.service_type, r.item_detail, r.source_sheet].join('|');
}

function ppAssignServiceKeys_(rows) {
  const seen = {};
  rows.forEach((r) => {
    const base = ppServiceKeyBase_(r);
    const n = (seen[base] || 0) + 1;
    seen[base] = n;
    r._key = n > 1 ? base + '#' + n : base;
  });
  return rows;
}
