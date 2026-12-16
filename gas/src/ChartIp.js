// IP Dashboard (CHART) service session: one login as a service user, token cached, one re-login on expiry.

function chartToken_(svc) {
  const cached = svc.cache.get('chart:tok');
  if (cached) return cached;
  const username = svc.props.get('CHART_SVC_USER');
  const pin = svc.props.get('CHART_SVC_PIN');
  if (!username || !pin) throw apiError_('UPSTREAM_FAILED', 'ยังไม่ได้ตั้งผู้ใช้บริการของ IP Dashboard');
  const res = postUpstream_(svc, 'CHART', { action: 'login', username: username, pin: pin });
  if (res.status !== 'ok' || !res.token) throw apiError_('UPSTREAM_FAILED', 'ผู้ใช้บริการของ IP Dashboard เข้าสู่ระบบไม่ได้');
  svc.cache.put('chart:tok', String(res.token), 3000);
  return String(res.token);
}

function chartPost_(svc, body) {
  let res = postUpstream_(svc, 'CHART', Object.assign({}, body, { token: chartToken_(svc) }));
  if (res.status === 'unauthorized') {
    svc.cache.remove('chart:tok');
    res = postUpstream_(svc, 'CHART', Object.assign({}, body, { token: chartToken_(svc) }));
  }
  if (res.status !== 'ok') throw apiError_('UPSTREAM_FAILED');
  return res;
}
