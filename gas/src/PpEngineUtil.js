// PP Claim engine, part 1: normalizers, keys, duplicate guard, price helpers.
// Ported from the legacy engine (functions keep their names and bodies); UI, localStorage and login code is left out.
function ppEngUtil_(X) {
const state = X.state;

function stableHash53(str,seed=0){
 let h1=0xdeadbeef^seed,h2=0x41c6ce57^seed;
 str=String(str||'');for(let i=0,ch;i<str.length;i++){ch=str.charCodeAt(i);h1=Math.imul(h1^ch,2654435761);h2=Math.imul(h2^ch,1597334677)}
 h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);
 h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);
 return (4294967296*(2097151&h2)+(h1>>>0)).toString(36)
}
function humanStatementId(x){return 'STM-'+stableHash53(statementNaturalKey(x))}
function humanServiceKey(s){return 'SVC-'+stableHash53(s._key||serviceId(s))}
function humanDecisionForStatement(x){return state.humanAllocationLedger?.[humanStatementId(x)]||null}
function humanDecisionStatement(decision){return (state.stm||[]).find(x=>humanStatementId(x)===decision?.statementId)||null}
function humanDecisionComponents(allocations){
 let out=[];
 for(const a of allocations||[]){
   let s=(state.services||[]).find(z=>humanServiceKey(z)===a.serviceKey);if(!s)continue;
   let ruleId=X.serviceDeterministicRuleId(s),rule=ruleId?X.aliasRuleById(ruleId):null,rate=num(rule?.rate),amount=num(a.amount),qty=1;
   if(rate>0){let q=amount/rate,rq=Math.round(q);if(rq>=1&&Math.abs(q-rq)<.001)qty=rq}
   out.push({serviceKey:a.serviceKey,rule:ruleId||'',qty,amount,label:X.allocationServiceLabel(s)})
 }
 return out
}
function humanPatternId(total,components){
 let sig=(components||[]).map(c=>`${c.rule}:${c.qty}:${Math.round(num(c.amount)*100)}`).sort().join('|');
 return 'PAT-'+stableHash53(`${Math.round(num(total)*100)}|${sig}`)
}
function humanPatternStats(patternId){
 let decisions=Object.values(state.humanAllocationLedger||{}).filter(d=>d?.status==='verified'&&d.patternId===patternId);
 return {count:decisions.length,decisions}
}
const moneyFmt=new Intl.NumberFormat('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2});
const intFmt=new Intl.NumberFormat('th-TH');
function esc(s){return String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))}
function num(v){let n=parseFloat(String(v??'').replace(/,/g,'').trim());return Number.isFinite(n)?n:0}
function normText(s){return String(s??'').trim().replace(/\s+/g,' ')}
function normREPSingle(v){
 if(v===null||v===undefined||v==='')return '';
 let s=String(v).trim();if(!s)return '';

 let compact=s.replace(/,/g,'');
 if(/^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(compact)){
   let n=Number(compact);if(Number.isFinite(n)&&n>0)return String(Math.round(n))
 }
 let d=s.replace(/\D/g,'');return d?d:''
}
function normREPList(v){
 if(v===null||v===undefined||v==='')return [];
 if(Array.isArray(v)){
   let out=[];v.forEach(x=>out.push(...normREPList(x)));return [...new Set(out.filter(Boolean))]
 }
 let s=String(v).trim();if(!s)return [];
 // comma แบบหลักพันของ REP เดี่ยว เช่น 690,200,075 ไม่ใช่รายการหลาย REP
 if(/^\d{1,3}(?:,\d{3})+$/.test(s)&&s.replace(/\D/g,'').length<=12){let one=normREPSingle(s);return one?[one]:[]}
 // ถ้ามีตัวคั่นจริง ให้เก็บ REP ทุกเลข — ห้ามนำมาต่อกันเป็นเลขยาว
 let parts=s.split(/[,;|/\n\r]+/).map(x=>x.trim()).filter(Boolean);
 if(parts.length===1){
   // รองรับข้อความที่มี REP มากกว่าหนึ่งเลขคั่นด้วยช่องว่าง/ข้อความอื่น
   let hits=s.match(/\d{7,12}/g);
   if(hits&&hits.length>1)return [...new Set(hits.map(normREPSingle).filter(Boolean))]
 }
 let out=parts.map(normREPSingle).filter(Boolean);return [...new Set(out)]
}
function normREP(v){return normREPList(v).join(',')}
function digits(s){return String(s??'').replace(/\D/g,'')}
function normHN(s){let x=digits(s);return x?x.padStart(9,'0'):''}
function normCID(s){let x=digits(s);return x?x.padStart(13,'0'):''}
function timeText(v){
 if(v===null||v===undefined||v==='')return '';
 const pad=n=>String(n).padStart(2,'0');
 if(v instanceof Date&&!isNaN(v.getTime()))return `${pad(v.getHours())}:${pad(v.getMinutes())}:${pad(v.getSeconds())}`;
 if(typeof v==='number'&&Number.isFinite(v)){
   let frac=((v%1)+1)%1,sec=Math.round(frac*86400)%86400,h=Math.floor(sec/3600),m=Math.floor((sec%3600)/60),s=sec%60;
   return `${pad(h)}:${pad(m)}:${pad(s)}`;
 }
 let s=String(v).trim();let m=s.match(/(?:^|[ T])(\d{1,2}):(\d{2})(?::(\d{2}))?/);if(m)return `${pad(m[1])}:${m[2]}:${m[3]||'00'}`;
 return s;
}
function thaiDateToISO(v){
 if(v===null||v===undefined||v==='')return '';
 const pad=n=>String(n).padStart(2,'0');
 const make=(y,m,d)=>{
   y=Number(y);m=Number(m);d=Number(d);
   // ปี พ.ศ. ต้องถูกแปลงก่อนสร้าง/จัดรูปแบบวันที่เสมอ
   if(y>=2400&&y<=3000)y-=543;
   if(!Number.isFinite(y)||!Number.isFinite(m)||!Number.isFinite(d)||y<1900||y>2200||m<1||m>12||d<1||d>31)return '';
   return `${String(y).padStart(4,'0')}-${pad(m)}-${pad(d)}`;
 };
 const fromSerial=n=>{
   if(!Number.isFinite(n)||n<1)return '';
   const whole=Math.floor(n),ms=(whole-25569)*86400000,dt=new Date(ms);
   let y=dt.getUTCFullYear();
   // บางชีตเก็บ Excel date เป็นปี 2568/2569 จริง
   if(y>=2400&&y<=3000)y-=543;
   return make(y,dt.getUTCMonth()+1,dt.getUTCDate());
 };
 if(v instanceof Date&&!isNaN(v.getTime()))return make(v.getFullYear(),v.getMonth()+1,v.getDate());
 if(typeof v==='number')return fromSerial(v);
 let s=String(v).trim().replace(/\u00a0/g,' ');
 if(!s)return '';
 // Excel serial อาจมีค่ามากกว่า 90,000 หากปีในเซลล์ถูกบันทึกเป็น พ.ศ.
 if(/^\d+(?:\.\d+)?$/.test(s)){
   let n=Number(s);
   if(n>20000&&n<400000)return fromSerial(n);
 }
 let m=s.match(/^(\d{4})(\d{2})(\d{2})(?:\D|$)/);if(m)return make(m[1],m[2],m[3]);
 m=s.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})(?:[ T]|$)/);if(m)return make(m[1],m[2],m[3]);
 m=s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:[ T]|$)/);if(m)return make(m[3],m[2],m[1]);
 let parsed=new Date(s);if(!isNaN(parsed.getTime()))return make(parsed.getFullYear(),parsed.getMonth()+1,parsed.getDate());
 return '';
}
function correctServiceDateByVN(date,vn){
 // fallback: หากข้อมูลเคยถูก format จาก 2568 เป็น 1968 ให้ใช้ปีจาก VN ช่วยแก้
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date||''))return date||'';
 const yy=String(vn??'').replace(/\D/g,'').slice(0,2);
 if(!/^\d{2}$/.test(yy))return date;
 const [y,m,d]=date.split('-');
 const inferredCE=(2500+Number(yy))-543; // 68 -> 2025, 69 -> 2026
 if(Number(y)===1900+Number(yy)&&inferredCE>=2000&&inferredCE<=2100)return `${inferredCE}-${m}-${d}`;
 return date;
}
function monthKey(d){return /^\d{4}-\d{2}/.test(d||'')?d.slice(0,7):'ไม่ทราบเดือน'}
function thMonth(k){if(!/^\d{4}-\d{2}$/.test(k))return k;let [y,m]=k.split('-').map(Number);let names=['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];return `${names[m-1]} ${y+543}`}
function extractCode(item){let m=String(item).match(/\(([^)]*)\)/);if(!m)return '';let t=m[1].split(',')[0].trim();return t.replace(/\s+/g,'')}
function splitItems(pp){let s=String(pp??'').trim();if(!s)return [];return s.split(/\s*,\s*(?=PPFS-)/).map(x=>x.trim()).filter(Boolean)}

/* ===== v6.1.6.0 Duplicate Guard (retained in v6.1.6.1) =====
   Registry rows are event records, not allocation components. The same physical service
   may be repeated in the source sheet (copy/paste, formula spill, sync mirror, etc.).
   We collapse only rows that describe the same patient + date + service + detail and
   have no conflicting visit/time/REP/SEQ/amount evidence. This happens BEFORE matching.
*/
function normIdentityText(v){
 let s=normText(v).toLowerCase();
 return s.replace(/[\u200B-\u200D\uFEFF]/g,'')
   .replace(/[‐‑‒–—−]/g,'-')
   .replace(/\s*([:;,()\/\\-])\s*/g,'$1')
   .replace(/\s+/g,' ')
}
function servicePatientKey(s){
 let cid=normCID(s?.cid||''),hn=normHN(s?.hn||'');
 return cid?'CID:'+cid:(hn?'HN:'+hn:'')
}
function serviceNameIdentity(s){
 return normIdentityText(s?.service_type||s?.fund_sub||s?.source_sheet||'')
}
function serviceDetailIdentity(s){
 let detail=normText(s?.item_detail||'');
 if(!detail){
   let raw=normText(s?.ppfs||((s?.items||[]).join(' | '))||'');
   let svc=normText(s?.service_type||s?.fund_sub||'');
   if(svc&&raw.toLowerCase().startsWith(svc.toLowerCase()))raw=raw.slice(svc.length).replace(/^\s*[—–-]\s*/,'');
   detail=raw||svc
 }
 return normIdentityText(detail)
}
function serviceBaseKey(s){
 return [servicePatientKey(s),s?.date||'',serviceNameIdentity(s),serviceDetailIdentity(s)].join('|')
}
function compatibleOptional(a,b,normalizer=normText){
 let x=normalizer(a||''),y=normalizer(b||'');
 return !x||!y||x===y
}
function sameServiceEvent(a,b){
 if(!a||!b||serviceBaseKey(a)!==serviceBaseKey(b))return false;
 if(!compatibleOptional(a.claim_reference,b.claim_reference,normText))return false;
 if(!compatibleOptional(a.time,b.time,normText))return false;
 if(!compatibleOptional(a.registry_rep_ref??a.rep_ref,b.registry_rep_ref??b.rep_ref,normREP))return false;
 if(!compatibleOptional(a.registry_seq??a.seq,b.registry_seq??b.seq,v=>normText(v).replace(/\.0$/,'')))return false;
 let ea=num(a.claim_expected),eb=num(b.claim_expected);
 if(ea>0&&eb>0&&Math.abs(ea-eb)>.001)return false;
 return true
}
function sourceRowRef(s){return {sheet:s?.source_sheet||'',row:s?.row??'',vn:s?.claim_reference||'',time:s?.time||''}}
function mergeServiceEvent(a,b){
 let pick=(x,y)=>normText(x)?x:y;
 let out={...a};
 ['cid','hn','name','date','time','fund_sub','right_main','right_sub','rep_ref','seq','ppfs','service_type','source_sheet','claim_reference','item_detail'].forEach(k=>{out[k]=pick(out[k],b[k])});
 if(!num(out.claim_expected)&&num(b.claim_expected)>0)out.claim_expected=num(b.claim_expected);
 out.items=[...new Set([...(out.items||[]),...(b.items||[])].map(normText).filter(Boolean))];
 out.aux_service_text=[...new Set([out.aux_service_text,b.aux_service_text].map(normText).filter(Boolean))].join(' | ');
 let refs=[...(Array.isArray(out._sourceRows)?out._sourceRows:[sourceRowRef(a)]),...(Array.isArray(b._sourceRows)?b._sourceRows:[sourceRowRef(b)])];
 let seen=new Set();out._sourceRows=refs.filter(r=>{let k=[r.sheet,r.row,r.vn,r.time].join('|');if(seen.has(k))return false;seen.add(k);return true});
 out._duplicateCount=Math.max(1,num(a._duplicateCount)||1)+Math.max(1,num(b._duplicateCount)||1);
 return out
}
function dedupeServiceRows(rows){
 let buckets=new Map(),out=[],removed=0,groups=0;
 (rows||[]).forEach((raw,idx)=>{
   let s={...raw};
   if(!Array.isArray(s.items))s.items=splitItems(s.ppfs);
   // A registry service (price_code and _key) merges only with a row of the same _key, never by text. Rows without price_code keep the text logic.
   let base=s.price_code&&s._key?'K|'+s._key:serviceBaseKey(s);
   if(!base||base.startsWith('|||')){out.push(s);return}
   let bucket=buckets.get(base)||[],hit=bucket.find(x=>sameServiceEvent(x.row,s));
   if(hit){
     let before=hit.row,merged=mergeServiceEvent(before,s);hit.row=merged;
     let oi=hit.outIndex;out[oi]=merged;removed++;
     if((before._duplicateCount||1)===1)groups++
   }else{
     let rec={row:s,outIndex:out.length};bucket.push(rec);buckets.set(base,bucket);out.push(s)
   }
 });
 let conflictGroups=0;for(const bucket of buckets.values())if(bucket.length>1)conflictGroups++;
 return {rows:out,stats:{input:(rows||[]).length,output:out.length,removed,groups,conflictGroups}}
}
/* ===== v6.1.6.1 PPFS Rule Guard: Postnatal 30015 + 30016 =====
   บางทะเบียนสรุปบริการหลังคลอด 285 บาทไว้ในแถว Triferdine เพียงแถวเดียว
   แต่ PPFS69 เป็น 2 รายการ: 30015 ตรวจหลังคลอด 150 + 30016 ยาเสริม 135 บาท
   กฎนี้แยกเป็น logical services ก่อน Reconcile และเก็บยอดแพ็กเกจต้นทางไว้เพื่อ Audit
*/
function serviceRuleText(s){return normText([s?.service_type,s?.fund_sub,s?.source_sheet,s?.item_detail,s?.ppfs,...(s?.items||[])].filter(Boolean).join(' | ')).toLowerCase()}
function isPostnatalSupplementService(s){let t=serviceRuleText(s);return /(^|\D)30016(\D|$)|triferdine|ยาเสริมหลังคลอด|ยาเสริมธาตุเหล็ก.*กรดโฟลิ[กค].*ไอโอดีน/i.test(t)}
function isPostnatalExamService(s){let t=serviceRuleText(s);if(isPostnatalSupplementService(s))return false;return /(^|\D)30015(\D|$)|ค่าบริการตรวจหลังคลอด|pnc\s*:\s*postnatal care|postnatal care|ตรวจหลังคลอด/i.test(t)}
function sameBundleClaimContext(a,b){
 if(!a||!b||servicePatientKey(a)!==servicePatientKey(b)||(a.date||'')!==(b.date||''))return false;
 let ar=normREPList(a.registry_rep_ref??a.rep_ref),br=normREPList(b.registry_rep_ref??b.rep_ref);
 if(ar.length&&br.length&&!ar.some(x=>br.includes(x)))return false;
 if(!compatibleOptional(a.registry_seq??a.seq,b.registry_seq??b.seq,v=>normText(v).replace(/\.0$/,'')))return false;
 if(!compatibleOptional(a.claim_reference,b.claim_reference,normText))return false;
 return true
}
/* ===== v6.1.6.19 Direct Family-Planning Service Split Guard =====
   เป้าหมาย: เมื่อทะเบียนบริการ 1 แถวระบุบริการจริงมากกว่า 1 รายการอย่างชัดเจน
   เช่น "FP002:NOR plant(Implanon) ... ,Off Norplan" ให้แตกเป็นบริการจริง 2 รายการ
   ก่อน Matching: ฝังยาคุม 2,150 + ถอดยาฝังคุมกำเนิด 350 บาท

   หลักความปลอดภัย (Evidence-First):
   - ตรวจจากข้อความบริการจริง/รหัสบริการเท่านั้น ไม่อนุมานจากยอด 2,500 บาท
   - Off Norplan / Off Implanon / ถอดยาฝัง = ถอดยาฝังคุมกำเนิด (FP002_2) 350 บาท
   - ต้องพบหลักฐาน "ฝัง" และ "ถอด" แยกกันในแถวเดียวกันจึงแตก 2 รายการ
   - ถ้ามีแถวบริการจริงแยกอยู่แล้วใน visit เดียวกัน จะไม่สร้าง logical ซ้ำ
*/
function familyPlanningImplantEvidence(s){
 let raw=serviceRuleText(s);
 // Direct removal evidence. Keep this intentionally narrow: "off" must refer to implant/Norplan.
 let removeRe=/(?:^|\D)FP002_2(?:\D|$)|ถอดยาฝัง(?:คุมกำเนิด)?|ถอดยาคุมกำเนิด|off\s*(?:nor\s*plan|norplan|nor\s*plant|norplant|implanon|implant|ฝัง)/i;
 let hasRemove=removeRe.test(raw);
 // Remove the removal phrase first, otherwise words such as "ยาฝัง" inside "ถอดยาฝัง" could
 // incorrectly become insertion evidence.
 let insertText=raw
   .replace(/(?:^|\D)FP002_2(?:\D|$)/ig,' ')
   .replace(/ถอดยาฝัง(?:คุมกำเนิด)?|ถอดยาคุมกำเนิด/ig,' ')
   .replace(/off\s*(?:nor\s*plan|norplan|nor\s*plant|norplant|implanon|implant|ฝัง)/ig,' ');
 let insertRe=/(?:^|\D)FP002(?!_?2)(?:_?1)?(?:\D|$)|nor\s*plant|norplant|implanon|ฝังยาคุมกำเนิด|ยาฝังคุมกำเนิด/i;
 let hasInsert=insertRe.test(insertText);
 return {hasInsert,hasRemove,raw};
}
function familyPlanningSplitRow(s,kind,packageCharge,idx){
 let isInsert=kind==='insert';
 let code=isInsert?'FP002':'FP002_2';
 let label=isInsert?'ค่าบริการฝังยาคุมกำเนิด':'ถอดยาฝังคุมกำเนิด';
 let rate=isInsert?2150:350;
 let original=normText([s?.item_detail,s?.ppfs,...(s?.items||[])].filter(Boolean).join(' | '));
 let refs=Array.isArray(s?._sourceRows)?s._sourceRows.map(x=>({...x})):[sourceRowRef(s)];
 return {...s,
   row:String(s?.row??idx+1)+(isInsert?'-FP002':'-FP002_2'),
   fund_sub:'วางแผนครอบครัว',
   service_type:'วางแผนครอบครัว',
   ppfs:`${code} ${label}`,
   items:[`${code} ${label}`],
   item_detail:`${code} ${label}${!isInsert?' (Off Norplan)':''}`,
   claim_expected:rate,
   _registeredPackageCharge:packageCharge>0?packageCharge:null,
   _bundlePackageTotal:packageCharge>0?packageCharge:2500,
   _validatedBundleOfficialTotal:2500,
   _derivedFromDirectServiceEvidence:true,
   _serviceRule:'FP_IMPLANT_INSERT_REMOVE_DIRECT_SPLIT',
   _canonicalServiceLabel:label,
   _officialServiceCode:code,
   _directServiceEvidence:original,
   _sourceRows:refs,
   _duplicateCount:1,
   // IRC: each half gets its own stable key (source key + PPFS code); legacy told them apart by row number.
   ...(s?._key?{_key:s._key+'>'+code}:{})
 };
}
function normalizeKnownServiceBundles(rows){
 let source=(rows||[]).map(x=>({...x,items:Array.isArray(x.items)?[...x.items]:splitItems(x.ppfs)}));
 let out=[],normalized=0,expanded=0,alreadySeparated=0,familyPlanningSplit=0,familyComponentsCreated=0;
 source.forEach((s,idx)=>{
   // 1) Family Planning: one registry row explicitly contains both Implant + Off Norplan.
   //    Split by DIRECT service evidence, never by amount.
   let fp=familyPlanningImplantEvidence(s);
   if(fp.hasInsert&&fp.hasRemove){
     let charge=num(s.claim_expected);
     // If the workbook already contains a separate real component in the same visit, do not duplicate it.
     let insertExists=source.some((x,j)=>{
       if(j===idx||!sameBundleClaimContext(s,x))return false;
       let e=familyPlanningImplantEvidence(x);return e.hasInsert&&!e.hasRemove
     });
     let removeExists=source.some((x,j)=>{
       if(j===idx||!sameBundleClaimContext(s,x))return false;
       let e=familyPlanningImplantEvidence(x);return e.hasRemove&&!e.hasInsert
     });
     if(!insertExists){out.push(familyPlanningSplitRow(s,'insert',charge,idx));familyComponentsCreated++}
     else alreadySeparated++;
     if(!removeExists){out.push(familyPlanningSplitRow(s,'remove',charge,idx));familyComponentsCreated++}
     else alreadySeparated++;
     normalized++;familyPlanningSplit++;expanded+=Math.max(0,(insertExists?0:1)+(removeExists?0:1)-1);
     return;
   }

   // 2) v6.1.6.22 Postnatal Evidence-Only Guard.
   // A registered amount 285 must NEVER be used to invent 30015. If 30015 and 30016 are
   // real services, both rows remain in the registry and the Validated PNC Basket will reconcile them.
   // If only 30016 exists, keep only that real service; PP(AI) 285 alone is not sufficient evidence
   // that 30015 was actually provided.
   let charge=num(s.claim_expected);
   if(isPostnatalSupplementService(s)&&Math.abs(charge-285)<=.01){
     out.push({...s,
       _registeredPackageCharge:charge,
       _bundlePackageTotal:285,
       _serviceRule:'POSTNATAL_285_EVIDENCE_ONLY',
       _canonicalServiceLabel:'ค่ายา Triferdine (PNC: Postnatal care)',
       _officialServiceCode:'30016'
     });
     normalized++;return
   }
   out.push(s)
 });
 return {rows:out,stats:{input:source.length,output:out.length,normalized,expanded,alreadySeparated,familyPlanningSplit,familyComponentsCreated}}
}

function statementNaturalKey(x){
 let cid=normCID(x?.cid||''),hn=normHN(x?.hn||''),patient=cid?'CID:'+cid:(hn?'HN:'+hn:'');
 return [normREP(x?.rep||''),normText(x?.tran||'').replace(/\.0$/,''),patient,x?.date||'',Math.round(num(x?.pp_paid)*100),normText(x?.seq||'').replace(/\.0$/,'')].join('|')
}
function dedupeStatementRows(rows){
 let m=new Map(),out=[],removed=0,groups=0;
 (rows||[]).forEach(x=>{
   let k=statementNaturalKey(x);
   if(!m.has(k)){m.set(k,out.length);out.push({...x,_duplicateCount:1});return}
   let i=m.get(k),a=out[i];if((a._duplicateCount||1)===1)groups++;
   a._duplicateCount=(a._duplicateCount||1)+1;removed++;
   if(!a.file&&x.file)a.file=x.file;if(!a.sheet&&x.sheet)a.sheet=x.sheet;if(!a.source&&x.source)a.source=x.source
 });
 return {rows:out,stats:{input:(rows||[]).length,output:out.length,removed,groups}}
}
function applySourceDuplicateGuard(){
 let nr=normalizeKnownServiceBundles(state.services),sd=dedupeServiceRows(nr.rows),td=dedupeStatementRows(state.stm);
 state.services=sd.rows;state.stm=td.rows;
 if(nr.stats.normalized>0||nr.stats.expanded>0||!state.serviceNormalization)state.serviceNormalization=nr.stats;
 if(sd.stats.removed>0||!state.serviceDedup)state.serviceDedup=sd.stats;
 if(td.stats.removed>0||!state.stmDedup)state.stmDedup=td.stats;
 return {normalization:state.serviceNormalization||nr.stats,service:state.serviceDedup||sd.stats,statement:state.stmDedup||td.stats}
}
function serviceId(s,i){
 if(s&&s._key)return s._key;
 let rawRep=X.serviceRegistryREP(s),rawSeq=normText(s?.registry_seq!==undefined?s.registry_seq:s?.seq).replace(/\.0$/,'');
 return [serviceBaseKey(s),normText(s?.claim_reference||''),normText(s?.time||''),rawRep,rawSeq,normText(s?.source_sheet||'')].join('|')
}
function isMatchedStatus(v){return v==='paid'||v==='partial'||v==='rep-confirmed'||v==='evidence-only'}
function priceMap(){
 let byCode=new Map(),byName=new Map(),byCategory=new Map();
 function add(m,k,p){k=normText(k);if(!k)return;let a=m.get(k)||[];a.push(p);m.set(k,a)}
 state.prices.forEach(p=>{if(p.code)add(byCode,p.code,p);if(p.name)add(byName,p.name,p);if(p.category)add(byCategory,p.category,p)});
 return {byCode,byName,byCategory}
}
function uniqueRatePrice(arr){arr=(arr||[]).filter(p=>num(p.rate)>0);if(!arr.length)return null;let rates=[...new Set(arr.map(p=>Math.round(num(p.rate)*100)))];return rates.length===1?arr[0]:null}
function getPriceForItem(item){let maps=priceMap(),code=extractCode(item);return uniqueRatePrice(maps.byCode.get(code))||uniqueRatePrice(maps.byName.get(normText(item)))||null}
function normalizePriceText(s){return normText(s).toLowerCase().replace(/ฟลูออไรด์/g,'ฟลออไรด์').replace(/fluoride/g,'ฟลออไรด์').replace(/[\s\-–—_:;,.()\/\\]+/g,'').replace(/ค่าบริการ|บริการ|ค่า/g,'')}
function serviceDomain(s){
 let t=normText(s).toLowerCase();
 if(/ฟัน|ช่องปาก|ฟล[ูอ]ออไรด์|ทันต|oral/.test(t))return 'dental';
 if(/ยุติการตั้งครรภ์|termination/.test(t))return 'pregnancy';
 if(/คุมกำเนิด|วางแผนครอบครัว|ถุงยาง|ห่วงอนามัย|ยาฝัง|ยาฉีดคุม/.test(t))return 'family';
 if(/ตั้งครรภ์|ฝากครรภ์|หลังคลอด|ครรภ์|quadruple|nipt|thalassemia|ธาลัสซีเมีย/.test(t))return 'pregnancy';
 if(/วัณโรค|\btb\b|mtb|afb|lpa|cxr|igras|latent/.test(t))return 'tb';
 if(/ตับอักเสบ|hbsag|hcv|hepb|hepc/.test(t))return 'hepatitis';
 if(/ปากมดลูก|hpv|pap smear|via|colpos/.test(t))return 'cervix';
 if(/มะเร็งเต้านม|brca|mammogram|แมมโมแกรม/.test(t))return 'breast';
 if(/ลำไส้|fit test|fit\b/.test(t))return 'colorectal';
 if(/พยาธิใบไม้|ov-rdt|ov rapid/.test(t))return 'liverfluke';
 if(/ธาตุเหล็ก|โลหิตจาง|cbc|hb\/hct/.test(t))return 'anemia';
 if(/เบาหวาน|fpg|fbs|cholesterol|hdl/.test(t))return 'metabolic';
 if(/วัคซีน|vaccine|epi|คอตีบ|บาดทะยัก|ไข้หวัดใหญ่|ไอกรน/.test(t))return 'vaccine';
 if(/ไทรอยด์|tsh|metabolic|tandem mass/.test(t))return 'childscreen';
 return ''
}
// IRC (speed): the score reads only these service fields and the price row's name and category,
// so it is remembered per price row and per exact text of those fields (same score, computed once).
function servicePriceScore(s,p){
 if(!p||typeof p!=='object')return servicePriceScoreRaw(s,p);
 let memo=state._priceScoreMemo||(state._priceScoreMemo=new WeakMap()),e=memo.get(p);
 if(!e||e.name!==p.name||e.category!==p.category){e={name:p.name,category:p.category,scores:new Map()};memo.set(p,e)}
 let key=JSON.stringify([s.service_type,s.source_sheet,s.fund_sub,s.item_detail,s.ppfs,...(s.items||[])].map(v=>v?String(v):0));
 if(e.scores.has(key))return e.scores.get(key);
 let score=servicePriceScoreRaw(s,p);e.scores.set(key,score);return score
}
function servicePriceScoreRaw(s,p){
 let sf=[s.service_type,s.source_sheet,s.fund_sub,s.item_detail,s.ppfs,...(s.items||[])].filter(Boolean),pn=normalizePriceText(p.name),pc=normalizePriceText(p.category),score=0;
 for(const f0 of sf){let f=normalizePriceText(f0);if(!f)continue;if(f===pn)score=Math.max(score,120);else if((f.includes(pn)||pn.includes(f))&&Math.min(f.length,pn.length)>=5)score=Math.max(score,95);if(pc&&(f.includes(pc)||pc.includes(f))&&Math.min(f.length,pc.length)>=5)score=Math.max(score,score+20)}
 let joined=normText(sf.join(' | ')).toLowerCase(),name=normText(p.name).toLowerCase();
 let itemJoined=normText([s.item_detail,s.ppfs,...(s.items||[])].filter(Boolean).join(' | ')).toLowerCase();
 if(/เคลือบ.*ฟล[ูอ]ออไรด์|ฟล[ูอ]ออไรด์/.test(joined)&&/ฟล[ูอ]ออไรด์/.test(name))score=Math.max(score,118);
 if(/ขูด|ขัด.*ฟัน|ทำความสะอาดฟัน|สุขภาพช่องปาก/.test(joined)&&/ทำความสะอาดฟัน/.test(name))score=Math.max(score,116);
 if(/ทดสอบ.*ตั้งครรภ์|ตรวจครรภ์/.test(joined)&&/ทดสอบ.*ตั้งครรภ์/.test(name))score=Math.max(score,118);
 if(/\bfpg\b|fasting plasma glucose/i.test(joined)&&/fpg|fasting plasma glucose/i.test(name))score=Math.max(score,118);
 if(/total.*hdl|hdl.*cholesterol/i.test(joined)&&/total.*hdl|hdl/i.test(name))score=Math.max(score,118);
 if(/fit test|มะเร็งลำไส้/i.test(joined)&&/fit/i.test(name))score=Math.max(score,116);
 if(/ยาเม็ดเสริมธาตุเหล็ก/i.test(joined)&&/ยาเม็ดเสริมธาตุเหล็ก|ธาตุเหล็ก.*กรดโฟลิค/i.test(name))score=Math.max(score,116);
 if(/ยุติการตั้งครรภ์|termination/i.test(joined)&&/ยุติการตั้งครรภ์|termination/i.test(name))score=Math.max(score,122);
 if(/ฝังยาคุม|ยาฝังคุม|implanon|nor\s*plant|fp002/i.test(joined)&&/ฝังยาคุม|ยาฝังคุม|คุมกำเนิด.*ฝัง/i.test(name))score=Math.max(score,122);
 if(/fp003_1|pill\s*anna|ยาเม็ดคุมกำเนิดชนิดฮอร์โมนรวม/i.test(itemJoined)&&/^ยาเม็ดคุมกำเนิดชนิดฮอร์โมนรวม$/i.test(name))score=Math.max(score,158);
 if(/fp003_2|exluton|ยาเม็ดคุมกำเนิดชนิดฮอร์โมนเดี่ยว/i.test(itemJoined)&&/^ยาเม็ดคุมกำเนิดชนิดฮอร์โมนเดี่ยว$/i.test(name))score=Math.max(score,158);
 if(/fp003_4|dmpa|ค่าฉีดคุมกำเนิด|ยาฉีดคุมกำเนิด/i.test(itemJoined)&&/^ยาฉีดคุมกำเนิด$/i.test(name))score=Math.max(score,160);
 if(/ใส่ห่วงอนามัย|ห่วงคุมกำเนิด|\biud\b/i.test(itemJoined)&&/^ใส่ห่วงอนามัย$/i.test(name))score=Math.max(score,160);
 if(/ยาเม็ดคุมกำเนิดฉุกเฉิน|emergency\s*contrace/i.test(itemJoined)&&/^ยาเม็ดคุมกำเนิดฉุกเฉิน$/i.test(name))score=Math.max(score,160);
 if(/ถุงยางอนามัย|\bcondom\b/i.test(itemJoined)&&/^ถุงยางอนามัย/i.test(name))score=Math.max(score,158);
 if(/fp002_2|ถอดยาฝัง|ถอดยาคุมกำเนิด|off\s*(?:nor\s*plan|norplan|nor\s*plant|norplant|implanon|implant|ฝัง)/i.test(itemJoined)&&/^ถอดยาฝังคุมกำเนิด$/i.test(name))score=Math.max(score,162);
 if(!/fp002_2|ถอด|off\s*(?:nor\s*plan|norplan|nor\s*plant|norplant|implanon|implant|ฝัง)/i.test(itemJoined)&&/(?:^|\D)fp002(?:\D|$)|nor\s*plant|implanon|ฝังยาคุมกำเนิด|ยาฝังคุมกำเนิด/i.test(itemJoined)&&/^ค่าบริการฝังยาคุมกำเนิด$/i.test(name))score=Math.max(score,160);
 if(/(^|\D)30014(\D|$)|ทดสอบ.*ตั้งครรภ์|pregnancy\s*test/i.test(itemJoined)&&/ทดสอบ.*ตั้งครรภ์/i.test(name))score=Math.max(score,152);
 if(/(^|\D)30012(\D|$)|ค่าตรวจทางห้องปฏิบัติการ|แล็บ\s*1|lab\s*1/i.test(itemJoined)&&/^แล็บ\s*1$/i.test(name))score=Math.max(score,155);
 if(/(^|\D)30010(\D|$)|อัลตราซาวน์|ultrasound/i.test(itemJoined)&&/อัลตราซาวน์/i.test(name))score=Math.max(score,155);
 if(/(^|\D)30011(\D|$)|ค่าบริการดูแลการฝากครรภ์|^ฝากครรภ์$/i.test(itemJoined)&&/^ฝากครรภ์$/i.test(name))score=Math.max(score,155);
 if(/(^|\D)30013(\D|$)|ใกล้ครบกำหนด|lab.*term/i.test(itemJoined)&&/ใกล้ครบกำหนด|lab.*term/i.test(name))score=Math.max(score,155);
 if(/(^|\D)14001(\D|$)|ferrofolic|ferofolic|ยาเม็ดเสริมธาตุเหล็ก/i.test(itemJoined)&&/ยาเม็ดเสริมธาตุเหล็ก|ferrofolic|ferofolic/i.test(name))score=Math.max(score,158);
 if(/30015|ค่าบริการตรวจหลังคลอด/i.test(joined)&&/ค่าบริการตรวจหลังคลอด/i.test(name))score=Math.max(score,150);
 if(/30016|triferdine|ยาเสริมหลังคลอด/i.test(joined)&&/ยาเสริมธาตุเหล็ก.*กรดโฟลิ[กค].*ไอโอดีน/i.test(name))score=Math.max(score,155);
 let d1=serviceDomain(joined),d2=serviceDomain((p.category||'')+' '+(p.name||''));if(d1&&d1===d2)score+=18;
 return score
}

return {
  moneyFmt, intFmt,
  stableHash53,
  humanStatementId,
  humanServiceKey,
  humanDecisionForStatement,
  humanDecisionStatement,
  humanDecisionComponents,
  humanPatternId,
  humanPatternStats,
  esc,
  num,
  normText,
  normREPSingle,
  normREPList,
  normREP,
  digits,
  normHN,
  normCID,
  timeText,
  thaiDateToISO,
  correctServiceDateByVN,
  monthKey,
  thMonth,
  extractCode,
  splitItems,
  normIdentityText,
  servicePatientKey,
  serviceNameIdentity,
  serviceDetailIdentity,
  serviceBaseKey,
  compatibleOptional,
  sameServiceEvent,
  sourceRowRef,
  mergeServiceEvent,
  dedupeServiceRows,
  serviceRuleText,
  isPostnatalSupplementService,
  isPostnatalExamService,
  sameBundleClaimContext,
  familyPlanningImplantEvidence,
  familyPlanningSplitRow,
  normalizeKnownServiceBundles,
  statementNaturalKey,
  dedupeStatementRows,
  applySourceDuplicateGuard,
  serviceId,
  isMatchedStatus,
  priceMap,
  uniqueRatePrice,
  getPriceForItem,
  normalizePriceText,
  serviceDomain,
  servicePriceScore,
  servicePriceScoreRaw
};
}
