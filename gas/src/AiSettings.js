// Admin settings for the hub-side Gemini: set, test and clear the key and model. The key lives in Script Properties and
// is never returned; only its last 4 characters are shown.

const AI_KEY_RE = /^[A-Za-z0-9_-]{20,100}$/;
const AI_SETTINGS_MODELS = ['gemini-2.5-flash', 'gemini-2.5-pro'];
const AI_KEY_BAD = 'รูปแบบคีย์ไม่ถูกต้อง';
const AI_MODEL_BAD = 'ชื่อรุ่นไม่ถูกต้อง';
const AI_TEST_COOL_KEY = 'ai:test:cool';
const AI_TEST_COOL_SEC = 10;

function adminAiState_(svc) {
  const key = svc.props.get('GEMINI_API_KEY');
  const has = typeof key === 'string' && key !== '';
  return {
    hasKey: has,
    keyTail: has ? key.slice(-4) : '',
    setAt: has ? (svc.props.get('AI_KEY_SET_AT') || null) : null,
    setBy: has ? (svc.props.get('AI_KEY_SET_BY') || null) : null,
    model: geminiModel_(svc),
    defaultModel: AI_DEFAULT_MODEL,
    models: AI_SETTINGS_MODELS.slice(),
  };
}

function adminAiGet_(params, ctx, svc) {
  return adminAiState_(svc);
}

function adminAiSave_(params, ctx, svc) {
  const p = params || {};
  let key = null;
  if (p.key !== undefined && p.key !== null) {
    if (typeof p.key !== 'string') throw apiError_('INVALID_INPUT', AI_KEY_BAD);
    const k = p.key.trim();
    if (k !== '') {
      if (!AI_KEY_RE.test(k)) throw apiError_('INVALID_INPUT', AI_KEY_BAD);
      key = k;
    }
  }
  let model; // undefined = leave as is, '' = back to default
  if (p.model !== undefined && p.model !== null) {
    if (typeof p.model !== 'string') throw apiError_('INVALID_INPUT', AI_MODEL_BAD);
    const m = p.model.trim();
    if (m === '' || m === AI_DEFAULT_MODEL) model = '';
    else if (AI_MODEL_RE.test(m)) model = m;
    else throw apiError_('INVALID_INPUT', AI_MODEL_BAD);
  }
  return svc.lock.withLock(function () {
    if (key !== null) {
      svc.props.set('GEMINI_API_KEY', key);
      svc.props.set('AI_KEY_SET_AT', svc.clock.nowIso());
      svc.props.set('AI_KEY_SET_BY', ctx && ctx.user ? ctx.user.username : '-');
    }
    if (model === '') svc.props.remove('GEMINI_MODEL');
    else if (model !== undefined) svc.props.set('GEMINI_MODEL', model);
    audit_(svc, ctx, 'ai.settings.save', 'admin', '-', { keyChanged: key !== null, model: geminiModel_(svc) });
    return adminAiState_(svc);
  });
}

function adminAiClear_(params, ctx, svc) {
  return svc.lock.withLock(function () {
    ['GEMINI_API_KEY', 'AI_KEY_SET_AT', 'AI_KEY_SET_BY'].forEach(function (k) { svc.props.remove(k); });
    audit_(svc, ctx, 'ai.settings.clear', 'admin', '-', {});
    return adminAiState_(svc);
  });
}

function adminAiTest_(params, ctx, svc) {
  if (cacheGetJson_(svc, AI_TEST_COOL_KEY)) throw apiError_('CONFLICT', AI_TOO_OFTEN);
  try { cachePutJson_(svc, AI_TEST_COOL_KEY, { t: 1 }, AI_TEST_COOL_SEC); } catch (e) { /* best effort */ }
  let out;
  try {
    geminiGenerate_(svc, 'ตอบว่า OK เท่านั้น');
    out = { ok: true, message: 'AI ใช้งานได้ (รุ่น ' + geminiModel_(svc) + ')' };
  } catch (e) {
    out = { ok: false, message: isApiError_(e) ? e.apiMessage : AI_FAILED };
  }
  audit_(svc, ctx, 'ai.settings.test', 'admin', '-', { ok: out.ok });
  return out;
}
