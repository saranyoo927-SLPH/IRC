import { fmtDateBE } from '../format.js';

// Menu-style palette items from dmis.codes: funds and deny codes. Open to everyone who can see summaries.
export function dmisPaletteItems(codesData) {
  const funds = (codesData?.funds || []).map((f) => ({ label: `กองทุน ${f.code} · ${f.name}`, href: `#/dmis/${f.code}/dashboard` }));
  const codes = (codesData?.codes || []).map((c) => ({ label: `รหัส ${c.code} · ${c.description}`, href: `#/dmis/guide?code=${encodeURIComponent(c.code)}` }));
  return [...funds, ...codes];
}

// dmis.search results -> palette items. The pid (masked by the server) is only ever in the label, never in an href.
export function dmisRemoteResults(res) {
  return (res?.results || []).map((r) => {
    const fund = encodeURIComponent(r.fund);
    if (r.kind === 'rep') {
      return { label: `REP ${r.rep_no} · ${r.fund} · ${fmtDateBE(r.rep_date)}`, href: `#/dmis/${fund}/summary?rep=${encodeURIComponent(r.rep_no)}` };
    }
    return { label: `${r.pid} · ${fmtDateBE(r.service_date)} · ${r.item}`, href: `#/dmis/${fund}/items?trans=${encodeURIComponent(r.trans_id)}` };
  });
}
