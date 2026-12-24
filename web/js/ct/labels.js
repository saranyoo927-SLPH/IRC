// Web copies of the backend's CT constants (gas/src/Config.js). tests/web/ct-parse.test.js keeps them equal.
export const CT_MAIN_RIGHTS = ['UC ในCUP', 'UC นอกCUP', 'จ่ายตรง', 'ประกันสังคม', 'พรบ.', 'ชำระเงินเอง'];
export const CT_BILLINGS = ['เหมาจ่ายรายหัวใน CUP', 'UC ในเครือข่ายจ.ร้อยเอ็ด', 'เรียกเก็บได้'];
export const CT_STATUSES = ['AR_PAID', 'LEGACY', 'CAPITATION', 'SELF_PAY', 'WAIT_REP', 'AMBIGUOUS', 'NOT_FOUND'];
export const CT_WAITING = ['WAIT_REP', 'AMBIGUOUS', 'NOT_FOUND'];
export const CT_STATUS_TEXT = {
  AR_PAID: 'ได้ชดเชยแล้ว',
  LEGACY: 'ได้ชดเชย (ยอดไฟล์เดิม)',
  CAPITATION: 'เหมาจ่ายรายหัว',
  SELF_PAY: 'ชำระเงินเอง',
  WAIT_REP: 'รอ REP',
  AMBIGUOUS: 'จับคู่ไม่ชัดเจน',
  NOT_FOUND: 'ไม่พบในทะเบียนลูกหนี้',
};
// Pseudo status of the list: every case still waiting for money (CT_WAITING together). The backend knows it as 'WAITING'.
export const CT_WAITING_VALUE = 'WAITING';
export const CT_WAITING_TEXT = 'ยังรอเงิน';
