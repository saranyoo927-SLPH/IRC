// Server-side masking (PDPA gate). Ported from IP Dashboard maskName/maskCID.
const MASK_TITLES = ['เด็กหญิง', 'เด็กชาย', 'นางสาว', 'ด.ญ.', 'ด.ช.', 'น.ส.', 'นาง', 'นาย', 'Mrs.', 'Miss', 'Mr.', 'Ms.'];

function cleanVal_(v) {
  const s = String(v == null ? '' : v).trim();
  return (s === '' || s.toUpperCase() === '#N/A') ? '-' : s;
}

function thaiClusters_(s) {
  const out = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    const combining = c === 0x0E31 || (c >= 0x0E34 && c <= 0x0E3A) || (c >= 0x0E47 && c <= 0x0E4E);
    if (combining && out.length) out[out.length - 1] += ch; else out.push(ch);
  }
  return out;
}

function maskWord_(w) {
  const cl = thaiClusters_(w);
  if (!cl.length) return '';
  return cl.slice(0, Math.max(1, Math.min(3, cl.length - 1))).join('') + '***';
}

function maskName_(v) {
  if (cleanVal_(v) === '-') return '-';
  let s = String(v).trim().replace(/\s+/g, ' ');
  if (s.includes('*')) return s;
  let title = '';
  for (const t of MASK_TITLES) {
    if (s.startsWith(t)) { title = t; s = s.slice(t.length).trim(); break; }
  }
  return [title].concat(s.split(' ').filter(Boolean).map(maskWord_)).filter(Boolean).join(' ');
}

function maskCid_(v) {
  if (cleanVal_(v) === '-') return '-';
  const s = String(v).trim();
  if (s.includes('*') && !/\d{5,}/.test(s)) return s;
  const d = s.replace(/\D/g, '');
  if (!d) return '-';
  if (d.length < 8) return '*'.repeat(d.length);
  return d.slice(0, 3) + '*'.repeat(d.length - 7) + d.slice(-4);
}

function maskHn_(v) {
  if (cleanVal_(v) === '-') return '-';
  const s = String(v).trim();
  if (s.length <= 4) return '*'.repeat(s.length);
  return s.slice(0, 2) + '*'.repeat(s.length - 4) + s.slice(-2);
}

function thaiToArabic_(s) {
  return String(s).replace(/[\u0E50-\u0E59]/g, function (c) { return String(c.charCodeAt(0) - 0x0E50); });
}

function maskId_(v) {
  if (cleanVal_(v) === '-') return '-';
  const s = thaiToArabic_(String(v).trim());
  const compact = s.replace(/[\s.\-\u2010-\u2015_\/]/g, '');
  if (/^\d{13}$/.test(compact)) return maskCid_(compact);
  const total = (s.match(/\d/g) || []).length;
  if (total > 0) {
    let seen = 0;
    return s.replace(/\d/g, function (d) { seen++; return total - seen < 3 && total > 3 ? d : '*'; });
  }
  if (s.length <= 6) return '*'.repeat(s.length);
  return s.slice(0, 3) + '*'.repeat(s.length - 6) + s.slice(-3);
}

function maskIdsInText_(s) {
  return thaiToArabic_(s).replace(/\d(?:[\s.\-\u2010-\u2015_\/]*\d){12}/g, function (m) {
    return maskCid_(m.replace(/\D/g, ''));
  });
}

function maskPerson_(rec, fields, ctx) {
  const out = Object.assign({}, rec);
  if (ctx && ctx.unmasked) return out;
  const f = fields || {};
  if (f.name && f.name in out) out[f.name] = maskName_(out[f.name]);
  if (f.cid && f.cid in out) out[f.cid] = maskCid_(out[f.cid]);
  if (f.id && f.id in out) out[f.id] = maskId_(out[f.id]);
  if (f.hn && f.hn in out && !can_(ctx && ctx.role, 'view.hn')) out[f.hn] = maskHn_(out[f.hn]);
  return out;
}
