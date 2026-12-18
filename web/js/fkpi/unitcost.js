// Pure logic for the Unit Cost page. Input is the whitelisted UcOut from erp.fkpi.
import { AMBER, INDIGO, OTHER, fmtInt, isNum } from './common.js';
import { arr } from '../fin/model.js';

export const UC_TABS = [
  { key: 'ov', label: 'ภาพรวม' },
  { key: 'prov', label: 'เทียบในจังหวัด' },
  { key: 'zone', label: 'เทียบทั้งเขต' },
  { key: 'sum', label: 'สรุป' },
];

export const ucTabOf = (query) => {
  const t = query && typeof query.tab === 'string' ? query.tab : '';
  return UC_TABS.some((x) => x.key === t) ? t : 'ov';
};

const rows = (u) => arr(u && u.hospitals).filter((h) => h && typeof h === 'object');
const hasMean = (m) => isNum(m) && m > 0;
const passOf = (cost, mean) => (isNum(cost) && hasMean(mean) ? cost <= mean : null);
const pctOf = (cost, mean) => (isNum(cost) && isNum(mean) && mean > 0 ? Math.round((cost - mean) / mean * 1000) / 10 : null);

export function ucDerived(u) {
  const hs = rows(u);
  const own = (u && u.own && typeof u.own === 'object' ? u.own : null) || hs.find((h) => h.isOwn) || null;
  const o = own || {};
  const ranked = hs.filter((h) => isNum(h.ipdCost)).sort((a, b) => a.ipdCost - b.ipdCost);
  const idx = isNum(o.ipdCost) ? ranked.findIndex((h) => h.isOwn) : -1;
  const rank = idx >= 0 ? idx + 1 : null;
  const rankN = ranked.length;
  const rankText = rank === null ? '' : rank === 1 ? 'อันดับ 1/' + rankN + ' (ต่ำสุด)' : 'อันดับ ' + rank + '/' + rankN;
  const province = own ? (o.province ? hs.filter((h) => h.province === o.province) : [own]) : [];
  return { own, opdPass: passOf(o.opdCost, o.opdMean), ipdPass: passOf(o.ipdCost, o.ipdMean), opdPct: pctOf(o.opdCost, o.opdMean), ipdPct: pctOf(o.ipdCost, o.ipdMean), rank, rankN, rankText, province };
}

const passSt = (p) => (p ? 'ok' : p === false ? 'warn' : 'none');

export function ucTiles(u) {
  const d = ucDerived(u);
  const o = d.own || {};
  const costTile = (label, unit, cost, mean, pass, pct, rankText) => ({
    icon: 'calculator', label, value: isNum(cost) ? fmtInt(cost) + ' ' + unit : '—',
    sub: (hasMean(mean) ? 'Mean+1SD ' + fmtInt(mean) + (pass === false && isNum(pct) ? ' · เกิน ' + pct + '%' : '') : 'ไม่มีค่า Mean+1SD') + (rankText ? ' · ' + rankText : ''),
    st: passSt(pass),
  });
  const verdict = (label, kind, pass) => ({
    icon: 'check-circle', label, value: pass ? 'ผ่าน' : pass === false ? 'ไม่ผ่าน' : '—',
    sub: pass ? kind + ' ≤ Mean+1SD' : pass === false ? kind + ' เกิน Mean+1SD' : '', st: pass ? 'ok' : pass === false ? 'bad' : 'none',
  });
  return [
    costTile('OPD Unit Cost', 'บาท/ครั้ง', o.opdCost, o.opdMean, d.opdPass, d.opdPct, ''),
    costTile('IPD Unit Cost', 'บาท/AdjRW', o.ipdCost, o.ipdMean, d.ipdPass, d.ipdPct, d.rankText),
    verdict('ผลประเมิน OPD', 'OPD', d.opdPass),
    verdict('ผลประเมิน IPD', 'IPD', d.ipdPass),
  ];
}

export function ucInsights(u) {
  const d = ucDerived(u);
  const o = d.own || {};
  const out = [];
  const one = (pass, pct, cost, mean, unit, kind, rankText) => {
    if (pass === null) return;
    const tail = rankText ? ' · ' + rankText : '';
    out.push(pass
      ? { tone: 'good', strong: kind + ' Unit Cost ' + fmtInt(cost) + ' ' + unit, text: 'ผ่านเกณฑ์ ต่ำกว่า Mean+1SD (' + fmtInt(mean) + ')' + tail }
      : { tone: 'warn', strong: kind + ' Unit Cost ' + fmtInt(cost) + ' ' + unit, text: 'สูงกว่า Mean+1SD (' + fmtInt(mean) + ')' + (isNum(pct) ? ' เกิน ' + pct + '%' : '') + tail });
  };
  one(d.opdPass, d.opdPct, o.opdCost, o.opdMean, 'บาท/ครั้ง', 'OPD', '');
  one(d.ipdPass, d.ipdPct, o.ipdCost, o.ipdMean, 'บาท/AdjRW', 'IPD', d.rankText);
  return out;
}

export function ucSummary(u) {
  const d = ucDerived(u);
  const o = d.own || {};
  const good = [];
  const warn = [];
  if (d.rank !== null && d.rank <= 3) good.push('IPD Unit Cost ' + d.rankText);
  if (d.ipdPass) good.push('IPD ' + fmtInt(o.ipdCost) + ' ต่ำกว่า Mean+1SD ' + fmtInt(o.ipdMean));
  if (d.opdPass) good.push('OPD ผ่านเกณฑ์ Mean+1SD');
  if (d.opdPass === false) warn.push('OPD ' + fmtInt(o.opdCost) + ' เกิน Mean+1SD (' + fmtInt(o.opdMean) + ')');
  if (d.ipdPass === false) warn.push('IPD ' + fmtInt(o.ipdCost) + ' เกิน Mean+1SD (' + fmtInt(o.ipdMean) + ')');
  if (d.opdPass === null) warn.push('OPD ยังประเมินไม่ได้ (' + (isNum(o.opdCost) ? 'ไม่มีค่า Mean+1SD' : 'ไม่มีค่า Unit Cost') + ')');
  if (d.ipdPass === null) warn.push('IPD ยังประเมินไม่ได้ (' + (isNum(o.ipdCost) ? 'ไม่มีค่า Mean+1SD' : 'ไม่มีค่า Unit Cost') + ')');
  const empty = d.opdPass === null && d.ipdPass === null ? 'ยังไม่มีข้อมูล' : 'ไม่มีรายการที่ผ่านเกณฑ์';
  return { good: good.length ? good : [empty], warn: warn.length ? warn : ['ผ่านเกณฑ์ทั้งหมด'] };
}

const nameOf = (h) => (h.name ? h.name + (h.isOwn ? ' ★' : '') : h.isOwn ? '— ★' : '—');

function barSpec(list, key, meanKey, title, unit, own, desc) {
  const hs = list.filter((h) => isNum(h[key]));
  if (desc !== undefined) hs.sort((a, b) => (desc ? b[key] - a[key] : a[key] - b[key]));
  const labels = hs.map(nameOf);
  const series = [{ label: unit, data: hs.map((h) => h[key]), colors: hs.map((h) => (h.isOwn ? INDIGO : OTHER)) }];
  const mean = own ? own[meanKey] : null;
  if (hasMean(mean)) series.push({ label: 'Mean+1SD ' + fmtInt(mean), data: hs.map(() => mean), color: AMBER, line: true, ref: true });
  return { type: 'bar', title, labels, series };
}

export function ucChartSpecs(u, tab) {
  const d = ucDerived(u);
  if (tab === 'prov') {
    return {
      uc_opdProv: barSpec(d.province, 'opdCost', 'opdMean', 'OPD Unit Cost ในจังหวัด', 'บาท/ครั้ง', d.own),
      uc_ipdProv: barSpec(d.province, 'ipdCost', 'ipdMean', 'IPD Unit Cost ในจังหวัด', 'บาท/AdjRW', d.own),
    };
  }
  if (tab === 'zone') {
    return {
      uc_opdZone: barSpec(rows(u), 'opdCost', 'opdMean', 'OPD Unit Cost ทั้งเขต (เรียงมากไปน้อย)', 'บาท/ครั้ง', d.own, true),
      uc_ipdZone: barSpec(rows(u), 'ipdCost', 'ipdMean', 'IPD Unit Cost ทั้งเขต (เรียงน้อยไปมาก)', 'บาท/AdjRW', d.own, false),
    };
  }
  return {};
}
