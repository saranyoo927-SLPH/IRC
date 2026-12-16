// Synthetic REP fixtures (all data invented: PIDs start with 9 or ANTIHIV-99999-).
// REPS[k] = { rep: RepParsed, items: ItemParsed[], denyCodes } is exactly what parseRep must return.

export const PEOPLE = {
  P1: { pid: '9000000000011', name: 'นาย ทดสอบ หนึ่ง' },
  P2: { pid: '9000000000029', name: 'นาง ทดสอบ สอง' },
  P3: { pid: '9000000000037', name: 'นางสาว ทดสอบ สาม' },
  P4: { pid: '9000000000045', name: 'นาย ทดสอบ สี่' },
  N1: { pid: 'ANTIHIV-99999-0001-0000011', name: '' },
};

const DENY_CODES = [
  { code: 'TB104', description: 'เคยจ่ายแล้ว' },
  { code: 'TB301', description: 'ข้อมูลไม่ครบ' },
  { code: 'TB305', description: 'ไม่พบผลตรวจ' },
  { code: 'TB332', description: 'ส่งข้อมูลซ้ำซ้อน' },
  { code: 'KT099', description: 'กองทุนอื่นจ่าย' },
  { code: 'NA040', description: 'ไม่พบการลงทะเบียน' },
];

const PAY = 'ชดเชย';
const NOPAY = 'ไม่ชดเชย';
const r2 = (n) => Math.round(n * 100) / 100;

let transCounter = 0;

// row = [person, serviceDate, item, right, claim, status, pay, deny, add, code]
function build(rep_no, rep_date, rows) {
  const [y, m] = rep_date.split('-').map(Number);
  const items = rows.map(([person, service_date, item, right, claim, status, pay, deny, add, code], i) => {
    transCounter += 1;
    return {
      rep_no, trans_id: '9' + String(transCounter).padStart(11, '0'), hn: '', an: '',
      pid: person.pid, name: person.name, right, hmain: '11069', date_j: '', service_date,
      item_seq: String(i + 1), item, qty: '1', unit_price: String(claim), ceiling: '',
      claim, ps_code: '', ps_pct: '', pay, deny, add: add || 0, recall: 0,
      status, deny_code: code || '', stm_note: '', hsend: '',
    };
  });
  const paid = items.filter((x) => x.status === PAY);
  const denied = items.filter((x) => x.status === NOPAY);
  const sumPay = r2(items.reduce((s, x) => s + x.pay, 0));
  const sumDeny = r2(items.reduce((s, x) => s + x.deny, 0));
  const rep = {
    rep_no, fund: rep_no.match(/^[A-Z]+/)[0], period: 'งวดทดสอบ 1', rep_date,
    fy: y + 543 + (m >= 10 ? 1 : 0), rep_month: rep_date.slice(0, 7), hcode: '11069',
    normal_claim_n: items.length, normal_claim: r2(sumPay + sumDeny),
    normal_pay_n: paid.length, normal_pay: sumPay,
    normal_deny_n: denied.length, normal_deny: sumDeny,
    appeal_orig_claim_n: 0, appeal_orig_claim: 0, appeal_orig_pay_n: 0, appeal_orig_pay: 0,
    appeal_new_claim_n: 0, appeal_new_claim: 0, appeal_new_pay_n: 0, appeal_new_pay: 0,
    appeal_add_n: 0, appeal_add: 0, appeal_recall_n: 0, appeal_recall: 0,
    row_count: items.length,
  };
  return { rep, items, denyCodes: DENY_CODES.map((d) => ({ ...d })) };
}

const { P1, P2, P3, P4, N1 } = PEOPLE;

export const REPS = {
  A: build('DMTB69083100901', '2026-08-31', [
    [P1, '2026-08-01', 'ตรวจเสมหะ AFB', 'UCS', 20, PAY, 20, 0],
    [P1, '2026-08-01', 'ตรวจเสมหะ  AFB', 'UCS', 20, NOPAY, 0, 20, 0, 'TB104'],
    [P2, '2026-08-05', 'ค่ายา', 'UCS', 300, NOPAY, 0, 300, 0, 'TB305'],
    [P3, '2026-08-07', 'ค่าบริการ', '', 200, NOPAY, 0, 200, 0, 'TB301'],
  ]),
  B: build('DMTB69091500901', '2026-09-15', [
    [P2, '2026-08-05', 'ค่ายา', 'UCS', 300, NOPAY, 0, 300, 0, 'TB305'],
    [P3, '2026-08-07', 'ค่าบริการ', 'UCS', 200, NOPAY, 0, 0, 200, ''],
    [P4, '2026-09-01', 'ค่ายา', 'WEL', 160, NOPAY, 0, 0, 0, 'KT099'],
  ]),
  C: build('DMTB69103100902', '2026-10-31', [
    [P2, '2026-08-05', 'ค่ายา', 'UCS', 300, PAY, 300, 0],
    [P1, '2026-10-02', 'ค่าบริการ', 'UCS', 100, NOPAY, 0, 100, 0, 'TB332'],
    [P4, '2026-10-03', 'ตรวจเสมหะ AFB', 'SSS', 20, PAY, 20, 0],
  ]),
  D: build('DNAP69113000903', '2026-11-30', [
    [N1, '2026-11-01', 'ยาต้านไวรัส', 'UCS', 1000, NOPAY, 0, 1000, 0, 'NA040'],
    [N1, '2026-11-01', 'ตรวจ CD4', 'UCS', 500, PAY, 500, 0],
  ]),
  F: build('DMTB69121000904', '2026-12-10', [
    [P1, '2026-10-02', 'ค่าบริการ', 'UCS', 100, NOPAY, 0, 100, 0, 'TB332'],
  ]),
  E: build('DMTB69123100905', '2026-12-31', [
    [P1, '2026-10-02', 'ค่าบริการ', 'UCS', 100, NOPAY, 0, 100, 0, 'TB332'],
  ]),
};

// Raw cell text that differs from the trimmed parsed value (parseRep trims string cells).
// Keyed by trans_id; used only by makeRepModel.
export const RAW_CELL_OVERRIDES = {
  [REPS.A.items[1].trans_id]: { item: 'ตรวจเสมหะ  AFB ' },
};
