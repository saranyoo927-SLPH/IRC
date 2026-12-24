// CT Scan tracking: pull the compensation of each admission / visit from the AR registers (spec 6.5).
// Everything is read outside the script lock; only the final writes take it (lockedStore_).

const CT_SYNC_BUSY_KEY = 'ct:sync:busy';
const CT_SYNC_BUSY_TTL = 360;

// VN 'yymmddhhmmss' (yy = B.E. two digits, same rule as vnDateTime in web/js/ar/opd-map.js) -> the AR visit base, or null.
function ctVnVisitBase_(hn, vn) {
  const s = ctNorm_(vn);
  if (!/^\d{12}$/.test(s)) return null;
  const y = 2500 + Number(s.slice(0, 2)) - 543;
  const mo = Number(s.slice(2, 4));
  const d = Number(s.slice(4, 6));
  const hh = Number(s.slice(6, 8));
  const mi = Number(s.slice(8, 10));
  const ss = Number(s.slice(10, 12));
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  if (hh > 23 || mi > 59 || ss > 59) return null;
  const p2 = function (n) { return (n < 10 ? '0' : '') + n; };
  return ctNormHn_(hn) + '|' + y + '-' + p2(mo) + '-' + p2(d) + '|' + p2(hh) + p2(mi);
}

// rows = every CASES row of one case (one AN, or one OPD visit). Same total rule as ArReport.
function ctArFigures_(rows) {
  const main = rows.filter(function (c) { return c.kind === 'MAIN'; })[0];
  let comp = 0;
  let cr = 0;
  let prb = 0;
  rows.forEach(function (c) {
    comp += Number(c.comp) || 0;
    if (c.kind === 'CR') cr += Number(c.setup_amount) || 0;
    else if (c.kind === 'PRB') prb += Number(c.setup_amount) || 0;
  });
  let total;
  if (!main) total = cr + prb;
  else if (main.gross_amount !== '' && main.gross_amount !== undefined) total = Number(main.gross_amount) || 0;
  else total = (Number(main.setup_amount) || 0) + cr + prb;
  return { has_rep: !!main && main.refs !== '', comp: arRound2_(comp), total: arRound2_(total) };
}

// Groups of one register: { base, rows, hn, an, date }.
function ctArGroups_(cases) {
  const byBase = Object.create(null);
  const out = [];
  cases.forEach(function (c) {
    const b = arBaseOf_(c.case_key);
    if (!byBase[b]) { byBase[b] = { base: b, rows: [], hn: '', an: '', date: '' }; out.push(byBase[b]); }
    const g = byBase[b];
    g.rows.push(c);
    if (g.an === '') g.an = ctNorm_(c.an);
    if (g.hn === '') g.hn = ctNormHn_(c.hn);
    if (g.date === '') g.date = ctNorm_(c.admit_date);
  });
  return out;
}

function ctPushTo_(idx, key, hit) {
  if (!idx[key]) idx[key] = [];
  idx[key].push(hit);
}

// Three indexes over the OPD registers searched: visit base (HN without leading zeros), AN, and HN|admit date.
function ctOpdIndex_() {
  return { visit: Object.create(null), an: Object.create(null), hnDate: Object.create(null) };
}

function ctOpdIndexAdd_(ix, reg, groups) {
  groups.forEach(function (g) {
    const hit = { reg: reg, group: g };
    const parts = g.base.split('|');
    if (AR_VISIT_RE.test(g.base)) ctPushTo_(ix.visit, ctNormHn_(parts[0]) + '|' + parts[1] + '|' + parts[2], hit);
    if (g.an !== '') ctPushTo_(ix.an, g.an, hit);
    if (g.hn !== '' && g.date !== '') ctPushTo_(ix.hnDate, g.hn + '|' + g.date, hit);
  });
}

// ep = { ep_key, hn, date }; steps in turn, one hit uses it, several -> ambiguous, none -> next step.
function ctMatchOp_(ix, ep) {
  const vb = ctVnVisitBase_(ep.hn, ep.ep_key);
  const steps = [
    ['vn', vb === null ? [] : ix.visit[vb] || []],
    ['an', ix.an[ctNorm_(ep.ep_key)] || []],
    ['hn_date', ix.hnDate[ctNormHn_(ep.hn) + '|' + ep.date] || []],
  ];
  for (let i = 0; i < steps.length; i++) {
    const hits = steps[i][1];
    if (hits.length === 1) return { match: steps[i][0], hit: hits[0] };
    if (hits.length > 1) return { match: 'ambiguous', hit: null };
  }
  return { match: 'none', hit: null };
}

// One entry per ep_key of ORDERS: type, HN, and the date and right of its first item.
function ctSyncEpisodes_(orders) {
  const byKey = Object.create(null);
  const out = [];
  orders.forEach(function (o) {
    const e = byKey[o.ep_key];
    if (!e) {
      const n = { ep_key: o.ep_key, type: o.type, hn: o.hn, date: o.ct_date, time: o.ct_time, right: o.right_name };
      byKey[o.ep_key] = n;
      out.push(n);
    } else if (o.ct_date + ' ' + o.ct_time < e.date + ' ' + e.time) {
      e.date = o.ct_date; e.time = o.ct_time; e.right = o.right_name;
    }
  });
  return out;
}

function ctSyncRead_(svc, eps, ver) {
  const ipEps = eps.filter(function (e) { return e.type === 'IP'; });
  const opEps = eps.filter(function (e) { return e.type !== 'IP'; });
  const ipd = Object.create(null);
  if (ipEps.length > 0 && svc.props.get(AR_REGISTERS.IPD.prop)) {
    ver.IPD = arVersion_(svc, 'IPD');
    ctArGroups_(arStore_(svc, 'IPD').read('CASES')).forEach(function (g) { if (g.base !== '') ipd[ctNorm_(g.base)] = g; });
  }
  const opd = { owners: Object.create(null), installed: [], idx: Object.create(null) };
  if (opEps.length > 0) {
    opd.installed = arInstalledOpdRegs_(svc);
    opd.owners = arOpdRightOwners_(svc);
  }
  return { ipEps: ipEps, opEps: opEps, ipd: ipd, opd: opd };
}

// The OPD registers an episode searches: the one that owns its right in MAPPING, else every installed one.
function ctOpdRegsFor_(opd, right) {
  const owner = opd.owners[arNormRight_(right)];
  return owner ? [owner] : opd.installed;
}

function ctSyncRun_(svc, now) {
  const rights = ctReadAll_(svc);
  const eps = ctSyncEpisodes_(rights.orders);
  const ver = Object.create(null);
  const R = ctSyncRead_(svc, eps, ver);
  const idxByRegs = Object.create(null);
  const readCache = Object.create(null);
  const match = { an: 0, vn: 0, hn_date: 0, ambiguous: 0, none: 0 };
  const rows = [];
  const row = function (e, reg, found, figs, m) {
    match[m]++;
    rows.push({
      ep_key: e.ep_key, type: e.type, ar_reg: reg, ar_found: found ? 'Y' : '', has_rep: found && figs.has_rep ? 'Y' : '',
      comp: found ? String(figs.comp) : '', total: found ? String(figs.total) : '', match: m, synced_at: now,
    });
  };
  eps.forEach(function (e) {
    if (e.type === 'IP') {
      const g = R.ipd[ctNorm_(e.ep_key)];
      if (g) row(e, 'IPD', true, ctArFigures_(g.rows), 'an');
      else row(e, '', false, null, 'none');
      return;
    }
    const regs = ctOpdRegsFor_(R.opd, e.right);
    const ck = regs.join(',');
    if (!idxByRegs[ck]) {
      const ix = ctOpdIndex_();
      regs.forEach(function (reg) {
        if (!readCache[reg]) {
          ver[reg] = arVersion_(svc, reg);
          readCache[reg] = ctArGroups_(arStore_(svc, reg).read('CASES'));
        }
        ctOpdIndexAdd_(ix, reg, readCache[reg]);
      });
      idxByRegs[ck] = ix;
    }
    const r = ctMatchOp_(idxByRegs[ck], { ep_key: e.ep_key, hn: e.hn, date: e.date });
    if (r.hit) row(e, r.hit.reg, true, ctArFigures_(r.hit.group.rows), r.match);
    else row(e, '', false, null, r.match);
  });
  const syncRows = [{ key: 'last_sync_at', value: now }];
  Object.keys(ver).sort().forEach(function (reg) { syncRows.push({ key: 'AR_' + reg + '_VER', value: ver[reg] }); });
  const st = ctStore_(svc);
  svc.lock.withLock(function () {
    st.writeAll('EPISODES', rows);
    st.writeAll('SYNC', syncRows);
    ctBumpVersion_(svc);
  });
  return { episodes: rows.length, match: match };
}

function ctSync_(svc, ctx, trigger) {
  if (svc.cache.get(CT_SYNC_BUSY_KEY)) throw apiError_('CONFLICT', 'กำลังดึงเงินชดเชยอยู่ กรุณารอสักครู่แล้วลองใหม่');
  svc.cache.put(CT_SYNC_BUSY_KEY, '1', CT_SYNC_BUSY_TTL);
  try {
    const res = ctSyncRun_(svc, svc.clock.nowIso());
    if (trigger === 'button') audit_(svc, ctx, 'ct.sync', 'ct', '-', { episodes: res.episodes, match: res.match });
    return res;
  } finally {
    svc.cache.remove(CT_SYNC_BUSY_KEY);
  }
}

function ctSyncAction_(params, ctx, svc) {
  return ctSync_(svc, ctx, 'button');
}

function ctNightlySync() {
  return ctSync_(makeServices_(), { username: 'system', role: 'ADMIN' }, 'nightly');
}
