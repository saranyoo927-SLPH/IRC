// Pulls the Claim Center figures from the two NHSO sites in the admin's browser (the hub cannot reach them) and keeps only
// the fields the hub stores. Totals only: only the places in ENDPOINTS can be asked.
const HCODE = '11069';
const MIS = 'https://mishos.nhso.go.th/mis_hos_apixam/';
export const ENDPOINTS = {
  smt: 'https://smt.nhso.go.th/smtf/api/budgetreport/budgetSummaryByVendorReport/search',
  api: MIS + 'api2570.php',
  dashboard: MIS + 'dashboard.php',
  performance: MIS + 'm0100_eclaim_performance.php',
};
const PARTS = { api: ['claim', 'report', 'herb', 'sub'], dashboard: ['dmis', 'ip_send'] };
export const MAX_PARALLEL = 3;
const TIMEOUT_MS = 30000;
const MONTHS = ['10', '11', '12', '01', '02', '03', '04', '05', '06', '07', '08', '09'];
const CHANGED = 'รูปแบบข้อมูลของเว็บ สปสช. เปลี่ยนไป กรุณาแจ้งผู้พัฒนา';
const FAILED = 'เว็บ สปสช. ไม่ตอบหรือตอบไม่ครบ กรุณาลองใหม่ภายหลัง';

export class PullError extends Error {}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// A figure must be a number (or its text). Anything else means the site changed its reply: stop, never count it as 0.
const num = (v) => {
  // The SMT site writes its totals with separators: "1,234,500.50".
  const s = typeof v === 'string' ? v.trim() : '';
  const n = typeof v === 'number' ? v : s === '' ? NaN : Number(/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replaceAll(',', '') : s);
  if (!Number.isFinite(n)) throw new PullError(CHANGED);
  return n;
};
const list = (v) => { if (!Array.isArray(v)) throw new PullError(CHANGED); return v; };
const text = (v) => (v === null || v === undefined ? '' : String(v)).trim();

// name: a key of ENDPOINTS. body: the POST body; query: for the one GET endpoint.
async function ask(name, { body, query, doFetch, signal }) {
  if (!Object.hasOwn(ENDPOINTS, name)) throw new PullError('ปลายทางไม่อยู่ในรายการที่อนุญาต');
  if (PARTS[name] && !PARTS[name].includes(body?.part)) throw new PullError('ปลายทางไม่อยู่ในรายการที่อนุญาต');
  const once = async () => {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
    const onAbort = () => stop.abort();
    signal?.addEventListener('abort', onAbort);
    try {
      const opts = { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer' };
      const res = await doFetch(ENDPOINTS[name] + (query ? '?' + new URLSearchParams(query) : ''),
        body ? { ...opts, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : opts);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const got = JSON.parse((await res.text()).replace(/^\uFEFF/, '').trim());
      if (got === null || typeof got !== 'object' || got.error || got.errors) throw new Error('error reply');
      return got;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  };
  try { return await once(); } catch { if (signal?.aborted) throw new PullError('ยกเลิกแล้ว'); }
  try { return await once(); } catch { throw new PullError(signal?.aborted ? 'ยกเลิกแล้ว' : FAILED); }
}

// At most MAX_PARALLEL jobs at once; the first failure stops the rest.
export async function pool(jobs, onDone = () => {}) {
  const out = new Array(jobs.length);
  let next = 0, done = 0, failed = false;
  const worker = async () => {
    while (next < jobs.length && !failed) {
      const i = next++;
      try { out[i] = await jobs[i](); } catch (e) { failed = true; throw e; }
      onDone(++done, jobs.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL, jobs.length) }, worker));
  return out;
}

const SMT_TEXT = ['postingDate', 'batchNo', 'refDocNo', 'mophId', 'fundDescr', 'efundDesc'];
const SMT_NUM = ['amount', 'wait', 'debt', 'bond', 'vat', 'total', 'odbt'];

// today: 'YYYY-MM-DD' (Bangkok).
export async function pullSmt(fy, { today, doFetch = globalThis.fetch.bind(globalThis), signal } = {}) {
  const [y, m, d] = today.split('-');
  const last = `${fy - 543}-09-30`;
  const end = today < last ? `${d}/${m}/${Number(y) + 543}` : `30/09/${fy}`;
  const got = await ask('smt', { doFetch, signal, body: {
    vendorSearchConditionCode: '2', vendorId5Digit: HCODE, budgetYear: String(fy), transferStartDate: `01/10/${fy - 1}`, transferEndDate: end,
  } });
  const src = list(got.datas);
  const rows = src.map((r) => {
    if (text(r.vndrNo).replace(/^0+/, '') !== HCODE) throw new PullError('ข้อมูล SMT ที่ได้ไม่ใช่ของโรงพยาบาลนี้');
    const o = {};
    for (const k of SMT_TEXT) o[k] = text(r[k]);
    for (const k of SMT_NUM) o[k] = r[k] === null || r[k] === undefined ? 0 : num(r[k]);
    return o;
  });
  return { hcode: HCODE, sums: { amount: num(got.sumAmount), wait: num(got.sumWait), debt: num(got.sumDebt), total: num(got.sumTotal) }, rows };
}

const add = (a, b) => MONTHS.map((_, i) => ({ n: a[i].n + b[i].n, v: a[i].v + b[i].v }));
const none = () => MONTHS.map(() => ({ n: 0, v: 0 }));
// A site's monthly list as twelve { n, v }; it must hold every month.
const monthly = (rows, n = 'CUR_VISIT', v = 'CUR_AMT') => {
  const at = new Map(list(rows).map((r) => [text(r.MM), r]));
  return MONTHS.map((m) => {
    const r = at.get(m);
    if (!r) throw new PullError(FAILED);
    return { n: n ? num(r[n]) : 0, v: num(r[v]) };
  });
};

const REPORTS = {
  opae: ['op', 'opae'], ontop: ['op', 'er'], carrefer: ['op', 'ambul'], palliative: ['op', 'pc'], instrument: ['op', 'pros'],
  familyplan: ['anc', 'family'], pregtest: ['anc', 'prt'], iron: ['anc', 'iron'], ancdent: ['anc', 'dental'], ancultra: ['anc', 'scan'], anc: ['anc', 'anc'],
  telemed: ['telemed', 'telemed'],
};
// Reports whose OP and IP sides are added up from their own funds.
const SPLIT_REPORTS = { csmbs: 'ofc', lgo: 'lgo' };

// Where a fund's sub-fund figures go, by its codes and patient type ('1' OP, '2' IP). A report has no monthly split of these.
export function subTargets(fund, sub, ptype) {
  const side = ptype === '1' ? 'op' : 'ip';
  const out = [];
  if (fund === 'HC16' && sub.startsWith('WALKIN')) out.push(['op', 'walkin']);
  if (sub === 'PP_ANC_PNC') out.push(['anc', 'postnatal']);
  if (/STROKE/.test(sub) && fund.startsWith('DM04')) out.push(['hcDrug', 'stroke']);
  if (/STEMI/.test(sub) && fund.startsWith('DM04')) out.push(['hcDrug', 'stemi']);
  if (['OPCS', 'OTCS', 'IPCS'].includes(fund)) out.push(['ofc', side]);
  if (['OPLG', 'OTLG', 'IPLG'].includes(fund)) out.push(['lgo', side]);
  const other = { KTMN: 'bkk', BMT: 'bmta', PVT: 'teacher', SRT: 'srt' }[/^(?:OP|OT|IP)(KTMN|BMT|PVT|SRT)$/.exec(fund)?.[1]];
  if (other) out.push(['other', other]);
  return out;
}

// onProgress(done, total). Returns the hub's figure rows [{ s, k, m, label, n, v }].
export async function pullMis(fy, { doFetch = globalThis.fetch.bind(globalThis), signal, onProgress = () => {} } = {}) {
  const year = fy - 543;
  const base = { hcode: HCODE, year };
  const post = (name, body) => ask(name, { doFetch, signal, body: { ...base, ...body } });
  const claim = await post('api', { part: 'claim' });
  const types = claim?.data?.claim?.types;
  if (!isObj(types) || !isObj(types['1']) || !isObj(types['2'])) throw new PullError(FAILED);

  // The site lists every fund, those at zero too.
  for (const p of ['1', '2']) if (!list(types[p].funds).length) throw new PullError(FAILED);
  const hasMoney = ['1', '2'].some((p) => types[p].funds.some((f) => num(f.CUR_AMT) !== 0));

  const figs = {}; // 's|k' -> twelve { n, v }
  const put = (s, k, months) => { const key = s + '|' + k; figs[key] = figs[key] ? add(figs[key], months) : months; };
  const items = [];
  const jobs = [];
  // Which funds the OFC and LGO reports count: FPNHSO, for one, carries an OFC code and is not in the OFC report.
  const inReport = {};
  await pool(Object.entries(SPLIT_REPORTS).map(([report, s]) => async () => {
    const got = (await post('api', { part: 'report', report })).data?.report;
    put(s, 'total', monthly(got?.monthly));
    inReport[s] = new Set(list(got.items).map((x) => text(x.FUND_AF) + '|' + text(x.SUB_FUND)));
  }));
  for (const [report, [s, k]] of Object.entries(REPORTS)) {
    jobs.push(async () => put(s, k, monthly((await post('api', { part: 'report', report })).data?.report?.monthly)));
  }
  jobs.push(async () => put('op', 'ttm', monthly((await post('api', { part: 'herb' })).data?.herb?.monthly)));
  jobs.push(async () => put('ip', 'adjrw', monthly((await post('dashboard', { part: 'ip_send' })).data?.ip_send?.monthly, 'CUR_CASES', 'CUR_ADJRW')));
  jobs.push(async () => {
    const d = (await post('dashboard', { part: 'dmis' })).data;
    for (const [s, from] of [['kidney', 'ckd'], ['ktp', 'ktp'], ['moph', 'moph']]) {
      for (const r of list(d?.[from]?.items)) {
        const n = num(r.CUR_VISIT), v = num(r.CUR_AMT);
        if (n !== 0 || v !== 0) items.push({ s, k: text(r.SUB_FUND), m: '', label: text(r.NAME).slice(0, 200), n, v });
      }
    }
  });
  for (const [s, extra] of [['op', { ptype: '1' }], ['ip', {}]]) {
    jobs.push(async () => {
      const rows = list(await ask('performance', { doFetch, signal, query: { data1: HCODE, year: String(year), c: 'detail', ...extra } }));
      // Only the months with claims are listed; none at all, in a year with money, is a broken reply and not a zero.
      if (!rows.length && hasMoney) throw new PullError(FAILED);
      const at = new Map(rows.map((r) => [text(r.MONTH_SEND), r]));
      const known = MONTHS.map((m) => `${Number(m) >= 10 ? year - 1 : year}${m}`);
      if ([...at.keys()].some((m) => !known.includes(m))) throw new PullError(CHANGED);
      const col = (k) => known.map((m) => ({ n: at.has(m) ? num(at.get(m)[k]) : 0, v: 0 }));
      put(s, 'sent', col('NUMALL'));
      put(s, 'failed', col('NOTPASS'));
    });
  }
  for (const ptype of ['1', '2']) {
    for (const f of list(types[ptype].funds)) {
      const fund = text(f.FUND_AF), sub = text(f.SUB_FUND);
      const targets = subTargets(fund, sub, ptype).filter(([s]) => !inReport[s] || inReport[s].has(fund + '|' + sub));
      if (!targets.length || (num(f.CUR_VISIT) === 0 && num(f.CUR_AMT) === 0)) continue;
      jobs.push(async () => {
        const months = monthly((await post('api', { part: 'sub', fund, sub, ptype })).data?.sub?.months);
        for (const [s, k] of targets) put(s, k, months);
      });
    }
  }
  onProgress(0, jobs.length);
  await pool(jobs, onProgress);

  const out = [];
  const KEYS = { op: ['sent', 'failed', 'opae', 'er', 'ambul', 'walkin', 'ttm', 'pc', 'pros'], ip: ['sent', 'failed', 'adjrw'],
    anc: ['family', 'prt', 'iron', 'dental', 'scan', 'anc', 'postnatal'], telemed: ['telemed'], hcDrug: ['stroke', 'stemi'],
    ofc: ['total', 'op', 'ip'], lgo: ['total', 'op', 'ip'], other: ['bkk', 'bmta', 'teacher', 'srt'] };
  for (const [s, keys] of Object.entries(KEYS)) {
    for (const k of keys) {
      const months = figs[s + '|' + k] || none(); // no fund of that kind has a figure this year
      months.forEach((c, i) => out.push({ s, k, m: MONTHS[i], label: '', n: c.n, v: Math.round(c.v * 10000) / 10000 }));
    }
  }
  return out.concat(items);
}
