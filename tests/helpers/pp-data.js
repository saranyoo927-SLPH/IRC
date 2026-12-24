// Shared PP Claim test data. Every identifier is synthetic: HNs start with 99, ID numbers are at most 9 digits,
// and 13-digit IDs are built at run time by cid13().
import { PP_PII } from './pp.js';
import vm from 'node:vm';
import { loadGas, plain } from './gas.js';
import { makeFakeSvc } from './fakes.js';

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

// Charge names of the HOSxP export's general-charges column that confirm the ANC, pregnancy-test and iron labels
// (PP_BILL_ITEMS_ in gas/src/PpVisit.js), written as the export writes them ("ดูเเล" with two เ).
export const BILL = {
  anc: '66 ค่าบริการดูเเลการฝากครรภ์',
  pregTest: '66 ค่าบริการทดสอบการตั้งครรภ์',
  iron: '66 ค่าบริการยาเม็ดเสริมธาตุเหล็ก (Ferrofolic)'
};
const BILL_OF_LABEL = new Map(Object.keys(BILL).map((k) => [BH[k], BILL[k]]));

let vnSeq = 0;
// Mirrors Task 4's PP_VISIT_COLUMNS (same keys, same order).
const VISIT_COLUMNS = ['visit_key', 'fy', 'vn', 'hn', 'cid', 'name', 'age', 'date', 'time', 'right_main', 'rep', 'seq', 'clinic', 'lmp', 'gravida', 'bh', 'pdx', 'sdx', 'op', 'labs', 'fp_drugs', 'fp_charge', 'pp_bill', 'import_id'];
// One HOSxP visit row. o.bh is an array of labels (joined with commas). visit_key = hn|date|time.
// Unless o says otherwise the row is what a real service gives: pp_bill holds the charge of each ANC, pregnancy-test
// and iron label (no other charge), and a Lab 1 or ultrasound label comes with a CBC lab. o.pp_bill: '' is a row
// imported before charges were read.
export function visit(o = {}) {
  vnSeq += 1;
  const bh = o.bh || [];
  const base = {
    hn: '990000301', cid: '99003011', name: PP_PII[5], age: '30-00-00', date: '2026-10-05', time: '0900',
    vn: 'V' + String(vnSeq).padStart(6, '0'), right_main: 'UCS', fp_drugs: '[]',
    pp_bill: JSON.stringify(bh.filter((l) => BILL_OF_LABEL.has(l)).map((l) => BILL_OF_LABEL.get(l))),
    ...(bh.some((l) => l === BH.lab1 || l === BH.us) ? { labs: 'CBC.' } : {})
  };
  const m = { ...base, ...o, bh: bh.join(',') };
  m.visit_key = m.hn + '|' + m.date + '|' + m.time;
  m.fy = fyOf(m.date);
  const r = {};
  VISIT_COLUMNS.forEach((c) => { r[c] = m[c] !== undefined ? m[c] : ''; });
  Object.keys(m).forEach((k) => { if (!(k in r)) r[k] = m[k]; });
  return r;
}

// Mirrors Task 4's PP_STMROW_COLUMNS (same keys, same order).
const STMROW_COLUMNS = ['stm_key', 'fy', 'rep', 'tran', 'hn', 'cid', 'name', 'date', 'maininscl', 'pp_paid', 'total_paid', 'source', 'seq', 'pp_col', 'file', 'sheet', 'import_id'];
let stmEngine = null;
// One Statement row as the store keeps it. stm_key is the engine's own natural key of the row.
export function stmRow(o = {}) {
  const m = { rep: '690000000001', hn: '990000301', cid: '99003011', date: '2026-10-05', pp_paid: '360', ...o };
  if (m.fy === undefined) m.fy = fyOf(m.date);
  if (!stmEngine) stmEngine = loadGas().ctx.ppEngineBuild_({ fy: 2569, nowMs: 0, prices: [] });
  m.stm_key = o.stm_key !== undefined ? o.stm_key : stmEngine.statementNaturalKey(m);
  const r = {};
  STMROW_COLUMNS.forEach((c) => { r[c] = m[c] !== undefined ? m[c] : ''; });
  return r;
}

// Writes visits and Statement rows into IRC-PP-DATA the way an import commit does, one FY at a time.
// A PP fake for the backend G of loadGas(): the seed prices of each FY in `fys`, then the visits and Statement rows in
// IRC-PP-DATA (seedPpData). props are added to PIN_PEPPER; now sets the fake clock.
export function ppFake(G, { visits = [], stm = [], fys = [2569], now, props = {} } = {}) {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep', ...props }, ...(now ? { now } : {}) });
  fys.forEach((fy) => f.svc.store('pp').append('PRICES', G.ppSeedPriceRows_(fy)));
  seedPpData(f, G, { visits, stm });
  return f;
}

// The service key of a registry item from a visit: HN|date|time|VN|PPFS code.
export const svcKeyOf = (v, code) => [v.hn, v.date, v.time, v.vn, code].join('|');

// Readers of a PP fake for the backend G: a manual sync of one FY, the rows of a kind in the FY's live result slot, one
// AGG kind, and the last SYNC_LOG row.
export function ppSlotReaders(G) {
  const sync = (f, fy = 2569) => plain(G.ppSync_(f.svc, fy, { trigger: 'manual', username: 'admin1' }));
  const live = (f, kind, fy = 2569) => f.sheets.pp[kind + '_' + fy + '_' + G.ppActiveSlot_(f.svc, fy).slot];
  const agg = (f, kind, fy = 2569) => JSON.parse(live(f, 'AGG', fy).find((x) => x.kind === kind).value_json);
  const lastLog = (f) => f.sheets.pp.SYNC_LOG[f.sheets.pp.SYNC_LOG.length - 1];
  return { sync, live, agg, lastLog };
}

export function seedPpData(f, G, { visits = [], stm = [] } = {}) {
  const byFy = new Map();
  const add = (kind, rows) => rows.forEach((r) => {
    const k = kind + '|' + r.fy;
    if (!byFy.has(k)) byFy.set(k, { kind, fy: Number(r.fy), rows: [] });
    byFy.get(k).rows.push(r);
  });
  add('VISITS', visits);
  add('STMROWS', stm);
  return G.ppDataCommitWrites_(f.svc, [...byFy.values()], 'seed');
}

let ktbGas = null;
const gasConst = (expr) => plain(vm.runInContext(expr, (ktbGas = ktbGas || loadGas().ctx)));

// The two exact REP item texts of the KTB seed (PPFS-062 FPG, PPFS-063 TC/HDL), read from the seed so they stay in step.
export const ktbItemText = (code) => gasConst('PP_KTB_MAP_SEED_').find((r) => r.ppfs_code === code).item;

// One ITEMS_DKTP row (DMIS_ITEM_COLUMNS, every value a string). Defaults: a paid FPG of 40 baht.
export function ktbRow(o = {}) {
  const m = {
    rep_no: 'DKTP690000000001', pid: cid13('1', 990301), name: PP_PII[5], right: 'KTB', service_date: '2026-10-05',
    item: ktbItemText('PPFS-062'), pay: '40', add: '0', status: 'ชดเชย', deny_code: '', qty: '1', claim: '40', ...o
  };
  const r = {};
  gasConst('DMIS_ITEM_COLUMNS').forEach((c) => { r[c] = m[c] === undefined || m[c] === null ? '' : String(m[c]); });
  return r;
}

// One REPS row of the DMIS store (SCHEMA.dmis.REPS columns). Defaults: an active DKTP REP.
export function dmisRep(o = {}) {
  const m = { rep_no: 'DKTP690000000001', fund: 'DKTP', rep_date: '2026-11-20', state: 'active', ...o };
  const r = {};
  gasConst('SCHEMA.dmis.REPS').forEach((c) => { r[c] = m[c] === undefined || m[c] === null ? '' : String(m[c]); });
  return r;
}
