// Synthetic knowledge base for the IRIS tests (same shapes as web/kb/*.json). All text is made up.
const card = (i, title, href, what) => ({ i, title, href, who: 'ทุกคน', what, steps: ['ขั้นตอนทดสอบ'], notes: [] });
const topic = (key, title, cap, cards) => ({ key, title, cap, cards });

const index = { manual: 'manual.json', docs: [{ file: 'criteria-t.json', id: 'nhso-t', label: 'หลักเกณฑ์ทดสอบ', fy: 2569 }] };

const manual = {
  version: 'mv1',
  topics: [
    topic('start', 'เริ่มต้นใช้งาน', 'view.summary', [card(0, 'เข้าสู่ระบบ', '#/login', 'เข้าสู่ระบบด้วยชื่อผู้ใช้และ PIN')]),
    topic('ar-opd', 'ลูกหนี้ OPD', 'view.summary', [
      card(0, 'ทะเบียนลูกหนี้', '', 'ดูทะเบียนลูกหนี้ทดสอบ'),
      card(1, 'นำเข้า REP', '#/ar/opd/rep', 'นำเข้าไฟล์ REP ทดสอบ'),
    ]),
    topic('bill', 'งานเรียกเก็บ', 'view.summary', [card(0, 'ภาพรวมเรียกเก็บ', '#/bill', 'ภาพรวมทดสอบ')]),
    topic('dmis', 'DMIS', 'view.summary', [card(0, 'ข้อมูล DMIS', '#/dmis', 'ข้อมูลทดสอบ')]),
    topic('fin', 'การเงิน', 'view.summary', [card(0, 'ภาพรวมการเงิน', '#/fin', 'ภาพรวมทดสอบ')]),
    topic('admin', 'ผู้ดูแลระบบ', 'admin', [card(0, 'จัดการผู้ใช้', '#/admin', 'จัดการผู้ใช้ทดสอบ')]),
  ],
};

const doc = {
  id: 'nhso-t', label: 'หลักเกณฑ์ทดสอบ', fy: 2569, source: 'ทดสอบ.pdf', version: 'dv1',
  pages: [
    { n: 1, text: 'หน้าหนึ่ง ข้อความสมมติเรื่องก' },
    { n: 2, text: 'หน้าสอง ข้อความสมมติเรื่องก ต่อ' },
    { n: 3, text: 'หน้าสาม ข้อความสมมติเรื่องข' },
  ],
  skipped: [],
  sections: [
    { id: 'nhso-t:a', title: 'เรื่องก', keywords: ['ก'], pages: [1, 2] },
    { id: 'nhso-t:b', title: 'เรื่องข', keywords: ['ข'], pages: [3, 3] },
  ],
};

export const KB_FILES = {
  'index.json': JSON.stringify(index),
  'manual.json': JSON.stringify(manual),
  'criteria-t.json': JSON.stringify(doc),
};

// What helpbotKb_ returns for the files above; version = aiHash_(manual.version + doc.version...) is checked, not stored here.
export const KB = { labels: ['หลักเกณฑ์ทดสอบ'], manual, docs: [doc] };
