import { LEGACY_URLS } from './config.js';

export const NAV_GROUPS = ['หน้าหลัก', 'ภาพรวม', 'รายได้-การเงิน', 'เรียกเก็บ/ลูกหนี้', 'Seamless DMIS', 'ยุทธศาสตร์', 'ตัวชี้วัดการเงิน', 'ผู้ดูแลระบบ'];

// Words reserved for search: 'ลูกหนี้' only in AR, 'tlm' only in TLM (code, title, desc).
export const MODULES = [
  { code: 'EXEC', title: 'ภาพรวมผู้บริหาร', desc: 'รายได้รวมและความคืบหน้าเทียบแผนของโรงพยาบาล', icon: 'layout-dashboard', group: 'ภาพรวม', live: false, routes: {} },
  { code: 'BILL', title: 'การเรียกเก็บ สปสช.', desc: 'ยอดเรียกเก็บและเงินชดเชยจาก สปสช. แยกตามกองทุน', icon: 'receipt', group: 'รายได้-การเงิน', live: false, routes: {} },
  { code: 'FIN', title: 'การเงินการคลัง', desc: 'รายรับ รายจ่าย และแผนการเงินการคลังประจำปี', icon: 'wallet', group: 'รายได้-การเงิน', live: false, routes: {} },
  { code: 'FKPI', title: 'ตัวชี้วัดการเงิน', desc: 'คะแนน TPS, Risk Score และต้นทุนต่อหน่วย', icon: 'gauge', group: 'ตัวชี้วัดการเงิน', live: false, routes: {} },
  { code: 'STRAT', title: 'แผนยุทธศาสตร์', desc: 'ตัวชี้วัด KPI และการใช้งบตามแผนยุทธศาสตร์', icon: 'target', group: 'ยุทธศาสตร์', live: false, routes: {} },
  { code: 'DMIS', title: 'Seamless For DMIS', desc: 'ติดตามไฟล์ REP และเงินชดเชยรายกองทุนจาก DMIS', icon: 'file-check', group: 'Seamless DMIS', live: true,
    routes: { dashboard: '#/dmis', summary: '#/dmis/OVERVIEW/summary', individual: '#/dmis/OVERVIEW/items' },
    extra: [
      { label: 'เปรียบเทียบปีงบ', href: '#/dmis/compare', cap: 'view.summary' },
      { label: 'ติดตามรายการไม่ชดเชย', href: '#/dmis/cases', cap: 'view.individual' },
      { label: 'นำเข้าไฟล์ REP', href: '#/dmis/import', cap: 'dmis.import' },
      { label: 'ตั้งค่า DMIS', href: '#/dmis/settings', cap: 'admin' },
      { label: 'คู่มือ DMIS', href: '#/dmis/guide', cap: 'view.summary' },
    ] },
  { code: 'AR', title: 'ลูกหนี้ IPD', desc: 'ติดตามลูกหนี้ค่ารักษาผู้ป่วยในและการเก็บเงิน', icon: 'landmark', group: 'เรียกเก็บ/ลูกหนี้', live: false, routes: {} },
  { code: 'CHART', title: 'ติดตามชาร์ต IP', desc: 'ติดตามการส่งชาร์ตผู้ป่วยในให้ทันเวลา', icon: 'clipboard-list', group: 'เรียกเก็บ/ลูกหนี้', live: false, routes: {} },
  { code: 'TLM', title: 'TLM Claim', desc: 'ติดตามการเบิกและเงินชดเชยบริการ Telemedicine', icon: 'stethoscope', group: 'เรียกเก็บ/ลูกหนี้', live: true, routes: { dashboard: '#/tlm', individual: '#/tlm/patients' } },
  { code: 'INST', title: 'อุปกรณ์/อวัยวะเทียม', desc: 'รายการเบิกอุปกรณ์และอวัยวะเทียมพร้อมราคา', icon: 'wrench', group: 'เรียกเก็บ/ลูกหนี้', live: false, routes: {} },
];

const has = (caps, cap) => Array.isArray(caps) && caps.includes(cap);

// Only http(s) links may leave the app; anything else (javascript:, data:, //host) is treated as "not set".
export const isHttpUrl = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);
const legacyOf = (m, urls) => {
  const u = urls && urls[m.code];
  return isHttpUrl(u) ? u : '';
};

// Live routes in display order: key, capability, label suffix.
const ROUTE_KINDS = [
  ['dashboard', 'view.summary', ''],
  ['summary', 'view.reports', ' · สรุป'],
  ['individual', 'view.individual', ' · รายชื่อผู้ป่วย'],
];

export function navFor(caps, legacyUrls = LEGACY_URLS, modules = MODULES) {
  const byGroup = new Map(NAV_GROUPS.map((g) => [g, []]));
  byGroup.get('หน้าหลัก').push({ label: 'หน้าแรก', href: '#/', locked: false });
  for (const m of modules) {
    const list = byGroup.get(m.group);
    if (m.live) {
      for (const [key, cap, suffix] of ROUTE_KINDS) {
        if (m.routes[key]) list.push({ label: m.title + suffix, href: m.routes[key], locked: !has(caps, cap) });
      }
      for (const x of m.extra || []) list.push({ label: x.label, href: x.href, locked: !has(caps, x.cap) });
    } else {
      const url = legacyOf(m, legacyUrls);
      list.push(url
        ? { label: m.title, href: url, external: true, locked: false }
        : { label: m.title, href: '', soon: true, locked: false });
    }
  }
  if (has(caps, 'admin')) {
    byGroup.get('ผู้ดูแลระบบ').push(
      { label: 'จัดการผู้ใช้', href: '#/admin/users', locked: false },
      { label: 'ประวัติการใช้งาน', href: '#/admin/audit', locked: false },
    );
  }
  return NAV_GROUPS.filter((g) => byGroup.get(g).length).map((g) => ({ group: g, items: byGroup.get(g) }));
}

export function searchIndex(caps, legacyUrls = LEGACY_URLS, modules = MODULES) {
  const out = [];
  for (const m of modules) {
    const keywords = [m.code, m.title, m.desc];
    if (m.live) {
      for (const [key, cap, suffix] of ROUTE_KINDS) {
        if (!m.routes[key]) continue;
        out.push({
          label: m.title + suffix,
          href: m.routes[key],
          keywords: key === 'individual' ? [...keywords, 'รายชื่อผู้ป่วย'] : keywords,
          locked: !has(caps, cap),
        });
      }
      for (const x of m.extra || []) out.push({ label: x.label, href: x.href, keywords, locked: !has(caps, x.cap) });
    } else {
      const url = legacyOf(m, legacyUrls);
      out.push(url
        ? { label: m.title, href: url, keywords, external: true }
        : { label: m.title, href: '#/?q=' + m.code, keywords, soon: true });
    }
  }
  if (has(caps, 'admin')) {
    out.push({ label: 'จัดการผู้ใช้', href: '#/admin/users', keywords: ['admin', 'users'] });
    out.push({ label: 'ประวัติการใช้งาน', href: '#/admin/audit', keywords: ['admin', 'audit'] });
  }
  return out;
}
