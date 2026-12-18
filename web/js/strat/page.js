// Shared loader for the STRAT pages (KPI, budget): one hub call, one block each.
import { html } from '../html.js';
import { api } from '../api.js';
import { fmtDateTimeBE, currentFyBE } from '../format.js';
import { getFy } from '../session.js';
import { pageHead } from '../ui/page.js';
import { skeleton, errorBox } from '../fin/parts.js';
import { billFyNote } from '../bill/model.js';

let loadSeq = 0;

// cfg = { action, section, eyebrow, title, desc, onData(body, sec, { fy, fyNote, namesHidden }), onError?(body, message, { fy }) }
export async function mountStrat(root, cfg) {
  const fy = getFy() ?? currentFyBE();
  root.innerHTML = html`${pageHead({ eyebrow: cfg.eyebrow, title: cfg.title, desc: `ปีงบ ${fy} · ${cfg.desc}` })}
    <p class="muted" id="strat-asof" aria-live="polite"></p>
    <div id="strat-body" aria-busy="true">${skeleton(5)}</div>`.toString();
  const body = root.querySelector('#strat-body');
  const mine = ++loadSeq;
  try {
    const { data, meta } = await api(cfg.action, { fy }, { withMeta: true });
    if (mine !== loadSeq) return;
    const d = data && typeof data === 'object' ? data : {};
    const sec = d[cfg.section] && typeof d[cfg.section] === 'object' ? d[cfg.section] : { state: 'nodata' };
    root.querySelector('#strat-asof').textContent = meta && meta.cachedAt ? `แคชเมื่อ ${fmtDateTimeBE(meta.cachedAt)} น.` : '';
    body.removeAttribute('aria-busy');
    cfg.onData(body, sec, { fy, fyNote: billFyNote(fy, d.fyReturned), namesHidden: d.namesHidden === true });
  } catch (err) {
    if (mine !== loadSeq) return;
    body.removeAttribute('aria-busy');
    if (typeof cfg.onError === 'function') { cfg.onError(body, err && err.message, { fy }); return; }
    body.innerHTML = errorBox(err && err.message).toString();
  }
}
