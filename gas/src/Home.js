// Home page card numbers. One provider per module; each runs isolated so one failing source never blanks the page.
// TLM has none: its card is on the DMIS page, which reads tlm.summary itself.

const HOME_CACHE_TTL_SEC = 600;

function homeProviders_() {
  return { EXEC: execHomeCard_, DMIS: dmisHomeCard_, CHART: chartHomeCard_, AR: arHomeCard_, AROPD: arOpdHomeCard_, INST: instHomeCard_, BILL: billHomeCard_, FIN: finHomeCard_, FKPI: fkpiHomeCard_, PP: ppHomeCard_, CT: ctHomeCard_ };
}

// The OPD registers' versions are left out of the key on purpose: adding up a register takes 10-20 s, so an OPD edit does
// not empty the page. Its card is then as old as the entry; the OPD dashboard itself is always current.
function homeSummary_(params, ctx, svc) {
  const fy = tlmParseFy_(params && params.fy);
  const key = 'home:' + fy + ':' + dmisVersion_(svc) + ':' + arVersion_(svc, 'IPD') + ':' + ppVersion_(svc) + ':' + (ctInstalled_(svc) ? ctVersion_(svc) : '-') + ':' + billNhsoVersion_(svc);
  const hit = cacheGetJson_(svc, key);
  if (hit) return hit;

  const providers = homeProviders_();
  const cards = {};
  let hasError = false;
  Object.keys(providers).forEach(function (code) {
    try {
      cards[code] = providers[code](svc, fy);
    } catch (e) {
      cards[code] = { state: 'error', message: isApiError_(e) ? e.apiMessage : ERROR_MESSAGES.INTERNAL };
    }
    if (cards[code] && cards[code].state === 'error') hasError = true;
  });
  const result = { fy: fy, cards: cards };
  if (!hasError) cachePutJson_(svc, key, result, HOME_CACHE_TTL_SEC);
  return result;
}
