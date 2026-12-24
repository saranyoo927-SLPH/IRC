// CT Scan tracking store: the IRC-CT spreadsheet, its version number and the name normalisers.

// The IRC-CT store; before setup() has made it, every ct.* action answers INTERNAL (apiError_ message below).
function ctStore_(svc) {
  if (!ctInstalled_(svc)) throw apiError_('INTERNAL', 'ยังไม่ได้ติดตั้งส่วน CT Scan กรุณารัน setup อีกครั้ง');
  return svc.store('ct');
}

function ctInstalled_(svc) {
  return !!svc.props.get('CT_SPREADSHEET_ID');
}

function ctVersion_(svc) {
  return svc.props.get('CT_VER') || '0';
}

// Called once per action that changes CT data; read caches key on this number.
function ctBumpVersion_(svc) {
  const next = String((parseInt(ctVersion_(svc), 10) || 0) + 1);
  svc.props.set('CT_VER', next);
  return next;
}

// Names compare after inner whitespace collapses to one space and the ends are trimmed (like arNormRight_).
function ctNorm_(s) {
  return String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim();
}

// HN compare without leading zeros ('0' stays '0').
function ctNormHn_(s) {
  const t = ctNorm_(s).replace(/^0+/, '');
  return t === '' && ctNorm_(s) !== '' ? '0' : t;
}

// Every data sheet of IRC-CT, read once.
function ctReadAll_(svc) {
  const st = ctStore_(svc);
  return {
    orders: st.read('ORDERS'),
    legacy: st.read('LEGACY'),
    episodes: st.read('EPISODES'),
    rights: st.read('RIGHTS'),
    costs: st.read('COSTS'),
    sync: st.read('SYNC'),
  };
}

function ctEnsureNightlyTriggers_(log) {
  ensureDailyTriggers_('ctNightlySync', CONFIG.CT_NIGHTLY_HOURS, 'CT_NIGHTLY_HOURS_INSTALLED', 'ดึงเงินชดเชย CT', log);
}
