// Hash router: pure parsing/matching plus a thin hashchange listener.
function dec(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

export function parseHash(hash) {
  let h = String(hash ?? '');
  if (h.startsWith('#')) h = h.slice(1);
  const qi = h.indexOf('?');
  const pathPart = qi === -1 ? h : h.slice(0, qi);
  const queryPart = qi === -1 ? '' : h.slice(qi + 1);
  const path = pathPart.split('/').filter((s) => s !== '').map(dec);
  const query = {};
  for (const pair of queryPart.split('&')) {
    if (!pair) continue;
    const ei = pair.indexOf('=');
    const k = dec(ei === -1 ? pair : pair.slice(0, ei));
    query[k] = ei === -1 ? '' : dec(pair.slice(ei + 1));
  }
  return { path, query };
}

export function matchRoute(routes, path) {
  for (const route of routes) {
    const segs = route.pattern.split('/').filter((s) => s !== '');
    if (segs.length !== path.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < segs.length; i++) {
      if (segs[i].startsWith(':')) params[segs[i].slice(1)] = path[i];
      else if (segs[i] !== path[i]) { ok = false; break; }
    }
    if (ok) return { route, params };
  }
  return null;
}

export function startRouter(onChange) {
  const fire = () => onChange(parseHash(globalThis.location?.hash ?? ''));
  globalThis.addEventListener?.('hashchange', fire);
  fire();
}
