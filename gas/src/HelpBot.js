// IRIS help.ask: the one action that sends a user's own words to Gemini. Order matters: shape, role, patient guard,
// key + knowledge base, cache, quota, route call, answer call. The question and the answer text are never logged,
// audited or cached under a readable key (the cache key holds only a hash).

const HELPBOT_Q_MAX = 500;
const HELPBOT_HIST_ITEMS_MAX = 6;
const HELPBOT_HIST_TEXT_MAX = 1500;
const HELPBOT_ANS_TTL_SEC = 3600;

// One document: "ในคู่มือและ<label>"; several: "ในคู่มือ <label> <label> และ<label>" (one "และ", before the last).
function helpbotNotFound_(kb) {
  const labels = kb.labels;
  const where = labels.length < 2 ? 'คู่มือ' + (labels.length ? 'และ' + labels[0] : '')
    : 'คู่มือ ' + labels.slice(0, -1).join(' ') + ' และ' + labels[labels.length - 1];
  return 'IRIS ไม่พบเรื่องนี้ใน' + where + ' ค่ะ ลองถามให้เจาะจงขึ้น หรือติดต่อผู้ดูแลระบบนะคะ';
}

// Topic keys and section ids kept beside a cached answer (never any text of the user's), for the audit of a cache hit.
function helpbotIds_(v) {
  return Array.isArray(v) ? v.filter(function (x) { return typeof x === 'string'; }) : [];
}

function helpbotParams_(params) {
  const p = params || {};
  if (typeof p.question !== 'string') throw apiError_('INVALID_INPUT', 'คำถามไม่ถูกต้อง');
  const question = p.question.trim();
  if (question.length < 1 || question.length > HELPBOT_Q_MAX) throw apiError_('INVALID_INPUT', 'คำถามไม่ถูกต้อง');
  const history = p.history === undefined || p.history === null ? [] : p.history;
  if (!Array.isArray(history) || history.length > HELPBOT_HIST_ITEMS_MAX) throw apiError_('INVALID_INPUT', 'ประวัติสนทนาไม่ถูกต้อง');
  history.forEach(function (m) {
    if (!m || typeof m !== 'object' || (m.role !== 'user' && m.role !== 'bot') ||
        typeof m.text !== 'string' || m.text.length > HELPBOT_HIST_TEXT_MAX) {
      throw apiError_('INVALID_INPUT', 'ประวัติสนทนาไม่ถูกต้อง');
    }
  });
  return { question: question, history: history };
}

function helpbotDone_(svc, ctx, res, chosen) {
  audit_(svc, ctx, 'help.ask', 'help', '-', {
    found: res.found === true,
    topics: chosen ? chosen.topics : [],
    sections: chosen ? chosen.sections : [],
    cached: res.cached === true,
  });
  return res;
}

function helpbotAsk_(params, ctx, svc) {
  const inp = helpbotParams_(params);
  const question = inp.question;
  if (helpbotRoles_(svc).indexOf(ctx.role) === -1) throw apiError_('FORBIDDEN', HELPBOT_ROLE_OFF);
  let blocked = helpbotHasPatientData_(question);
  inp.history.forEach(function (m) { if (m.role === 'user' && helpbotHasPatientData_(m.text)) blocked = true; });
  if (blocked) {
    // A failed audit (busy lock, Sheets error) must not turn the refusal into CONFLICT or INTERNAL.
    try { audit_(svc, ctx, 'help.ask', 'help', '-', { blocked: 'patient' }); } catch (e) { console.error('helpbot audit failed: ' + (e && e.name)); }
    throw apiError_('INVALID_INPUT', HELPBOT_PATIENT);
  }
  const history = inp.history.map(function (m) {
    return { role: m.role, text: m.role === 'bot' ? helpbotScrubBotText_(m.text) : m.text };
  });
  const key = helpbotKey_(svc);
  const kb = helpbotKb_(svc);

  let cacheKey = null;
  if (history.length === 0) {
    cacheKey = 'hb:ans:' + aiHash_(ctx.role + '|' + kb.version + '|' + question.toLowerCase().replace(/\s+/g, ' '));
    const hit = cacheGetJson_(svc, cacheKey);
    if (hit && typeof hit === 'object' && typeof hit.answer === 'string') {
      return helpbotDone_(svc, ctx, { found: hit.found === true, answer: hit.answer, sources: Array.isArray(hit.sources) ? hit.sources : [], cached: true },
        { topics: helpbotIds_(hit.topics), sections: helpbotIds_(hit.sections) });
    }
  }
  helpbotThrottle_(svc, ctx);

  const finish = function (found, answer, sources, chosen, picked) {
    const res = { found: found, answer: answer, sources: sources, cached: false };
    if (cacheKey) {
      const ids = { found: found, answer: answer, sources: sources, topics: chosen.topics, sections: chosen.sections };
      try { cachePutJson_(svc, cacheKey, ids, HELPBOT_ANS_TTL_SEC); } catch (e) { /* best effort */ }
    }
    if (ctx.role === 'ADMIN' && picked) res.picked = picked;
    return helpbotDone_(svc, ctx, res, chosen);
  };

  const visible = helpbotVisibleTopics_(kb.manual, ctx.caps);
  const model = helpbotModel_(svc);
  const r1 = geminiCall_(svc, helpbotRoutePrompt_(visible, kb.docs, history, question),
    { temperature: 0, maxOutputTokens: 4096, responseMimeType: 'application/json' }, { key: key, model: model });
  const route = helpbotRouteNormalize_(aiJsonParse_(r1.text), visible, kb.docs);
  if (!route) throw apiError_('UPSTREAM_FAILED', AI_FAILED);
  if (route.offTopic) return finish(false, HELPBOT_OFF_TOPIC, [], { topics: [], sections: [] }, null);
  // nothing picked: an admin still sees the (empty) pick, so the trial can tell it from an answer not found in the pages
  if (!route.topics.length && !route.sections.length) return finish(false, helpbotNotFound_(kb), [], { topics: [], sections: [] }, { topics: [], sections: [] });

  const topics = visible.filter(function (t) { return route.topics.indexOf(t.key) !== -1; });
  const pages = [];
  const ranges = [];
  const seen = {};
  const secTitles = [];
  kb.docs.forEach(function (doc) {
    doc.sections.forEach(function (s) {
      if (route.sections.indexOf(s.id) === -1) return;
      secTitles.push(s.title);
      ranges.push({ doc: doc.id, from: s.pages[0], to: s.pages[1] });
      doc.pages.forEach(function (pg) {
        const id = doc.id + ':' + pg.n;
        if (pg.n < s.pages[0] || pg.n > s.pages[1] || seen[id] || typeof pg.text !== 'string' || pg.text.trim() === '') return;
        seen[id] = true;
        pages.push({ doc: doc.id, label: doc.label, n: pg.n, text: pg.text });
      });
    });
  });
  const chosen = { topics: route.topics.slice(), sections: route.sections.slice() };
  const picked = { topics: topics.map(function (t) { return t.title; }), sections: secTitles };

  const r2 = geminiCall_(svc, helpbotAnswerPrompt_(HELPBOT_ROLE_TH[ctx.role] || '', topics, pages, history, question),
    { temperature: 0.2, maxOutputTokens: 4096, responseMimeType: 'application/json' }, { key: key, model: model });
  const ans = helpbotAnswerNormalize_(aiJsonParse_(r2.text), topics, ranges);
  if (!ans) throw apiError_('UPSTREAM_FAILED', AI_FAILED);
  if (!ans.found) return finish(false, helpbotNotFound_(kb), [], chosen, picked);

  const sources = [];
  ans.sources.forEach(function (s) {
    if (s.kind === 'manual') {
      const t = topics.filter(function (x) { return x.key === s.topic; })[0];
      const c = t && t.cards.filter(function (x) { return x.i === s.card; })[0];
      if (!c) return;
      const src = { kind: 'manual', label: 'คู่มือ ' + t.title + ' › ' + c.title, href: '#/help/' + t.key + '?card=' + c.i };
      if (c.href) src.page = c.href;
      sources.push(src);
    } else {
      const d = kb.docs.filter(function (x) { return x.id === s.doc; })[0];
      if (!d) return;
      sources.push({ kind: 'criteria', label: d.label + ' หน้า ' + s.from + (s.to > s.from ? '–' + s.to : '') });
    }
  });
  return finish(true, ans.answer, sources, chosen, picked);
}
