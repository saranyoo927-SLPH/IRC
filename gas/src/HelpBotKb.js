// IRIS help chatbot: settings (Script Properties) and the knowledge base loaded from HELPBOT_KB_URL.

const HELPBOT_OFF_TOPIC = 'IRIS ตอบได้เฉพาะวิธีใช้ระบบ IRIS และหลักเกณฑ์การเบิกจ่าย สปสช. ค่ะ';
const HELPBOT_NOT_READY = 'IRIS ยังไม่พร้อมค่ะ กรุณาลองใหม่ภายหลัง';
const HELPBOT_ROLE_OFF = 'IRIS ยังไม่เปิดให้บทบาทนี้ค่ะ';
const HELPBOT_PATIENT = 'พบข้อความที่อาจเป็นข้อมูลผู้ป่วย (เช่น HN, AN, เลขบัตร, เบอร์โทร หรือชื่อ) กรุณาลบออกก่อนถาม';
const HELPBOT_TOO_OFTEN = 'ถามบ่อยเกินไป กรุณารอสักครู่';
const HELPBOT_DAY_FULL = 'วันนี้มีการถามครบโควตาแล้ว ลองใหม่พรุ่งนี้';
const HELPBOT_KB_TTL_SEC = 3600;
const HELPBOT_KB_FILE_RE = /^[a-z0-9-]+\.json$/;

function helpbotKey_(svc) {
  const key = svc.props.get('HELPBOT_GEMINI_API_KEY') || svc.props.get('GEMINI_API_KEY');
  if (!key) throw apiError_('UPSTREAM_FAILED', AI_NOKEY);
  return key;
}

function helpbotModel_(svc) {
  const m = svc.props.get('HELPBOT_MODEL');
  return typeof m === 'string' && AI_MODEL_RE.test(m) ? m : geminiModel_(svc);
}

function helpbotRoles_(svc) {
  const out = [];
  String(svc.props.get('HELPBOT_ROLES') || '').split(',').forEach(function (r) {
    const role = r.trim().toUpperCase();
    if (ROLES.indexOf(role) !== -1 && out.indexOf(role) === -1) out.push(role);
  });
  return out.length ? out : ['ADMIN'];
}

// Properties only: meta.config must never fetch the knowledge base.
function helpbotPublicConfig_(svc) {
  if (!svc.props.get('HELPBOT_KB_URL')) return null;
  if (!svc.props.get('HELPBOT_GEMINI_API_KEY') && !svc.props.get('GEMINI_API_KEY')) return null;
  return { roles: helpbotRoles_(svc) };
}

function helpbotFetchJson_(svc, base, file) {
  if (typeof file !== 'string' || !HELPBOT_KB_FILE_RE.test(file)) throw new Error('bad file name');
  const res = svc.http.fetchText(base + file);
  if (!res || res.status !== 200) throw new Error('bad status');
  const obj = JSON.parse(String(res.text || ''));
  if (!obj || typeof obj !== 'object') throw new Error('bad json');
  return obj;
}

// A section the prompts can read: an id and a [first, last] page pair of whole numbers.
function helpbotSectionOk_(s) {
  return !!s && typeof s === 'object' && typeof s.id === 'string' && Array.isArray(s.pages) && s.pages.length === 2 &&
    Number.isInteger(s.pages[0]) && Number.isInteger(s.pages[1]);
}

function helpbotKb_(svc) {
  // The property is the off-switch: with it removed IRIS refuses at once, even while the KB is still cached.
  let base = String(svc.props.get('HELPBOT_KB_URL') || '');
  if (!base) throw apiError_('UPSTREAM_FAILED', HELPBOT_NOT_READY);
  if (base.charAt(base.length - 1) !== '/') base += '/';
  // keyed by the URL (hashed: a cache key is at most 250 characters), so a new URL loads its own KB at once
  const cacheKey = 'hb:kb:' + aiHash_(base);
  const cached = cacheGetJson_(svc, cacheKey);
  if (cached) return cached;
  let kb;
  try {
    const index = helpbotFetchJson_(svc, base, 'index.json');
    const manual = helpbotFetchJson_(svc, base, index.manual);
    if (!Array.isArray(manual.topics) || !Array.isArray(index.docs)) throw new Error('bad shape');
    const docs = index.docs.map(function (d) {
      const doc = helpbotFetchJson_(svc, base, d && d.file);
      if (!Array.isArray(doc.pages) || !Array.isArray(doc.sections) || !doc.sections.every(helpbotSectionOk_)) throw new Error('bad shape');
      return doc;
    });
    if (!index.docs.every(function (d) { return d && typeof d.label === 'string' && d.label.trim() !== ''; })) throw new Error('bad label');
    let ver = String(manual.version);
    docs.forEach(function (d) { ver += String(d.version); });
    kb = {
      version: aiHash_(ver),
      labels: index.docs.map(function (d) { return String(d.label); }),
      manual: manual,
      docs: docs,
    };
  } catch (e) {
    throw apiError_('UPSTREAM_FAILED', HELPBOT_NOT_READY);
  }
  try { cachePutJson_(svc, cacheKey, kb, HELPBOT_KB_TTL_SEC); } catch (e) { /* best effort */ }
  return kb;
}
