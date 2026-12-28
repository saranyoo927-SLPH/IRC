// User manual topic list: titles only, no content (each topic's text loads from help/topics/<key>.js when opened).
// Must not import nav.js (nav.js imports this file).
export const HELP_PARENT = { label: 'คู่มือการใช้งาน', icon: 'book-open' };
export const HELP_GROUP = 'คู่มือการใช้งาน';
export const HELP_HUB = { title: 'สารบัญคู่มือ', href: '#/help', icon: 'book-open' };

// cap: the capability the manual's page needs (the admin manual is open to admins only).
// pages: the card titles of the topic, in card order (search keywords; content itself stays lazy).
// label: the topic's name in the menu, the page title and search.
const T = (key, title, icon, desc, pages, cap = 'view.summary') => ({ key, title, label: 'คู่มือ ' + title, desc, icon, cap, pages, href: '#/help/' + key });

export const HELP_TOPICS = [
  T('start', 'เริ่มต้นใช้งาน', 'home', 'เข้าสู่ระบบ ใช้เมนูซ้าย ค้นหา และบัญชีของฉัน', ['เข้าสู่ระบบ', 'หน้าแรก', 'บัญชีของฉัน', 'แถบด้านบน', 'เมนูด้านซ้าย', 'บทบาทและสิทธิ์', 'ถาม IRIS', 'น้อง IRIS วิเคราะห์ข้อมูลและสร้างรายงาน']),
  T('exec', 'ภาพรวมผู้บริหาร', 'layout-dashboard', 'อ่านรายได้รวมและความคืบหน้าเทียบแผนของโรงพยาบาล', ['ภาพรวมผู้บริหาร', 'AI วิเคราะห์ (ในหน้าภาพรวมผู้บริหาร)']),
  T('bill', 'Claim Center', 'receipt', 'ดูยอดเรียกเก็บและเงินชดเชยแยกตามกองทุน', ['รายงานการเรียกเก็บชดเชยค่าบริการทางการแพทย์', 'ตารางรายกองทุน', 'รายงานผู้บริหาร (AI/Word)']),
  T('dmis', 'Seamless For DMIS', 'file-check', 'ติดตามไฟล์ REP รายการไม่ชดเชย และนำเข้าไฟล์', ['แดชบอร์ด', 'สรุป', 'รายชื่อผู้ป่วย', 'ติดตามรายการไม่ชดเชย', 'เปรียบเทียบปีงบ', 'นำเข้าไฟล์ REP', 'คู่มือ DMIS', 'รักษาธาลัสซีเมีย', 'รักษาธาลัสซีเมีย · รายชื่อผู้ป่วย', 'คัดกรองธาลัสซีเมีย']),
  T('pp', 'PP Claim', 'heart-pulse', 'ตรวจเงินชดเชย PP Fee Schedule จาก Statement รายบริการ', ['แดชบอร์ด', 'ศูนย์งานที่ต้องดำเนินการ', 'ตรวจรายกองทุน/รายคน', 'ตั้งค่า PP Claim']),
  T('fin', 'การเงินการคลัง', 'wallet', 'แผนเงินบำรุง PlanFin TPS Risk Score และ Unit Cost', ['แผนเงินบำรุง', 'PlanFin', 'TPS', 'Risk Score', 'Unit Cost']),
  T('ar-ipd', 'ลูกหนี้ IPD', 'bed', 'ทะเบียนลูกหนี้ผู้ป่วยใน ตั้งหนี้ REP และรับเงิน', ['แดชบอร์ด', 'ทะเบียนลูกหนี้', 'นำเข้าข้อมูลตั้งหนี้', 'นำเข้า REP/Statement', 'รับเงิน/ตัดลูกหนี้', 'รายงานลูกหนี้', 'งานประจำสัปดาห์']),
  T('ar-opd', 'ลูกหนี้ OPD', 'stethoscope', 'ทะเบียนลูกหนี้ผู้ป่วยนอกทุกสิทธิ ตั้งหนี้ REP และรับเงิน', ['แดชบอร์ด', 'ศูนย์นำเข้าไฟล์', 'ทะเบียนลูกหนี้', 'นำเข้าข้อมูลตั้งหนี้', 'นำเข้า REP', 'รับเงิน', 'รายงานลูกหนี้', 'ทะเบียน OPD 5 กลุ่มและแถบเลือกทะเบียน', 'แม่แบบจับคอลัมน์', '"กำกวม" คืออะไร', 'สิทธิที่ไม่ถูกนำเข้า', 'ลงผลที่ไม่ใช่ REP']),
  T('ar-settings', 'การตั้งค่าลูกหนี้', 'settings', 'ตั้งค่าทะเบียนลูกหนี้ผู้ป่วยในและผู้ป่วยนอก', ['ผู้ป่วยใน (IPD)', 'ผู้ป่วยนอก (OPD)', 'ย้ายทะเบียนเดิม (ครั้งเดียว)']),
  T('chart', 'ติดตามชาร์ต IP', 'clipboard-list', 'ติดตามการส่งชาร์ตผู้ป่วยในและรายงานส่งกลุ่ม LINE', ['แดชบอร์ด', 'รายชื่อผู้ป่วย', 'รายงานส่งกลุ่ม LINE']),
  T('ct', 'ติดตาม CT Scan', 'activity', 'ต้นทุน CT เทียบเงินชดเชย นำเข้ารายงาน CT และตั้งค่าต้นทุน', ['แดชบอร์ด', 'รายการ CT', 'นำเข้าข้อมูล CT', 'ตั้งค่า CT']),
  T('inst', 'อุปกรณ์/อวัยวะเทียม', 'wrench', 'ประมาณราคา ตรวจรายเดือน และรายงานการใช้อุปกรณ์', ['แดชบอร์ด', 'ประมาณราคาตามสิทธิ', 'ตารางอ้างอิงราคา', 'วิเคราะห์ Excel รายคน', 'ตรวจกลุ่มรายเดือน', 'รายงานการใช้อุปกรณ์', 'ซิงก์ราคาตามประกาศ']),
  T('strat', 'KPI ยุทธศาสตร์', 'target', 'ดูตัวชี้วัด KPI และแผนงบ/โครงการ', ['KPI', 'แผนงบ/โครงการ']),
  T('admin', 'ผู้ดูแลระบบ', 'users', 'จัดการผู้ใช้ บทบาท และดูประวัติการใช้งาน', ['จัดการผู้ใช้', 'ประวัติการใช้งาน', 'ตั้งค่า AI', 'ตั้งค่า DMIS', 'หน้าตั้งค่าของระบบอื่น', 'ผู้ใช้ลืม PIN หรือบัญชีถูกล็อก'], 'admin'),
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
