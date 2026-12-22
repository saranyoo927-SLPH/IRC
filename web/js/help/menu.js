// User manual topic list: titles only, no content (each topic's text loads from help/topics/<key>.js when opened).
// Must not import nav.js (nav.js imports this file).
export const HELP_PARENT = { label: 'คู่มือการใช้งาน', icon: 'book-open' };
export const HELP_GROUP = 'คู่มือการใช้งาน';
export const HELP_HUB = { title: 'สารบัญคู่มือ', href: '#/help', icon: 'book-open' };

// cap: the capability the manual's page needs (the admin manual is open to admins only).
const T = (key, title, icon, desc, cap = 'view.summary') => ({ key, title, desc, icon, cap, href: '#/help/' + key });

export const HELP_TOPICS = [
  T('start', 'เริ่มต้นใช้งาน', 'home', 'เข้าสู่ระบบ ใช้เมนูซ้าย ค้นหา และบัญชีของฉัน'),
  T('exec', 'ภาพรวมผู้บริหาร', 'layout-dashboard', 'อ่านรายได้รวมและความคืบหน้าเทียบแผนของโรงพยาบาล'),
  T('bill', 'Claim Center', 'receipt', 'ดูยอดเรียกเก็บและเงินชดเชยแยกตามกองทุน'),
  T('dmis', 'Seamless For DMIS', 'file-check', 'ติดตามไฟล์ REP รายการไม่ชดเชย และนำเข้าไฟล์'),
  T('fin', 'การเงินการคลัง', 'wallet', 'แผนเงินบำรุง PlanFin TPS Risk Score และ Unit Cost'),
  T('ar-ipd', 'ลูกหนี้ IPD', 'bed', 'ทะเบียนลูกหนี้ผู้ป่วยใน ตั้งหนี้ REP และรับเงิน'),
  T('ar-opd', 'ลูกหนี้ OPD', 'stethoscope', 'ทะเบียนลูกหนี้ผู้ป่วยนอกทุกสิทธิ ตั้งหนี้ REP และรับเงิน'),
  T('ar-settings', 'การตั้งค่าลูกหนี้', 'settings', 'ตั้งค่าทะเบียนลูกหนี้ผู้ป่วยในและผู้ป่วยนอก'),
  T('chart', 'ติดตามชาร์ต IP', 'clipboard-list', 'ติดตามการส่งชาร์ตผู้ป่วยในและรายงานส่งกลุ่ม LINE'),
  T('inst', 'อุปกรณ์/อวัยวะเทียม', 'wrench', 'ประมาณราคา ตรวจรายเดือน และรายงานการใช้อุปกรณ์'),
  T('strat', 'KPI ยุทธศาสตร์', 'target', 'ดูตัวชี้วัด KPI และแผนงบ/โครงการ'),
  T('admin', 'ผู้ดูแลระบบ', 'users', 'จัดการผู้ใช้ บทบาท และดูประวัติการใช้งาน', 'admin'),
];

// Own-key lookup: 'constructor' and '__proto__' never reach a topic.
export const helpTopic = (key) => HELP_TOPICS.find((t) => t.key === key) ?? null;

// Topics to read first, by role.
export const ROLE_START = {
  VIEWER: ['start', 'exec', 'bill', 'fin', 'strat'],
  EXECUTIVE: ['start', 'exec', 'bill', 'fin', 'strat'],
  AUDITOR: ['start', 'dmis', 'chart', 'inst'],
  CLAIM_STAFF: ['start', 'dmis', 'ar-ipd', 'ar-opd', 'bill', 'inst'],
  ADMIN: ['start', 'admin', 'ar-settings', 'dmis'],
};
