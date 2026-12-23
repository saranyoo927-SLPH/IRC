// PP Claim engine, part 4: claim references and candidate service sets.
function ppEngRefs_(X) {
const state = X.state;
const moneyFmt = X.moneyFmt;
const normREP = X.normREP;
const AUXILIARY_SERVICE_EVIDENCE_RULES = X.AUXILIARY_SERVICE_EVIDENCE_RULES;

function buildStatementReferenceIndex(){
 let idx={cidDate:new Map(),hnDate:new Map(),repCID:new Map(),repHN:new Map(),seq:new Map()};
 (state.stm||[]).forEach(x=>{
   if(x.cid&&x.date)X.pushMapArray(idx.cidDate,x.cid+'|'+x.date,x);
   if(x.hn&&x.date)X.pushMapArray(idx.hnDate,x.hn+'|'+x.date,x);
   if(x.rep&&x.cid)X.pushMapArray(idx.repCID,String(x.rep)+'|'+x.cid,x);
   if(x.rep&&x.hn)X.pushMapArray(idx.repHN,String(x.rep)+'|'+x.hn,x);
   if(x.seq)X.pushMapArray(idx.seq,String(x.seq),x)
 });
 return idx
}
function serviceRegistryREPs(s){return X.normREPList(s.registry_rep_ref!==undefined?s.registry_rep_ref:s.rep_ref)}
function serviceRegistryREP(s){return serviceRegistryREPs(s).join(',')}
function serviceRegistrySEQ(s){return X.normText(s.registry_seq!==undefined?s.registry_seq:s.seq).replace(/\.0$/,'')}
function serviceMatchREPs(s){let raw=serviceRegistryREPs(s);return raw.length?raw:X.normREPList(s.claim_rep_ref||'')}
function serviceMatchREP(s){return serviceMatchREPs(s).join(',')}
function serviceMatchSEQ(s){return serviceRegistrySEQ(s)||X.normText(s.claim_seq||'').replace(/\.0$/,'')}
function statementRefCandidatesForService(s,idx){
 let rawReps=serviceRegistryREPs(s),rawSeq=serviceRegistrySEQ(s),rows=[],method='';
 if(rawReps.length){
   for(const rawRep of rawReps){
     if(s.cid)rows.push(...(idx.repCID.get(rawRep+'|'+s.cid)||[]));
     if(s.hn)rows.push(...(idx.repHN.get(rawRep+'|'+s.hn)||[]));
   }
   method=rawReps.length>1?'REP ทะเบียนหลายเลข + ผู้รับบริการ':'REP ทะเบียน + ผู้รับบริการ'
 }
 if(rawSeq){
   let seqRows=idx.seq.get(rawSeq)||[];
   rows.push(...seqRows.filter(x=>(!s.cid||!x.cid||x.cid===s.cid)&&(!s.hn||!x.hn||x.hn===s.hn)));
   method=method?method+' + SEQ ทะเบียน':'SEQ ทะเบียน'
 }
 if(!rows.length&&s.cid&&s.date){
   rows.push(...(idx.cidDate.get(s.cid+'|'+s.date)||[]));
   method='CID + วันที่'
 }
 if(!rows.length&&s.hn&&s.date){
   rows.push(...(idx.hnDate.get(s.hn+'|'+s.date)||[]));
   method='HN + วันที่'
 }
 rows=X.uniqueStatementRows(rows);
 if(s.date)rows=rows.filter(x=>!x.date||x.date===s.date);
 if(s.cid&&s.hn){
   let both=rows.filter(x=>(!x.cid||x.cid===s.cid)&&(!x.hn||x.hn===s.hn));
   if(both.length)rows=both
 }
 let paid=rows.filter(x=>X.num(x.pp_paid)!==0);
 if(paid.length)rows=paid;
 return {rows,method}
}
function buildSameDayRegistryReferenceIndex(){
 let cidDate=new Map(),hnDate=new Map();
 for(const s of state.services||[]){
   if(!s?.date)continue;
   let reps=serviceRegistryREPs(s),seq=serviceRegistrySEQ(s);
   if(!reps.length&&!seq)continue;
   let row={service:s,reps:[...reps],seq};
   if(s.cid)X.pushMapArray(cidDate,s.cid+'|'+s.date,row);
   if(s.hn)X.pushMapArray(hnDate,s.hn+'|'+s.date,row)
 }
 return {cidDate,hnDate}
}
function sameDayRegistryReferenceForService(s,idx){
 if(!s?.date)return {rep:'',seq:'',rows:[],ambiguous:false};
 let rows=[];
 if(s.cid)rows.push(...(idx.cidDate.get(s.cid+'|'+s.date)||[]));
 if(s.hn)rows.push(...(idx.hnDate.get(s.hn+'|'+s.date)||[]));
 let uniq=new Map();
 for(const r of rows){
   let z=r.service;if(!z||z===s)continue;
   if(s.cid&&z.cid&&s.cid!==z.cid)continue;
   if(s.hn&&z.hn&&s.hn!==z.hn)continue;
   let k=z._id||X.serviceId(z,z.row||0);if(!uniq.has(k))uniq.set(k,r)
 }
 rows=[...uniq.values()];
 let reps=[...new Set(rows.flatMap(r=>r.reps||[]).map(normREP).filter(Boolean))];
 let seqs=[...new Set(rows.map(r=>X.normText(r.seq||'').replace(/\.0$/,'')).filter(Boolean))];
 return {rep:reps.length===1?reps[0]:'',seq:seqs.length===1?seqs[0]:'',rows,
   ambiguous:reps.length>1||seqs.length>1,reps,seqs}
}
function deriveStatementClaimReference(s,idx){
 let rawReps=serviceRegistryREPs(s),rawSeq=serviceRegistrySEQ(s),c=statementRefCandidatesForService(s,idx),rows=c.rows;
 let reps=[...new Set(rows.map(x=>X.normREP(x.rep)).filter(Boolean))];
 let seqs=[...new Set(rows.map(x=>X.normText(x.seq).replace(/\.0$/,'')).filter(Boolean))];
 let claimRep=!rawReps.length&&reps.length===1?reps[0]:'';
 let claimSeq=!rawSeq&&seqs.length===1?seqs[0]:'';
 let repAmbiguous=!rawReps.length&&reps.length>1,seqAmbiguous=!rawSeq&&seqs.length>1;
 return {
   rep:claimRep,seq:claimSeq,rows,method:c.method||'',
   reps,seqs,ambiguous:repAmbiguous||seqAmbiguous,
   repAmbiguous,seqAmbiguous
 }
}
function enrichAllClaimReferences(){
 let idx=buildStatementReferenceIndex(),registryIdx=buildSameDayRegistryReferenceIndex(),stats={
   total:state.services.length,registryMissingRep:0,registryMissingSeq:0,
   recoveredRep:0,recoveredSeq:0,recoveredBoth:0,ambiguous:0,stillMissingBoth:0,
   statementEvidence:0,registrySiblingRep:0,registrySiblingSeq:0
 };
 state.services.forEach(s=>{
   if(s.registry_rep_ref===undefined)s.registry_rep_ref=s.rep_ref||'';
   if(s.registry_seq===undefined)s.registry_seq=s.seq||'';
   s.claim_rep_ref='';s.claim_seq='';s.claim_ref_evidence=[];s.claim_ref_source='';s.claim_ref_ambiguous=false;
   delete s._sameDayRegistryAnchor;
   let rawReps=serviceRegistryREPs(s),rawSeq=serviceRegistrySEQ(s);
   if(!rawReps.length)stats.registryMissingRep++;
   if(!rawSeq)stats.registryMissingSeq++;
   let sibling=sameDayRegistryReferenceForService(s,registryIdx);
   let siblingRep=!rawReps.length?sibling.rep:'';
   let siblingSeq=!rawSeq?sibling.seq:'';
   let d=deriveStatementClaimReference(s,idx);
   if(siblingRep||siblingSeq){
     s.claim_rep_ref=siblingRep||d.rep;
     s.claim_seq=siblingSeq||d.seq;
     s._sameDayRegistryAnchor={rep:siblingRep,seq:siblingSeq};
     if(siblingRep)stats.registrySiblingRep++;
     if(siblingSeq)stats.registrySiblingSeq++;
     let probe={...s,
       registry_rep_ref:rawReps.length?serviceRegistryREP(s):(siblingRep||''),
       registry_seq:rawSeq||(siblingSeq||'')
     };
     let c=statementRefCandidatesForService(probe,idx);
     s.claim_ref_evidence=c.rows;
     s.claim_ref_source='ทะเบียนบริการวันเดียวกัน'+(c.rows.length?' + '+(c.method||'Statement'):'');
     s.claim_ref_ambiguous=!!sibling.ambiguous;
     s.claim_ref_candidate_reps=siblingRep?[siblingRep]:d.reps;
     s.claim_ref_candidate_seqs=siblingSeq?[siblingSeq]:d.seqs;
   }else{
     s.claim_rep_ref=d.rep;s.claim_seq=d.seq;s.claim_ref_evidence=d.rows;
     s.claim_ref_source=d.method;s.claim_ref_ambiguous=d.ambiguous;
     s.claim_ref_candidate_reps=d.reps;s.claim_ref_candidate_seqs=d.seqs;
   }
   if(s.claim_ref_evidence.length)stats.statementEvidence++;
   if(!rawReps.length&&s.claim_rep_ref)stats.recoveredRep++;
   if(!rawSeq&&s.claim_seq)stats.recoveredSeq++;
   if(!rawReps.length&&!rawSeq&&s.claim_rep_ref&&s.claim_seq)stats.recoveredBoth++;
   if(s.claim_ref_ambiguous)stats.ambiguous++;
   if(!serviceMatchREP(s)&&!serviceMatchSEQ(s))stats.stillMissingBoth++
 });
 state.claimRefAudit=stats;
 return stats
}
function claimReferenceAuditRows(){
 return (state.recon?.length?state.recon:state.services).filter(r=>{
   let rawReps=serviceRegistryREPs(r),rawSeq=serviceRegistrySEQ(r);
   return !rawReps.length||!rawSeq||r.claim_ref_ambiguous
 })
}
function claimReferenceAuditStats(){
 if(state.claimRefAudit)return state.claimRefAudit;
 return enrichAllClaimReferences()
}
function candidateBundleForSTM(x,idxSeq,idxCD,idxHD,idxRepCID,idxRepHN){
 let rep=[];
 if(x.rep&&x.cid&&idxRepCID.has(String(x.rep)+'|'+x.cid))rep.push(...idxRepCID.get(String(x.rep)+'|'+x.cid));
 if(x.rep&&x.hn&&idxRepHN.has(String(x.rep)+'|'+x.hn))rep.push(...idxRepHN.get(String(x.rep)+'|'+x.hn));
 let seq=(x.seq&&idxSeq.has(String(x.seq)))?idxSeq.get(String(x.seq)):[];
 let pd=[];
 if(x.cid&&x.date&&idxCD.has(x.cid+'|'+x.date))pd.push(...idxCD.get(x.cid+'|'+x.date));
 if(x.hn&&x.date&&idxHD.has(x.hn+'|'+x.date))pd.push(...idxHD.get(x.hn+'|'+x.date));
 rep=X.uniqServices(rep);seq=X.uniqServices(seq);pd=X.uniqServices(pd);
 let repDatePool=[];
 let repDates=[...new Set(rep.map(s=>s.date).filter(Boolean))];
 for(const d of repDates){
   if(x.cid&&idxCD.has(x.cid+'|'+d))repDatePool.push(...idxCD.get(x.cid+'|'+d));
   if(x.hn&&idxHD.has(x.hn+'|'+d))repDatePool.push(...idxHD.get(x.hn+'|'+d));
 }
 repDatePool=X.uniqServices(repDatePool);
 let preferred=X.uniqServices([...rep,...seq]);
 let pool=X.uniqServices([...rep,...seq,...repDatePool,...pd]);
 let methods=[];
 if(rep.length)methods.push('REP+CID/HN');
 if(repDatePool.length>rep.length)methods.push('ขยายบริการทุกชีตตามวันบริการของ REP');
 if(seq.length)methods.push('SEQ');
 if(pd.length)methods.push('PID/HN+วันที่ Statement');
 return {rep,seq,pd,repDatePool,preferred,pool,method:methods.join(' + ')};
}
function allocationServiceLabel(service){
 if(service?._canonicalServiceLabel)return service._canonicalServiceLabel;
 let p=X.bestOfficialPriceForService(service||{});if(p?._deterministicRule)return p._canonicalService||p.name||service?.service_type||'บริการ';
 return service?.service_type||service?.source_sheet||service?.fund_sub||'บริการ'
}
function allocationFormula(allocs){return (allocs||[]).map(a=>`${a.label||allocationServiceLabel(a.service)} ${moneyFmt.format(a.amount)}`).join(' + ')}
function auxiliaryServiceText(s){return X.normText(s?.aux_service_text||'')}
function auxiliaryEvidenceForService(s){
 let t=auxiliaryServiceText(s);if(!t)return [];
 let out=[];
 for(const rule of AUXILIARY_SERVICE_EVIDENCE_RULES){
   if(rule.exclude&&rule.exclude.test(t))continue;
   if(!rule.match.test(t))continue;
   let p=X.officialPriceRows().find(x=>Math.abs(X.num(x.rate)-X.num(rule.rate))<.001&&rule.officialName.test(X.normText(x.name)))||
     {category:'บริการ 9 บริการวางแผนครอบครัวและการป้องกันการตั้งครรภ์ไม่พึงประสงค์',name:rule.label,rate:rule.rate,source:'official',evidence:'Auxiliary Service Evidence Rule'};
   out.push({...rule,price:p})
 }
 let seen=new Set();return out.filter(x=>{let k=x.id+'|'+Math.round(X.num(x.rate)*100);if(seen.has(k))return false;seen.add(k);return true})
}
function auxiliaryEvidenceMatchesPrice(s,p){
 let pn=X.normalizePriceText(p?.name||''),rate=Math.round(X.num(p?.rate)*100);
 return auxiliaryEvidenceForService(s).some(e=>
   Math.round(X.num(e.rate)*100)===rate &&
   (e.officialName.test(X.normText(p?.name||''))||X.normalizePriceText(e.label)===pn)
 )
}
function auxiliaryEvidenceForVirtual(candidates,v){
 let targetRate=Math.round(X.num(v?.amount)*100),vn=X.normalizePriceText(v?.label||'');
 let hits=[];
 for(const s of X.uniqServices(candidates)){
   for(const e of auxiliaryEvidenceForService(s)){
     if(Math.round(X.num(e.rate)*100)!==targetRate)continue;
     if(vn&&X.normalizePriceText(e.label)!==vn&&!e.officialName.test(X.normText(v?.label||'')))continue;
     hits.push({service:s,evidence:e})
   }
 }
 let seen=new Set();return hits.filter(x=>{let k=x.service?._id+'|'+x.evidence.id;if(seen.has(k))return false;seen.add(k);return true})
}
function contextualOfficialPrices(candidates,target){
 let pool=X.uniqServices(candidates),domains=new Set(pool.map(s=>X.serviceDomain(X.compositeServiceText(s))).filter(Boolean));
 let rows=X.officialPriceRows().map(p=>{
   let maxScore=0;for(const s of pool)maxScore=Math.max(maxScore,X.servicePriceScore(s,p));
   let d=X.serviceDomain((p.category||'')+' '+(p.name||''));
   let domainHit=!!(d&&domains.has(d));
   let auxSupport=pool.some(s=>auxiliaryEvidenceMatchesPrice(s,p));
   let allowed=maxScore>=65||auxSupport||(domainHit&&d!=='family');
   return {p,maxScore,domainHit,auxSupport,score:maxScore+(domainHit?30:0)+(auxSupport?180:0),allowed};
 }).filter(x=>X.num(x.p.rate)>0&&X.num(x.p.rate)<=X.num(target)+.001&&x.allowed);
 let m=new Map();rows.sort((a,b)=>b.score-a.score).forEach(x=>{let k=X.normalizePriceText(x.p.name)+'|'+Math.round(X.num(x.p.rate)*100);if(!m.has(k))m.set(k,x)});
 return [...m.values()].slice(0,40);
}
function virtualToRegistryScore(service,v){
 let vr=X.uniqueAliasRuleForVirtual(v);if(!vr)return -1;
 if(X.serviceDeterministicRuleId(service)!==vr.id)return -1;
 let rem=X.remainingExpectedForService(service);
 if(rem==null||Math.abs(X.num(rem)-X.num(v.amount))>.001)return -1;
 let score=300;
 if(X.normalizePriceText(X.compositeServiceText(service)).includes(X.normalizePriceText(v.label||'')))score+=25;
 return score
}
function statementSiblingRows(x){
 let cid=X.normCID(x?.cid||''),hn=X.normHN(x?.hn||''),date=x?.date||'',seq=X.normText(x?.seq||'').replace(/\.0$/,''),self=X.statementNaturalKey(x||{});
 return (state.stm||[]).filter(y=>{
   if(X.num(y.pp_paid)===0||X.statementNaturalKey(y)===self)return false;
   if(date&&y.date!==date)return false;
   if(cid){if(y.cid!==cid)return false}else if(hn&&y.hn!==hn)return false;
   let ys=X.normText(y.seq||'').replace(/\.0$/,'');
   if(seq&&ys&&seq!==ys)return false;
   return true
 })
}
function uniqueOfficialPriceForDomainAmount(domain,amount){
 let cents=Math.round(X.num(amount)*100),m=new Map();
 for(const p of X.officialPriceRows()){
   if(Math.round(X.num(p.rate)*100)!==cents)continue;
   let d=X.serviceDomain((p.category||'')+' '+(p.name||''));if(domain&&d!==domain)continue;
   let k=X.normalizePriceText(p.name)+'|'+cents;if(!m.has(k))m.set(k,p)
 }
 return m.size===1?[...m.values()][0]:null
}
function statementComponentCode(p){
 let n=X.normText(p?.name||'').toLowerCase();
 if(/ถอดยาฝังคุมกำเนิด/.test(n))return 'FP002_2';
 if(/ฝังยาคุมกำเนิด/.test(n))return 'FP002';
 if(/ยาฉีดคุมกำเนิด/.test(n))return 'FP003_4';
 if(/ฮอร์โมนรวม/.test(n))return 'FP003_1';
 if(/ฮอร์โมนเดี่ยว/.test(n))return 'FP003_2';
 if(/ตรวจหลังคลอด/.test(n))return '30015';
 if(/ยาเสริมธาตุเหล็ก.*ไอโอดีน/.test(n))return '30016';
 return ''
}
function statementComponentSheet(domain,p){
 if(domain==='family')return 'วางแผนครอบครัว';
 if(domain==='pregnancy')return X.compositeDerivedSheet(p?.name||'');
 return X.normText(p?.category||'PPFS69 Derived')||'PPFS69 Derived'
}
function candidateHasSiblingExactPayment(s,x){
 let expected=X.expectedForService(s);if(expected==null||expected<=0)return false;
 return statementSiblingRows(x).some(y=>Math.abs(X.num(y.pp_paid)-X.num(expected))<.001)
}
function shouldSupersedeByAmountOnlyComposite(s,x,bundle){
 if(!bundle?.amountOnlyRecovery)return false;
 let txt=X.compositeServiceText(s);if((bundle.rule?.components||[]).some(c=>c.match.test(txt)))return false;
 if(candidateHasSiblingExactPayment(s,x))return false;
 return true
}
function registerCompositeSourceConflicts(bundle,x,b){
 if(!bundle?.amountOnlyRecovery)return;
 let pref=X.uniqServices((b?.preferred&&b.preferred.length)?b.preferred:(b?.pool||[]));
 for(const svc of pref){
   if(!shouldSupersedeByAmountOnlyComposite(svc,x,bundle))continue;
   svc._supersededByCompositeClaim=bundle.rule?.id||'COMPOSITE';
   svc._supersededReason=`ทะเบียนระบุ ${svc.item_detail||svc.service_type||svc.source_sheet||'บริการอื่น'} แต่ Statement PP(AI) ${moneyFmt.format(X.num(x.pp_paid))} บาทตรง ${bundle.rule?.label||'กฎ Composite'} และไม่มี Statement แยกที่ยืนยันบริการเดิม`;
   state.sourceConflicts.push({...svc,_conflictStatement:x,_conflictRule:bundle.rule?.id||''})
 }
}
function applyValidatedCompositeBundle(x,bundle,b){
 if(!bundle)return false;
 registerCompositeSourceConflicts(bundle,x,b||{pool:[],preferred:[]});
 bundle=X.materializeKnownCompositeVirtualServices(bundle,x);
 if(bundle.derivedServices?.length)state.services.push(...bundle.derivedServices);
 state.autoAllocated++;
 let derivedNames=(bundle.derivedServices||[]).map(s=>s._canonicalServiceLabel||s.service_type);
 let method=((b&&b.method)||'Statement')+' + Validated Composite PPFS69'+(bundle.amountOnlyRecovery?' + Exact Package Recovery':'');
 X.applyAllocations(x,bundle.allocations,method,'bundle-split',{
   formula:bundle.formula,bundleTotal:X.num(x.pp_paid),bundleRule:bundle.rule.id,bundleLabel:bundle.rule.label,
   virtualComponents:[],bundleComponents:bundle.full,materializedComponents:bundle.materializedComponents||[],
   evidence:bundle.amountOnlyRecovery?'Statement PP(AI) ตรงยอดแพ็กเกจที่ยืนยันแล้ว + ตารางราคา PPFS69':'กฎ Composite ที่ยืนยันแล้ว + ตารางราคา PPFS69'
 });
 state.claimAnalyses.push({...x,analysisStatus:bundle.amountOnlyRecovery?'bundle-recovered':'bundle-split',analysisFormula:bundle.formula,bundleRule:bundle.rule.id,bundleLabel:bundle.rule.label,bundleComponents:bundle.full,virtualComponents:[],materializedComponents:bundle.materializedComponents||[],allocations:bundle.allocations.map(a=>({serviceId:a.service._id,service:a.label||a.service.service_type||a.service.source_sheet,amount:a.amount})),analysisNote:`PP(AI) ${moneyFmt.format(X.num(x.pp_paid))} = ${bundle.formula}${bundle.amountOnlyRecovery?' · Exact Package Recovery จากยอด Statement':''}${derivedNames.length?' · สร้าง Logical Service: '+derivedNames.join(', '):''}`});
 return true
}
function exactRegisteredPackage(candidates,target,preferredServices=[]){
 let t=X.num(target),pref=new Set((preferredServices||[]).map(s=>s._id));
 let hits=X.uniqServices(candidates).filter(s=>X.num(s.claim_expected)>0&&Math.abs(X.num(s.claim_expected)-t)<.001);
 if(!hits.length)return null;
 hits.sort((a,b)=>(pref.has(b._id)?1:0)-(pref.has(a._id)?1:0));
 if(hits.length>1&&!pref.has(hits[0]._id))return null;
 return hits[0];
}

return {
  buildStatementReferenceIndex,
  serviceRegistryREPs,
  serviceRegistryREP,
  serviceRegistrySEQ,
  serviceMatchREPs,
  serviceMatchREP,
  serviceMatchSEQ,
  statementRefCandidatesForService,
  buildSameDayRegistryReferenceIndex,
  sameDayRegistryReferenceForService,
  deriveStatementClaimReference,
  enrichAllClaimReferences,
  claimReferenceAuditRows,
  claimReferenceAuditStats,
  candidateBundleForSTM,
  allocationServiceLabel,
  allocationFormula,
  auxiliaryServiceText,
  auxiliaryEvidenceForService,
  auxiliaryEvidenceMatchesPrice,
  auxiliaryEvidenceForVirtual,
  contextualOfficialPrices,
  virtualToRegistryScore,
  statementSiblingRows,
  uniqueOfficialPriceForDomainAmount,
  statementComponentCode,
  statementComponentSheet,
  candidateHasSiblingExactPayment,
  shouldSupersedeByAmountOnlyComposite,
  registerCompositeSourceConflicts,
  applyValidatedCompositeBundle,
  exactRegisteredPackage
};
}
