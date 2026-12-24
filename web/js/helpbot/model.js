// IRIS, the help chatbot: the rules the chat panel (panel.js) follows, with no DOM.
// A conversation is a list of turns in order: { role: 'user', text } followed by its reply { role: 'bot', text }
// ({ role: 'bot', error: true, text } when the backend refused or failed).

export const Q_MAX = 500; // the backend refuses longer questions
const HISTORY_ITEMS = 6;
const HISTORY_TEXT = 1500;
const FALLBACK_LABELS = ['หลักเกณฑ์การเบิกจ่าย สปสช.'];

export const EXAMPLES = ['นำเข้า REP OPD ยังไง', 'ตรวจ FPG เบิก PP ได้ปีละกี่ครั้ง', 'ดูลูกหนี้คงเหลือสะสมทุกปีงบยังไง'];

// The button shows when meta.config's helpbot.roles holds the signed-in user's role.
export function canUseHelpbot(config, session) {
  const roles = config?.helpbot?.roles;
  const role = session?.user?.role;
  return Array.isArray(roles) && typeof role === 'string' && roles.includes(role);
}

// The history help.ask takes: the last 6 entries of the question/answer pairs that succeeded, each cut to 1,500
// characters. A failed turn (and its question) and a question still waiting for its answer are left out.
export function historyFor(messages) {
  const list = Array.isArray(messages) ? messages : [];
  const out = [];
  for (let i = 0; i + 1 < list.length; i++) {
    const q = list[i];
    const a = list[i + 1];
    if (q?.role !== 'user' || a?.role !== 'bot' || a.error) continue;
    out.push({ role: 'user', text: String(q.text ?? '').slice(0, HISTORY_TEXT) }, { role: 'bot', text: String(a.text ?? '').slice(0, HISTORY_TEXT) });
    i += 1;
  }
  return out.slice(-HISTORY_ITEMS);
}

// The document labels in kb/index.json, or null when it has none.
export function labelsOf(index) {
  const docs = Array.isArray(index?.docs) ? index.docs : [];
  const labels = docs.map((d) => (typeof d?.label === 'string' ? d.label.trim() : '')).filter(Boolean);
  return labels.length ? labels : null;
}

export function greetingText(labels) {
  const list = Array.isArray(labels) && labels.length ? labels : FALLBACK_LABELS;
  return 'สวัสดีค่ะ ไอริสเองค่ะ 👋 ถามวิธีใช้ระบบ IRIS หรือ' + list.join(' และ ') + ' ได้เลยนะคะ';
}

// The admin's line under an answer: the manual topics and criteria sections step 1 picked.
export function pickedLine(picked) {
  const names = (k) => (Array.isArray(picked?.[k]) ? picked[k].filter((x) => typeof x === 'string') : []);
  const all = [...names('topics'), ...names('sections')];
  return 'เรื่องที่เลือก: ' + (all.length ? all.join(', ') : '(ไม่มี)'); // nothing picked: the first step found no topic
}
