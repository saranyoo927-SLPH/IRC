// PP Claim: builds the PP registry from stored HOSxP visits (and Krungthai payment groups) under the NHSO 2569 criteria. Pure: no store, no clock.

// Limits per price code (spec 8.4). Ages are whole years, inclusive; months: bands of the age in months, inclusive
// (ppAgeMonths_), with monthsText their words; perBand: once per band per person (criteria 2569 p.94).
const PP_LIMITS_ = {
  'PPFS-001': { sex: 'F', perVisit: 1 },
  'PPFS-002': { sex: 'F', perPregnancy: 1 },
  'PPFS-003': { sex: 'F', perPregnancy: 1 },
  'PPFS-004': { sex: 'F', perPregnancy: 1 },
  'PPFS-038': { sex: 'F', perPregnancy: 1 },
  'PPFS-005': { sex: 'F', perPregnancy: 1, pair: ['dental-exam', 'dental-clean'] },
  'PPFS-027': { sex: 'F', perDelivery: 3 },
  'PPFS-028': { sex: 'F', perDelivery: 2 },
  'PPFS-029': { sex: 'F', perFy: 4 },
  'PPFS-030': { sex: 'F', packsPerVisit: 3, packsPerFy: 13 },
  'PPFS-031': { sex: 'F', packsPerVisit: 3, packsPerFy: 13 },
  'PPFS-032': { sex: 'F', perFy: 5 },
  'PPFS-034': { sex: 'F' },
  'PPFS-035': { sex: 'F' },
  'PPFS-062': { age: [35, 59], perFy: 1 },
  'PPFS-063': { age: [45, 70], everyDays: 1825, everyText: 'ทุก 5 ปี' },
  'PPFS-067': { sex: 'F', age: [13, 24], lifetime: 1 },
  'PPFS-068': { sex: 'F', age: [13, 45], perFy: 1 },
  'PPFS-070': { age: [50, 70], everyDays: 730, everyText: 'ทุก 2 ปี' },
  'PPFS-080': { months: [[6, 12], [36, 83]], monthsText: 'อายุ 6–12 เดือน หรือ 3–6 ปี', perBand: 1 },
  'PPFS-081': { months: [[2, 155]], monthsText: 'อายุ 2 เดือน–12 ปี', perFy: 1 }
};

// Read-only text of a code's limits for the settings page; '' when the code has none.
function ppLimitText_(code) {
  const l = PP_LIMITS_[code];
  if (!l) return '';
  const parts = [];
  if (l.sex === 'F') parts.push('หญิง');
  if (l.age) parts.push('อายุ ' + l.age[0] + '–' + l.age[1] + ' ปี');
  if (l.months) parts.push(l.monthsText);
  if (l.perVisit) parts.push(l.perVisit + ' ต่อครั้งบริการ');
  if (l.perPregnancy) parts.push(l.perPregnancy + ' ต่อการตั้งครรภ์');
  if (l.perDelivery) parts.push('ไม่เกิน ' + l.perDelivery + ' ต่อการคลอด');
  if (l.perFy) parts.push(l.perFy === 1 ? '1 ต่อปีงบ' : 'ไม่เกิน ' + l.perFy + ' ต่อปีงบ');
  if (l.packsPerVisit) parts.push('ไม่เกิน ' + l.packsPerVisit + ' แผงต่อครั้ง รวมสองชนิดไม่เกิน ' + l.packsPerFy + ' แผงต่อปีงบ');
  if (l.everyDays) parts.push('1 ' + l.everyText);
  if (l.lifetime) parts.push('1 ต่อคน');
  if (l.perBand) parts.push('1 ต่อช่วงอายุ');
  if (l.pair) parts.push('ต้องมีทั้งตรวจฟันและขัดฟัน');
  if (parts.length === 1 && l.sex === 'F') parts.push('ต่อครั้ง');
  return parts.join(' · ');
}

const PP_REG_SRC_RANK_ = { BH: 0, BILL: 1, DRUG: 2, DX: 3, KTB: 4 };

function ppRegDay_(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso == null ? '' : iso));
  return m ? Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000) : null;
}

// Index of the months band of a limit that holds an age in months: -1 outside every band, '?' for an unknown age.
function ppRegBand_(lim, months) {
  if (months === null || months === undefined) return '?';
  for (let i = 0; i < lim.months.length; i++) if (months >= lim.months[i][0] && months <= lim.months[i][1]) return i;
  return -1;
}

function ppRegPatient_(cid, hn) {
  return ppCid13_(cid) || 'HN:' + hn;
}

function ppRegCompare_(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.time !== b.time) return a.time < b.time ? -1 : 1;
  return PP_REG_SRC_RANK_[a.src] - PP_REG_SRC_RANK_[b.src];
}

// The pregnancy number of a visit as one comparable value: its first run of digits without leading zeros ('01', 'G1'
// and 1 all give '1'), or '' when it has none.
function ppRegGravida_(v) {
  const m = /\d+/.exec(String(v == null ? '' : v));
  return m ? String(Number(m[0])) : '';
}

// Groups the items of one patient into runs: an item joins the open group when join(group, item) holds.
// factsOf(item) = { lmp, gravida } of the item's visit ({} for an item of no visit).
function ppRegGroup_(items, prefix, join, onJoin, factsOf) {
  const out = new Map();
  const byPatient = new Map();
  items.forEach(function (it) {
    const p = ppRegPatient_(it.cid, it.hn);
    if (!byPatient.has(p)) byPatient.set(p, []);
    byPatient.get(p).push(it);
  });
  byPatient.forEach(function (list, p) {
    list = list.slice().sort(ppRegCompare_);
    let n = 0;
    let g = null;
    list.forEach(function (it) {
      if (g && join(g, it)) onJoin(g, it);
      else {
        const f = factsOf(it);
        n++;
        g = { id: p + '#' + prefix + n, first: ppRegDay_(it.date), lmp: f.lmp || '', gravida: f.gravida || '' };
      }
      out.set(it, g.id);
    });
  });
  return out;
}

// Item -> pregnancy id (spec 8.5): <=300 days from the first item, same gravida and LMP within 14 days when both are
// known; a group takes the first gravida and LMP it meets. factsOf(item) = { lmp, gravida } (gravida as ppRegGravida_).
function ppPregnancyGroups_(items, factsOf) {
  return ppRegGroup_(items, 'P',
    function (g, it) {
      const f = factsOf(it);
      if (ppRegDay_(it.date) - g.first > 300) return false;
      if (g.gravida && f.gravida && g.gravida !== f.gravida) return false;
      if (g.lmp && f.lmp) {
        const a = ppRegDay_(g.lmp), b = ppRegDay_(f.lmp);
        if (a !== null && b !== null && Math.abs(a - b) > 14) return false;
      }
      return true;
    },
    function (g, it) {
      const f = factsOf(it);
      if (!g.gravida && f.gravida) g.gravida = f.gravida;
      if (!g.lmp && f.lmp) g.lmp = f.lmp;
    },
    factsOf);
}

// Item -> delivery id: <=180 days from the first item.
function ppDeliveryGroups_(items) {
  return ppRegGroup_(items, 'D', function (g, it) { return ppRegDay_(it.date) - g.first <= 180; }, function () {}, function () { return {}; });
}

function ppRegRate_(v) {
  const n = parseFloat(String(v == null ? '' : v).replace(/,/g, ''));
  return isFinite(n) ? n : 0;
}

// The drug list of a visit's fp_drugs cell; bad: the cell is not a JSON list (only a hand-edited cell can be, since the
// import writes it), and then no drug of the visit counts.
function ppRegDrugs_(text) {
  try {
    const a = JSON.parse(String(text || '[]'));
    return Array.isArray(a) ? { list: a, bad: false } : { list: [], bad: true };
  } catch (e) { return { list: [], bad: true }; }
}

// The kinds a visit's pp_bill cell (the charge names the import kept, a JSON list) confirms, as ppBillKinds_ gives them;
// null when the visit has no such list: imported before charges were read (''), or a hand-edited cell that is not a
// JSON list. Its BH labels then stand on their own.
function ppRegBill_(text) {
  if (text === undefined || text === null || text === '') return null;
  try {
    const a = JSON.parse(String(text));
    return Array.isArray(a) ? ppBillKinds_(a) : null;
  } catch (e) { return null; }
}

function ppBuildRegistry_(args) {
  const visits = args.visits || [];
  const ktbGroups = args.ktbGroups || [];
  const pricesByFy = args.pricesByFy || {};
  const countedByFy = args.countedByFy || {};

  const priceIdx = {};
  const priceOf = function (fy, code) {
    if (!code) return null;
    if (!priceIdx[fy]) {
      const m = Object.create(null); // a code may be any text an admin saved, 'constructor' too
      (pricesByFy[fy] || []).forEach(function (r) { if (!(r.code in m)) m[r.code] = r; });
      priceIdx[fy] = m;
    }
    return priceIdx[fy][code] || null;
  };
  const kindOn = function (fy, kind) {
    const c = countedByFy[fy];
    if (c && c[kind] !== undefined && c[kind] !== null) return !!c[kind];
    const k = ppKindOf_(kind);
    return !!(k && k.defaultOn);
  };

  const unknown = new Map(); // FY of the visit → Map(label → count)
  const billUnknown = {}; // FY → visits whose ANC / pregnancy-test / iron label stood without charge evidence
  const candidates = [];
  let items = [];
  // lmp, gravida and age of each visit item, for the pregnancy groups and the age check (items of a KTB group have none).
  const facts = new Map();
  const factsOf = function (it) { return facts.get(it) || {}; };
  let badDrugs = 0;

  const mk = function (v, src, kind, label, qtyIn) {
    const k = ppKindOf_(kind);
    const it = {
      key: '', visit_key: v.visit_key, src: src, kind: kind, code: k.code || '', label: label, fy: Number(v.fy), date: v.date, time: v.time, vn: v.vn,
      hn: v.hn, cid: v.cid, name: v.name, right: v.right_main, rep: v.rep, seq: v.seq, qty: 0, qtyIn: qtyIn, rate: 0, category: '', priceName: '',
      status: 'counted', reason: '', ktb: null
    };
    facts.set(it, { lmp: v.lmp || '', gravida: ppRegGravida_(v.gravida), age: ppAgeYears_(v.age), months: ppAgeMonths_(v.age) });
    const p = priceOf(it.fy, it.code);
    if (p) { it.rate = ppRegRate_(p.rate); it.category = p.category; it.priceName = p.name; }
    return it;
  };

  // 1. Items of each visit, and the candidates for staff review.
  visits.forEach(function (v) {
    const labels = ppSplitBh_(v.bh);
    const parsed = ppRegDrugs_(v.fp_drugs);
    if (parsed.bad) badDrugs++;
    const drugs = parsed.list;
    const sums = {};
    let hasDmpa = false;
    drugs.forEach(function (d) {
      const name = String(d && d.name != null ? d.name : '');
      PP_FP_DRUGS_.forEach(function (f) {
        if (!f.re.test(name)) return;
        if (f.kind === 'inject') hasDmpa = true;
        else sums[f.kind] = (sums[f.kind] || 0) + (Number(d.qty) > 0 ? Number(d.qty) : 1);
      });
    });
    // kinds the visit names (a label, hidden or not, or a charge), for the staff-review reasons below
    const kinds = {};
    const pillItems = {};
    const bill = ppRegBill_(v.pp_bill);
    const cbc = ppHasCbc_(v.labs);
    const months = ppAgeMonths_(v.age);
    const child = months !== null && months < PP_CHILD_MONTHS_;
    const ironDrug = drugs.some(function (d) { return PP_IRON_DRUG_RE_.test(String(d && d.name != null ? d.name : '')); });
    let billMissing = false;
    labels.forEach(function (label) {
      const kind = ppBhKind_(label);
      if (!kind) {
        const fyMap = unknown.get(Number(v.fy)) || new Map();
        fyMap.set(label, (fyMap.get(label) || 0) + 1);
        unknown.set(Number(v.fy), fyMap);
        return;
      }
      kinds[kind] = true;
      if (kind === 'iron' && child) {
        if (cbc) items.push(mk(v, 'BH', 'child-hb', label, 1));
        if (ironDrug) items.push(mk(v, 'BH', 'child-iron', label, 1));
        return;
      }
      // A label without the visit's evidence is not a service: no item at all (owner 2026-12-24: hide, do not list).
      if (ppBillKind_(kind)) {
        if (!bill) billMissing = true;
        else if (!bill[kind]) return;
      }
      if (PP_CBC_KINDS_.indexOf(kind) >= 0 && !cbc) return;
      if (kind === 'pill-comb' || kind === 'pill-prog') {
        if (pillItems[kind]) return;
        pillItems[kind] = mk(v, 'BH', kind, label, sums[kind] || 1);
        items.push(pillItems[kind]);
        return;
      }
      items.push(mk(v, 'BH', kind, label, 1));
    });
    if (billMissing) billUnknown[Number(v.fy)] = (billUnknown[Number(v.fy)] || 0) + 1;
    // A charge without its label is the service itself.
    if (bill) PP_BILL_ITEMS_.forEach(function (b) {
      if (!bill[b.kind] || kinds[b.kind]) return;
      kinds[b.kind] = true;
      items.push(mk(v, 'BILL', b.kind, ppKindOf_(b.kind).label, 1));
    });
    ['pill-comb', 'pill-prog'].forEach(function (kind) {
      if (sums[kind] && !pillItems[kind]) items.push(mk(v, 'DRUG', kind, ppKindOf_(kind).label, sums[kind]));
    });
    if (hasDmpa || String(v.fp_charge) === 'Y') items.push(mk(v, 'DRUG', 'inject', ppKindOf_('inject').label, 1));
    const dx = ppCodes_(String(v.pdx || '') + ' ' + String(v.sdx || ''));
    if (dx.indexOf('Z121') >= 0) items.push(mk(v, 'DX', 'fit', ppKindOf_('fit').label, 1));

    if (!ppNonThaiCid_(v.cid)) {
      const reasons = [];
      if (dx.indexOf('Z392') >= 0 && !kinds['pp-exam'] && !kinds['pp-drug'] && !PP_THAI_TRAD_RE_.test(String(v.clinic || ''))) reasons.push('Z39.2 ไม่มีป้ายตรวจหลังคลอด');
      if (PP_PREG_LAB_RE_.test(String(v.labs || '')) && !kinds['preg-test']) reasons.push('มี lab Pregnancy Test ไม่มีป้าย 30014');
      const op = ppCodes_(v.op);
      if (op.indexOf('2724') >= 0 || op.indexOf('2411') >= 0) reasons.push('ตัดชิ้นเนื้อช่องปาก (PPFS-048) ไม่สร้างอัตโนมัติ');
      if (reasons.length) candidates.push({ visit_key: v.visit_key, fy: Number(v.fy), date: v.date, time: v.time, hn: v.hn, cid: v.cid, name: v.name, right: v.right_main, reasons: reasons });
    }
  });

  // Every later step (groups, dental pairs, KTB merge, quotas) follows (date, time, src), whatever order the visits came in.
  items.sort(ppRegCompare_);

  // 2. Checks that do not depend on other items: switch, price, Thai ID, sex, age.
  const sexCache = new Map();
  const fail = function (it, status, reason) { it.status = status; it.reason = reason; it.qty = 0; };
  items.forEach(function (it) {
    if (!kindOn(it.fy, it.kind)) return fail(it, 'excluded', 'ชนิดนี้ตั้งค่าไม่นับ');
    if (!it.code || !priceOf(it.fy, it.code)) return fail(it, 'excluded', 'ไม่มีราคาในปีงบนี้');
    if (ppNonThaiCid_(it.cid)) return fail(it, 'ineligible', 'ไม่ใช่คนไทย');
    const lim = PP_LIMITS_[it.code];
    if (!lim) return undefined;
    if (lim.sex === 'F') {
      if (!sexCache.has(it.name)) sexCache.set(it.name, ppSexOf_(it.name));
      if (sexCache.get(it.name) === 'M') return fail(it, 'ineligible', 'เพศไม่อยู่ในเกณฑ์');
    }
    if (lim.age) {
      const v = factsOf(it).age;
      if (v !== null && v !== undefined && (v < lim.age[0] || v > lim.age[1])) return fail(it, 'ineligible', 'อายุไม่อยู่ในเกณฑ์ (' + lim.age[0] + '–' + lim.age[1] + ' ปี)');
    }
    if (lim.months && ppRegBand_(lim, factsOf(it).months) === -1) return fail(it, 'ineligible', 'อายุไม่อยู่ในเกณฑ์ (' + lim.monthsText.replace(/^อายุ /, '') + ')');
    return undefined;
  });

  // 3. Pregnancy / delivery groups over the items that passed so far, then the dental pairs.
  const live = items.filter(function (it) { return it.status === 'counted'; });
  const preg = ppPregnancyGroups_(live.filter(function (it) { return ppKindOf_(it.kind).group === 'pregnancy'; }), factsOf);
  const deliv = ppDeliveryGroups_(live.filter(function (it) { return ppKindOf_(it.kind).group === 'delivery'; }));
  const dropped = new Set();
  const pairs = new Map();
  live.forEach(function (it) {
    if (it.kind !== 'dental-exam' && it.kind !== 'dental-clean') return;
    const g = preg.get(it);
    if (!pairs.has(g)) pairs.set(g, { exam: [], clean: [] });
    pairs.get(g)[it.kind === 'dental-exam' ? 'exam' : 'clean'].push(it);
  });
  pairs.forEach(function (p) {
    const n = Math.min(p.exam.length, p.clean.length);
    for (let i = 0; i < n; i++) {
      const a = p.exam[i], b = p.clean[i];
      const early = ppRegCompare_(a, b) <= 0 ? a : b;
      dropped.add(early);
    }
    p.exam.slice(n).concat(p.clean.slice(n)).forEach(function (it) { fail(it, 'ineligible', 'ยังไม่ครบตรวจฟันและขัดฟัน'); });
  });
  items = items.filter(function (it) { return !dropped.has(it); });

  // 4. Krungthai groups: merge with a visit item or add as an item of their own. One group per (ID number, date, code)
  //    matches one item (KTB doc 5.2-5.3): a repeat of a key already taken is left out, whether a visit item or an earlier
  //    group took it.
  const firstOf = new Map();
  items.forEach(function (it) {
    const c = ppCid13_(it.cid);
    if (!c) return;
    const k = c + '|' + it.date + '|' + it.code;
    if (!firstOf.has(k)) firstOf.set(k, it);
  });
  ktbGroups.forEach(function (g) {
    const c = ppCid13_(g.cid);
    const kind = ppKindOfCode_(g.code);
    const fy = ppFyOfDate_(g.date);
    if (!c || !kind || !kindOn(fy, kind)) return;
    const p = priceOf(fy, g.code);
    if (!p) return;
    const hit = firstOf.get(c + '|' + g.date + '|' + g.code);
    if (hit) { if (!hit.ktb) hit.ktb = g; return; }
    const it = {
      key: '', visit_key: '', src: 'KTB', kind: kind, code: g.code, label: ppKindOf_(kind).label, fy: fy, date: g.date, time: '', vn: '', hn: '', cid: c,
      name: g.name, right: g.right, rep: g.rep, seq: '', qty: 1, qtyIn: 1, rate: ppRegRate_(p.rate), category: p.category, priceName: p.name, status: 'counted', reason: '', ktb: g
    };
    items.push(it);
    firstOf.set(c + '|' + g.date + '|' + g.code, it);
  });

  // 5. Quotas, in the order of the visits across all fiscal years.
  items.sort(ppRegCompare_);
  const st = new Map();
  const get = function (k) { let s = st.get(k); if (!s) { s = { n: 0, first: '', last: '', packs: 0 }; st.set(k, s); } return s; };
  const keys = new Map();
  items.forEach(function (it) {
    const pat = ppRegPatient_(it.cid, it.hn);
    const lim = PP_LIMITS_[it.code] || {};
    const isKtb = it.src === 'KTB';
    const packs = lim.packsPerVisit ? true : false;
    if (it.status === 'counted' && !isKtb) {
      let reason = '';
      let qty = 1;
      let s;
      if (lim.perVisit) {
        s = get(pat + '|V|' + it.visit_key + '|' + it.code);
        if (s.n >= lim.perVisit) reason = 'เกิน ' + lim.perVisit + ' ครั้งต่อครั้งบริการ';
      }
      if (!reason && lim.perPregnancy) {
        s = get(preg.get(it) + '|' + it.code);
        if (s.n >= lim.perPregnancy) reason = 'เกิน ' + lim.perPregnancy + ' ครั้งต่อการตั้งครรภ์';
      }
      if (!reason && lim.perDelivery) {
        s = get(deliv.get(it) + '|' + it.code);
        if (s.n >= lim.perDelivery) reason = 'เกิน ' + lim.perDelivery + ' ครั้งต่อการคลอด';
      }
      if (!reason && lim.perFy) {
        s = get(pat + '|F' + it.fy + '|' + it.code);
        if (s.n >= lim.perFy) reason = lim.perFy === 1 ? 'นับไปแล้วเมื่อ ' + ppThaiDate_(s.first) + ' (1 ครั้งต่อปีงบ)' : 'เกิน ' + lim.perFy + ' ครั้งต่อปีงบ';
      }
      if (!reason && lim.everyDays) {
        s = get(pat + '|E|' + it.code);
        if (s.n && ppRegDay_(it.date) - ppRegDay_(s.last) <= lim.everyDays) reason = 'นับไปแล้วเมื่อ ' + ppThaiDate_(s.last) + ' (' + lim.everyText + ')';
      }
      if (!reason && lim.perBand) {
        s = get(pat + '|B' + ppRegBand_(lim, factsOf(it).months) + '|' + it.code);
        if (s.n >= lim.perBand) reason = 'นับไปแล้วเมื่อ ' + ppThaiDate_(s.first) + ' (1 ครั้งต่อช่วงอายุ)';
      }
      if (!reason && lim.lifetime) {
        s = get(pat + '|L|' + it.code);
        if (s.n >= lim.lifetime) reason = 'นับไปแล้วเมื่อ ' + ppThaiDate_(s.first) + ' (คนละ 1 ครั้ง)';
      }
      if (!reason && packs) {
        const vs = get(pat + '|PV|' + it.visit_key);
        const fs = get(pat + '|PF' + it.fy);
        const room = Math.min(lim.packsPerVisit - vs.packs, lim.packsPerFy - fs.packs);
        if (room <= 0) reason = lim.packsPerFy - fs.packs <= 0 ? 'เกิน ' + lim.packsPerFy + ' แผงต่อปีงบ' : 'เกิน ' + lim.packsPerVisit + ' แผงต่อครั้ง';
        else qty = Math.min(it.qtyIn, room);
      }
      if (reason) fail(it, 'ineligible', reason);
      else {
        it.qty = qty;
        if (packs && qty < it.qtyIn) it.reason = 'นับ ' + qty + ' จาก ' + it.qtyIn + ' แผง';
      }
    } else if (isKtb) {
      it.qty = it.qtyIn;
    }
    if (it.status === 'counted') {
      const use = function (k) { const s = get(k); s.n++; if (!s.first) s.first = it.date; s.last = it.date; return s; };
      if (!isKtb) {
        if (lim.perVisit) use(pat + '|V|' + it.visit_key + '|' + it.code);
        if (lim.perPregnancy) use(preg.get(it) + '|' + it.code);
        if (lim.perDelivery) use(deliv.get(it) + '|' + it.code);
      }
      if (lim.perFy) use(pat + '|F' + it.fy + '|' + it.code);
      if (lim.everyDays) use(pat + '|E|' + it.code);
      if (lim.lifetime) use(pat + '|L|' + it.code);
      if (lim.perBand) use(pat + '|B' + ppRegBand_(lim, factsOf(it).months) + '|' + it.code);
      if (packs) { get(pat + '|PV|' + it.visit_key).packs += it.qty; get(pat + '|PF' + it.fy).packs += it.qty; }
    }
    const base = isKtb ? ['C' + ppCid13_(it.cid), it.date, '', 'KTB', it.code] : [it.hn || 'C' + it.cid, it.date, it.time, it.vn, it.code];
    const k = base.join('|');
    const n = (keys.get(k) || 0) + 1;
    keys.set(k, n);
    it.key = n > 1 ? k + '#' + n : k;
  });

  // Unknown BH labels by the FY of their visits, the most frequent first: a sync shows only its own FY's.
  const unknownByFy = {};
  unknown.forEach(function (fyMap, fy) {
    const list = [];
    fyMap.forEach(function (count, label) { list.push({ label: label, count: count }); });
    list.sort(function (a, b) { return b.count - a.count; });
    unknownByFy[fy] = list;
  });
  return { items: items, candidates: candidates, unknownByFy: unknownByFy, badDrugs: badDrugs, billUnknownByFy: billUnknown };
}
