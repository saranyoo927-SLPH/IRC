const ERROR_MESSAGES = {
  AUTH_REQUIRED: 'กรุณาเข้าสู่ระบบ',
  FORBIDDEN: 'ไม่มีสิทธิ์ใช้งานส่วนนี้',
  LOCKED: 'บัญชีถูกล็อกชั่วคราว กรุณาลองใหม่ภายหลัง',
  INVALID_INPUT: 'ข้อมูลที่ส่งมาไม่ถูกต้อง',
  CONFLICT: 'มีงานอื่นกำลังทำอยู่ หรือข้อมูลซ้ำ',
  NOT_FOUND: 'ไม่พบข้อมูลที่ต้องการ',
  UPSTREAM_FAILED: 'ดึงข้อมูลจากระบบต้นทางไม่สำเร็จ',
  INTERNAL: 'เกิดข้อผิดพลาดในระบบ',
};

function apiError_(code, message) {
  const msg = message || ERROR_MESSAGES[code] || ERROR_MESSAGES.INTERNAL;
  const e = new Error(code + ': ' + msg);
  e.apiCode = code;
  e.apiMessage = msg;
  return e;
}

function isApiError_(e) {
  return e instanceof Error && typeof e.apiCode === 'string' && typeof e.apiMessage === 'string';
}
