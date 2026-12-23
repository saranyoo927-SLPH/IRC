// Shared PP Claim test data. Every identifier is synthetic: HNs start with 99, ID numbers are at most 9 digits,
// and 13-digit IDs are built at run time by cid13().
import { PP_PII } from './pp.js';

// The 21 BH labels exactly as the HOSxP export writes them (spec 2.3), double space before "(AB001-3" included.
export const BH = {
  anc: "PPFS-03_การดูแลการฝากครรภ์ (30011,Z340,Z348)",
  lab1: "PPFS-03_การตรวจทางห้องปฏิบัติการ Lab 1 (30012,Z350-9)",
  lab2: "PPFS-03_การตรวจทางห้องปฏิบัติการ Lab 2 (30013)",
  us: "PPFS-03_การตรวจอัลตราซาวน์ หญิงตั้งครรภ์ (30010,8878)",
  dentalExam: "PPFS-03_การตรวจสุขภาพช่องปาก (30008)",
  dentalClean: "PPFS-03_การขัดทำความสะอาดฟัน (30009,2387010)",
  ppExam: "PPFS-07_บริการตรวจหลังคลอด (30015,Z390-2)",
  ppDrug: "PPFS-07_บริการยา Triferdine (30016,Z390-2)",
  pregTest: "PPFS-02_การทดสอบการตั้งครรภ์ (30014,Z320,Z321)",
  pillComb: "PPFS-04_บริการยาเม็ดคุมกำเนิดฮอร์โมนรวม (FP003_1,Z304)",
  pillProg: "PPFS-04_บริการยาเม็ดคุมกำเนิดฮอร์โมนเดี่ยว (FP003_2,Z304,Z392,G431)",
  implant: "PPFS-04_บริการใส่ห่วงอนามัย (ทุก 3 ปี) (FP002,Z308,9923)",
  implantRemove: "PPFS-04_บริการถอดยาฝังคุมกำเนิด (Z308,8605)",
  abortion: "PPFS-05_บริการป้องกันการยุติการตั้งครรภ์ที่ไม่ปลอดภัย ด้วยวิธีการใช้ยา/MVA/EVA  (AB001-3,O040-9,6951)",
  fpg: "PPFS-08_บริการเจาะเลือดจากหลอดเลือดดำ (FPG) (12003,Z131)",
  tchdl: "PPFS-08_บริการเจาะเลือดจากหลอดเลือดดำ (TC,HDL) (12004,Z136)",
  cbc: "PPFS-10_บริการคัดกรองโลหิตจางจากการขาดธาตุเหล็ก (13001,Z138)",
  iron: "PPFS-11_บริการเม็ดเสริมธาตุเหล็ก (14001,Z130)",
  brca: "PPFS-09_บริการให้คำปรึกษา/BRCA1/BRCA2/มะเร็งเต้านม (Z123,Z133)",
  risk90004: "PPFS-08_บริการคัดกรองปัจจัยเสี่ยง (90004,Z128,2724,2411)",
  cervical: "PPFS-บริการการตรวจคัดกรองมะเร็งปากมดลูก (1B004*,1B005,Z014,Z124)"
};

// 13-digit ID built at run time, so no such number sits in a committed file.
export const cid13 = (prefix, n) => prefix + String(n).padStart(12, '0');

// Fiscal year (Buddhist era) of an ISO date: October starts the next year.
const fyOf = (iso) => Number(iso.slice(0, 4)) + 543 + (Number(iso.slice(5, 7)) >= 10 ? 1 : 0);

let vnSeq = 0;
// One HOSxP visit row. o.bh is an array of labels (joined with commas). visit_key = hn|date|time.
export function visit(o = {}) {
  vnSeq += 1;
  const r = {
    hn: '990000301', cid: '99003011', name: PP_PII[5], age: '30-00-00', date: '2026-10-05', time: '0900',
    vn: 'V' + String(vnSeq).padStart(6, '0'), right_main: 'UCS',
    pdx: '', sdx: '', op: '', lmp: '', gravida: '', room: '', lab: '', drugs: '', charges: '',
    ...o, bh: (o.bh || []).join(','), fp_drugs: o.fp_drugs !== undefined ? o.fp_drugs : '[]'
  };
  r.visit_key = r.hn + '|' + r.date + '|' + r.time;
  r.fy = fyOf(r.date);
  return r;
}
