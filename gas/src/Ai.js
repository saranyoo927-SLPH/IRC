// Hub-side Gemini. The key lives in a Script Property and travels only in a header. BILL/EXEC prompts are built here from
// whitelisted summary data. The one exception is IRIS (help.ask, HelpBot.js): a user's own question reaches Gemini, guarded
// by the patient-data check, the answer-source check, role limits and quotas.

const AI_DEFAULT_MODEL = 'gemini-2.5-flash';
const AI_MODEL_RE = /^[a-z0-9][a-z0-9.-]{2,59}$/;
const AI_TEXT_MAX = 20000;
const AI_CACHE_TTL_SEC = 600;
const AI_NOKEY = 'ยังไม่ได้ตั้งค่า AI กรุณาติดต่อผู้ดูแลระบบ';
const AI_BUSY = 'AI ไม่ว่างชั่วคราว กรุณาลองใหม่ภายหลัง';
const AI_FAILED = 'AI ตอบไม่สำเร็จ';
const AI_TRUNC_NOTE = '\n\n[หมายเหตุ: รายงานยาวเกินกำหนด ข้อความอาจไม่ครบ]';
const AI_MODES = ['summary', 'detailed', 'compare'];

function geminiModel_(svc) {
  const m = svc.props.get('GEMINI_MODEL');
  return typeof m === 'string' && AI_MODEL_RE.test(m) ? m : AI_DEFAULT_MODEL;
}

function geminiKey_(svc) {
  const key = svc.props.get('GEMINI_API_KEY');
  if (!key) throw apiError_('UPSTREAM_FAILED', AI_NOKEY);
  return key;
}

// Shared Gemini call; gen is merged over the default generationConfig. Never relays Gemini's own text or error:
// every failure becomes one of the fixed Thai messages.
function geminiCall_(svc, prompt, gen, opt) {
  const key = (opt && opt.key) || geminiKey_(svc);
  const model = (opt && opt.model) || geminiModel_(svc);
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent';
  const body = {
    contents: [{ role: 'user', parts: [{ text: String(prompt) }] }],
    generationConfig: { temperature: 0.4, topP: 0.95, maxOutputTokens: 8192 },
  };
  Object.keys(gen || {}).forEach(function (k) { body.generationConfig[k] = gen[k]; });
  // 2.5 flash counts thinking tokens against maxOutputTokens; pro rejects a zero budget, so only flash gets it.
  if (/^gemini-2\.5-flash/.test(model)) body.generationConfig.thinkingConfig = { thinkingBudget: 0 };
  let res;
  try {
    res = svc.http.postJson(url, body, { 'x-goog-api-key': key });
  } catch (e) {
    throw apiError_('UPSTREAM_FAILED', AI_FAILED);
  }
  if (res && (res.status === 429 || res.status === 503)) throw apiError_('UPSTREAM_FAILED', AI_BUSY);
  if (!res || res.status !== 200) throw apiError_('UPSTREAM_FAILED', AI_FAILED);
  let text = '';
  let truncated = false;
  try {
    const cand = JSON.parse(String(res.text || '')).candidates[0];
    truncated = cand.finishReason === 'MAX_TOKENS';
    const parts = cand.content.parts;
    parts.forEach(function (p) { if (p && typeof p.text === 'string') text += p.text; });
  } catch (e) {
    throw apiError_('UPSTREAM_FAILED', AI_FAILED);
  }
  if (text.trim() === '') throw apiError_('UPSTREAM_FAILED', AI_FAILED);
  return { text: text, truncated: truncated };
}

function geminiGenerate_(svc, prompt) {
  const r = geminiCall_(svc, prompt);
  const text = r.text.slice(0, AI_TEXT_MAX);
  return r.truncated ? text + AI_TRUNC_NOTE : text;
}

// The sections of the legacy collectNHSOData; pivot, pivotMap and quality are never sent.
function billAiData_(data) {
  const d = data || {};
  const out = {};
  if (d.smt) {
    out.smt = {
      summary: d.smt.summary,
      byFund: (d.smt.byFund || []).map(function (f) { return { name: f.name, totalAmt: f.totalAmt, totalNet: f.totalNet, records: f.records }; }),
      byMonth: d.smt.byMonth,
    };
  }
  ['op', 'ip', 'anc', 'telemed', 'kidney', 'hcDrug', 'otherFunds'].forEach(function (k) {
    if (d[k]) out[k] = { summary: d[k].summary, months: d[k].months };
  });
  ['ktpClaim', 'mophClaim'].forEach(function (k) {
    if (d[k]) out[k] = { summary: d[k].summary, items: d[k].items };
  });
  ['opFixed', 'ipSum', 'ofc', 'lgo', 'rh'].forEach(function (k) {
    if (d[k]) out[k] = d[k];
  });
  if (d.nhso) out.note = 'ค่า null คือยังไม่มีข้อมูล ไม่ใช่ศูนย์ ห้ามเขียนว่าเป็น 0 และยอดรวมไม่รวมค่านั้น ค่าฝากครรภ์ (anc*) รวมค่า LAB แล้ว';
  return out;
}

function billAiPrompt_(fy, mode, aiData) {
  let base = 'คุณเป็นนักวิเคราะห์การเงินของโรงพยาบาลเสลภูมิ จังหวัดร้อยเอ็ด ปีงบประมาณ ' + fy + ' (ข้อมูลตั้งแต่ ต.ค. ถึงเดือนล่าสุดที่มีในข้อมูล)\n\nข้อมูลการเรียกเก็บชดเชยค่าบริการทางการแพทย์ (NHSO Billing):\n';
  base += JSON.stringify(aiData, null, 0) + '\n\n';
  if (mode === 'summary') {
    return base + 'จงเขียนรายงานสรุปผู้บริหาร (Executive Summary) แบบ bullet-point ภาษาไทย ครอบคลุม:\n1. ภาพรวม: ยอด SMT รวม, จำนวนกองทุน, แนวโน้มรายเดือน\n2. กองทุนที่มียอดสูงสุด 3 อันดับ\n3. จุดสังเกต/ความผิดปกติ\n4. ข้อเสนอแนะสำหรับผู้บริหาร\nความยาว 1-2 หน้า A4 ใช้ภาษาราชการกึ่งทางการ';
  }
  if (mode === 'detailed') {
    return base + 'จงเขียนรายงานผู้บริหารแบบเต็ม ภาษาไทย ครอบคลุมทั้ง 13 หมวด:\n1.ภาพรวม SMT 2.OP ผู้ป่วยนอก 3.IP ผู้ป่วยใน 4.หญิงตั้งครรภ์ ANC 5.KTP-Claim 6.Telemedicine 7.ไตวาย 8.HC-Drug 9.DMHT 10.OFC 11.LGO 12.กองทุนอื่นๆ 13.สรุปประเด็นสำคัญ\nแต่ละหมวดระบุ: ยอดสะสม, แนวโน้มรายเดือน, จุดสังเกต, ข้อเสนอแนะ\nรูปแบบ bullet-point headings ไม่ใช้ตาราง ภาษาราชการกึ่งทางการ';
  }
  if (mode !== 'compare') throw apiError_('INVALID_INPUT');
  return base + 'จงวิเคราะห์เปรียบเทียบรายเดือน (ต.ค.' + String(fy - 1).slice(-2) + ' ถึงเดือนล่าสุดที่มีข้อมูล) ภาษาไทย:\n1. เปรียบเทียบยอด SMT รายเดือน หาแนวโน้ม\n2. กองทุนที่เติบโตมากที่สุด vs ลดลงมากที่สุด\n3. วิเคราะห์ seasonal pattern\n4. พยากรณ์แนวโน้ม 3 เดือนข้างหน้า\n5. ข้อเสนอแนะเชิงกลยุทธ์\nใช้ bullet-point ภาษาราชการกึ่งทางการ';
}

// Only the fixed kind/mode/fy are read from the request; anything else the caller sends is ignored.
function aiErp_(params, ctx, svc) {
  const p = params || {};
  if (p.kind === 'execAnalysis') return execAiErp_(p, ctx, svc);
  if (p.kind === 'dashAnalysis') return dashAiErp_(p, ctx, svc);
  if (p.kind !== 'billReport') throw apiError_('INVALID_INPUT');
  if (typeof p.mode !== 'string' || AI_MODES.indexOf(p.mode) === -1) throw apiError_('INVALID_INPUT');
  const fy = billParseFy_(svc, p.fy);
  geminiKey_(svc);
  const loaded = billLoad_(svc, fy);
  // The prompt names the year the data belongs to; the cache stays keyed on the requested year.
  const dataFy = typeof loaded.fyReturned === 'number' ? loaded.fyReturned : fy;
  // The upstream timestamp changes only when its data does; fetchedAt changes with every 5-minute refetch.
  const nhso = loaded.data.nhso; // served from the saved versions: the stamp is the version and the sheet's own stamp
  const stamp = nhso ? 'n' + nhso.version + '-' + (nhso.sheetAt || 'none') : typeof loaded.data.timestamp === 'string' && loaded.data.timestamp !== '' ? loaded.data.timestamp : loaded.fetchedAt;
  const cacheKey = 'ai:bill:' + fy + ':' + p.mode + ':' + String(stamp).replace(/[^A-Za-z0-9._+-]/g, '_').slice(0, 40);
  let out = cacheGetJson_(svc, cacheKey);
  if (!(out && typeof out.text === 'string')) {
    const text = geminiGenerate_(svc, billAiPrompt_(dataFy, p.mode, billAiData_(loaded.data)));
    out = { text: text, model: geminiModel_(svc) };
    try { cachePutJson_(svc, cacheKey, out, AI_CACHE_TTL_SEC); } catch (e) { /* caching is best effort */ }
  }
  audit_(svc, ctx, 'view.reports', 'ai', '-', { kind: 'billReport', mode: p.mode, fy: fy });
  return { text: out.text, model: out.model };
}
