// PP Claim engine, part 5: composite packages and statement allocation.
function ppEngAlloc_(X) {
const state = X.state;
const moneyFmt = X.moneyFmt;
const OFFICIAL_SERVICE_ALIAS_RULES = X.OFFICIAL_SERVICE_ALIAS_RULES;
const COMPOSITE_CLAIM_RULES = X.COMPOSITE_CLAIM_RULES;

function compositeServiceText(s){return X.normText([s.service_type,s.source_sheet,s.fund_sub,s.item_detail,s.ppfs,...(s.items||[])].filter(Boolean).join(' | ')).toLowerCase()}
function compositePriceExists(comp){
 let rows=officialPriceRows().filter(p=>Math.abs(X.num(p.rate)-X.num(comp.rate))<.001&&comp.match.test(X.normText((p.category||'')+' '+(p.name||'')).toLowerCase()));
 if(rows.length)return true;

 return OFFICIAL_SERVICE_ALIAS_RULES.some(r=>{
   if(Math.abs(X.num(r.rate)-X.num(comp.rate))>.001)return false;
   let txt=X.normText([r.id,r.canonicalFund,r.canonicalService].filter(Boolean).join(' ')).toLowerCase();
   return comp.match.test(txt)
 });
}
function solveKnownCompositeClaim(candidates,target){
 let t=Math.round(X.num(target)*100)/100,pool=X.uniqServices(candidates);
 for(const rule of COMPOSITE_CLAIM_RULES){
  if(Math.abs(t-rule.total)>.001)continue;
  let anchor=pool.find(s=>rule.anchor.test(compositeServiceText(s))),amountOnlyRecovery=false;

  if(!anchor)continue;
  let used=new Set(),allocations=[],virtual=[],ok=true;
  for(const comp of rule.components){
   let svc=pool.find(s=>!used.has(s._id)&&comp.match.test(compositeServiceText(s)));
   if(svc){used.add(svc._id);allocations.push({service:svc,amount:comp.rate,label:comp.label});continue}
   if(rule.requireAllActual){ok=false;break}
   if(comp.allowVirtual&&compositePriceExists(comp)){virtual.push({label:comp.label,amount:comp.rate,source:'ตารางราคา PPFS69',component:comp});continue}
   if(comp.required){ok=false;break}
   ok=false;break;
  }
  let sum=allocations.reduce((a,x)=>a+X.num(x.amount),0)+virtual.reduce((a,x)=>a+X.num(x.amount),0);
  if(ok&&Math.abs(sum-t)<.001){
   let full=[...allocations.map(a=>({label:a.label||a.service.service_type||a.service.source_sheet,amount:a.amount,registered:true,serviceId:a.service._id})),...virtual.map(v=>({label:v.label,amount:v.amount,registered:false,source:v.source}))];
   let formula=full.map(x=>`${x.label} ${moneyFmt.format(x.amount)}`).join(' + ');
   return {rule,allocations,virtual,full,formula,total:t,amountOnlyRecovery};
  }
 }
 return null;
}
function compositeDerivedSheet(label){
 let t=X.normText(label).toLowerCase();
 if(/ทดสอบ.*ตั้งครรภ์|pregnancy/.test(t))return 'ทดสอบการตั้งครรภ์';
 if(/แล็บ\s*1|อัลตราซาวน์|ฝากครรภ์|ใกล้ครบกำหนด/.test(t))return 'ฝากครรภ์(30011)';
 if(/ตรวจหลังคลอด/.test(t))return 'หลังคลอด(30015)';
 if(/ยาเสริมธาตุเหล็ก.*ไอโอดีน|triferdine/.test(t))return 'Triferdine(30016)';
 if(/ฝังยาคุม|ยาฝังคุม|ถอดยาฝัง|ถอดยาคุม/.test(t))return 'วางแผนครอบครัว';
 if(/ยุติการตั้งครรภ์/.test(t))return 'การยุติการตั้งครรภ์';
 return 'PPFS69 Derived'
}
function compositeDerivedCode(label){
 let t=X.normText(label).toLowerCase();
 if(/ทดสอบ.*ตั้งครรภ์|pregnancy/.test(t))return '30014';
 if(/แล็บ\s*1/.test(t))return '30012';
 if(/ใกล้ครบกำหนด|30013/.test(t))return '30013';
 if(/อัลตราซาวน์/.test(t))return '30010';
 if(/^ฝากครรภ์$|ดูแลการฝากครรภ์/.test(t))return '30011';
 if(/ตรวจหลังคลอด/.test(t))return '30015';
 if(/ยาเสริมธาตุเหล็ก.*ไอโอดีน|triferdine/.test(t))return '30016';
 if(/ถอดยาฝัง|ถอดยาคุม/.test(t))return 'FP002_2';
 if(/ฝังยาคุม|ยาฝังคุม|implanon|nor\s*plant/.test(t))return 'FP002_1';
 return ''
}
function materializeKnownCompositeVirtualServices(bundle,stm){
 if(!bundle||!Array.isArray(bundle.virtual)||!bundle.virtual.length)return bundle;
 let anchor=bundle.allocations?.[0]?.service||{},derived=[],allocations=[...(bundle.allocations||[])];
 bundle.virtual.forEach((v,idx)=>{
   let code=compositeDerivedCode(v.label),sheet=compositeDerivedSheet(v.label);
   let id=['DERIVED_COMPOSITE',X.statementNaturalKey(stm),bundle.rule?.id||'RULE',code||X.normText(v.label),idx].join('|');
   let s={
     row:'DERIVED-'+(bundle.rule?.id||'RULE')+'-'+(code||idx+1),
     date:anchor.date||stm.date||'',time:anchor.time||'',
     hn:anchor.hn||stm.hn||'',cid:anchor.cid||stm.cid||'',name:anchor.name||stm.name||'',
     fund_sub:sheet,right_main:anchor.right_main||stm.maininscl||'',right_sub:anchor.right_sub||'',
     rep_ref:'',seq:'',registry_rep_ref:'',registry_seq:'',
     claim_rep_ref:X.normREP(stm.rep||''),claim_seq:X.normText(stm.seq||'').replace(/\.0$/,''),
     claim_ref_source:'Statement + Validated Composite '+(bundle.rule?.id||''),
     claim_ref_evidence:[stm],claim_ref_ambiguous:false,
     claim_reference:anchor.claim_reference||stm.tran||'',
     source_sheet:sheet,service_type:v.label,item_detail:(code?code+' ':'')+v.label,
     ppfs:(code?code+' ':'')+v.label,items:[(code?code+' ':'')+v.label],
     claim_expected:X.num(v.amount),
     _derivedFromCompositeClaim:true,_serviceRule:bundle.rule?.id||'',
     _canonicalServiceLabel:v.label,_officialServiceCode:code,
     _derivedEvidence:'PP(AI) ตรงกฎ Composite ที่ยืนยันแล้ว และองค์ประกอบมีอยู่ในตารางราคา PPFS69',
     _id:id,claims:[],paid:0,matchStatus:'unpaid',priceHints:[],repPaymentEvidence:[stm]
   };
   // IRC: a virtual component gets its own stable key (anchor key + its row label, which holds the PPFS code).
   if(anchor._key)s._key=anchor._key+'>'+s.row;
   derived.push(s);allocations.push({service:s,amount:X.num(v.amount),label:v.label,derived:true})
 });
 return {
   ...bundle,
   allocations,
   derivedServices:derived,
   materializedComponents:[...(bundle.materializedComponents||[]),...derived.map(s=>({label:s._canonicalServiceLabel,amount:X.num(s.claim_expected),serviceId:s._id,service:s.service_type,derived:true}))],
   virtual:[]
 }
}
function hasCompositeClaim(r){return Array.isArray(r.claims)&&r.claims.some(c=>c.allocationStatus==='bundle-split'||c.allocationStatus==='global-bundle')}
function hasAggregateClaim(r){return Array.isArray(r.claims)&&r.claims.some(c=>['aggregate-split','bundle-split','global-bundle','package-paid','rep-aggregate','statement-quantity','validated-basket'].includes(c.allocationStatus))}
function aggregateEvidenceType(r){
 let claims=Array.isArray(r.claims)?r.claims:[];
 if(claims.some(c=>c.allocationStatus==='rep-aggregate'))return 'REP+CID/HN ตรง Statement และบริการใน REP รวมราคาทางการตรง PP(AI)';
 if(claims.some(c=>c.allocationStatus==='validated-basket')){
   let rules=[...new Set(claims.map(c=>c.bundleRule||c.basketRule).filter(Boolean))];
   if(rules.some(r=>String(r).includes('5910')))return 'TOP 5,910 Guard: พบยุติการตั้งครรภ์ 3,000 + ฝากครรภ์ 360 + ฝังยาคุม 2,150 ในผู้ป่วย/REP เดียวกัน และ PP(AI)=5,910 จึงกู้คืน Ultrasound 400';
   if(rules.some(r=>String(r).includes('5510')))return 'TOP 5,510 Registry-Missing Guard: PP(AI)=5,510 และพบ Implant 2,150 จริงในผู้ป่วย/REP เดียวกัน ระบบใช้ validated package 3,000+360+2,150 เพื่อกู้คืน TOP/ANC ที่ทะเบียน PP อาจตกหล่น';
   if(rules.some(r=>String(r).includes('PREGTEST_FERROFOLIC_155')))return 'Pregnancy + Ferrofolic 155 Guard: PP(AI)=155 และพบ Pregnancy test 75 จริง จึงกู้คืน Ferrofolic 80 ที่ทะเบียนอาจตกหล่น ตามสูตรที่ยืนยันจาก HIS/Statement';
   return 'Validated Statement Basket Guard: สูตรบริการ/จำนวนหน่วยที่ยืนยันแล้ว + อัตรา PPFS69 ตรง PP(AI)';
 }
 if(claims.some(c=>c.allocationStatus==='global-bundle'))return 'ทะเบียนบริการจริง + วิเคราะห์ยอดรวมด้วยตารางราคา PPFS69';
 if(claims.some(c=>c.allocationStatus==='bundle-split'))return 'ทะเบียนบริการ + ตารางราคา PPFS69';
 if(claims.some(c=>c.allocationStatus==='aggregate-split'))return 'ทะเบียนบริการจริงครบองค์ประกอบ';
 if(claims.some(c=>c.allocationStatus==='package-paid'))return 'PP(AI) ตรงยอดแพ็กเกจ แต่ยังไม่สามารถแยกองค์ประกอบได้อย่างมั่นใจ';
 if(claims.some(c=>c.allocationStatus==='statement-quantity'))return 'อัตรา PPFS69 ต่อหน่วย × จำนวนหน่วยที่ยืนยันจาก Statement';
 return '';
}
function fundAuditExpectedAmount(r){
 let claims=Array.isArray(r.claims)?r.claims:[];
 if(claims.some(c=>c.allocationStatus==='package-paid'))return X.num(r.claim_expected||r.registeredExpected||r.expected);
 let v=hasAggregateClaim(r)&&X.num(r.expected)>0?X.num(r.expected):X.num(r.claim_expected||r.registeredExpected||r.expected);
 return v
}
function officialPriceRows(){
 if(Array.isArray(state._officialPriceRowsCache))return state._officialPriceRowsCache;
 state._officialPriceRowsCache=(state.prices||[]).filter(p=>p.source==='official'&&X.num(p.rate)>0);
 return state._officialPriceRowsCache
}
function suggestClaimByOfficialPrice(candidates,target){

 let t=X.num(target),pool=X.uniqServices(candidates);if(t<=0||!pool.length)return null;
 let known=pool.map(s=>({s,p:X.bestOfficialPriceForService(s)})).filter(x=>x.p&&X.num(x.p.rate)>0).slice(0,12);
 if(!known.length)return null;
 let ctx=X.contextualOfficialPrices(pool,target).slice(0,24),suggestions=[];
 for(const k of known){
   let a=X.num(k.p.rate),rem=Math.round((t-a)*100)/100;if(rem<=0)continue;
   let hits=ctx.filter(x=>Math.abs(X.num(x.p.rate)-rem)<.001);
   let sig=new Map();
   for(const x of hits){let key=X.normalizePriceText((x.p.category||'')+'|'+(x.p.name||''))+'|'+Math.round(X.num(x.p.rate)*100);if(!sig.has(key))sig.set(key,x)}
   if(sig.size===1){
     let x=[...sig.values()][0],formula=`✓ ${k.s.service_type||k.s.source_sheet||'บริการจริง'} ${moneyFmt.format(a)} + ? ${x.p.name} ${moneyFmt.format(rem)}`;
     suggestions.push({formula,missingNames:[x.p.name],score:(k.p._matchScore||70)+(x.score||0),note:`ข้อเสนอเพื่อการตรวจสอบเท่านั้น: PP(AI) ${moneyFmt.format(t)} อาจประกอบด้วย ${formula} · ระบบไม่จัดสรรอัตโนมัติจากยอดเงิน`})
   }
 }
 if(!suggestions.length)return null;
 suggestions.sort((a,b)=>b.score-a.score);
 return suggestions[0]
}
function applyAllocations(x,allocs,method,status='allocated',meta={}){
 let formula=meta.formula||X.allocationFormula(allocs),target=X.num(x.pp_paid),extra={...meta};delete extra.formula;
 (allocs||[]).forEach(({service,amount})=>{
   service.claims.push({...x,...extra,matchMethod:method,allocatedPP:amount,stmPP:target,allocationFormula:formula,allocationStatus:status});
   service.paid=Math.round((X.num(service.paid)+X.num(amount))*100)/100;
 });
 return formula;
}
function buildPaidStatementPatientIndex(){
 let repCID=new Map(),repHN=new Map();
 (state.stm||[]).filter(x=>X.num(x.pp_paid)>0).forEach(x=>{
   if(x.rep&&x.cid)X.pushMapArray(repCID,String(x.rep)+'|'+x.cid,x);
   if(x.rep&&x.hn)X.pushMapArray(repHN,String(x.rep)+'|'+x.hn,x)
 });
 return {repCID,repHN}
}
function statementRowsForExactService(s,idx){
 let rows=[];
 for(const rep of X.serviceMatchREPs(s)){
   if(s.cid)rows.push(...(idx.repCID.get(String(rep)+'|'+s.cid)||[]));
   if(s.hn)rows.push(...(idx.repHN.get(String(rep)+'|'+s.hn)||[]))
 }
 rows=X.uniqueStatementRows(rows).filter(x=>X.num(x.pp_paid)>0);
 if(s.date){
   let sameDate=rows.filter(x=>!x.date||x.date===s.date);
   if(sameDate.length)rows=sameDate
 }
 return rows
}
function exactStatementReconciliationGuard(){
 let idx=buildPaidStatementPatientIndex(),count=0,amountCorrected=0,rowsFixed=[],removed=new Set();
 let services=(state.services||[]).filter(s=>!s._supersededByCompositeClaim);

 let allocIdx=buildStatementAllocationIndexMap(services);
 for(const s of services){
   let ei=X.expectedInfoForService(s),p=ei?.price,expected=X.num(ei?.amount);
   if(!p?._deterministicRule||expected<=0)continue;
   if(X.num(s.paid)+0.009>=expected)continue;

   let exact=statementRowsForExactService(s,idx).filter(x=>Math.abs(X.num(x.pp_paid)-expected)<.001);
   if(exact.length!==1)continue;
   let x=exact[0],key=X.statementNaturalKey(x),a0=allocIdx.get(key);

   if(a0&&[...a0.serviceIds].some(id=>id!==s._id))continue;

   let before=X.num(s.paid),same=(s.claims||[]).filter(c=>X.statementNaturalKey(c)===key),claim;
   if(same.length){
     claim=same[0];
     claim.allocatedPP=expected;claim.stmPP=X.num(x.pp_paid);claim.pp_paid=X.num(x.pp_paid);
     claim.allocationFormula=`${X.allocationServiceLabel(s)} ${moneyFmt.format(expected)}`;
     claim.allocationStatus='official-exact-reconciled';
     claim.matchMethod=(claim.matchMethod?claim.matchMethod+' + ':'')+'Exact Statement Reconciliation Guard';

     let keep=claim;
     s.claims=(s.claims||[]).filter(c=>X.statementNaturalKey(c)!==key||c===keep)
   }else{
     claim={...x,matchMethod:'REP+CID/HN + Exact Statement Reconciliation Guard',allocatedPP:expected,stmPP:X.num(x.pp_paid),allocationFormula:`${X.allocationServiceLabel(s)} ${moneyFmt.format(expected)}`,allocationStatus:'official-exact-reconciled'};
     s.claims.push(claim)
   }
   s.paid=Math.round((s.claims||[]).reduce((sum,c)=>sum+X.num(c.allocatedPP),0)*100)/100;
   amountCorrected+=Math.max(0,s.paid-before);count++;rowsFixed.push({serviceId:s._id,statementKey:key,expected,before,after:s.paid,rep:x.rep,tran:x.tran})
   let ai=allocIdx.get(key)||{allocated:0,serviceIds:new Set()};ai.allocated=Math.max(ai.allocated,expected);if(s._id)ai.serviceIds.add(s._id);allocIdx.set(key,ai);

   removed.add(key)
 }
 // IRC (speed): drop every corrected statement in one pass (nothing in the loop reads these lists; same rows, same order).
 if(removed.size){
   let keep=z=>!removed.has(X.statementNaturalKey(z));
   state.residualSTM=(state.residualSTM||[]).filter(keep);
   state.ambiguousSTM=(state.ambiguousSTM||[]).filter(keep);
   state.unmatchedSTM=(state.unmatchedSTM||[]).filter(keep);
   state.priceSuggestions=(state.priceSuggestions||[]).filter(keep)
 }
 state.exactStatementCorrections={count,amountCorrected:Math.round(amountCorrected*100)/100,rows:rowsFixed};
 return state.exactStatementCorrections
}
function statementRowsForRepPatient(x,stmRepCID,stmRepHN){
 let rows=[];
 if(x?.rep&&x?.cid)rows.push(...(stmRepCID.get(String(x.rep)+'|'+x.cid)||[]));
 if(x?.rep&&x?.hn)rows.push(...(stmRepHN.get(String(x.rep)+'|'+x.hn)||[]));
 return X.uniqueStatementRows(rows).filter(z=>X.num(z.pp_paid)>0)
}
function reserveCandidatesForExactStatementDate(x,b,stmRepCID,stmRepHN){
 if(!x?.rep||!x?.date||!b)return b;
 let stmtRows=statementRowsForRepPatient(x,stmRepCID,stmRepHN);
 if(stmtRows.length<2)return b;
 let stmtDates=new Set(stmtRows.map(z=>z.date).filter(Boolean));
 if(stmtDates.size<2)return b;
 let reserved=s=>!!(s?.date&&s.date!==x.date&&stmtDates.has(s.date));
 let filter=arr=>X.uniqServices((arr||[]).filter(s=>!reserved(s)));
 let next={...b,rep:filter(b.rep),seq:filter(b.seq),pd:filter(b.pd),repDatePool:filter(b.repDatePool),preferred:filter(b.preferred),pool:filter(b.pool)};
 if(next.pool.length!==b.pool.length){
   next.method=(b.method?b.method+' + ':'')+'Statement Date Reservation Guard';
   next.dateReservedCount=b.pool.length-next.pool.length
 }
 return next
}
function isoDayNumber(d){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(d||''))return null;
 let [y,m,day]=String(d).split('-').map(Number),t=Date.UTC(y,m-1,day);
 return Number.isFinite(t)?Math.floor(t/86400000):null
}
function sameStatementPatient(s,x){
 let xc=X.normCID(x?.cid||''),xh=X.normHN(x?.hn||''),sc=X.normCID(s?.cid||''),sh=X.normHN(s?.hn||'');
 if(xc&&sc)return xc===sc;
 if(xh&&sh)return xh===sh;
 if(xc&&xh){
   if(sc&&sc!==xc)return false;
   if(sh&&sh!==xh)return false;
   return !!(sc||sh)
 }
 return false
}
function applyUniqueCrossDateRepAggregate(x,b,stmRepCID,stmRepHN){

 return X.applyValidatedCrossDateStatementBasket(x,b)
}
function repeatableQuantityRuleForService(s){
 let p=X.deterministicOfficialPriceForService(s);
 if(!p?._deterministicRule)return null;
 let rule=OFFICIAL_SERVICE_ALIAS_RULES.find(r=>r.id===p._deterministicRule);
 if(!rule?.repeatableQty)return null;
 return {price:p,rule,rate:X.num(p.rate),maxQty:X.num(rule.maxQty)||12}
}
function solveRepeatableQuantityClaim(preferredServices,target){
 let pool=X.uniqServices(preferredServices||[]).filter(s=>X.num(s.paid)<=0.009);
 if(pool.length!==1)return null;
 let s=pool[0],meta=repeatableQuantityRuleForService(s),t=X.num(target);
 if(!meta||meta.rate<=0||t<=0)return null;
 let q=t/meta.rate,rq=Math.round(q);
 if(rq<2||rq>meta.maxQty||Math.abs(q-rq)>.001)return null;
 return {service:s,amount:t,qty:rq,unitRate:meta.rate,price:meta.price,rule:meta.rule,
   formula:`${meta.rule.canonicalService||X.allocationServiceLabel(s)} ${moneyFmt.format(meta.rate)} × ${rq} = ${moneyFmt.format(t)}`}
}
function strictRepAllocation(repServices,target){
 let pool=X.uniqServices(repServices),active=pool.map(s=>({service:s,amount:X.remainingExpectedForService(s)})).filter(x=>x.amount!=null&&x.amount>0);
 if(!active.length)return {allocations:null,reason:'REP ตรง แต่ยังไม่มีราคามาตรฐานสำหรับบริการ'};
 let total=Math.round(active.reduce((a,x)=>a+X.num(x.amount),0)*100)/100;

 if(Math.abs(total-X.num(target))<.001){
   return {allocations:active.map(x=>({service:x.service,amount:x.amount})),reason:'บริการทั้งหมดภายใต้ REP รวมตรง PP(AI)',allRep:true};
 }

 return {allocations:null,reason:'REP ตรง แต่ยอดรวมบริการทั้งหมดไม่ตรง PP(AI); ต้องใช้ direct service evidence หรือ Validated Basket — ไม่เลือก subset จากยอดเงิน',repTotal:total};
}
function buildStatementAllocationIndexMap(services=state.services||[]){
 let m=new Map();
 for(const svc of services){
   for(const c of (svc.claims||[])){
     let amount=X.num(c.allocatedPP);if(amount<=0)continue;
     let key=X.statementNaturalKey(c),a=m.get(key);
     if(!a){a={allocated:0,serviceIds:new Set()};m.set(key,a)}
     a.allocated+=amount;if(svc._id)a.serviceIds.add(svc._id)
   }
 }
 for(const a of m.values())a.allocated=Math.round(a.allocated*100)/100;
 return m
}
function rebuildStatementAllocationIndex(){
 state._statementAllocationIndex=buildStatementAllocationIndexMap(state.services||[]);
 return state._statementAllocationIndex
}
function statementAllocationForRow(x){
 let key=X.statementNaturalKey(x||{}),idx=state._statementAllocationIndex||rebuildStatementAllocationIndex(),a=idx.get(key);
 return {allocated:a?.allocated||0,target:X.num(x?.pp_paid),serviceIds:a?.serviceIds||new Set()}
}
function statementEvidenceAvailableForService(s,x){
 let a=statementAllocationForRow(x);
 if(s?._id&&a.serviceIds.has(s._id))return true;
 return a.allocated+0.009<a.target
}
function pruneExhaustedDerivedClaimReferences(){
 for(const s of (state.services||[])){
   if(X.num(s.paid)>0)continue;
   let rawReps=X.serviceRegistryREPs(s),rawSeq=X.serviceRegistrySEQ(s);
   let ev=X.uniqueStatementRows(s.claim_ref_evidence||[]).filter(x=>statementEvidenceAvailableForService(s,x));
   if(ev.length){s.claim_ref_evidence=ev;continue}
   if(!rawReps.length&&!rawSeq&&(s.claim_rep_ref||s.claim_seq)){
     s.claim_rep_ref='';s.claim_seq='';s.claim_ref_evidence=[];s.claim_ref_source='';s.claim_ref_ambiguous=false;
     s._claimRefPrunedByStatementExhaustion=true
   }
 }
}
// IRC (speed): rows by patient, built once per array. sameStatementPatient(r,p) is true only when r's ID number
// or HN equals p's, so the rows of p's ID number and HN, in array order, hold every row the full scan would keep.
// Cached per array object and length: a replaced array or pushed rows rebuild it; ID number and HN never change.
function statementPatientIndex(rows){
 let cache=state._patientIndexCache||(state._patientIndexCache=new WeakMap()),idx=cache.get(rows);
 if(idx&&idx.n===rows.length)return idx;
 idx={n:rows.length,byCID:new Map(),byHN:new Map()};
 rows.forEach((r,i)=>{
   if(!r)return;
   X.pushMapArray(idx.byCID,X.normCID(r.cid||''),i);
   X.pushMapArray(idx.byHN,X.normHN(r.hn||''),i);
 });
 cache.set(rows,idx);
 return idx
}
function statementPatientCandidateIndexes(rows,p){
 let idx=statementPatientIndex(rows),c=X.normCID(p?.cid||''),h=X.normHN(p?.hn||'');
 let a=(c&&idx.byCID.get(c))||[],b=(h&&idx.byHN.get(h))||[],out=[],i=0,j=0;
 while(i<a.length||j<b.length){
   if(j>=b.length||(i<a.length&&a[i]<b[j]))out.push(a[i++]);
   else if(i>=a.length||b[j]<a[i])out.push(b[j++]);
   else{out.push(a[i]);i++;j++}
 }
 return out
}
function statementPatientCandidates(rows,p){return statementPatientCandidateIndexes(rows,p).map(i=>rows[i])}
// IRC (speed): which rows uniqServices(rows) keeps (the first row of each id), worked out once per array.
// A row's _id is set before it joins state.services and never changes, so the flags stay right.
function firstServiceRowFlags(rows){
 let idx=statementPatientIndex(rows);
 if(!idx.first){let seen=new Set();idx.first=rows.map((s,i)=>{if(!s)return false;let k=s._id||X.serviceId(s,i);if(seen.has(k))return false;seen.add(k);return true})}
 return idx.first
}
function repEvidenceClusterForStatement(s,x){
 let rep=X.normREP(x?.rep||''),seq=X.normText(x?.seq||'').replace(/\.0$/,''),date=s?.date||x?.date||'';
 let pool=statementPatientCandidates(state.services||[],s||x).filter(z=>{
   if(!z||z._supersededByCompositeClaim||X.num(z.paid)>0.009)return false;
   if(date&&z.date&&z.date!==date)return false;
   if(!sameStatementPatient(z,s||x))return false;
   let zReps=X.serviceMatchREPs(z),zSeq=X.serviceMatchSEQ(z);
   if(rep&&(zReps.includes(rep)||X.normREP(z.claim_rep_ref||'')===rep))return true;
   if(seq&&zSeq&&String(zSeq)===String(seq))return true;
   return false
 });
 return X.uniqServices(pool)
}
function repEvidenceRowPlausibleForService(s,x){

 let cluster=X.repEvidenceClusterForStatement(s,x);
 if(!cluster.length)return false;
 let amounts=[],hasUnknown=false;
 for(const z of cluster){
   let amt=X.remainingExpectedForService(z);
   if(amt==null){hasUnknown=true;break}
   amt=X.num(amt);if(amt>0)amounts.push(amt)
 }
 if(hasUnknown||!amounts.length)return true;
 let total=Math.round(amounts.reduce((a,b)=>a+b,0)*100)/100;
 let target=X.num(x?.pp_paid);
 if(target<=0)return true;

 if(total+0.009 < target*0.8)return false;
 return true
}
function repEvidenceRowsForService(s,stmRepCID,stmRepHN){
 let rows=[...(s.claim_ref_evidence||[])],reps=X.serviceMatchREPs(s);
 for(const rep of reps){
   if(s.cid&&stmRepCID.has(String(rep)+'|'+s.cid))rows.push(...stmRepCID.get(String(rep)+'|'+s.cid));
   if(s.hn&&stmRepHN.has(String(rep)+'|'+s.hn))rows.push(...stmRepHN.get(String(rep)+'|'+s.hn));
 }
 rows=X.uniqueStatementRows(rows);

 if(s.date){
   rows=rows.filter(x=>!x.date||x.date===s.date)
 }

 rows=rows.filter(x=>repEvidenceRowPlausibleForService(s,x));

 let paid=rows.filter(x=>X.num(x.pp_paid)!==0);

 paid=paid.filter(x=>statementEvidenceAvailableForService(s,x));
 if(paid.length)return paid;
 return rows.filter(x=>X.num(x.pp_paid)===0||statementEvidenceAvailableForService(s,x))
}

return {
  compositeServiceText,
  compositePriceExists,
  solveKnownCompositeClaim,
  compositeDerivedSheet,
  compositeDerivedCode,
  materializeKnownCompositeVirtualServices,
  hasCompositeClaim,
  hasAggregateClaim,
  aggregateEvidenceType,
  fundAuditExpectedAmount,
  officialPriceRows,
  suggestClaimByOfficialPrice,
  applyAllocations,
  buildPaidStatementPatientIndex,
  statementRowsForExactService,
  exactStatementReconciliationGuard,
  statementRowsForRepPatient,
  reserveCandidatesForExactStatementDate,
  isoDayNumber,
  sameStatementPatient,
  applyUniqueCrossDateRepAggregate,
  repeatableQuantityRuleForService,
  solveRepeatableQuantityClaim,
  strictRepAllocation,
  buildStatementAllocationIndexMap,
  rebuildStatementAllocationIndex,
  statementAllocationForRow,
  statementEvidenceAvailableForService,
  pruneExhaustedDerivedClaimReferences,
  statementPatientIndex,
  statementPatientCandidateIndexes,
  statementPatientCandidates,
  firstServiceRowFlags,
  repEvidenceClusterForStatement,
  repEvidenceRowPlausibleForService,
  repEvidenceRowsForService
};
}
