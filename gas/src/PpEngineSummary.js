// PP Claim engine, part 8: dashboard summary numbers.
// Ported from the legacy engine without the functions that build HTML, read the page, log in or export CSV.
// Changed on purpose: aggregateFundPortfolio takes the month as a parameter instead of reading the page filter.
function ppEngSummary_(X) {
const state = X.state;
const moneyFmt = X.moneyFmt;
const intFmt = X.intFmt;

function aggregateBy(keyFn){let m=new Map();state.recon.forEach(r=>{let k=keyFn(r)||'ไม่ระบุ';if(!m.has(k))m.set(k,{key:k,count:0,matched:0,people:new Set(),paid:0});let o=m.get(k);o.count++;if(X.isMatchedStatus(r.matchStatus))o.matched++;if(r.cid||r.hn)o.people.add(r.cid||r.hn);o.paid+=r.paid});return [...m.values()].map(x=>({...x,peopleCount:x.people.size}))}
function fundDashboardClaimValue(r){
 let v=r.registeredExpected;if(v!=null&&Number.isFinite(Number(v)))return X.num(v);
 if(X.num(r.claim_expected)>0)return X.num(r.claim_expected);
 return r.expected!=null?X.num(r.expected):0;
}
function aggregateFundPortfolio(month=''){
 let base=state.recon.filter(r=>!month||X.monthKey(r.date)===month),m=new Map();
 base.forEach(r=>{
   if(r._nonFinancialEvidenceOnly||r.matchStatus==='evidence-only')return;
   // Ineligible items have no entitlement: they stay out of the fund's counts, money and status buckets (the services rows count them).
   if(r.matchStatus==='ineligible'||r.matchStatus==='paid-ineligible')return;
   let key=fundAuditKey(r)||'ไม่ระบุ';
   if(!m.has(key))m.set(key,{key,count:0,people:new Set(),registered:0,registeredN:0,expected:0,expectedN:0,paid:0,status:{paid:0,partial:0,'rep-confirmed':0,ambiguous:0,unpaid:0}});
   let o=m.get(key);o.count++;if(r.cid||r.hn)o.people.add(r.cid||r.hn);
   let reg=fundDashboardClaimValue(r);if(reg>0){o.registered+=reg;o.registeredN++}
   if(r.expected!=null&&X.num(r.expected)>0){o.expected+=X.num(r.expected);o.expectedN++}
   o.paid+=X.num(r.paid);
   let st=['paid','partial','rep-confirmed','ambiguous'].includes(r.matchStatus)?r.matchStatus:'unpaid';o.status[st]++;
 });
 return [...m.values()].map(o=>{
   let found=o.status.paid+o.status.partial+o.status['rep-confirmed']+o.status.ambiguous;
   let allocated=o.status.paid+o.status.partial;
   let outstanding=o.expectedN?Math.max(0,o.expected-o.paid):0;
   let recovery=o.expectedN&&o.expected>0?o.paid/o.expected*100:null;
   let matchRate=o.count?found/o.count*100:0;
   let allocationRate=o.count?allocated/o.count*100:0;
   let health='good',healthText='ปกติ';
   if(o.status.unpaid>0||(recovery!=null&&recovery<80)){health='bad';healthText='ต้องติดตาม'}
   else if(o.status['rep-confirmed']>0||o.status.ambiguous>0||o.status.partial>0||(recovery!=null&&recovery<99.5)){health='watch';healthText='เฝ้าระวัง'}
   return {...o,peopleCount:o.people.size,found,allocated,outstanding,recovery,matchRate,allocationRate,health,healthText};
 });
}
function percentile(values,p){
 let a=values.filter(v=>Number.isFinite(v)).sort((x,y)=>x-y);if(!a.length)return 0;if(a.length===1)return a[0];
 let idx=(a.length-1)*p,lo=Math.floor(idx),hi=Math.ceil(idx);return lo===hi?a[lo]:a[lo]+(a[hi]-a[lo])*(idx-lo)
}
function executiveAlertData(rows){
 let positives=rows.map(x=>X.num(x.outstanding)).filter(v=>v>0),p50=percentile(positives,.50),p75=percentile(positives,.75),totalOutstanding=rows.reduce((s,x)=>s+X.num(x.outstanding),0);
 let alerts=rows.map(x=>{
   let score=0,reasons=[],share=totalOutstanding>0?X.num(x.outstanding)/totalOutstanding*100:0;
   let highOutstanding=x.outstanding>0&&(x.outstanding>=Math.max(1000,p75)||share>=15);
   let midOutstanding=!highOutstanding&&x.outstanding>0&&(x.outstanding>=Math.max(500,p50)||share>=5);
   if(highOutstanding){score+=3;reasons.push(`ยอดค้างสูง ${moneyFmt.format(x.outstanding)} บาท${share>=5?` (${share.toFixed(1)}%)`:''}`)}
   else if(midOutstanding){score+=1;reasons.push(`ยอดคงค้าง ${moneyFmt.format(x.outstanding)} บาท`)}
   if(x.recovery!=null){if(x.recovery<60){score+=4;reasons.push(`อัตราชดเชยต่ำมาก ${x.recovery.toFixed(1)}%`)}else if(x.recovery<80){score+=3;reasons.push(`อัตราชดเชยต่ำ ${x.recovery.toFixed(1)}%`)}else if(x.recovery<95){score+=2;reasons.push(`อัตราชดเชย ${x.recovery.toFixed(1)}%`)}else if(x.recovery<99.5){score+=1;reasons.push(`ชดเชยยังไม่ครบ ${x.recovery.toFixed(1)}%`)}}
   let rep=x.status?.['rep-confirmed']||0,amb=x.status?.ambiguous||0,partial=x.status?.partial||0,unpaid=x.status?.unpaid||0;
   if(rep>0){score+=rep>=3?3:2;reasons.push(`พบ REP แต่รอจัดสรร ${intFmt.format(rep)} รายการ`)}
   if(unpaid>0){score+=unpaid>=5?4:3;reasons.push(`ยังไม่พบชดเชย ${intFmt.format(unpaid)} รายการ`)}
   if(amb>0){score+=amb>=3?3:2;reasons.push(`ยอดกำกวม ${intFmt.format(amb)} รายการ`)}
   if(partial>0){score+=1;reasons.push(`ชดเชยบางส่วน ${intFmt.format(partial)} รายการ`)}
   let abnormal=amb+partial+unpaid;
   let level=score>=7?'critical':score>=4?'high':score>=2?'watch':'normal';
   let levelText=level==='critical'?'วิกฤต':level==='high'?'ต้องติดตาม':level==='watch'?'เฝ้าระวัง':'ปกติ';
   return {...x,alertScore:score,alertReasons:reasons,alertLevel:level,alertLevelText:levelText,abnormal,shareOutstanding:share}
 }).sort((a,b)=>b.alertScore-a.alertScore||b.outstanding-a.outstanding||((a.recovery??101)-(b.recovery??101)));
 return {alerts,p50,p75,totalOutstanding};
}
// Changed on purpose: matchRate leaves ineligible rows out (they have no entitlement to match); count keeps them.
function aggregateServices(){let m=new Map();state.recon.forEach(r=>{let key=r.service_type||r.source_sheet||r.fund_sub||r.items?.[0]||'ไม่ระบุรายการ';if(!m.has(key))m.set(key,{key,count:0,counted:0,matched:0,people:new Set(),expected:0,expectedN:0,paid:0});let o=m.get(key);o.count++;if(r.ineligible!==true)o.counted++;if(X.isMatchedStatus(r.matchStatus))o.matched++;if(r.cid||r.hn)o.people.add(r.cid||r.hn);if(r.expected!=null){o.expected+=r.expected;o.expectedN++}o.paid+=r.paid});return [...m.values()].map(o=>({...o,peopleCount:o.people.size,matchRate:o.counted?o.matched/o.counted*100:0,gap:o.expectedN?o.paid-o.expected:null}))}
function fundAuditKey(r){
 if(state.serviceMode==='sheet-services')return X.normText(r.source_sheet||r.fund_sub||r.service_type)||'ไม่ระบุ';
 return X.normText(r.fund_sub||r.source_sheet||r.service_type||r.right_sub||r.right_main)||'ไม่ระบุ';
}

function monthSummary(){let m=new Map();state.recon.forEach(r=>{let k=X.monthKey(r.date);if(!m.has(k))m.set(k,{key:k,count:0,matched:0,people:new Set(),paid:0,expected:0,expectedN:0});let o=m.get(k);o.count++;if(X.isMatchedStatus(r.matchStatus))o.matched++;if(r.cid||r.hn)o.people.add(r.cid||r.hn);o.paid+=r.paid;if(r.expected!=null){o.expected+=r.expected;o.expectedN++}});return [...m.values()].sort((a,b)=>a.key.localeCompare(b.key))}

return {
  aggregateBy,
  fundDashboardClaimValue,
  aggregateFundPortfolio,
  percentile,
  executiveAlertData,
  aggregateServices,
  fundAuditKey,
  monthSummary
};
}

// Dashboard numbers of one engine run for fiscal year fy: rows and jobs dated outside the year are left out.
// E.state.recon is restored afterwards. Summary = { cards, months, funds, services, refs } (spec 6).
// A service carries its topStatus and its PPFS price (renderServiceReport has no price column; IRC adds one).
// Card formulas follow renderOverview: expected is the entitlement of the year's priced rows, paid the PP(AI) of the
// year's Statement rows (matched or not), matchRate the share of rows with a matched status, atRisk the jobs' financial risk, critical their
// critical count.
function ppSummarize_(E, exceptions, fy) {
  // Aliases of the helpers in PpEngine.js: the scope test reads each file for the names it declares.
  const inFy = ppInFy_;
  const refSummary = ppRefSummary_;
  const state = E.state, saved = state.recon, savedStm = state.stm;
  try {
    const rows = saved.filter(function (r) { return inFy(r.date, fy); });
    const jobs = (exceptions || []).filter(function (e) { return inFy(e.date, fy); });
    const stmRows = (savedStm || []).filter(function (x) { return inFy(x.date, fy); });
    state.recon = rows;
    state.stm = stmRows;
    // An ineligible row has no entitlement to match, so it leaves both sides of the rate.
    const counted = rows.filter(function (r) { return r.ineligible !== true; });
    const matched = counted.filter(function (r) { return E.isMatchedStatus(r.matchStatus); }).length;
    const cards = {
      expected: rows.filter(function (r) { return r.expected != null; }).reduce(function (a, r) { return a + r.expected; }, 0),
      paid: stmRows.reduce(function (a, x) { return a + E.num(x.pp_paid); }, 0),
      atRisk: jobs.reduce(function (a, e) { return a + E.num(e.financialRisk); }, 0),
      matchRate: counted.length ? matched / counted.length * 100 : 0,
      critical: jobs.filter(function (e) { return e.priority === 'critical'; }).length
    };
    // Money paid for an item outside the criteria (paid-ineligible, PP doc 8.6) expects nothing, so it is not "ได้รับ" of
    // its month or service, which would then look paid over what it should get: it is shown apart, as paidIneligible.
    const piMonth = new Map(), piService = new Map();
    rows.forEach(function (r) {
      if (r.matchStatus !== 'paid-ineligible') return;
      const p = E.num(r.paid);
      const mk = E.monthKey(r.date), sk = r.service_type || r.source_sheet || r.fund_sub || (r.items && r.items[0]) || 'ไม่ระบุรายการ';
      piMonth.set(mk, (piMonth.get(mk) || 0) + p);
      piService.set(sk, (piService.get(sk) || 0) + p);
    });
    const less = function (paid, pi) { return pi ? Math.round((paid - pi) * 100) / 100 : paid; };
    const months = E.monthSummary().map((o) => ({
      month: o.key, expected: o.expected, paid: less(o.paid, piMonth.get(o.key)), count: o.count, matched: o.matched,
      paidIneligible: Math.round((piMonth.get(o.key) || 0) * 100) / 100
    }));
    const fundRows = E.aggregateFundPortfolio('');
    const alertOf = new Map();
    E.executiveAlertData(fundRows).alerts.forEach(function (a) {
      alertOf.set(a.key, { level: a.alertLevel, score: a.alertScore, reasons: a.alertReasons });
    });
    const funds = fundRows.map((o) => ({
      fund: o.key, count: o.count, people: o.peopleCount, registered: o.registered, expected: o.expected,
      paid: o.paid, outstanding: o.outstanding, recovery: o.recovery, alert: alertOf.get(o.key)
    }));
    // topStatus: the match status most rows of the service have (first seen wins a tie). Same grouping key as aggregateServices.
    // price: the PPFS rate of the rule the service's rows bind to; null when the rows bind to several rates or a row to none.
    const statusOf = new Map(), ratesOf = new Map(), ineligibleOf = new Map();
    rows.forEach(function (r) {
      const key = r.service_type || r.source_sheet || r.fund_sub || (r.items && r.items[0]) || 'ไม่ระบุรายการ';
      if (!statusOf.has(key)) { statusOf.set(key, new Map()); ratesOf.set(key, new Set()); }
      if (r.ineligible === true) ineligibleOf.set(key, (ineligibleOf.get(key) || 0) + 1);
      const c = statusOf.get(key), s = r.matchStatus || '';
      c.set(s, (c.get(s) || 0) + 1);
      const p = E.deterministicOfficialPriceForService(r);
      ratesOf.get(key).add(p ? Math.round(E.num(p.rate) * 100) / 100 : null);
    });
    const priceOf = function (key) {
      const set = ratesOf.get(key);
      return set && set.size === 1 && !set.has(null) ? set.values().next().value : null;
    };
    const topStatus = function (key) {
      let best = '', n = 0;
      (statusOf.get(key) || new Map()).forEach(function (v, s) { if (v > n) { n = v; best = s; } });
      return best;
    };
    const services = E.aggregateServices().map((o) => ({
      service: o.key, rate: o.matchRate, count: o.count, expected: o.expected, paid: less(o.paid, piService.get(o.key)), topStatus: topStatus(o.key),
      price: priceOf(o.key), ineligible: ineligibleOf.get(o.key) || 0, paidIneligible: Math.round((piService.get(o.key) || 0) * 100) / 100
    }));
    const summary = { cards: cards, months: months, funds: funds, services: services, refs: refSummary(E, rows) };
    return summary;
  } finally {
    state.recon = saved;
    state.stm = savedStm;
  }
}
