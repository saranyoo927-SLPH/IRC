// PP Claim rule tables (legacy 2875-3192, 3878-3904, 4256-4306) bound to price codes.
// Rates and totals are not stored here: ppBindRules_ derives them from the PRICES rows.

const PP_ALIAS_RULE_DEFS_ = [
 {
  id:'ANC_PREG_TEST_30014_75',
  fundPatterns:[/ทดสอบการตั้งครรภ์/i,/pregnancy/i,/anc[-\s]?prt/i],
  itemPatterns:[/(^|\D)30014(\D|$)/i,/ค่าบริการทดสอบการตั้งครรภ์/i,/ตรวจปัสสาวะทดสอบการตั้งครรภ์/i,/ทดสอบการตั้งครรภ์/i,/pregnancy\s*test/i],
  officialName:/ตรวจปัสสาวะทดสอบการตั้งครรภ์/i,
  priceCode:'PPFS-029',requireItemMatch:true,
  canonicalFund:'ทดสอบการตั้งครรภ์',canonicalService:'ตรวจปัสสาวะทดสอบการตั้งครรภ์'
 },
 {
  id:'ANC_LAB1_30012_600',
  fundPatterns:[/ฝากครรภ์/i,/\banc\b/i],
  itemPatterns:[/(^|\D)30012(\D|$)/i,/ค่าตรวจทางห้องปฏิบัติการ/i,/แล็บ\s*1/i,/lab\s*1/i],
  excludeItemPatterns:[/(^|\D)30013(\D|$)/i,/ใกล้ครบกำหนด/i],
  officialName:/^แล็บ\s*1$/i,
  priceCode:'PPFS-002',requireItemMatch:true,
  canonicalFund:'ฝากครรภ์',canonicalService:'แล็บ1'
 },
 {
  id:'ANC_LAB_TERM_30013_190',
  fundPatterns:[/ฝากครรภ์/i,/\banc\b/i],
  itemPatterns:[/(^|\D)30013(\D|$)/i,/ตรวจทางห้องปฏิบัติการ.*อายุครรภ์.*ใกล้ครบกำหนด/i,/lab.*term/i],
  officialName:/30013|ใกล้ครบกำหนด|lab.*term/i,
  priceCode:'PPFS-003',requireItemMatch:true,
  canonicalFund:'ฝากครรภ์',canonicalService:'ค่าตรวจทางห้องปฏิบัติการเมื่ออายุครรภ์ใกล้ครบกำหนด'
 },
 {
  id:'ANC_ULTRASOUND_30010_400',
  fundPatterns:[/ฝากครรภ์/i,/\banc\b/i],
  itemPatterns:[/(^|\D)30010(\D|$)/i,/อัลตราซาวน์/i,/ultrasound/i],
  officialName:/อัลตราซาวน์/i,
  priceCode:'PPFS-004',requireItemMatch:true,
  canonicalFund:'ฝากครรภ์',canonicalService:'อัลตราซาวน์'
 },
 {
  id:'ANC_CARE_30011_360',
  fundPatterns:[/ฝากครรภ์/i,/\banc\b/i],
  itemPatterns:[/(^|\D)30011(\D|$)/i,/ค่าบริการดูแลการฝากครรภ์/i,/^ฝากครรภ์$/i],
  officialName:/^ฝากครรภ์$/i,
  priceCode:'PPFS-001',
  canonicalFund:'ฝากครรภ์',canonicalService:'ฝากครรภ์'
 },
 {
  id:'POSTNATAL_EXAM_30015_150',
  fundPatterns:[/ตรวจหลังคลอด/i,/postnatal/i],
  itemPatterns:[/(^|\D)30015(\D|$)/i,/ค่าบริการตรวจหลังคลอด/i,/^ตรวจหลังคลอด$/i],
  officialName:/ค่าบริการตรวจหลังคลอด|30015|PNC\s*:\s*Postnatal\s*care/i,
  priceCode:'PPFS-027',requireItemMatch:true,
  canonicalFund:'ตรวจหลังคลอด',canonicalService:'ค่าบริการตรวจหลังคลอด (PNC: Postnatal care)'
 },
 {
  id:'POSTNATAL_TRIFERDINE_30016_135',
  fundPatterns:[/Triferdine/i,/ยาเสริมหลังคลอด/i,/หลังคลอด/i],
  itemPatterns:[/(^|\D)30016(\D|$)/i,/Triferdine/i,/ยาเสริมหลังคลอด/i,/ยาเสริมธาตุเหล็ก.*กรดโฟลิ[กค].*ไอโอดีน/i],
  officialName:/Triferdine|ค่ายา\s*Triferdine|ยาเสริมธาตุเหล็ก.*กรดโฟลิ[กค].*ไอโอดีน|30016|PNC\s*:\s*Postnatal\s*care/i,
  priceCode:'PPFS-028',requireItemMatch:true,
  canonicalFund:'ตรวจหลังคลอด',canonicalService:'ค่ายา Triferdine (PNC: Postnatal care)'
 },
 {
  id:'FP_COMBINED_PILL_40',
  fundPatterns:[/วางแผนครอบครัว/i,/คุมกำเนิด/i],
  itemPatterns:[/FP003_1/i,/PILL\s*ANNA/i,/ยาเม็ดคุมกำเนิดชนิดฮอร์โมนรวม/i],
  officialName:/^ยาเม็ดคุมกำเนิดชนิดฮอร์โมนรวม$/i,
  priceCode:'PPFS-030',requireItemMatch:true,repeatableQty:true,maxQty:12,
  canonicalFund:'วางแผนครอบครัว',canonicalService:'ยาเม็ดคุมกำเนิดชนิดฮอร์โมนรวม'
 },
 {
  id:'FP_SINGLE_PILL_80',
  fundPatterns:[/วางแผนครอบครัว/i,/คุมกำเนิด/i],
  itemPatterns:[/FP003_2/i,/EXLUTON/i,/ยาเม็ดคุมกำเนิดชนิดฮอร์โมนเดี่ยว/i],
  officialName:/^ยาเม็ดคุมกำเนิดชนิดฮอร์โมนเดี่ยว$/i,
  priceCode:'PPFS-031',requireItemMatch:true,repeatableQty:true,maxQty:12,
  canonicalFund:'วางแผนครอบครัว',canonicalService:'ยาเม็ดคุมกำเนิดชนิดฮอร์โมนเดี่ยว'
 },
 {
  id:'FP_DMPA_INJECTION_60',
  fundPatterns:[/วางแผนครอบครัว/i,/คุมกำเนิด/i],
  itemPatterns:[/FP003_4/i,/DMPA/i,/ค่าฉีดคุมกำเนิด/i,/ยาฉีดคุมกำเนิด/i],
  officialName:/^ยาฉีดคุมกำเนิด$/i,
  priceCode:'PPFS-032',requireItemMatch:true,
  canonicalFund:'วางแผนครอบครัว',canonicalService:'ยาฉีดคุมกำเนิด'
 },
 {
  id:'FP_IUD_800',
  fundPatterns:[/วางแผนครอบครัว/i,/คุมกำเนิด/i],
  itemPatterns:[/ใส่ห่วงอนามัย/i,/ห่วงคุมกำเนิด/i,/\bIUD\b/i],
  officialName:/^ใส่ห่วงอนามัย$/i,
  priceCode:'PPFS-033',requireItemMatch:true,
  canonicalFund:'วางแผนครอบครัว',canonicalService:'ใส่ห่วงอนามัย'
 },
 {
  id:'FP_EMERGENCY_PILL_50',
  fundPatterns:[/วางแผนครอบครัว/i,/คุมกำเนิด/i],
  itemPatterns:[/ยาเม็ดคุมกำเนิดฉุกเฉิน/i,/emergency\s*contrace/i],
  officialName:/^ยาเม็ดคุมกำเนิดฉุกเฉิน$/i,
  priceCode:'PPFS-036',requireItemMatch:true,
  canonicalFund:'วางแผนครอบครัว',canonicalService:'ยาเม็ดคุมกำเนิดฉุกเฉิน'
 },
 {
  id:'FP_CONDOM_1',
  fundPatterns:[/วางแผนครอบครัว/i,/คุมกำเนิด/i],
  itemPatterns:[/ถุงยางอนามัย/i,/\bcondom\b/i],
  officialName:/^ถุงยางอนามัย/i,
  priceCode:'PPFS-037',requireItemMatch:true,
  canonicalFund:'วางแผนครอบครัว',canonicalService:'ถุงยางอนามัย'
 },
 {
  id:'FP_IMPLANT_REMOVE_350',
  fundPatterns:[/วางแผนครอบครัว/i,/คุมกำเนิด/i],
  itemPatterns:[/FP002_2/i,/ถอดยาฝัง/i,/ถอดยาคุมกำเนิด/i,/off\s*(?:nor\s*plan|norplan|nor\s*plant|norplant|implanon|implant|ฝัง)/i],
  officialName:/^ถอดยาฝังคุมกำเนิด$/i,
  priceCode:'PPFS-035',requireItemMatch:true,
  canonicalFund:'วางแผนครอบครัว',canonicalService:'ถอดยาฝังคุมกำเนิด'
 },
 {
  id:'FP_IMPLANT_INSERT_2150',
  fundPatterns:[/วางแผนครอบครัว/i,/คุมกำเนิด/i],
  itemPatterns:[/(?:^|\D)FP002(?:\D|$)/i,/NOR\s*plant/i,/Implanon/i,/ฝังยาคุมกำเนิด/i,/ยาฝังคุมกำเนิด/i],
  excludeItemPatterns:[/FP002_2/i,/ถอด/i,/off\s*(?:nor\s*plan|norplan|nor\s*plant|norplant|implanon|implant|ฝัง)/i],
  officialName:/^ค่าบริการฝังยาคุมกำเนิด$/i,
  priceCode:'PPFS-034',requireItemMatch:true,
  canonicalFund:'วางแผนครอบครัว',canonicalService:'ค่าบริการฝังยาคุมกำเนิด'
 },
 {
  id:'ABORTION_3000',
  fundPatterns:[/ยุติการตั้งครรภ์/i,/ป้องกันการยุติการตั้งครรภ์ที่ไม่ปลอดภัย/i,/termination/i,/abortion/i,/medabon/i],
  itemPatterns:[/ยุติการตั้งครรภ์/i,/termination/i,/abortion/i,/medabon/i,/AB001/i],
  officialName:/^บริการยุติการตั้งครรภ์$/i,
  priceCode:'PPFS-038',requireItemMatch:true,
  canonicalFund:'ยุติการตั้งครรภ์',canonicalService:'บริการยุติการตั้งครรภ์'
 },
 {
  id:'FERROFOLIC_14001_80',
  fundPatterns:[/ferrofolic/i,/ferofolic/i,/ยาเม็ดเสริมธาตุเหล็ก/i,/ธาตุเหล็ก/i],
  itemPatterns:[/(^|\D)14001(\D|$)/i,/ferrofolic/i,/ferofolic/i,/ยาเม็ดเสริมธาตุเหล็ก/i],
  officialName:/ยาเม็ดเสริมธาตุเหล็ก|ferrofolic|ferofolic/i,
  priceCode:'PPFS-068',requireItemMatch:true,
  canonicalFund:'ยาเม็ดเสริมธาตุเหล็ก',canonicalService:'ยาเม็ดเสริมธาตุเหล็ก (Ferrofolic)'
 },
 {
  id:'DENTAL_CLEANING_500',
  fundPatterns:[/ขูดและขัดฟัน/i,/ตรวจสุขภาพช่องปากและขัดทำความสะอาดฟัน/i],
  itemPatterns:[/ตรวจสุขภาพช่องปาก.*ขัด.*ทำความสะอาดฟัน/i,/ตรวจ.*ทำความสะอาดฟัน/i,/ขูดและขัดฟัน/i],
  officialName:/^ตรวจและทำความสะอาดฟัน$/i,
  priceCode:'PPFS-005',
  canonicalFund:'ขูดและขัดฟัน',
  canonicalService:'ตรวจและทำความสะอาดฟัน'
 },
 {
  id:'FLUORIDE_100',
  fundPatterns:[/เคลือบฟล[ูอ]ออไรด์/i],
  itemPatterns:[/เคลือบฟล[ูอ]ออไรด์/i],
  officialName:/เคลือบฟล[ูอ]ออไรด์/i,
  priceCode:'PPFS-069',
  canonicalFund:'เคลือบฟลูออไรด์',
  canonicalService:'เคลือบฟลูออไรด์'
 }
];

const PP_BASKET_RULE_DEFS_ = [
 {id:'BASKET_FP_IMPLANT_REMOVE_2500',label:'ฝังยาคุม + ถอดยาฝัง 2,500',
  anchors:['FP_IMPLANT_INSERT_2150'],
  components:[{rule:'FP_IMPLANT_INSERT_2150',qty:1},{rule:'FP_IMPLANT_REMOVE_350',qty:1}]},
 {id:'BASKET_FP_DMPA_REMOVE_410',label:'ยาฉีดคุม + ถอดยาฝัง 410',
  anchors:['FP_DMPA_INJECTION_60'],
  components:[{rule:'FP_DMPA_INJECTION_60',qty:1},{rule:'FP_IMPLANT_REMOVE_350',qty:1}]},
 {id:'BASKET_FP_COC3_REMOVE_470',label:'ยาเม็ดฮอร์โมนรวม 3 แผง + ถอดยาฝัง 470',
  anchors:['FP_COMBINED_PILL_40'],
  components:[{rule:'FP_COMBINED_PILL_40',qty:3},{rule:'FP_IMPLANT_REMOVE_350',qty:1}]},
 {id:'BASKET_DENTAL_FLUORIDE_CLEANING_600',label:'เคลือบฟลูออไรด์ + ตรวจและทำความสะอาดฟัน 600',
  anchors:['FLUORIDE_100'],
  components:[{rule:'FLUORIDE_100',qty:1},{rule:'DENTAL_CLEANING_500',qty:1}]},
 {id:'BASKET_ANC_CARE_US_760',label:'ฝากครรภ์ + อัลตราซาวด์ 760',
  anchors:['ANC_CARE_30011_360'],
  components:[{rule:'ANC_CARE_30011_360',qty:1},{rule:'ANC_ULTRASOUND_30010_400',qty:1}]},
 {id:'BASKET_ANC_PREGTEST_CARE_435',label:'ทดสอบการตั้งครรภ์ + ฝากครรภ์ 435',
  anchors:['ANC_PREG_TEST_30014_75'],
  components:[{rule:'ANC_PREG_TEST_30014_75',qty:1},{rule:'ANC_CARE_30011_360',qty:1}]},
 {id:'BASKET_FLUORIDE_ANC_CARE_460',label:'เคลือบฟลูออไรด์ + ฝากครรภ์ 460',
  anchors:['FLUORIDE_100'],
  components:[{rule:'FLUORIDE_100',qty:1},{rule:'ANC_CARE_30011_360',qty:1}]},
 {id:'BASKET_ANC_CARE_US_LAB1_1360',label:'ฝากครรภ์ + Ultrasound + Lab 1 = 1,360',
  anchors:['ANC_CARE_30011_360'],
  components:[
   {rule:'ANC_CARE_30011_360',qty:1},
   {rule:'ANC_ULTRASOUND_30010_400',qty:1},
   {rule:'ANC_LAB1_30012_600',qty:1}
  ]},
 {id:'BASKET_ANC_CARE_LAB1_PREGTEST_1035',label:'ฝากครรภ์ + Lab 1 + Pregnancy test = 1,035',
  anchors:['ANC_CARE_30011_360'],
  components:[
   {rule:'ANC_CARE_30011_360',qty:1},
   {rule:'ANC_LAB1_30012_600',qty:1},
   {rule:'ANC_PREG_TEST_30014_75',qty:1}
  ]},
 {id:'BASKET_ANC_CORE_1435',label:'ANC core = 1,435 (30010 + 30011 + 30012 + 30014)',
  requireAllActual:true,
  anchors:['ANC_ULTRASOUND_30010_400','ANC_CARE_30011_360','ANC_LAB1_30012_600','ANC_PREG_TEST_30014_75'],
  components:[
   {rule:'ANC_ULTRASOUND_30010_400',qty:1},
   {rule:'ANC_CARE_30011_360',qty:1},
   {rule:'ANC_LAB1_30012_600',qty:1},
   {rule:'ANC_PREG_TEST_30014_75',qty:1}
  ]},
 {id:'BASKET_ANC_FLUORIDE_1535',label:'ANC + Fluoride = 1,535 (30010 + 30011 + 30012 + 30014 + 15001)',
  requireAllActual:true,
  anchors:['ANC_ULTRASOUND_30010_400','ANC_CARE_30011_360','ANC_LAB1_30012_600','ANC_PREG_TEST_30014_75','FLUORIDE_100'],
  components:[
   {rule:'ANC_ULTRASOUND_30010_400',qty:1},
   {rule:'ANC_CARE_30011_360',qty:1},
   {rule:'ANC_LAB1_30012_600',qty:1},
   {rule:'ANC_PREG_TEST_30014_75',qty:1},
   {rule:'FLUORIDE_100',qty:1}
  ]},
 {id:'BASKET_FP_SINGLE3_TRIFERDINE_375',label:'FP003_2 ฮอร์โมนเดี่ยว 3 แผง + Triferdine = 375',
  requireAllActual:true,crossDate:true,maxSpanDays:120,requireStatementDateAnchor:true,
  anchors:['FP_SINGLE_PILL_80','POSTNATAL_TRIFERDINE_30016_135'],
  components:[
   {rule:'FP_SINGLE_PILL_80',qty:3},
   {rule:'POSTNATAL_TRIFERDINE_30016_135',qty:1}
  ]},
 {id:'BASKET_PNC_285',label:'PNC = 285 (30015 ตรวจหลังคลอด + 30016 Triferdine)',
  requireAllActual:true,crossDate:true,maxSpanDays:45,requireStatementDateAnchor:true,
  anchors:['POSTNATAL_EXAM_30015_150','POSTNATAL_TRIFERDINE_30016_135'],
  components:[
   {rule:'POSTNATAL_EXAM_30015_150',qty:1},
   {rule:'POSTNATAL_TRIFERDINE_30016_135',qty:1}
  ]},
 {id:'BASKET_PNC_FP_SINGLE3_525',label:'PNC + FP003_2 ฮอร์โมนเดี่ยว 3 แผง = 525',
  requireAllActual:true,crossDate:true,maxSpanDays:120,requireStatementDateAnchor:true,
  anchors:['FP_SINGLE_PILL_80','POSTNATAL_EXAM_30015_150','POSTNATAL_TRIFERDINE_30016_135'],
  components:[
   {rule:'FP_SINGLE_PILL_80',qty:3},
   {rule:'POSTNATAL_EXAM_30015_150',qty:1},
   {rule:'POSTNATAL_TRIFERDINE_30016_135',qty:1}
  ]},
 {id:'BASKET_TOP_ANC_PREGTEST_IMPLANT_5585',label:'ยุติการตั้งครรภ์ + ฝากครรภ์ + ทดสอบการตั้งครรภ์ + ฝังยาคุม = 5,585',
   
   anchors:['FP_IMPLANT_INSERT_2150','ABORTION_3000','ANC_CARE_30011_360'],
   components:[
    {rule:'ABORTION_3000',qty:1},
    {rule:'ANC_CARE_30011_360',qty:1},
    {rule:'ANC_PREG_TEST_30014_75',qty:1},
    {rule:'FP_IMPLANT_INSERT_2150',qty:1}
   ]},
 {id:'BASKET_TOP_5510',label:'ยุติการตั้งครรภ์ + ฝากครรภ์ + ฝังยาคุม = 5,510',
  
  anchorSets:[
   ['FP_IMPLANT_INSERT_2150','ABORTION_3000'],
   ['FP_IMPLANT_INSERT_2150','ANC_CARE_30011_360'],
   ['FP_IMPLANT_INSERT_2150']
  ],
  components:[
   {rule:'ABORTION_3000',qty:1},
   {rule:'ANC_CARE_30011_360',qty:1},
   {rule:'FP_IMPLANT_INSERT_2150',qty:1}
  ]},
 {id:'BASKET_TOP_ANC_US_IMPLANT_5910',label:'ยุติการตั้งครรภ์ + ฝากครรภ์ + Ultrasound + ฝังยาคุม = 5,910',
  
  anchors:['FP_IMPLANT_INSERT_2150','ABORTION_3000','ANC_CARE_30011_360'],
  components:[
   {rule:'ABORTION_3000',qty:1},
   {rule:'ANC_CARE_30011_360',qty:1},
   {rule:'ANC_ULTRASOUND_30010_400',qty:1},
   {rule:'FP_IMPLANT_INSERT_2150',qty:1}
  ]},
 {id:'BASKET_PREGTEST_FERROFOLIC_155',label:'ทดสอบการตั้งครรภ์ + Ferrofolic = 155',
  
  anchors:['ANC_PREG_TEST_30014_75'],
  components:[
   {rule:'ANC_PREG_TEST_30014_75',qty:1},
   {rule:'FERROFOLIC_14001_80',qty:1}
  ]},
 {id:'BASKET_DMPA_FERROFOLIC_140',label:'ยาฉีดคุมกำเนิด + Ferrofolic 140',
  anchors:['FP_DMPA_INJECTION_60'],
  disallowActualRules:['FP_SINGLE_PILL_80'],
  components:[{rule:'FP_DMPA_INJECTION_60',qty:1},{rule:'FERROFOLIC_14001_80',qty:1}]}
];

const PP_AUX_RULE_DEFS_ = [
 {id:'FP_COMBINED_PILL_40',domain:'family',code:'FP003_1',label:'ยาเม็ดคุมกำเนิดชนิดฮอร์โมนรวม',priceCode:'PPFS-030',
  match:/FP003_1|PILL\s*ANNA|ยาเม็ดคุมกำเนิดชนิดฮอร์โมนรวม/i,
  officialName:/^ยาเม็ดคุมกำเนิดชนิดฮอร์โมนรวม$/i},
 {id:'FP_SINGLE_PILL_80',domain:'family',code:'FP003_2',label:'ยาเม็ดคุมกำเนิดชนิดฮอร์โมนเดี่ยว',priceCode:'PPFS-031',
  match:/FP003_2|EXLUTON|ยาเม็ดคุมกำเนิดชนิดฮอร์โมนเดี่ยว/i,
  officialName:/^ยาเม็ดคุมกำเนิดชนิดฮอร์โมนเดี่ยว$/i},
 {id:'FP_DMPA_INJECTION_60',domain:'family',code:'FP003_4',label:'ยาฉีดคุมกำเนิด',priceCode:'PPFS-032',
  match:/FP003_4|DMPA|ค่าฉีดคุมกำเนิด|ยาฉีดคุมกำเนิด/i,
  officialName:/^ยาฉีดคุมกำเนิด$/i},
 {id:'FP_IUD_800',domain:'family',code:'',label:'ใส่ห่วงอนามัย',priceCode:'PPFS-033',
  match:/ใส่ห่วงอนามัย|ห่วงคุมกำเนิด|\bIUD\b/i,
  officialName:/^ใส่ห่วงอนามัย$/i},
 {id:'FP_EMERGENCY_PILL_50',domain:'family',code:'',label:'ยาเม็ดคุมกำเนิดฉุกเฉิน',priceCode:'PPFS-036',
  match:/ยาเม็ดคุมกำเนิดฉุกเฉิน|emergency\s*contrace/i,
  officialName:/^ยาเม็ดคุมกำเนิดฉุกเฉิน$/i},
 {id:'FP_CONDOM_1',domain:'family',code:'',label:'ถุงยางอนามัย',priceCode:'PPFS-037',
  match:/ถุงยางอนามัย|\bcondom\b/i,
  officialName:/^ถุงยางอนามัย/i},
 {id:'FP_IMPLANT_REMOVE_350',domain:'family',code:'FP002_2',label:'ถอดยาฝังคุมกำเนิด',priceCode:'PPFS-035',
  match:/FP002_2|ถอดยาฝัง|ถอดยาคุมกำเนิด|off\s*(?:nor\s*plan|norplan|nor\s*plant|norplant|implanon|implant|ฝัง)/i,
  officialName:/^ถอดยาฝังคุมกำเนิด$/i},
 {id:'FP_IMPLANT_INSERT_2150',domain:'family',code:'FP002',label:'ค่าบริการฝังยาคุมกำเนิด',priceCode:'PPFS-034',
  match:/(?:^|\D)FP002(?:\D|$)|NOR\s*plant|Implanon|ฝังยาคุมกำเนิด|ยาฝังคุมกำเนิด/i,
  exclude:/FP002_2|ถอด|off\s*(?:nor\s*plan|norplan|nor\s*plant|norplant|implanon|implant|ฝัง)/i,
  officialName:/^ค่าบริการฝังยาคุมกำเนิด$/i}
];

const PP_COMPOSITE_RULE_DEFS_ = [
 {id:'ANC_LAB_TERM_CARE_550',label:'แพ็กเกจ ANC 550 บาท (30013 + 30011)',
  anchor:/30011|ค่าบริการดูแลการฝากครรภ์|ฝากครรภ์|\banc\b/i,
  components:[
   {label:'ค่าตรวจทางห้องปฏิบัติการเมื่ออายุครรภ์ใกล้ครบกำหนด',priceCode:'PPFS-003',match:/30013|ใกล้ครบกำหนด|lab.*term/i,allowVirtual:true},
   {label:'ฝากครรภ์',priceCode:'PPFS-001',match:/30011|ค่าบริการดูแลการฝากครรภ์|ฝากครรภ์|\banc\b/i,allowVirtual:true}
  ]},
 {id:'FP_IMPLANT_INSERT_REMOVE_2500',label:'วางแผนครอบครัว 2,500 บาท (ฝังยาคุม + ถอดยาฝัง)',
  anchor:/FP002_1|FP002_2|ฝังยาคุม|ยาฝังคุม|implanon|nor\s*plant|ถอดยาฝัง|off\s*(?:nor\s*plan|norplan|nor\s*plant|norplant|implanon|implant|ฝัง)/i,
  components:[
   {label:'ค่าบริการฝังยาคุมกำเนิด',priceCode:'PPFS-034',match:/FP002_1|(?:^|\D)FP002(?:\D|$)|ฝังยาคุม|ยาฝังคุม|implanon|nor\s*plant/i,allowVirtual:true},
   {label:'ถอดยาฝังคุมกำเนิด',priceCode:'PPFS-035',match:/FP002_2|ถอดยาฝัง|ถอดยาคุม|off\s*(?:nor\s*plan|norplan|nor\s*plant|norplant|implanon|implant|ฝัง)/i,allowVirtual:true}
  ]},
 {id:'ANC_LAB1_CARE_960',label:'แพ็กเกจ ANC 960 บาท (30012 + 30011)',
  anchor:/30011|ค่าบริการดูแลการฝากครรภ์|ฝากครรภ์|\banc\b/i,
  components:[
   {label:'แล็บ1',priceCode:'PPFS-002',match:/30012|ค่าตรวจทางห้องปฏิบัติการ|แล็บ\s*1|lab\s*1/i,allowVirtual:true},
   {label:'ฝากครรภ์',priceCode:'PPFS-001',match:/30011|ค่าบริการดูแลการฝากครรภ์|ฝากครรภ์|\banc\b/i,allowVirtual:true}
  ]},
 {id:'ANC_CORE_1435',label:'แพ็กเกจ ANC 1,435 บาท (30014 + 30012 + 30010 + 30011)',requireAllActual:true,
  anchor:/30014|ทดสอบการตั้งครรภ์|pregnancy\s*test|30011|ฝากครรภ์|\banc\b/i,
  components:[
   {label:'ตรวจปัสสาวะทดสอบการตั้งครรภ์',priceCode:'PPFS-029',match:/30014|ทดสอบ.*ตั้งครรภ์|pregnancy\s*test/i,allowVirtual:false},
   {label:'แล็บ1',priceCode:'PPFS-002',match:/30012|ค่าตรวจทางห้องปฏิบัติการ|แล็บ\s*1|lab\s*1/i,allowVirtual:false},
   {label:'อัลตราซาวน์',priceCode:'PPFS-004',match:/30010|อัลตราซาวน์|ultrasound/i,allowVirtual:false},
   {label:'ฝากครรภ์',priceCode:'PPFS-001',match:/30011|ค่าบริการดูแลการฝากครรภ์|ฝากครรภ์|\banc\b/i,allowVirtual:false}
  ]},
 {id:'ANC_FLUORIDE_1535',label:'แพ็กเกจ ANC + Fluoride 1,535 บาท (30014 + 30012 + 30010 + 30011 + 15001)',requireAllActual:true,
  anchor:/30014|ทดสอบการตั้งครรภ์|pregnancy\s*test|30011|ฝากครรภ์|\banc\b|15001|ฟล[ูอ]ออไรด์/i,
  components:[
   {label:'ตรวจปัสสาวะทดสอบการตั้งครรภ์',priceCode:'PPFS-029',match:/30014|ทดสอบ.*ตั้งครรภ์|pregnancy\s*test/i,allowVirtual:false},
   {label:'แล็บ1',priceCode:'PPFS-002',match:/30012|ค่าตรวจทางห้องปฏิบัติการ|แล็บ\s*1|lab\s*1/i,allowVirtual:false},
   {label:'อัลตราซาวน์',priceCode:'PPFS-004',match:/30010|อัลตราซาวน์|ultrasound/i,allowVirtual:false},
   {label:'ฝากครรภ์',priceCode:'PPFS-001',match:/30011|ค่าบริการดูแลการฝากครรภ์|ฝากครรภ์|\banc\b/i,allowVirtual:false},
   {label:'เคลือบฟลูออไรด์ (กลุ่มเสี่ยง)',priceCode:'PPFS-069',match:/15001|เคลือบฟล[ูอ]ออไรด์|ฟล[ูอ]ออไรด์/i,allowVirtual:false}
  ]},
 {id:'POSTNATAL_285',label:'บริการหลังคลอด 285 บาท (30015 + 30016)',requireAllActual:true,
  anchor:/หลังคลอด|postnatal|triferdine|30015|30016/i,
  components:[
   {label:'ค่าบริการตรวจหลังคลอด (PNC: Postnatal care)',priceCode:'PPFS-027',match:/30015|ค่าบริการตรวจหลังคลอด|postnatal care/i,allowVirtual:false},
   {label:'ค่ายา Triferdine (PNC: Postnatal care)',priceCode:'PPFS-028',match:/30016|triferdine|ยาเสริมหลังคลอด|ยาเสริมธาตุเหล็ก.*กรดโฟลิ[กค].*ไอโอดีน/i,allowVirtual:false}
  ]},
 {id:'TOP_5510',label:'แพ็กเกจยุติการตั้งครรภ์ 5,510 บาท',
  anchor:/ยุติการตั้งครรภ์|termination/i,
  components:[
   {label:'ยุติการตั้งครรภ์',priceCode:'PPFS-038',match:/ยุติการตั้งครรภ์|termination/i,required:true},
   {label:'ฝากครรภ์',priceCode:'PPFS-001',match:/ฝากครรภ์|\banc\b|30011/i,allowVirtual:true},
   {label:'ค่าบริการฝังยาคุมกำเนิด',priceCode:'PPFS-034',match:/ฝังยาคุม|ยาฝังคุม|implanon|nor\s*plant|fp002/i,allowVirtual:true}
  ]}
];

// Binds the rule definitions to price rows. A rule with no price row or a zero rate is disabled and left out;
// baskets and composites that depend on a disabled rule are disabled with it.
function ppBindRules_(prices) {
  const byCode = {};
  (prices || []).forEach(function (p) { if (p && p.code) byCode[p.code] = p; });
  const disabled = [];
  const rateOf = function (code) {
    const p = byCode[code];
    if (!p) return { reason: 'missing-price' };
    const rate = Number(p.rate);
    if (!isFinite(rate) || rate <= 0) return { reason: 'zero-rate' };
    return { rate: rate };
  };
  const alias = [];
  const aliasRate = {};
  const aliasReason = {};
  PP_ALIAS_RULE_DEFS_.forEach(function (d) {
    const r = rateOf(d.priceCode);
    if (r.reason) { aliasReason[d.id] = r.reason; disabled.push({ id: d.id, kind: 'alias', reason: r.reason }); return; }
    aliasRate[d.id] = r.rate;
    alias.push(Object.assign({}, d, { rate: r.rate }));
  });
  const basket = [];
  PP_BASKET_RULE_DEFS_.forEach(function (d) {
    let total = 0;
    const ok = d.components.every(function (c) {
      if (aliasRate[c.rule] === undefined) return false;
      total += aliasRate[c.rule] * c.qty;
      return true;
    });
    if (!ok) { disabled.push({ id: d.id, kind: 'basket', reason: 'component-disabled' }); return; }
    basket.push(Object.assign({}, d, { total: total }));
  });
  const aux = [];
  PP_AUX_RULE_DEFS_.forEach(function (d) {
    if (aliasRate[d.id] === undefined) { disabled.push({ id: d.id, kind: 'aux', reason: aliasReason[d.id] || 'missing-price' }); return; }
    aux.push(Object.assign({}, d, { rate: aliasRate[d.id] }));
  });
  const composite = [];
  PP_COMPOSITE_RULE_DEFS_.forEach(function (d) {
    let total = 0;
    let reason = '';
    const components = d.components.map(function (c) {
      const r = rateOf(c.priceCode);
      if (r.reason) { reason = reason || r.reason; return c; }
      total += r.rate;
      return Object.assign({}, c, { rate: r.rate });
    });
    if (reason) { disabled.push({ id: d.id, kind: 'composite', reason: reason }); return; }
    composite.push(Object.assign({}, d, { components: components, total: total }));
  });
  return { alias: alias, basket: basket, aux: aux, composite: composite, disabled: disabled };
}

function ppEngRules_(X) {
  const b = ppBindRules_(X.opts.prices);
  return {
    OFFICIAL_SERVICE_ALIAS_RULES: b.alias,
    VALIDATED_STATEMENT_BASKET_RULES: b.basket,
    AUXILIARY_SERVICE_EVIDENCE_RULES: b.aux,
    COMPOSITE_CLAIM_RULES: b.composite,
    RULE_HEALTH: { disabled: b.disabled, counts: { alias: b.alias.length, basket: b.basket.length, aux: b.aux.length, composite: b.composite.length } }
  };
}
