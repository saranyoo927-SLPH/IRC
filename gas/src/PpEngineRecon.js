// PP Claim engine, part 6: reconciliation of Statement rows with registry services (recomputeAll).
// Ported from the legacy engine; changed on purpose: the fiscal-year start comes from X.opts.fyStart,
// and recomputeAll no longer redraws the page at the end.
function ppEngRecon_(X) {
const state = X.state;
const moneyFmt = X.moneyFmt;
const CURRENT_FISCAL_YEAR_START = X.opts.fyStart;

function recomputeAll(){
 let idxSeq=new Map(),idxCD=new Map(),idxHD=new Map(),idxRepCID=new Map(),idxRepHN=new Map(),stmRepCID=new Map(),stmRepHN=new Map();state.autoAllocated=0;state.auxMaterialized=0;state.statementComponentMaterialized=0;state.validatedBasketMaterialized=0;state.validatedBasketAnalyses=0;state.crossDateRepAnalyses=0;state.sourceConflicts=[];state.humanDecisionIssues=[];
 state._officialPriceRowsCache=(state.prices||[]).filter(p=>p.source==='official'&&X.num(p.rate)>0);
 state._deterministicPriceCache=new WeakMap();state._bestOfficialPriceCache=new WeakMap();state._statementAllocationIndex=null;state._patientIndexCache=new WeakMap();state._priceScoreMemo=new WeakMap();
 state.services=(state.services||[]).filter(s=>!s._derivedFromCompositeClaim&&!s._derivedFromAuxEvidence&&!s._derivedFromStatementComponent&&!s._derivedFromValidatedBasket);
 state.services.forEach(s=>{delete s._supersededByCompositeClaim;delete s._supersededReason;delete s._validatedQuantityExpected;delete s._validatedQuantity;delete s._validatedQuantityRule;delete s._nonFinancialEvidenceOnly});
 X.applySourceDuplicateGuard();
 X.enrichAllClaimReferences();
 state.services.forEach((s,i)=>{
   s._id=X.serviceId(s,i);s.claims=[];s.matchStatus='unpaid';s.paid=0;
   let matchReps=X.serviceMatchREPs(s),matchSeq=X.serviceMatchSEQ(s);
   for(const matchRep of matchReps){
     if(s.cid){let k=String(matchRep)+'|'+s.cid,a=idxRepCID.get(k)||[];a.push(s);idxRepCID.set(k,a)}
     if(s.hn){let k=String(matchRep)+'|'+s.hn,a=idxRepHN.get(k)||[];a.push(s);idxRepHN.set(k,a)}
   }
   if(matchSeq){let a=idxSeq.get(String(matchSeq))||[];a.push(s);idxSeq.set(String(matchSeq),a)}
   if(s.cid&&s.date){let k=s.cid+'|'+s.date,a=idxCD.get(k)||[];a.push(s);idxCD.set(k,a)}
   if(s.hn&&s.date){let k=s.hn+'|'+s.date,a=idxHD.get(k)||[];a.push(s);idxHD.set(k,a)}
 });
 state.unmatchedSTM=[];state.ambiguousSTM=[];state.residualSTM=[];state.claimAnalyses=[];state.priceSuggestions=[];state.services.forEach(s=>{s.priceHints=[];s.repPaymentEvidence=[]});
 state.stm.filter(x=>X.num(x.pp_paid)!==0).forEach(x=>{
   if(x.rep&&x.cid){let k=String(x.rep)+'|'+x.cid,a=stmRepCID.get(k)||[];a.push(x);stmRepCID.set(k,a)}
   if(x.rep&&x.hn){let k=String(x.rep)+'|'+x.hn,a=stmRepHN.get(k)||[];a.push(x);stmRepHN.set(k,a)}
 });
 state.stm.filter(x=>X.num(x.pp_paid)!==0).forEach(x=>{
   let target=X.num(x.pp_paid),b=X.candidateBundleForSTM(x,idxSeq,idxCD,idxHD,idxRepCID,idxRepHN);
   b=X.reserveCandidatesForExactStatementDate(x,b,stmRepCID,stmRepHN);
   if(X.applyHumanVerifiedAllocation(x,b))return;
   if(X.applyHumanValidatedBasket(x,b))return;
   if(X.applyUniqueCrossDateRepAggregate(x,b,stmRepCID,stmRepHN))return;
   if(!b.pool.length){
     let priorFY=isPriorFiscalYearDate(x.date);
     let annotated={...x,fiscalStatus:priorFY?'prior-fiscal-year':'current-fiscal-year',
       analysisNote:priorFY?priorFiscalYearLabel():'ไม่พบบริการจาก REP+ผู้รับบริการ, SEQ หรือผู้รับบริการ/วันที่เดียวกัน'};
     state.unmatchedSTM.push(annotated);
     state.claimAnalyses.push({...annotated,analysisStatus:priorFY?'prior-fiscal-year':'unmatched'});
     return
   }
   if(X.applyValidatedStatementBasket(x,b))return;
   if(b.rep.length){
     let repSol=X.strictRepAllocation(b.rep,target);
     if(repSol.allocations?.length){
       let isMulti=repSol.allocations.length>1;if(isMulti)state.autoAllocated++;
       let method='REP+CID/HN + PP(AI) คอลัมน์ AI'+(isMulti?' + REP-first Aggregate':' + REP-first Exact');
       let formula=X.applyAllocations(x,repSol.allocations,method,isMulti?'rep-aggregate':'rep-exact',{repFirst:true});
       state.claimAnalyses.push({...x,analysisStatus:isMulti?'rep-aggregate':'rep-exact',allocations:repSol.allocations.map(a=>({serviceId:a.service._id,service:a.service.service_type||a.service.source_sheet,amount:a.amount})),analysisFormula:formula,analysisNote:`REP ${x.rep} + ผู้ป่วยตรง · PP(AI) ${moneyFmt.format(target)} = ${formula}`});return;
     }
   }
   let sol=X.solveEvidenceFirstActualClaim(b,target);
   if(sol.allocations){
     let isMulti=sol.allocations.length>1;if(isMulti)state.autoAllocated++;
     let method=(b.method||'ผู้ป่วย+วันที่')+' + Evidence-First '+(sol.evidenceMode||'actual-registry');
     let formula=X.applyAllocations(x,sol.allocations,method,isMulti?'evidence-aggregate':'evidence-exact',{evidenceMode:sol.evidenceMode||'actual-registry'});
     state.claimAnalyses.push({...x,analysisStatus:isMulti?'evidence-aggregate':'evidence-exact',allocations:sol.allocations.map(a=>({serviceId:a.service._id,service:a.service.service_type||a.service.source_sheet,amount:a.amount})),analysisFormula:formula,analysisNote:`Evidence-First · PP(AI) ${moneyFmt.format(target)} = ${formula}`});return;
   }
   let globalBundle=null;
   let bundle=X.solveKnownCompositeClaim(b.pool,target);
   if(bundle){X.applyValidatedCompositeBundle(x,bundle,b);return}
   let qtyClaim=X.solveRepeatableQuantityClaim(b.preferred,target);
   if(qtyClaim){
     qtyClaim.service._validatedQuantityExpected=qtyClaim.amount;
     qtyClaim.service._validatedQuantity=qtyClaim.qty;
     qtyClaim.service._validatedQuantityRule=qtyClaim.rule.id;
     let method=(b.method||'REP/SEQ')+' + Statement Quantity Guard';
     X.applyAllocations(x,[{service:qtyClaim.service,amount:qtyClaim.amount}],method,'statement-quantity',{formula:qtyClaim.formula,qty:qtyClaim.qty,unitRate:qtyClaim.unitRate,evidence:'PPFS69 unit rate × จำนวนหน่วยจาก Statement'});
     state.claimAnalyses.push({...x,analysisStatus:'statement-quantity',analysisFormula:qtyClaim.formula,allocations:[{serviceId:qtyClaim.service._id,service:qtyClaim.rule.canonicalService||X.allocationServiceLabel(qtyClaim.service),amount:qtyClaim.amount}],analysisNote:`PP(AI) ${moneyFmt.format(target)} = ${moneyFmt.format(qtyClaim.unitRate)} × ${qtyClaim.qty} หน่วย · ยืนยันเฉพาะบริการ repeatableQty`});
     return
   }
   let packageSvc=X.exactRegisteredPackage(b.pool,target,b.preferred);
   if(packageSvc){
     let method=(b.method||'ผู้ป่วย+วันที่')+' + PP(AI) ตรงยอดแพ็กเกจ';
     let formula=`${packageSvc.service_type||packageSvc.source_sheet||packageSvc.fund_sub||'ยอดแพ็กเกจ'} ${moneyFmt.format(target)}`;
     X.applyAllocations(x,[{service:packageSvc,amount:target}],method,'package-paid',{formula,bundleTotal:target,packageUnsplit:true});
     state.claimAnalyses.push({...x,analysisStatus:'package-paid',allocations:[{serviceId:packageSvc._id,service:packageSvc.service_type||packageSvc.source_sheet,amount:target}],analysisFormula:formula,analysisNote:`PP(AI) ${moneyFmt.format(target)} ตรงกับยอดแพ็กเกจของทะเบียน แต่ยังไม่พบชุดองค์ประกอบ PPFS69 ที่มีความมั่นใจเพียงพอ จึงยืนยันการจ่ายโดยไม่เดารายการย่อย`});return;
   }
   if(b.preferred.length===1){
     let s=b.preferred[0],e=X.remainingExpectedForService(s);
     if(e!=null&&e>0){let alloc=Math.min(e,target);X.applyAllocations(x,[{service:s,amount:alloc}],(b.method||'REP/SEQ')+' + จัดสรรเฉพาะยอดที่ยืนยันได้','partial-explained');let residual=Math.round((target-alloc)*100)/100;if(residual>0){state.residualSTM.push({...x,residual,explained:alloc,analysisNote:sol.reason});state.claimAnalyses.push({...x,analysisStatus:'residual',allocations:[{serviceId:s._id,service:s.service_type||s.source_sheet,amount:alloc}],residual,analysisNote:`ยืนยันได้ ${moneyFmt.format(alloc)} บาท เหลือ ${moneyFmt.format(residual)} บาทที่ยังระบุบริการไม่ได้`})}else state.claimAnalyses.push({...x,analysisStatus:'partial',allocations:[{serviceId:s._id,service:s.service_type||s.source_sheet,amount:alloc}],analysisNote:'ชดเชยต่ำกว่ายอดเรียกเก็บของบริการ'});return}
   }
   let hint=X.suggestClaimByOfficialPrice(b.pool,target);
   if(hint){let h={...x,...hint,candidateCount:b.pool.length,matchMethod:b.method};state.priceSuggestions.push(h);b.pool.forEach(s=>{s.priceHints.push(h);if(!X.isMatchedStatus(s.matchStatus))s.matchStatus='ambiguous'});state.claimAnalyses.push({...x,analysisStatus:'price-suggestion',analysisNote:hint.note,candidateCount:b.pool.length,priceFormula:hint.formula});}
   else {let reason=globalBundle?.ambiguous?globalBundle.reason:sol.reason;state.ambiguousSTM.push({...x,candidateCount:b.pool.length,matchMethod:b.method,analysisNote:reason});b.pool.forEach(s=>{if(!X.isMatchedStatus(s.matchStatus))s.matchStatus='ambiguous'});state.claimAnalyses.push({...x,analysisStatus:'ambiguous',analysisNote:reason,candidateCount:b.pool.length});}
 });
 X.exactStatementReconciliationGuard();
 X.rebuildStatementAllocationIndex();
 X.pruneExhaustedDerivedClaimReferences();
 state.services.forEach(s=>{
   if(s._supersededByCompositeClaim){s.repPaymentEvidence=[];s.matchStatus='superseded';return}
   let ev=X.repEvidenceRowsForService(s,stmRepCID,stmRepHN);s.repPaymentEvidence=ev;
   if(X.num(s.paid)<=0&&ev.length){
     if(X.isKnownNonFinancialService(s)){
       s.matchStatus='evidence-only';s._nonFinancialEvidenceOnly=true;
     }else{
       s.matchStatus='rep-confirmed';
     }
   }
 });
 state.services.forEach(s=>{if(X.num(s.paid)>0){let e=X.expectedForService(s);s.matchStatus=(e!=null&&X.num(s.paid)+0.009<e)?'partial':'paid'}});
 state.recon=state.services.filter(s=>!s._supersededByCompositeClaim).map(s=>{
 let items=Array.isArray(s.items)&&s.items.length?s.items:X.splitItems(s.ppfs),pc=X.priceForItems(items),ei=X.expectedInfoForService(s),bd=X.serviceBreakdown(s,items,s.paid,ei);
 // An ineligible item is allocated like any other (above), then shows no entitlement: the money is kept, no job is raised.
 let inel=s.ineligible===true;
 return {...s,items,expected:inel?0:ei.amount,...(inel?{matchStatus:X.num(s.paid)>0?'paid-ineligible':'ineligible'}:{}),expectedSource:ei.source,officialPrice:ei.price||null,priceRule:ei.price?._deterministicRule||'',registeredCharge:ei.registeredCharge??null,reimbursementRule:!!ei.reimbursementRule,priceRuleCanonicalFund:ei.price?._canonicalFund||'',priceRuleCanonicalService:ei.price?._canonicalService||'',priceMismatch:!!ei.mismatch,registeredExpected:ei.registered??(X.num(s.claim_expected)>0?X.num(s.claim_expected):null),priceMissing:ei.amount!=null?[]:(s.price_code&&!pc.missing.length?[s.price_code]:pc.missing),breakdown:bd}
});
}

function isPriorFiscalYearDate(date){
  return !!date && String(date) < CURRENT_FISCAL_YEAR_START;
}
function priorFiscalYearLabel(){return 'บริการในงบประมาณก่อนหน้านี้แล้ว'}
function currentYearUnmatchedSTM(){return (state.unmatchedSTM||[]).filter(x=>!isPriorFiscalYearDate(x.date))}
function priorYearUnmatchedSTM(){return (state.unmatchedSTM||[]).filter(x=>isPriorFiscalYearDate(x.date))}

return {
  recomputeAll,
  isPriorFiscalYearDate,
  priorFiscalYearLabel,
  currentYearUnmatchedSTM,
  priorYearUnmatchedSTM
};
}
