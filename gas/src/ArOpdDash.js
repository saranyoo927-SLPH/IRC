// OPD receivables dashboard. The five OPD registers hold over 100,000 visits together, so a register leaves the backend
// as sums, never as rows: one line per group, set-up month, age band, payment status and claim status, with its visit
// count `n`. The page asks for one register a call; the home card adds up the stored totals of all five.

function arOpdRegs_() {
  return Object.keys(AR_REGISTERS).filter(function (r) { return AR_REGISTERS[r].rule === 'OPD'; });
}

function arRegInstalled_(svc, reg) {
  return !!svc.props.get(AR_REGISTERS[reg].prop);
}

function arOpdCubeKey_(svc, reg) {
  return 'ar:' + reg + ':cube:' + arVersion_(svc, reg) + ':' + svc.clock.today();
}

// { builtAt, rows } of one OPD register, cached per register version and day (the age bands move with the day).
// Building it also stores the register's totals for the home card.
function arOpdCube_(svc, reg) {
  const ver = arVersion_(svc, reg);
  const key = arOpdCubeKey_(svc, reg);
  const hit = cacheGetJson_(svc, key);
  if (hit) return hit;
  const L = arLoadCases_(svc, reg);
  const acc = Object.create(null);
  const sum = { v: ver, n: 0, cp: 0, pd: 0, ou: 0 };
  L.cases.forEach(function (c) {
    const calc = arCaseCalc_(c, L.mapIdx, L.today, L.rule);
    const k = [calc.group, calc.setupMonth, calc.ageBucket, calc.paid ? 1 : 0, calc.hasRep ? 1 : 0].join('\u0001');
    const r = acc[k] || (acc[k] = {
      fn: calc.group, md: arMonthBE_(calc.setupMonth), ag: calc.ageBucket, st: calc.paid ? 'ชำระแล้ว' : 'ค้างชำระ',
      cl: calc.hasRep ? 'ได้รับ REP แล้ว' : 'รอ REP', n: 0, db: 0, cp: 0, pd: 0, ou: 0,
    });
    r.n++;
    r.db += calc.due; r.cp += calc.comp; r.pd += calc.received; r.ou += calc.outstanding;
    sum.n++;
    sum.cp += calc.comp; sum.pd += calc.received; sum.ou += calc.outstanding;
  });
  const rows = Object.keys(acc).sort().map(function (k) {
    ['db', 'cp', 'pd', 'ou'].forEach(function (f) { acc[k][f] = arRound2_(acc[k][f]); });
    return acc[k];
  });
  ['cp', 'pd', 'ou'].forEach(function (f) { sum[f] = arRound2_(sum[f]); });
  const out = { builtAt: svc.clock.nowIso(), rows: rows };
  cachePutJson_(svc, key, out, CONFIG.AR_CACHE_TTL_SEC);
  svc.props.set('AR_' + reg + '_SUM', JSON.stringify(sum));
  return out;
}

// The register's totals { v, n, cp, pd, ou }: the stored ones while its version stands, else built again. They hold no
// age band and no group, so neither a new day nor a MAPPING edit makes them old.
function arOpdSum_(svc, reg) {
  const read = function () {
    try { return JSON.parse(svc.props.get('AR_' + reg + '_SUM') || 'null'); } catch (e) { return null; }
  };
  const have = read();
  if (have && have.v === arVersion_(svc, reg)) return have;
  const rows = arOpdCube_(svc, reg).rows;
  const sum = { n: 0, cp: 0, pd: 0, ou: 0 };
  rows.forEach(function (r) { sum.n += r.n; sum.cp += r.cp; sum.pd += r.pd; sum.ou += r.ou; });
  return sum;
}

// ar.opd.data { reg } -> { installed, asOf, rows } of one OPD register.
function arOpdData_(params, ctx, svc) {
  const reg = arParseReg_(params && params.reg);
  if (arRule_(reg) !== 'OPD') throw apiError_('INVALID_INPUT', 'หน้านี้ใช้กับทะเบียน OPD เท่านั้น');
  const asOf = arAsOfText_(svc.clock.today());
  if (!arRegInstalled_(svc, reg)) return { installed: false, asOf: asOf, rows: [] };
  const built = arOpdCube_(svc, reg);
  ctx.cachedAt = built.builtAt;
  return { installed: true, asOf: asOf, rows: built.rows };
}

// Like the IPD card, cumulative: the fiscal year is ignored.
function arOpdHomeCard_(svc) {
  const t = { n: 0, cp: 0, pd: 0, ou: 0 };
  arOpdRegs_().forEach(function (reg) {
    if (!arRegInstalled_(svc, reg)) return;
    const s = arOpdSum_(svc, reg);
    t.n += s.n; t.cp += s.cp; t.pd += s.pd; t.ou += s.ou;
  });
  if (t.n === 0) return { state: 'nodata' };
  return {
    state: 'ok',
    badge: t.cp !== 0 ? { label: 'เก็บได้ (OPD)', value: (t.pd / t.cp) * 100, unit: '%' } : null,
    metrics: [
      { label: 'ลูกหนี้คงเหลือ (OPD)', value: arRound2_(t.ou), unit: 'บาท' },
      { label: 'จำนวนครั้ง (OPD)', value: t.n, unit: 'ครั้ง' },
    ],
  };
}
