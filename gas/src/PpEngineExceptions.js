// PP Claim engine, part 7: exception jobs, ambiguity groups and human-verified allocations.
// Ported from the legacy engine without the functions that build HTML or touch the page. Changed on purpose:
// days open count to X.opts.nowMs, job ids never use Math.random, and the source-conflict job type is gone.
function ppEngExc_(X) {
const state = X.state;
const moneyFmt = X.moneyFmt;

const EXCEPTION_META={
 'unpaid':{label:'ยังไม่พบ Statement',short:'ยังไม่พบชดเชย',css:'unpaid',base:85,desc:'มีบริการในทะเบียน แต่ยังไม่พบ Statement ที่ยืนยันการชดเชย',action:'ตรวจงวด Statement, REP/SEQ และสถานะการส่งเบิก หากพ้นรอบจ่ายให้ติดตาม Claim'},
 'partial':{label:'ชดเชยต่ำกว่าสิทธิ',short:'ชดเชยไม่ครบ',css:'partial',base:82,desc:'Statement PP(AI) จ่ายจริงต่ำกว่าอัตรา PPFS69 ของบริการที่ยืนยันได้',action:'ตรวจเหตุผลการหักจ่าย/เงื่อนไข PPFS69 และติดตามส่วนต่างเฉพาะเมื่อ Statement จ่ายจริงต่ำกว่าอัตราสิทธิ'},
 'rep-confirmed':{label:'พบ REP · Evidence Gap',short:'REP รอหลักฐาน',css:'rep',base:68,desc:'Statement มี PP(AI) และ REP/ผู้รับบริการตรง แต่ Evidence-First Policy ยังไม่พบ direct service link หรือ Validated Basket ที่ยืนยันการจัดสรรได้อย่างมีเอกลักษณ์',action:'ตรวจ REP/SEQ ในทะเบียน, วันบริการจริง หรือเพิ่ม Validated Basket เฉพาะรูปแบบที่ยืนยันจาก HIS/เวชระเบียน — ห้ามยืนยันจากยอดเงินอย่างเดียว'},
 'ambiguous':{label:'ยอดกำกวม · รอยืนยัน',short:'รอยืนยัน',css:'ambiguous',base:75,desc:'Statement มีมากกว่าหนึ่งบริการที่อาจเกี่ยวข้อง ระบบรวมเป็น 1 Case เพื่อให้เจ้าหน้าที่ตรวจและยืนยันโดยไม่เดาจากยอดเงิน',action:'เปิดตรวจสอบและยืนยันบริการจริงจาก HIS/เวชระเบียน แล้วบันทึก Verified Allocation'},
 'data-error':{label:'ข้อมูลไม่สมบูรณ์และยังจับคู่ไม่ได้',short:'Data Quality',css:'data',base:78,desc:'ข้อมูลสำคัญในทะเบียนไม่ครบ และยังไม่มีหลักฐาน Statement ที่ยืนยันการจับคู่',action:'แก้ CID/HN/REP/SEQ หรือข้อมูลอ้างอิงในทะเบียนต้นทาง แล้วประมวลผลใหม่'},
 'price-mismatch':{label:'ราคา / Rule ต้องตรวจ',short:'Price / Rule',css:'price',base:60,desc:'ไม่มีราคาทางการที่ชัดเจน หรือยอดทะเบียนไม่สอดคล้องกับอัตรา PPFS69',action:'ตรวจ PPFS Rule Master, วันที่มีผลบังคับใช้ และอัตราเรียกเก็บของบริการ'},
 'statement-unmatched':{label:'Statement ผูกบริการไม่ได้',short:'STM Unmatched',css:'stm',base:68,desc:'มี PP(AI) ใน Statement แต่ยังไม่พบบริการต้นทางที่จับคู่ได้',action:'ตรวจช่วงวันที่นำเข้าทะเบียนบริการ, HN/CID/REP และค้นว่าบริการอยู่ในชีตอื่นหรือไม่'},
 'residual':{label:'ยอดคงเหลืออธิบายไม่ได้',short:'Residual',css:'residual',base:80,desc:'ระบบอธิบายยอด PP(AI) ได้บางส่วน แต่ยังเหลือยอดที่ไม่สามารถผูกบริการได้',action:'ตรวจองค์ประกอบบริการที่อาจตกหล่นและ Rule/ราคา PPFS69 ของยอดคงเหลือ'},
 'ktb-missing':{label:'ยังไม่พบใน KTB',short:'ยังไม่พบ KTB',css:'unpaid',base:85,desc:'รายการรหัสที่เบิกทาง Krungthai Digital Health ยังไม่พบหลักฐานการจ่ายใน REP DKTP',action:'ตรวจว่าส่งเบิกผ่าน Krungthai Digital Health แล้วหรือยัง และนำเข้า REP DKTP ล่าสุดที่ Seamless For DMIS'},
 'pp-candidate':{label:'อาจตกหล่นจาก PP Fee schedule',short:'อาจตกหล่น',css:'data',base:50,desc:'ครั้งบริการนี้มีรหัสโรคหรือรายการที่เข้าข่ายบริการ PP แต่ยังไม่มีรายการ PP ใน HOSxP',action:'ตรวจเวชระเบียนว่าเป็นบริการ PP หรือไม่ ถ้าใช่ ให้แก้ PP Fee schedule ใน HOSxP แล้วนำเข้าไฟล์เดือนนั้นใหม่'}
};
function primaryClaimEvidence(r){
 let claims=Array.isArray(r.claims)?r.claims:[];
 let paidClaim=claims.find(c=>X.num(c.allocatedPP??c.pp_paid)>0);
 if(paidClaim)return paidClaim;
 if(claims.length)return claims[0];
 let ref=Array.isArray(r.claim_ref_evidence)?r.claim_ref_evidence:[];
 let paidRef=ref.find(c=>X.num(c.pp_paid)!==0);
 if(paidRef)return paidRef;
 if(ref.length)return ref[0];
 let ev=Array.isArray(r.repPaymentEvidence)?r.repPaymentEvidence:[];
 return ev[0]||null
}
function effectiveClaimREP(r){
 let ev=primaryClaimEvidence(r);
 return X.serviceRegistryREP(r)||ev?.rep||r.claim_rep_ref||r.rep||''
}
function effectiveClaimSEQ(r){
 let ev=primaryClaimEvidence(r);
 return X.serviceRegistrySEQ(r)||ev?.seq||r.claim_seq||''
}
function hasStatementEvidence(r){
 return !!((Array.isArray(r.claims)&&r.claims.length)||(Array.isArray(r.claim_ref_evidence)&&r.claim_ref_evidence.length)||(Array.isArray(r.repPaymentEvidence)&&r.repPaymentEvidence.length))
}
function isFinanciallyResolved(r){
 let exp=exceptionExpectedAmount(r),paid=X.num(r.paid);
 return paid>0 && (exp<=0 || paid+0.009>=exp) && r.matchStatus==='paid'
}
function dataQualityProblems(r){
 let p=[];
 if(!r.cid)p.push('ไม่มี CID');
 else if(String(r.cid).replace(/\D/g,'').length!==13)p.push('CID ไม่ครบ 13 หลัก');
 if(!r.hn)p.push('ไม่มี HN');
 if(!effectiveClaimREP(r)&&!effectiveClaimSEQ(r))p.push('ไม่มี REP/SEQ ทั้งทะเบียนและ Statement');
 if(r.claim_ref_ambiguous)p.push('Statement มี Claim Reference มากกว่าหนึ่งชุด');
 return p
}
function dataQualityNote(r){
 let notes=[],rawRep=X.serviceRegistryREP(r),rawSeq=X.serviceRegistrySEQ(r),rep=effectiveClaimREP(r),seq=effectiveClaimSEQ(r);
 let p=dataQualityProblems(r);
 if(!rawRep&&rep)notes.push(`REP เติมจาก Statement: ${rep}`);
 if(!rawSeq&&seq)notes.push(`SEQ เติมจาก Statement: ${seq}`);
 if(r.claim_ref_source&&( (!rawRep&&rep)||(!rawSeq&&seq) ))notes.push(`หลักฐาน ${r.claim_ref_source}`);
 if(p.length)notes.push(...p);
 return notes.join(' · ')
}
function displayPriceForServiceItem(r,item,index=0){
 let p=X.getPriceForItem(item);
 if(p&&X.num(p.rate)>0)return p;
 if((r.items||[]).length===1&&r.officialPrice&&X.num(r.officialPrice.rate)>0)return r.officialPrice;
 return null
}
function exceptionFundKey(r){
 return r._exceptionFund||r.service_type||r.source_sheet||r.fund_sub||r.item_detail||'ไม่ระบุ'
}
function exceptionExpectedAmount(r){
 if(r._exceptionExpected!=null&&Number.isFinite(Number(r._exceptionExpected)))return Math.max(0,X.num(r._exceptionExpected));
 let vals=[r.expected,r.registeredExpected,r.claim_expected];
 for(let v of vals){if(v!=null&&Number.isFinite(Number(v))&&X.num(v)>0)return X.num(v)}
 return 0
}
function exceptionRepValue(r){
 let ev=Array.isArray(r.repPaymentEvidence)?r.repPaymentEvidence:[];
 let seen=new Set(),sum=0;
 for(let x of ev){
   let k=[x.rep||'',x.tran||'',x.cid||'',x.hn||'',x.date||'',X.num(x.pp_paid)].join('|');
   if(seen.has(k))continue;seen.add(k);sum+=X.num(x.pp_paid)
 }
 if(sum>0)return sum;
 let claims=Array.isArray(r.claims)?r.claims:[];
 return claims.reduce((a,c)=>a+X.num(c.stmPP??c.pp_paid),0)
}
function exceptionDaysOpen(date){
 if(!date)return 0;
 if(X.isPriorFiscalYearDate(date))return 0;
 let d=new Date(date+'T00:00:00');
 if(Number.isNaN(d.getTime()))return 0;
 return Math.max(0,Math.floor((X.opts.nowMs-d.getTime())/86400000))
}
function exceptionPriority(type,financialRisk,reviewAmount,date){
 let meta=EXCEPTION_META[type]||{base:50},score=meta.base||50;
 let money=Math.max(X.num(financialRisk),X.num(reviewAmount));
 if(money>=10000)score+=10;else if(money>=5000)score+=7;else if(money>=1000)score+=4;else if(money>0)score+=2;
 let days=exceptionDaysOpen(date);
 if(days>=60)score+=8;else if(days>=30)score+=5;else if(days>=14)score+=2;
 score=Math.min(100,score);
 let level=score>=95?'critical':score>=80?'high':score>=65?'medium':'low';
 return {score,level,days}
}
function addException(arr,type,r,financialRisk=0,reviewAmount=0,reason=''){
 let p=exceptionPriority(type,financialRisk,reviewAmount,r.date);
 let paidValue=r._exceptionPaid!=null?Math.max(0,X.num(r._exceptionPaid)):X.num(r.paid);
 arr.push({
   id:type+'|'+(r._id||r.rep||r.tran||''),
   type,serviceId:r._id||'',fund:exceptionFundKey(r),
   service:r._exceptionService||r.item_detail||r.service_type||r.source_sheet||(r.items||[]).join(', ')||r.ppfs||'-',
   hn:r.hn||'',cid:r.cid||'',name:r.name||'',date:r.date||'',rep:effectiveClaimREP(r),seq:effectiveClaimSEQ(r),
   expected:exceptionExpectedAmount(r),paid:paidValue,financialRisk:Math.max(0,X.num(financialRisk)),
   reviewAmount:Math.max(0,X.num(reviewAmount)),reason:reason||EXCEPTION_META[type]?.desc||'',
   recommendation:EXCEPTION_META[type]?.action||'',priority:p.level,score:p.score,days:p.days,
   source:r
 })
}
function ambiguityStatementRows(){
 let rows=[...(state.ambiguousSTM||[]),...(state.priceSuggestions||[])].filter(x=>X.num(x.pp_paid)>0);
 return X.uniqueStatementRows(rows).filter(x=>!X.humanDecisionForStatement(x))
}
function serviceHasStatementKey(r,key){
 let ev=[...(r.priceHints||[]),...(r.claim_ref_evidence||[]),...(r.repPaymentEvidence||[])];
 return ev.some(x=>X.statementNaturalKey(x)===key)
}
// IRC (speed): both scans need sameStatementPatient(r,x), so they read only the patient's rows (same order).
function humanCandidateServicesForStatement(x){
 let key=X.statementNaturalKey(x),direct=[],near=X.statementPatientCandidates(state.recon||[],x);
 for(const r of near){
   if(!r||r._supersededByCompositeClaim||X.num(r.paid)>.009)continue;
   if(!X.sameStatementPatient(r,x))continue;
   let linked=serviceHasStatementKey(r,key);
   let sameDate=!!(x.date&&r.date&&x.date===r.date);
   let repMatch=!!(x.rep&&X.serviceMatchREPs(r).includes(X.normREP(x.rep)));
   let seqMatch=!!(x.seq&&X.serviceMatchSEQ(r)&&String(X.serviceMatchSEQ(r))===String(X.normText(x.seq).replace(/\.0$/,'')));
   if(linked||(sameDate&&(repMatch||seqMatch||r.matchStatus==='ambiguous')))direct.push(r)
 }
 if(!direct.length){
   direct=near.filter(r=>r&&X.num(r.paid)<=.009&&X.sameStatementPatient(r,x)&&x.date&&r.date===x.date&&['ambiguous','rep-confirmed','unpaid'].includes(r.matchStatus))
 }
 return X.uniqServices(direct).filter(r=>X.num(exceptionExpectedAmount(r))>0).sort((a,b)=>X.num(exceptionExpectedAmount(b))-X.num(exceptionExpectedAmount(a)))
}
function ambiguityExceptionGroups(){
 return ambiguityStatementRows().map(x=>{
   let services=X.humanCandidateServicesForStatement(x),labels=[...new Set(services.map(r=>X.allocationServiceLabel(r)).filter(Boolean))];
   let base=services[0]||{};
   return {...base,
     _id:'AMB-GROUP|'+X.humanStatementId(x),_ambiguityCaseId:X.humanStatementId(x),_ambiguityStatement:x,
     _ambiguityCandidateIds:services.map(r=>r._id),registry_rep_ref:'',registry_seq:'',rep_ref:'',seq:'',
     claim_rep_ref:X.normREP(x.rep||''),claim_seq:X.normText(x.seq||'').replace(/\.0$/,''),claim_ref_evidence:[x],repPaymentEvidence:[x],claims:[],
     _exceptionFund:labels.length>1?'หลายบริการ / REP '+(x.rep||'-'):(base.service_type||base.source_sheet||base.fund_sub||'Statement'),
     _exceptionService:`${services.length} บริการรอตรวจสอบ: ${labels.slice(0,6).join(' + ')}${labels.length>6?' …':''}`,
     _exceptionExpected:0,_exceptionPaid:0,
     _ambiguityReason:`Statement PP(AI) ${moneyFmt.format(X.num(x.pp_paid))} บาทมีบริการจริงที่เกี่ยวข้อง ${services.length} รายการ ระบบไม่เลือกชุดจากยอดเงิน ให้เจ้าหน้าที่ตรวจและยืนยัน`}
 })
}
function statementForHumanCase(caseId){return (state.stm||[]).find(x=>X.humanStatementId(x)===caseId)||ambiguityStatementRows().find(x=>X.humanStatementId(x)===caseId)||null}
function candidatesForHumanCase(caseId){
 let x=statementForHumanCase(caseId);if(!x)return [];
 let rows=X.humanCandidateServicesForStatement(x),d=state.humanAllocationLedger?.[caseId];
 if(d){
   let keys=new Set([...(d.allocations||[]).map(a=>a.serviceKey),...(d.excludedServiceKeys||[])]);
   for(const s of state.services||[])if(keys.has(X.humanServiceKey(s)))rows.push(s)
 }
 return X.uniqServices(rows).sort((a,b)=>X.num(exceptionExpectedAmount(b))-X.num(exceptionExpectedAmount(a)))
}
function humanAllocationServiceByKey(key){return (state.services||[]).find(s=>X.humanServiceKey(s)===key)||null}
function applyHumanVerifiedAllocation(x,b){
 let d=X.humanDecisionForStatement(x);if(!d||d.status!=='verified')return false;
 let allocs=[],sum=0,errors=[];
 for(const a of d.allocations||[]){
   let s=humanAllocationServiceByKey(a.serviceKey),amt=X.num(a.amount);
   if(!s){errors.push('ไม่พบบริการ '+a.serviceKey);continue}
   if(!X.sameStatementPatient(s,x)){errors.push('ผู้ป่วยไม่ตรง '+X.allocationServiceLabel(s));continue}
   if(X.num(s.paid)>.009){errors.push('บริการถูกจัดสรรก่อนแล้ว '+X.allocationServiceLabel(s));continue}
   if(amt<=0){errors.push('ยอดจัดสรรไม่ถูกต้อง');continue}
   let meta=humanVerifiedAllocationMeta(s,amt);
   if(meta.changed&&meta.validQty&&meta.rule?.repeatableQty){
     s._validatedQuantityExpected=amt;s._validatedQuantity=meta.qty;s._validatedQuantityRule=meta.ruleId;s._humanVerifiedQuantity=true
   }
   allocs.push({service:s,amount:amt,label:X.allocationServiceLabel(s)});sum+=amt
 }
 sum=Math.round(sum*100)/100;
 if(errors.length||!allocs.length||Math.abs(sum-X.num(x.pp_paid))>.009){
   state.humanDecisionIssues.push({statementId:d.statementId,errors:[...errors,Math.abs(sum-X.num(x.pp_paid))>.009?`ผลรวม ${sum} ไม่เท่ากับ PP(AI) ${X.num(x.pp_paid)}`:''].filter(Boolean)});return false
 }
 let formula=allocs.map(a=>`${a.label} ${moneyFmt.format(a.amount)}`).join(' + ');
 X.applyAllocations(x,allocs,'Human Verified Allocation','human-verified',{formula,humanVerified:true,verifiedBy:d.verifiedBy,verifiedAt:d.verifiedAt,decisionId:d.id});
 state.claimAnalyses.push({...x,analysisStatus:'human-verified',allocations:allocs.map(a=>({serviceId:a.service._id,service:a.label,amount:a.amount})),analysisFormula:formula,analysisNote:`เจ้าหน้าที่ยืนยันการจัดสรร · ${d.verifiedBy||'-'} · ${formula}`});
 return true
}
function applyHumanValidatedBasket(x,b){
 let target=X.num(x?.pp_paid);if(target<=0)return false;
 for(const br of state.humanValidatedBaskets||[]){
   if(!br?.active||Math.abs(target-X.num(br.total))>.009)continue;
   let pool=X.uniqServices(b?.pool||[]).filter(s=>X.num(s.paid)<=.009),used=new Set(),allocs=[],ok=true;
   for(const c of br.components||[]){
     let matches=pool.filter(s=>!used.has(s._id)&&X.serviceDeterministicRuleId(s)===c.rule);
     if(matches.length!==1){ok=false;break}
     let s=matches[0],rule=X.aliasRuleById(c.rule),qty=Math.max(1,Math.round(X.num(c.qty)||1)),amount=Math.round(X.num(rule?.rate)*qty*100)/100;
     if(!rule||Math.abs(amount-X.num(c.amount))>.009){ok=false;break}
     if(qty>1){let m=X.repeatableQuantityRuleForService(s);if(!m||qty>m.maxQty){ok=false;break}s._validatedQuantityExpected=amount;s._validatedQuantity=qty;s._validatedQuantityRule=c.rule}
     used.add(s._id);allocs.push({service:s,amount,label:rule.canonicalService||X.allocationServiceLabel(s)})
   }
   if(!ok||!allocs.length)continue;
   let sum=Math.round(allocs.reduce((a,z)=>a+X.num(z.amount),0)*100)/100;if(Math.abs(sum-target)>.009)continue;
   let formula=allocs.map(a=>`${a.label} ${moneyFmt.format(a.amount)}`).join(' + ');
   X.applyAllocations(x,allocs,'Human-approved Validated Basket','human-validated-basket',{formula,basketRule:br.id,humanPromoted:true,approvedBy:br.approvedBy,approvedAt:br.approvedAt});
   state.claimAnalyses.push({...x,analysisStatus:'human-validated-basket',bundleRule:br.id,analysisFormula:formula,allocations:allocs.map(a=>({serviceId:a.service._id,service:a.label,amount:a.amount})),analysisNote:`Validated Basket จากรูปแบบที่เจ้าหน้าที่ยืนยันซ้ำ ${br.evidenceCount||0} เคส · ${formula}`});
   return true
 }
 return false
}
function humanVerifiedAllocationMeta(service,amount){
 let expected=X.num(exceptionExpectedAmount(service)),ruleId=X.serviceDeterministicRuleId(service),rule=ruleId?X.aliasRuleById(ruleId):null,rate=X.num(rule?.rate),amt=X.num(amount),qty=null,validQty=false;
 if(rule?.repeatableQty&&rate>0&&amt>0){let q=amt/rate,rq=Math.round(q),maxQty=X.num(rule.maxQty)||12;if(rq>=1&&rq<=maxQty&&Math.abs(q-rq)<.001){qty=rq;validQty=true}}
 return {expected,ruleId,rule,rate,amount:amt,changed:Math.abs(amt-expected)>.009,qty,validQty}
}
function repConfirmedExceptionGroups(){
 let groups=new Map();
 for(const r of state.recon||[]){
   if(r.matchStatus!=='rep-confirmed')continue;
   let evs=X.uniqueStatementRows((r.repPaymentEvidence||[]).filter(x=>X.num(x.pp_paid)!==0));
   for(const x of evs){
     let key=X.statementNaturalKey(x),g=groups.get(key);
     if(!g){g={key,statement:x,services:[]};groups.set(key,g)}
     if(!g.services.some(s=>s._id===r._id))g.services.push(r)
   }
 }
 return [...groups.values()].map(g=>{
   let x=g.statement,base=g.services[0]||{},labels=[...new Set(g.services.map(r=>r.item_detail||r.service_type||r.source_sheet||r.fund_sub).filter(Boolean))];
   return {...base,
     _id:'REP-GROUP|'+g.key,registry_rep_ref:'',registry_seq:'',rep_ref:'',seq:'',
     claim_rep_ref:X.normREP(x.rep||''),claim_seq:X.normText(x.seq||'').replace(/\.0$/,''),
     claim_ref_evidence:[x],repPaymentEvidence:[x],claims:[],
     _exceptionFund:labels.length>1?'หลายบริการ / REP '+(x.rep||'-'):(base.service_type||base.source_sheet||base.fund_sub||'REP '+(x.rep||'-')),
     _exceptionService:`${g.services.length} บริการจริงที่เชื่อมกับ Statement: ${labels.slice(0,6).join(' + ')}${labels.length>6?' …':''}`,
     _exceptionExpected:0,_exceptionPaid:0,_repGroupCount:g.services.length,
     _repGroupServiceIds:g.services.map(r=>r._id),_repGroupStatement:x,
     _repGroupReason:`Statement PP(AI) ${moneyFmt.format(X.num(x.pp_paid))} บาทมี REP/ผู้รับบริการตรง และเชื่อมกับบริการจริง ${g.services.length} รายการ แต่ยังไม่มี direct service evidence / validated basket ที่ระบุการจัดสรรได้อย่างมีเอกลักษณ์`
   }
 })
}
function repConfirmedStatementCount(){return repConfirmedExceptionGroups().length}
function buildExceptionItems(){
 let arr=[];
 for(let r of state.recon){
   if(r._nonFinancialEvidenceOnly||r.matchStatus==='evidence-only')continue;
   if(r.ineligible===true)continue;
   let exp=exceptionExpectedAmount(r),paid=X.num(r.paid);
   let dataProblems=dataQualityProblems(r);
   let noStatementEvidence=!hasStatementEvidence(r);
   if(r.matchStatus==='unpaid'){
     let risk=Math.max(exp-paid,0);
     if(!risk&&X.num(r.claim_expected)>0)risk=Math.max(X.num(r.claim_expected)-paid,0);
     let before=arr.length;
     let reason=dataProblems.length&&noStatementEvidence
       ? `ยังไม่พบ Statement · สาเหตุประกอบ: ${dataProblems.join(' · ')}`
       : '';
     addException(arr,'unpaid',r,risk,0,reason);
     let item=arr[before];
     if(item&&dataProblems.length&&noStatementEvidence){
       item.dataQualityNotes=[...dataProblems];
       item.recommendation='ตรวจงวด Statement/สถานะการส่งเบิก และแก้ข้อมูลอ้างอิงที่ขาด (เช่น REP/SEQ) ก่อนประมวลผลใหม่ หากยังไม่พบจึงติดตาม Claim';
     }
   }
   if(r.matchStatus==='partial'){
     addException(arr,'partial',r,Math.max(exp-paid,0),0)
   }
   if(r.matchStatus!=='unpaid'&&r.matchStatus!=='ambiguous'&&dataProblems.length&&noStatementEvidence){
     addException(arr,'data-error',r,0,0,dataProblems.join(' · '))
   }
   if(r.matchStatus!=='ambiguous'&&((r.priceMismatch && !r.priceRule)||((r.priceMissing||[]).length>0))){
     let reason=r.priceMismatch
       ?`ยอดทะเบียน ${moneyFmt.format(X.num(r.registeredExpected||r.claim_expected))} บาท ไม่สอดคล้องกับอัตรา PPFS69 ${moneyFmt.format(X.num(r.officialPrice?.rate))} บาท`
       :'ยังไม่มีราคาทางการ: '+(r.priceMissing||[]).join(', ');
     addException(arr,'price-mismatch',r,0,exp,reason)
   }
 }
 for(const g of repConfirmedExceptionGroups()){
   let review=X.num(g._repGroupStatement?.pp_paid)||exceptionRepValue(g);
   addException(arr,'rep-confirmed',g,0,review,g._repGroupReason||EXCEPTION_META['rep-confirmed'].desc)
 }
 for(const g of ambiguityExceptionGroups()){
   let review=X.num(g._ambiguityStatement?.pp_paid)||0;
   addException(arr,'ambiguous',g,0,review,g._ambiguityReason||EXCEPTION_META.ambiguous.desc)
 }
 for(let x of state.unmatchedSTM||[]){
   if(X.isPriorFiscalYearDate(x.date))continue;
   let pseudo={...x,_id:'stm-'+[x.rep,x.tran,x.hn,x.cid,x.date].join('-'),service_type:'Statement',source_sheet:x.sheet||'Statement',paid:0,expected:0,rep_ref:x.rep};
   addException(arr,'statement-unmatched',pseudo,0,X.num(x.pp_paid),x.analysisNote||'PP(AI) มีการจ่าย แต่ยังผูกกับทะเบียนบริการไม่ได้')
 }
 for(let x of state.residualSTM||[]){
   let svc=(state.recon||[]).find(r=>(r.claims||[]).some(c=>c.rep===x.rep&&c.tran===x.tran))||{};
   let explained=Math.max(0,X.num(x.explained)),residual=Math.max(0,X.num(x.residual));
   let stmTotal=Math.max(0,X.num(x.pp_paid))||Math.round((explained+residual)*100)/100;
   let pseudo={...svc,...x,
     _id:'res-'+[x.rep,x.tran,x.hn,x.cid,x.date].join('-'),
     rep_ref:x.rep,paid:explained,
     _exceptionFund:exceptionFundKey(svc)||'Statement',
     _exceptionService:'ยอดคงเหลือจาก Statement ที่ยังไม่สามารถผูกบริการได้',
     _exceptionExpected:stmTotal,
     _exceptionPaid:explained
   };
   addException(arr,'residual',pseudo,0,residual,x.analysisNote||'มี PP(AI) ที่ยังอธิบายองค์ประกอบไม่ได้')
 }
 let merged=new Map();
 const typeRank={'residual':95,'statement-unmatched':90,'rep-confirmed':85,'ambiguous':80,'partial':75,'unpaid':72,'ktb-missing':70,'data-error':65,'price-mismatch':50,'pp-candidate':40};
 for(const x of arr){
   let key=x.serviceId ? ('SERVICE|'+x.serviceId) : ('ITEM|'+x.id);
   if(!merged.has(key)){merged.set(key,x);continue}
   let a=merged.get(key);
   if(a.type===x.type){
     a.financialRisk=Math.max(X.num(a.financialRisk),X.num(x.financialRisk));
     a.reviewAmount=Math.max(X.num(a.reviewAmount),X.num(x.reviewAmount));
     continue
   }
   let keep=(typeRank[x.type]||0)>(typeRank[a.type]||0)?x:a;
   let other=keep===x?a:x;
   keep.financialRisk=Math.max(X.num(keep.financialRisk),X.num(other.financialRisk));
   keep.reviewAmount=Math.max(X.num(keep.reviewAmount),X.num(other.reviewAmount));
   keep.secondaryTypes=[...new Set([...(keep.secondaryTypes||[]),other.type,...(other.secondaryTypes||[])])];
   keep.secondaryLabels=[...new Set([...(keep.secondaryLabels||[]),EXCEPTION_META[other.type]?.label||other.type,...(other.secondaryLabels||[])])];
   merged.set(key,keep)
 }
 return [...merged.values()]
}
function exceptionQueueSummary(items){
 let m={};
 for(let k of Object.keys(EXCEPTION_META))m[k]={type:k,count:0,risk:0,review:0};
 for(let x of items){
   if(!m[x.type])m[x.type]={type:x.type,count:0,risk:0,review:0};
   m[x.type].count++;m[x.type].risk+=X.num(x.financialRisk);m[x.type].review+=X.num(x.reviewAmount)
 }
 return Object.values(m)
}

return {
  EXCEPTION_META,
  primaryClaimEvidence,
  effectiveClaimREP,
  effectiveClaimSEQ,
  hasStatementEvidence,
  isFinanciallyResolved,
  dataQualityProblems,
  dataQualityNote,
  displayPriceForServiceItem,
  exceptionFundKey,
  exceptionExpectedAmount,
  exceptionRepValue,
  exceptionDaysOpen,
  exceptionPriority,
  addException,
  ambiguityStatementRows,
  serviceHasStatementKey,
  humanCandidateServicesForStatement,
  ambiguityExceptionGroups,
  statementForHumanCase,
  candidatesForHumanCase,
  humanAllocationServiceByKey,
  applyHumanVerifiedAllocation,
  applyHumanValidatedBasket,
  humanVerifiedAllocationMeta,
  repConfirmedExceptionGroups,
  repConfirmedStatementCount,
  buildExceptionItems,
  exceptionQueueSummary
};
}
