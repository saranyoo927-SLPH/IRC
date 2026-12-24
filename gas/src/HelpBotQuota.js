// IRIS question quotas: a cooldown and an hourly cap per user, and a daily cap for everyone.
// Separate from aiThrottle_ (EXEC's analysis) and irisThrottle_ (IRIS on the dashboards). Nothing is recorded unless all three checks pass.

const HELPBOT_COOLDOWN_SEC = 5;
const HELPBOT_HOURLY_DEFAULT = 20;
const HELPBOT_DAILY_DEFAULT = 30;

function helpbotLimit_(svc, key, dflt) {
  const v = svc.props.get(key);
  if (typeof v !== 'string' || !/^[0-9]+$/.test(v.trim())) return dflt;
  const n = parseInt(v.trim(), 10);
  return n >= 1 ? n : dflt;
}

function helpbotDayCount_(svc, today) {
  let d = null;
  try { d = JSON.parse(svc.props.get('HELPBOT_DAY')); } catch (e) { d = null; }
  if (!d || typeof d !== 'object' || d.d !== today || typeof d.n !== 'number' || !isFinite(d.n) || d.n < 0) return 0;
  return d.n;
}

function helpbotThrottle_(svc, ctx) {
  const who = ctx && ctx.user ? ctx.user.username : '-';
  const coolKey = 'hb:cool:' + who;
  if (cacheGetJson_(svc, coolKey)) throw apiError_('CONFLICT', HELPBOT_TOO_OFTEN);
  const hourKey = 'hb:hour:' + who + ':' + svc.clock.nowIso().slice(0, 13);
  const h = cacheGetJson_(svc, hourKey);
  const n = h && typeof h.n === 'number' ? h.n : 0;
  if (n >= helpbotLimit_(svc, 'HELPBOT_USER_HOURLY', HELPBOT_HOURLY_DEFAULT)) throw apiError_('CONFLICT', HELPBOT_TOO_OFTEN);
  const today = svc.clock.today();
  const max = helpbotLimit_(svc, 'HELPBOT_DAILY_MAX', HELPBOT_DAILY_DEFAULT);
  svc.lock.withLock(() => {
    const c = helpbotDayCount_(svc, today);
    if (c >= max) throw apiError_('CONFLICT', HELPBOT_DAY_FULL);
    svc.props.set('HELPBOT_DAY', JSON.stringify({ d: today, n: c + 1 }));
  });
  try {
    cachePutJson_(svc, coolKey, { t: 1 }, HELPBOT_COOLDOWN_SEC);
    cachePutJson_(svc, hourKey, { n: n + 1 }, 3600);
  } catch (e) { /* throttle bookkeeping is best effort */ }
}
