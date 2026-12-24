// PP Claim engine, part 3: baskets, evidence guards and price classification.
function ppEngBasket_(X) {
const state = X.state;
const moneyFmt = X.moneyFmt;
const OFFICIAL_SERVICE_ALIAS_RULES = X.OFFICIAL_SERVICE_ALIAS_RULES;
const VALIDATED_STATEMENT_BASKET_RULES = X.VALIDATED_STATEMENT_BASKET_RULES;

function serviceDeterministicRuleId(s){
 let p=deterministicOfficialPriceForService(s);
 return p?._deterministicRule||''
}
function aliasRuleById(id){return OFFICIAL_SERVICE_ALIAS_RULES.find(r=>r.id===id)||null}
function aliasRuleOfficialPrice(rule){
 if(!rule)return null;
 return X.officialPriceRows().find(p=>Math.abs(X.num(p.rate)-X.num(rule.rate))<.001&&rule.officialName.test(X.normText(p.name)))||
   {category:rule.canonicalFund,name:rule.canonicalService,rate:rule.rate,unit:'ต่อครั้ง',source:'official',evidence:'Validated Statement Basket Guard'}
}
function basketServiceScore(s,x,b,ruleId){
 if(!s||serviceDeterministicRuleId(s)!==ruleId)return -1e9;
 let score=0,rep=X.normREP(x?.rep||''),seq=X.normText(x?.seq||'').replace(/\.0$/,'');
 if((b?.preferred||[]).some(z=>z._id===s._id))score+=120;
 if(rep&&X.serviceMatchREPs(s).includes(rep))score+=110;
 if(seq&&X.serviceMatchSEQ(s)===seq)score+=90;
 if(x?.date&&s.date===x.date)score+=80;
 if(X.num(s.paid)<=.009)score+=40; else score-=200;
 return score
}
function chooseBasketService(b,x,ruleId,usedIds=new Set()){
 let arr=uniqServices([...(b?.preferred||[]),...(b?.pool||[])])
   .filter(s=>!usedIds.has(s._id)&&serviceDeterministicRuleId(s)===ruleId&&X.num(s.paid)<=.009)
   .map(s=>({s,score:basketServiceScore(s,x,b,ruleId)}))
   .sort((a,b)=>b.score-a.score);
 if(!arr.length)return null;
 if(arr.length>1&&arr[0].score===arr[1].score)return null;
 return arr[0].s
}
function basketLogicalService(rule,x,anchor,qty,basketRule,idx){
 let price=aliasRuleOfficialPrice(rule),rate=X.num(price?.rate||rule.rate),amount=Math.round(rate*qty*100)/100;
 let base=anchor||{};
 let service={
   row:`BASKET-${basketRule.id}-${idx+1}`,
   date:base.date||x?.date||'',time:base.time||'',
   hn:base.hn||x?.hn||'',cid:base.cid||x?.cid||'',name:base.name||x?.name||'',
   fund_sub:rule.canonicalFund||base.fund_sub||'',
   right_main:base.right_main||'',right_sub:base.right_sub||'',
   rep_ref:'',seq:'',
   claim_rep_ref:X.normREP(x?.rep)||X.effectiveClaimREP(base)||'',
   claim_seq:X.normText(x?.seq||X.effectiveClaimSEQ(base)||'').replace(/\.0$/,''),
   claim_ref_source:'Validated Statement Basket + Statement',
   claim_ref_evidence:x?[x]:[],
   ppfs:rule.canonicalService||price?.name||rule.id,
   items:[rule.canonicalService||price?.name||rule.id],
   service_type:rule.canonicalService||price?.name||rule.id,
   source_sheet:rule.canonicalFund||'Statement Basket Recovery',
   claim_expected:amount,
   claim_reference:x?.tran||base.claim_reference||'',
   item_detail:rule.canonicalService||price?.name||rule.id,
   aux_service_text:'',
   _derivedFromValidatedBasket:true,
   _serviceRule:basketRule.id,
   _basketRule:basketRule.id,
   _canonicalServiceLabel:rule.canonicalService||price?.name||rule.id,
   _validatedQuantityExpected:amount,
   _validatedQuantity:qty,
   _validatedQuantityRule:rule.id,
   _sourceRows:Array.isArray(base._sourceRows)?[...base._sourceRows]:[],
   claims:[],paid:0,matchStatus:'unpaid',priceHints:[],repPaymentEvidence:x?[x]:[]
 };
 service._id=['BASKET',X.statementNaturalKey(x||{}),rule.id,idx,X.servicePatientKey(service),service.date].join('|');
 // IRC: a logical row gets its own stable key (anchor key + its row label); legacy told rows apart by row label.
 if(base._key)service._key=base._key+'>'+service.row;
 return service
}
function applyRepeatableQuantityBasket(x,b){
 let target=X.num(x?.pp_paid);if(target<=0)return false;
 let candidates=uniqServices([...(b?.preferred||[]),...(b?.pool||[])])
   .filter(s=>X.num(s.paid)<=.009)
   .map(s=>{
     let meta=X.repeatableQuantityRuleForService(s);if(!meta||meta.rate<=0)return null;
     let q=target/meta.rate,rq=Math.round(q);
     if(rq<2||rq>meta.maxQty||Math.abs(q-rq)>.001)return null;
     return {s,meta,qty:rq,score:basketServiceScore(s,x,b,meta.rule.id)}
   }).filter(Boolean).sort((a,b)=>b.score-a.score);
 if(!candidates.length)return false;
 if(candidates.length>1&&candidates[0].score===candidates[1].score)return false;
 let c=candidates[0],amount=Math.round(c.meta.rate*c.qty*100)/100;
 c.s._validatedQuantityExpected=amount;c.s._validatedQuantity=c.qty;c.s._validatedQuantityRule=c.meta.rule.id;
 let formula=`${c.meta.rule.canonicalService||X.allocationServiceLabel(c.s)} ${moneyFmt.format(c.meta.rate)} × ${c.qty} = ${moneyFmt.format(amount)}`;
 X.applyAllocations(x,[{service:c.s,amount}],(b.method||'REP/SEQ')+' + Validated Quantity Basket Guard','validated-basket',
   {formula,basketRule:'REPEATABLE_QTY',qty:c.qty,unitRate:c.meta.rate,evidence:'PPFS69 repeatable quantity × Statement PP(AI)'});
 state.claimAnalyses.push({...x,analysisStatus:'validated-basket',bundleRule:'REPEATABLE_QTY',analysisFormula:formula,
   allocations:[{serviceId:c.s._id,service:c.meta.rule.canonicalService||X.allocationServiceLabel(c.s),amount}],
   analysisNote:`PP(AI) ${moneyFmt.format(target)} = ${formula} · Quantity Guard`});
 state.validatedBasketAnalyses=(state.validatedBasketAnalyses||0)+1;
 return true
}
function applyValidatedStatementBasket(x,b){
 let target=X.num(x?.pp_paid);if(target<=0)return false;

 if(applyRepeatableQuantityBasket(x,b))return true;

 for(const br of VALIDATED_STATEMENT_BASKET_RULES){
   if(Math.abs(target-X.num(br.total))>.001)continue;

   let actualRuleIds=new Set(uniqServices(b?.pool||[]).map(serviceDeterministicRuleId).filter(Boolean));
   if((br.disallowActualRules||[]).some(id=>actualRuleIds.has(id)))continue;

   let anchorOptions=(Array.isArray(br.anchorSets)&&br.anchorSets.length)
     ? br.anchorSets
     : [br.anchors||[]];
   let used=new Set(),anchors=[],ok=false,matchedAnchorSet=[];
   for(const anchorSet of anchorOptions){
     let localUsed=new Set(),localAnchors=[],localOk=true;
     for(const anchorId of anchorSet||[]){
       let s=chooseBasketService(b,x,anchorId,localUsed);
       if(!s){localOk=false;break}
       localUsed.add(s._id);localAnchors.push(s)
     }
     if(localOk&&localAnchors.length){
       used=localUsed;anchors=localAnchors;matchedAnchorSet=[...(anchorSet||[])];ok=true;break
     }
   }
   if(!ok||!anchors.length)continue;

   let allocs=[],derived=[],formulaParts=[],componentIndex=0;
   for(const comp of br.components||[]){
     let rule=aliasRuleById(comp.rule);if(!rule){ok=false;break}
     let qty=Math.max(1,Math.round(X.num(comp.qty)||1)),amount=Math.round(X.num(rule.rate)*qty*100)/100;
     let s=chooseBasketService(b,x,comp.rule,used);
     if(!s&&anchors.some(a=>serviceDeterministicRuleId(a)===comp.rule)){
       s=anchors.find(a=>serviceDeterministicRuleId(a)===comp.rule&&!used.has(a._id))||anchors.find(a=>serviceDeterministicRuleId(a)===comp.rule)
     }
     if(s){
       used.add(s._id);
       if(qty>1){
         let meta=X.repeatableQuantityRuleForService(s);
         if(!meta||qty>meta.maxQty){ok=false;break}
         s._validatedQuantityExpected=amount;s._validatedQuantity=qty;s._validatedQuantityRule=comp.rule
       }
     }else{
       if(br.requireAllActual){ok=false;break}
       s=basketLogicalService(rule,x,anchors[0],qty,br,componentIndex);
       derived.push(s)
     }
     allocs.push({service:s,amount,label:rule.canonicalService||aliasRuleOfficialPrice(rule)?.name||rule.id});
     formulaParts.push(`${rule.canonicalService||aliasRuleOfficialPrice(rule)?.name||rule.id} ${moneyFmt.format(X.num(rule.rate))}${qty>1?` × ${qty}`:''}`);
     componentIndex++
   }
   if(!ok)continue;
   let sum=Math.round(allocs.reduce((a,z)=>a+X.num(z.amount),0)*100)/100;
   if(Math.abs(sum-target)>.001)continue;

   if(derived.length){
     state.services.push(...derived);
     state.validatedBasketMaterialized=(state.validatedBasketMaterialized||0)+derived.length
   }
   let formula=formulaParts.join(' + ');
   X.applyAllocations(x,allocs,(b.method||'REP/SEQ')+' + Validated Statement Basket Guard','validated-basket',
     {formula,basketRule:br.id,bundleTotal:target,matchedAnchorSet,
      evidence:'Validated HIS/Statement pattern + PPFS69 deterministic rates'});
   state.autoAllocated++;
   state.validatedBasketAnalyses=(state.validatedBasketAnalyses||0)+1;
   state.claimAnalyses.push({...x,analysisStatus:'validated-basket',bundleRule:br.id,analysisFormula:formula,
     allocations:allocs.map(a=>({serviceId:a.service._id,service:a.label||X.allocationServiceLabel(a.service),amount:a.amount})),
     analysisNote:`PP(AI) ${moneyFmt.format(target)} = ${formula} · ${br.label} · Anchor ${matchedAnchorSet.join(' + ')}`});
   return true
 }
 return false
}

function isKnownNonFinancialService(s){
 let t=X.normText([s?.item_detail,s?.ppfs,...(s?.items||[]),s?.service_type,s?.source_sheet].filter(Boolean).join(' | '));
 return /(^|\D)30008(\D|$)/i.test(t)&&/ตรวจสุขภาพช่องปาก|สุขภาพช่องปาก/i.test(t)
}

function statementPatientMatchesService(x,s){
 let xc=X.normCID(x?.cid||''),xh=X.normHN(x?.hn||''),sc=X.normCID(s?.cid||''),sh=X.normHN(s?.hn||'');
 if(xc&&sc&&xc!==sc)return false;
 if(xh&&sh&&xh!==sh)return false;
 if(xc&&sc)return true;
 if(xh&&sh)return true;
 return false
}
function serviceHasConflictingRawREP(s,statementRep){
 let raw=X.serviceRegistryREPs(s),rep=X.normREP(statementRep||'');
 return !!(raw.length&&rep&&!raw.includes(rep))
}
function serviceDateHasOtherPaidStatement(s,x){
 if(!s?.date)return false;
 let self=X.statementNaturalKey(x||{});
 return (state.stm||[]).some(y=>{
   if(X.num(y.pp_paid)===0||X.statementNaturalKey(y)===self||y.date!==s.date)return false;
   return statementPatientMatchesService(y,s)
 })
}
// IRC (speed): a row can match the statement's patient only if its ID number or HN equals the statement's,
// so the patient's rows that uniqServices would keep give the same rows in the same order as the full scan.
function validatedCrossDateComponentCandidates(x,br,comp){
 let stmtDay=X.isoDayNumber(x?.date||''),span=Math.max(1,X.num(br?.maxSpanDays)||60),rep=X.normREP(x?.rep||'');
 if(stmtDay==null)return [];
 let rows=state.services||[],first=X.firstServiceRowFlags(rows);
 return X.statementPatientCandidateIndexes(rows,x).filter(i=>first[i]).map(i=>rows[i]).filter(s=>{
   if(!s||s._supersededByCompositeClaim||X.num(s.paid)>.009||!s.date)return false;
   if(!statementPatientMatchesService(x,s))return false;
   if(serviceDeterministicRuleId(s)!==comp.rule)return false;
   if(serviceHasConflictingRawREP(s,rep))return false;
   let sd=X.isoDayNumber(s.date);if(sd==null)return false;
   let age=stmtDay-sd;if(age<0||age>span)return false;
   if(s.date!==x.date&&serviceDateHasOtherPaidStatement(s,x))return false;
   return X.num(remainingExpectedForService(s))>0
 })
}
function applyValidatedCrossDateStatementBasket(x,b){
 let target=X.num(x?.pp_paid),rep=X.normREP(x?.rep||'');
 if(target<=0||!rep||!(x?.cid||x?.hn)||!x?.date)return false;
 for(const br of VALIDATED_STATEMENT_BASKET_RULES){
   if(!br.crossDate||Math.abs(target-X.num(br.total))>.001)continue;
   let used=new Set(),allocs=[],selected=[],ok=true;
   for(const comp of br.components||[]){
     let qty=Math.max(1,Math.round(X.num(comp.qty)||1)),rule=aliasRuleById(comp.rule);
     if(!rule){ok=false;break}
     if(qty>1&&(!rule.repeatableQty||qty>(X.num(rule.maxQty)||12))){ok=false;break}
     let hits=X.validatedCrossDateComponentCandidates(x,br,comp).filter(s=>!used.has(s._id));
     if(hits.length!==1){ok=false;break}
     let svc=hits[0],amount=Math.round(X.num(rule.rate)*qty*100)/100;
     used.add(svc._id);selected.push({service:svc,rule,qty,amount});
     allocs.push({service:svc,amount,label:rule.canonicalService||X.allocationServiceLabel(svc)})
   }
   if(!ok||!allocs.length)continue;
   let dates=[...new Set(selected.map(z=>z.service.date).filter(Boolean))].sort();
   if(dates.length<2)continue;
   if(br.requireStatementDateAnchor&&!selected.some(z=>z.service.date===x.date||X.serviceRegistryREPs(z.service).includes(rep)))continue;
   let sum=Math.round(allocs.reduce((a,z)=>a+X.num(z.amount),0)*100)/100;
   if(Math.abs(sum-target)>.001)continue;

   selected.forEach(z=>{
     let s=z.service;
     if(z.qty>1){
       s._validatedQuantityExpected=z.amount;
       s._validatedQuantity=z.qty;
       s._validatedQuantityRule=z.rule.id
     }
     if(!X.serviceRegistryREPs(s).length){
       s.claim_rep_ref=rep;
       if(!X.serviceRegistrySEQ(s)&&x.seq)s.claim_seq=X.normText(x.seq).replace(/\.0$/,'');
       s.claim_ref_source='Validated Cross-Date Basket + real service anchors';
       s.claim_ref_evidence=uniqueStatementRows([...(s.claim_ref_evidence||[]),x]);
       s.claim_ref_ambiguous=false
     }
   });
   let formula=X.allocationFormula(allocs),method='Evidence-First + Validated Cross-Date Basket';
   X.applyAllocations(x,allocs,method,'validated-cross-date-basket',{
     formula,basketRule:br.id,bundleTotal:target,crossDate:true,serviceDates:dates,
     evidence:'real deterministic registry services + declared validated basket; PP(AI) checksum only'
   });
   state.autoAllocated++;state.crossDateRepAnalyses=(state.crossDateRepAnalyses||0)+1;
   state.claimAnalyses.push({...x,analysisStatus:'validated-cross-date-basket',bundleRule:br.id,analysisFormula:formula,
     allocations:allocs.map(a=>({serviceId:a.service._id,service:a.label,amount:a.amount})),
     analysisNote:`Evidence-First: พบบริการจริงครบตาม ${br.label} · PP(AI) ${moneyFmt.format(target)} ใช้ตรวจผลรวม = ${formula} · ${dates.join(', ')}`});
   return true
 }
 return false
}
function solveEvidenceFirstActualClaim(b,target){
 let t=X.num(target),preferred=uniqServices(b?.preferred||[]).filter(s=>X.num(remainingExpectedForService(s))>0);
 if(preferred.length){
   let rows=preferred.map(s=>({service:s,amount:remainingExpectedForService(s)}));
   if(rows.some(z=>z.amount==null||z.amount<=0))return {allocations:null,reason:'direct reference มีบริการที่ราคายังยืนยันไม่ได้'};
   let prefTotal=Math.round(rows.reduce((a,z)=>a+X.num(z.amount),0)*100)/100;
   if(Math.abs(prefTotal-t)<.001)
     return {allocations:rows,reason:'บริการ direct-reference ทั้งชุดรวมตรง PP(AI)',solutions:1,evidenceMode:'direct-reference-all'};
   return {allocations:null,reason:'direct reference มีหลายบริการแต่ยอดรวมทั้งชุดไม่ตรง PP(AI); ต้องใช้ Validated Basket/direct service evidence — ไม่เลือก subset จากยอดเงิน',repTotal:prefTotal};
 }
 let sameDay=uniqServices(b?.pd||[]).filter(s=>X.num(remainingExpectedForService(s))>0);
 if(!sameDay.length)return {allocations:null,reason:'ไม่มี REP/SEQ anchor และไม่มีบริการจริงวันเดียวกับ Statement'};
 let rows=sameDay.map(s=>({service:s,amount:remainingExpectedForService(s)}));
 if(rows.some(z=>z.amount==null||z.amount<=0))return {allocations:null,reason:'บริการวันเดียวกันมีราคาที่ยังยืนยันไม่ได้'};
 let total=Math.round(rows.reduce((a,z)=>a+X.num(z.amount),0)*100)/100;
 if(Math.abs(total-t)>.001)return {allocations:null,reason:'ไม่มี REP/SEQ anchor และยอดบริการจริงทั้งวันไม่ตรง PP(AI); ไม่เลือก subset จากยอดเงิน'};
 return {allocations:rows,reason:'บริการจริงทั้งวันรวมตรง PP(AI)',solutions:1,evidenceMode:'same-day-all-actual'}
}
function uniqueAliasRuleForVirtual(v){
 let rate=Math.round(X.num(v?.amount)*100),label=X.normText(v?.label||'');
 let hits=OFFICIAL_SERVICE_ALIAS_RULES.filter(r=>{
   if(Math.round(X.num(r.rate)*100)!==rate)return false;
   let canon=X.normText(r.canonicalService||'');
   return X.normalizePriceText(canon)===X.normalizePriceText(label)||r.officialName?.test(label)
 });
 return hits.length===1?hits[0]:null
}

function deterministicOfficialPriceForService(s){
 if(!s)return null;
 if(state._deterministicPriceCache?.has(s))return state._deterministicPriceCache.get(s);
 let result=null;
 if(s.price_code){
   // A service with a price code is bound by the code alone: the PRICES row of that code (any source, rate > 0) and the first alias rule on it.
   let price=(state.prices||[]).find(p=>p.code===s.price_code&&X.num(p.rate)>0)||null;
   if(price){
     let rule=OFFICIAL_SERVICE_ALIAS_RULES.find(r=>r.priceCode===s.price_code)||null;
     result={...price,_matchScore:200,_deterministicRule:rule?rule.id:'',_canonicalFund:price.category,_canonicalService:price.name}
   }
   state._deterministicPriceCache?.set(s,result);
   return result
 }
 let fundText=X.normText([s.source_sheet,s.fund_sub,s.service_type].filter(Boolean).join(' | '));
 let itemText=X.normText([s.item_detail,s.ppfs,...(s.items||[])].filter(Boolean).join(' | '));
 for(const rule of OFFICIAL_SERVICE_ALIAS_RULES){
   let fundMatch=(rule.fundPatterns||[]).some(re=>re.test(fundText));
   let itemMatch=(rule.itemPatterns||[]).some(re=>re.test(itemText));
   let excluded=(rule.excludeItemPatterns||[]).some(re=>re.test(itemText));
   let ruleMatched=rule.requireItemMatch?itemMatch:(rule.requireFundMatch?fundMatch:(fundMatch||itemMatch));
   if(excluded||!ruleMatched)continue;

   let candidates=(state._officialPriceRowsCache||state.prices||[]).filter(p=>
     p.source==='official'
     && Math.abs(X.num(p.rate)-X.num(rule.rate))<0.001
     && rule.officialName.test(X.normText(p.name))
   );
   let p=candidates[0]||{
     category:rule.canonicalFund,
     name:rule.canonicalService,
     rate:rule.rate,
     unit:'ต่อครั้ง',
     source:'official',
     evidence:'Deterministic PPFS69 alias rule'
   };
   result={...p,_matchScore:200,_deterministicRule:rule.id,_canonicalFund:rule.canonicalFund,_canonicalService:rule.canonicalService};
   break
 }
 state._deterministicPriceCache?.set(s,result);
 return result
}

function bestOfficialPriceForService(s){
 if(!s)return null;
 if(state._bestOfficialPriceCache?.has(s))return state._bestOfficialPriceCache.get(s);
 if(s.price_code){let bound=deterministicOfficialPriceForService(s);state._bestOfficialPriceCache?.set(s,bound);return bound}
 let exact=deterministicOfficialPriceForService(s);
 if(exact){state._bestOfficialPriceCache?.set(s,exact);return exact}
 let rows=state._officialPriceRowsCache||state.prices.filter(p=>p.source==='official'&&X.num(p.rate)>0);
 let ranked=rows.map(p=>({p,score:X.servicePriceScore(s,p)})).filter(x=>x.score>=70).sort((a,b)=>b.score-a.score);
 let result=null;
 if(ranked.length){let top=ranked[0].score,topRows=ranked.filter(x=>x.score===top),rates=[...new Set(topRows.map(x=>Math.round(X.num(x.p.rate)*100)))];if(rates.length===1)result={...topRows[0].p,_matchScore:top}}
 state._bestOfficialPriceCache?.set(s,result);
 return result
}
function expectedInfoForService(s){
 let reg=X.num(s.claim_expected)>0?X.num(s.claim_expected):null,p=bestOfficialPriceForService(s);
 if(s.price_code){
   // Bound by code: rate × qty from the registry item; the rule's repeatableQty/maxQty and the registered charge play no part.
   if(!p)return {amount:null,source:'ไม่พบรหัสราคา',price:null};
   let rate=X.num(p.rate),qty=X.num(s.qty)||1;
   return {amount:Math.round(rate*qty*100)/100,source:'รหัสราคา '+s.price_code,price:p,qty,unitRate:rate,registeredCharge:reg,registered:reg,mismatch:false,reimbursementRule:true}
 }
 if(p){
   let rate=X.num(p.rate);

   if(p._deterministicRule){
     let rule=OFFICIAL_SERVICE_ALIAS_RULES.find(r=>r.id===p._deterministicRule)||null;
     let qty=1,amount=rate,qtySource='';
     if(rule?.repeatableQty&&X.num(s._validatedQuantityExpected)>0&&Number.isInteger(X.num(s._validatedQuantity))){
       qty=X.num(s._validatedQuantity);amount=X.num(s._validatedQuantityExpected);qtySource='Statement Quantity Guard';
     }else if(rule?.repeatableQty&&reg!=null&&rate>0&&reg>=rate){
       let q=reg/rate,rq=Math.round(q),maxQty=X.num(rule.maxQty)||12;
       if(rq>=1&&rq<=maxQty&&Math.abs(q-rq)<.001){qty=rq;amount=rate*rq;qtySource='ทะเบียนบริการ × อัตราต่อหน่วย'}
     }
     return {
       amount,
       source:qtySource||'อัตราชดเชย PPFS69 (Deterministic Rule)',
       price:p,
       qty,
       unitRate:rate,
       registeredCharge:reg,
       registered:reg,
       mismatch:false,
       reimbursementRule:true,
       quantityValidated:!!qtySource
     }
   }

   if(reg!=null){
     let q=reg/rate,rq=Math.round(q);
     if(rate>0&&rq>=1&&rq<=50&&Math.abs(q-rq)<.001)
       return {amount:reg,source:'ทะเบียนบริการ × ราคาทางการ',price:p,qty:rq,unitRate:rate};
     return {amount:rate,source:'ตารางราคา PPFS69',price:p,registered:reg,mismatch:true}
   }
   return {amount:rate,source:'ตารางราคา PPFS69',price:p,qty:1,unitRate:rate}
 }
 if(reg!=null)return {amount:reg,source:'ทะเบียนบริการ',price:null};
 let items=Array.isArray(s.items)&&s.items.length?s.items:X.splitItems(s.ppfs),pc=priceForItems(items);
 return pc.complete?{amount:pc.total,source:'ตารางราคา',price:null}:{amount:null,source:'ไม่ทราบราคา',price:null}
}
function priceForItems(items){let parts=[],missing=[];let total=0;for(const item of items){let p=X.getPriceForItem(item);if(p&&X.num(p.rate)>0){parts.push({item,rate:X.num(p.rate),source:p.source,code:p.code});total+=X.num(p.rate)}else missing.push(item)}return {total,parts,missing,complete:missing.length===0}}
function subsetBreakdown(items,paid){let priced=items.map((item,i)=>{let p=X.getPriceForItem(item);return p&&X.num(p.rate)>0?{i,item,rate:X.num(p.rate),source:p.source}:null}).filter(Boolean);if(!priced.length||paid<=0)return {solutions:[],note:'ยังไม่พบราคาจากรายการย่อย'};let target=Math.round(paid*100),solutions=[];function rec(pos,sum,pick){if(solutions.length>12)return;if(sum===target){solutions.push([...pick]);return}if(sum>target||pos>=priced.length)return;rec(pos+1,sum,pick);pick.push(priced[pos]);rec(pos+1,sum+Math.round(priced[pos].rate*100),pick);pick.pop()}rec(0,0,[]);let uniq=[];let seen=new Set();for(const sol of solutions){let k=sol.map(x=>x.i).join(',');if(!seen.has(k)){seen.add(k);uniq.push(sol)}}return {solutions:uniq,note:uniq.length===1?'ยืนยันยอดได้ 1 รูปแบบ':uniq.length>1?'พบหลายรูปแบบที่รวมยอดได้เท่ากัน':'ไม่พบชุดบริการ/อัตราชดเชยที่รวมเท่ากับยอด PP(AI)'}}
function serviceBreakdown(s,items,paid,expectedInfo){
 let bd=subsetBreakdown(items,paid);
 if(X.num(paid)>0&&items.length===1&&expectedInfo?.price&&X.num(expectedInfo.amount)>0&&Math.abs(X.num(paid)-X.num(expectedInfo.amount))<.01&&bd.solutions.length===0){
   return {solutions:[[{i:0,item:items[0],rate:X.num(expectedInfo.amount),source:'official'}]],note:'ยืนยันด้วยอัตราชดเชย PPFS69'}
 }
 return bd
}
function buildInferredPrices(){return []}
function expectedForService(s){return expectedInfoForService(s).amount}
function remainingExpectedForService(s){let e=expectedForService(s);if(e==null||e<=0)return null;return Math.max(0,Math.round((e-X.num(s.paid))*100)/100)}
function uniqServices(arr){let m=new Map();(arr||[]).forEach((s,i)=>{if(!s)return;let k=s._id||X.serviceId(s,i);if(!m.has(k))m.set(k,s)});return [...m.values()]}

function statementReferenceRowKey(x){
 return [x.file||'',x.sheet||'',x.rep||'',x.seq||'',x.tran||'',x.cid||'',x.hn||'',x.date||'',x.pp_paid||0].join('|')
}
function uniqueStatementRows(rows){
 let seen=new Set(),out=[];
 (rows||[]).forEach(x=>{let k=statementReferenceRowKey(x);if(!seen.has(k)){seen.add(k);out.push(x)}});
 return out
}
function pushMapArray(map,key,value){
 if(!key)return;
 let a=map.get(key)||[];a.push(value);map.set(key,a)
}

return {
  serviceDeterministicRuleId,
  aliasRuleById,
  aliasRuleOfficialPrice,
  basketServiceScore,
  chooseBasketService,
  basketLogicalService,
  applyRepeatableQuantityBasket,
  applyValidatedStatementBasket,
  isKnownNonFinancialService,
  statementPatientMatchesService,
  serviceHasConflictingRawREP,
  serviceDateHasOtherPaidStatement,
  validatedCrossDateComponentCandidates,
  applyValidatedCrossDateStatementBasket,
  solveEvidenceFirstActualClaim,
  uniqueAliasRuleForVirtual,
  deterministicOfficialPriceForService,
  bestOfficialPriceForService,
  expectedInfoForService,
  priceForItems,
  subsetBreakdown,
  serviceBreakdown,
  buildInferredPrices,
  expectedForService,
  remainingExpectedForService,
  uniqServices,
  statementReferenceRowKey,
  uniqueStatementRows,
  pushMapArray
};
}
