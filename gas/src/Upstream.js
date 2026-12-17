function upstreamUrl_(svc, key) {
  const def = UPSTREAMS[key];
  const override = svc.props.get('UPSTREAM_URL_' + key);
  let url = override || (def && def.url) || '';
  const secret = svc.props.get('UPSTREAM_KEY_' + key);
  if (secret) url += (url.indexOf('?') === -1 ? '?' : '&') + 'k=' + secret;
  return url;
}

function cachePutJson_(svc, key, obj, ttlSec) {
  const text = JSON.stringify(obj);
  const size = CONFIG.CACHE_CHUNK_CHARS;
  const map = {};
  let n = 0;
  let i = 0;
  while (i < text.length) {
    let end = Math.min(i + size, text.length);
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xD800 && last <= 0xDBFF) end--; // keep surrogate pairs whole
    map[key + ':' + n] = text.slice(i, end);
    n++;
    i = end;
  }
  map[key + ':n'] = String(n);
  svc.cache.putAll(map, ttlSec);
}

function cacheGetJson_(svc, key) {
  const n = Number(svc.cache.get(key + ':n'));
  if (!(n >= 1) || Math.floor(n) !== n) return null;
  const keys = [];
  for (let i = 0; i < n; i++) keys.push(key + ':' + i);
  const got = svc.cache.getAll(keys);
  let text = '';
  for (let i = 0; i < n; i++) {
    const part = got[keys[i]];
    if (typeof part !== 'string') return null;
    text += part;
  }
  try { return JSON.parse(text); } catch (e) { return null; }
}

function fetchUpstream_(svc, key) {
  const cacheKey = 'up:' + key;
  const hit = cacheGetJson_(svc, cacheKey);
  if (hit && hit.body && hit.fetchedAt) return hit;
  let res;
  try {
    res = svc.http.fetchText(upstreamUrl_(svc, key));
  } catch (e) {
    throw apiError_('UPSTREAM_FAILED');
  }
  if (!res || res.status !== 200) throw apiError_('UPSTREAM_FAILED');
  const text = String(res.text || '');
  if (text.replace(/^\s+/, '').charAt(0) === '<') throw apiError_('UPSTREAM_FAILED', 'ระบบต้นทางปฏิเสธการเข้าถึง');
  let body;
  try { body = JSON.parse(text); } catch (e) { throw apiError_('UPSTREAM_FAILED'); }
  if (!body || typeof body !== 'object') throw apiError_('UPSTREAM_FAILED');
  if (body.error && !body.data) throw apiError_('UPSTREAM_FAILED', 'ระบบต้นทางปฏิเสธการเข้าถึง');
  const out = { body: body, fetchedAt: svc.clock.nowIso() };
  try { cachePutJson_(svc, cacheKey, out, CONFIG.UPSTREAM_TTL_SEC); } catch (e) { /* caching is best effort */ }
  return out;
}

// GET with query parameters (values encoded). Never cached here; the caller caches what it keeps.
// Unlike fetchUpstream_, a parsed { success:false, error } body is returned to the caller, so callers must check success and error themselves.
function fetchUpstreamQuery_(svc, key, query) {
  let url = upstreamUrl_(svc, key);
  const q = query || {};
  Object.keys(q).forEach(function (name) {
    url += (url.indexOf('?') === -1 ? '?' : '&') + encodeURIComponent(name) + '=' + encodeURIComponent(String(q[name]));
  });
  let res;
  try {
    res = svc.http.fetchText(url);
  } catch (e) {
    throw apiError_('UPSTREAM_FAILED');
  }
  if (!res || res.status !== 200) throw apiError_('UPSTREAM_FAILED');
  const text = String(res.text || '');
  if (text.replace(/^\s+/, '').charAt(0) === '<') throw apiError_('UPSTREAM_FAILED', 'ระบบต้นทางปฏิเสธการเข้าถึง');
  let body;
  try { body = JSON.parse(text); } catch (e) { throw apiError_('UPSTREAM_FAILED'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw apiError_('UPSTREAM_FAILED');
  if (body.error && !body.data && body.success !== false) throw apiError_('UPSTREAM_FAILED', 'ระบบต้นทางปฏิเสธการเข้าถึง');
  return body;
}

// POST a JSON body (sent as text/plain) to a legacy endpoint. Never cached; the body may carry a PIN or token.
function postUpstream_(svc, key, body) {
  let res;
  try {
    res = svc.http.postText(upstreamUrl_(svc, key), body);
  } catch (e) {
    throw apiError_('UPSTREAM_FAILED');
  }
  if (!res || res.status !== 200) throw apiError_('UPSTREAM_FAILED');
  const text = String(res.text || '');
  if (text.replace(/^\s+/, '').charAt(0) === '<') throw apiError_('UPSTREAM_FAILED', 'ระบบต้นทางปฏิเสธการเข้าถึง');
  let parsed;
  try { parsed = JSON.parse(text); } catch (e) { throw apiError_('UPSTREAM_FAILED'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw apiError_('UPSTREAM_FAILED');
  return parsed;
}

function clearUpstreamCache_(svc, key) {
  const cacheKey = 'up:' + key;
  const n = Number(svc.cache.get(cacheKey + ':n'));
  const keys = [cacheKey + ':n'];
  for (let i = 0; i < (n >= 1 ? n : 0); i++) keys.push(cacheKey + ':' + i);
  svc.cache.removeAll(keys);
}

// Creates (or rotates) the shared secret appended as ?k=<secret> when fetching an upstream.
function newUpstreamKey_(svc, key) {
  if (!Object.prototype.hasOwnProperty.call(UPSTREAMS, key)) throw apiError_('INVALID_INPUT');
  const secret = (svc.crypto.uuid() + svc.crypto.uuid()).replace(/-/g, '');
  svc.props.set('UPSTREAM_KEY_' + key, secret);
  clearUpstreamCache_(svc, key);
  return secret;
}
