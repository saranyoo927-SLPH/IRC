import { LEGACY_URLS } from './config.js';
import { HELP_PARENT, HELP_GROUP, HELP_HUB, HELP_TOPICS, helpTopic } from './help/menu.js';

// Admin is the bottom group (admins only), below the manual.
export const NAV_GROUPS = ['หน้าหลัก', 'ภาพรวม', 'รายได้-การเงิน', 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', 'ระบบติดตาม Chart IP', 'ระบบติดตาม CT Scan',
  'ระบบงานอุปกรณ์และอวัยวะเทียม', 'ยุทธศาสตร์', HELP_GROUP, 'ผู้ดูแลระบบ'];

// The AR group: three parent rows (IPD, one OPD block shared by all five OPD registers, settings).
const AR_SUB_IPD = { label: 'ลูกหนี้ IPD', icon: 'bed' };
const AR_SUB_OPD = { label: 'ลูกหนี้ OPD', icon: 'stethoscope' };
const AR_SUB_SET = { label: 'การตั้งค่าลูกหนี้', icon: 'settings' };

// Words reserved for search: 'ลูกหนี้' only in AR and AROPD, 'tlm' only in TLM (code, title, desc).
// sub: the module's menu items sit under one collapsible parent row (modules with the same sub.label share it).
// An extra with its own sub sits under that parent row instead (AROPD: the settings row);
// a parent row gathers consecutive items, so keep each row's extras together.
// short: child labels inside that submenu, by route kind. planned: children not built yet (shown as "ยังไม่เปิด").
// section: a heading inside the submenu above the children that share it (by route kind; an extra has its own
// short and section), so a long submenu reads as blocks.
// An extra with tail: true goes to the bottom of its group, below every other module there and outside any
// submenu (help and settings pages).
// cardOn: the module has no sidebar entry; its pages open from cards on that page. They stay in navFor as hidden
// items, so the crumb still names them and the sidebar opens the submenu holding that page while on them.
export const MODULES = [
  { code: 'EXEC', title: 'ภาพรวมผู้บริหาร', desc: 'รายได้รวมและความคืบหน้าเทียบแผนของโรงพยาบาล', icon: 'layout-dashboard', group: 'ภาพรวม', live: true, routes: { dashboard: '#/exec' } },
  { code: 'BILL', title: 'รายงานการเรียกเก็บชดเชยค่าบริการทางการแพทย์', desc: 'ยอดเรียกเก็บและเงินชดเชยจาก สปสช. แยกตามกองทุน', icon: 'receipt', group: 'รายได้-การเงิน', live: true, routes: { dashboard: '#/bill' },
    sub: { label: 'Claim Center', icon: 'money-growth' },
    extra: [
      { label: 'ตารางรายกองทุน', href: '#/bill/detail', cap: 'view.summary', icon: 'list-checks' },
      { label: 'รายงานผู้บริหาร (AI/Word)', href: '#/bill/report', cap: 'view.reports', icon: 'file-text' },
    ] },
  // The finance group reads Claim Center, Seamless For DMIS, then การเงินการคลัง (FIN and FKPI).
  { code: 'DMIS', title: 'Seamless For DMIS', desc: 'ติดตามไฟล์ REP และเงินชดเชยรายกองทุนจาก DMIS', icon: 'file-check', group: 'รายได้-การเงิน', live: true,
    routes: { dashboard: '#/dmis', summary: '#/dmis/OVERVIEW/summary', individual: '#/dmis/OVERVIEW/items' },
    sub: { label: 'Seamless For DMIS', icon: 'insurance-clipboard' },
    // The guide and settings stay inside the DMIS submenu: the group is shared with Claim Center and FIN.
    extra: [
      { label: 'ติดตามรายการไม่ชดเชย', href: '#/dmis/cases', cap: 'view.individual', icon: 'list-checks' },
      { label: 'เปรียบเทียบปีงบ', href: '#/dmis/compare', cap: 'view.summary', icon: 'line-chart' },
      { label: 'นำเข้าไฟล์ REP', href: '#/dmis/import', cap: 'dmis.import', icon: 'upload' },
      { label: 'คู่มือ DMIS', href: '#/dmis/guide', cap: 'view.summary', icon: 'book-open' },
      { label: 'ตั้งค่า DMIS', href: '#/dmis/settings', cap: 'admin', icon: 'settings' },
    ] },
  { code: 'PP', title: 'PP Claim', desc: 'ตรวจเงินชดเชยบริการส่งเสริมสุขภาพและป้องกันโรค (PP Fee Schedule) จาก Statement รายบริการ',
    icon: 'heart-pulse', group: 'รายได้-การเงิน', live: true, routes: { dashboard: '#/pp' },
    sub: { label: 'PP Claim', icon: 'people-care' },
    extra: [
      { label: 'ศูนย์งานที่ต้องดำเนินการ', href: '#/pp/work', cap: 'view.individual', icon: 'list-checks' },
      { label: 'ตรวจรายกองทุน/รายคน', href: '#/pp/audit', cap: 'view.individual', icon: 'search' },
      { label: 'ตั้งค่า PP Claim', href: '#/pp/settings', cap: 'admin', icon: 'settings' },
    ] },
  { code: 'FIN', title: 'การเงินการคลัง', desc: 'รายรับ รายจ่าย และแผนการเงินการคลังประจำปี', icon: 'wallet', group: 'รายได้-การเงิน', live: true, routes: { dashboard: '#/fin' },
    sub: { label: 'การเงินการคลัง', icon: 'coins-sprout' }, short: { dashboard: 'แผนเงินบำรุง' },
    extra: [{ label: 'PlanFin', href: '#/fin/planfin', cap: 'view.summary', icon: 'line-chart' }] },
  // TPS, Risk Score and Unit Cost share the FIN submenu, after its own pages.
  { code: 'FKPI', title: 'ตัวชี้วัดการเงิน', desc: 'คะแนน TPS, Risk Score และต้นทุนต่อหน่วย', icon: 'gauge', group: 'รายได้-การเงิน', live: true, routes: { dashboard: '#/fkpi' },
    sub: { label: 'การเงินการคลัง', icon: 'coins-sprout' }, short: { dashboard: 'TPS' },
    extra: [{ label: 'Risk Score', href: '#/fkpi/risk', cap: 'view.summary', icon: 'shield-check' },
      { label: 'Unit Cost', href: '#/fkpi/unitcost', cap: 'view.summary', icon: 'calculator' }] },
  { code: 'STRAT', title: 'แผนยุทธศาสตร์', desc: 'ตัวชี้วัด KPI และการใช้งบตามแผนยุทธศาสตร์', icon: 'target', group: 'ยุทธศาสตร์', live: true, routes: { dashboard: '#/strat' },
    sub: { label: 'KPI ยุทธศาสตร์', icon: 'target' }, short: { dashboard: 'KPI' },
    extra: [{ label: 'แผนงบ/โครงการ', href: '#/strat/budget', cap: 'view.summary', icon: 'folder' }] },
  { code: 'AR', title: 'ลูกหนี้ผู้ป่วยใน (IPD)', desc: 'ลูกหนี้ค่ารักษาพยาบาลผู้ป่วยในทุกสิทธิ การตั้งหนี้ REP และการรับเงิน', icon: 'landmark', group: 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', live: true, routes: { dashboard: '#/ar' },
    sub: AR_SUB_IPD,
    // label: the crumb and search name; short: the name in the menu, under its parent row (and section heading).
    extra: [
      { label: 'ทะเบียน IPD', short: 'ทะเบียนลูกหนี้', href: '#/ar/IPD/cases', cap: 'view.individual', icon: 'list-checks' },
      { label: 'นำเข้าข้อมูลตั้งหนี้', href: '#/ar/IPD/setup', cap: 'ar.import', icon: 'upload' },
      { label: 'นำเข้า REP/Statement', href: '#/ar/IPD/rep', cap: 'ar.import', icon: 'file-check' },
      { label: 'รับเงิน/ตัดลูกหนี้', href: '#/ar/IPD/receipts', cap: 'view.reports', icon: 'receipt' },
      { label: 'รายงานลูกหนี้', href: '#/ar/IPD/reports', cap: 'view.reports', icon: 'line-chart' },
    ] },
  // The OPD registers share the AR group; the settings row after them holds the IPD settings page too.
  { code: 'AROPD', title: 'ลูกหนี้ผู้ป่วยนอก (OPD)', desc: 'ลูกหนี้ค่ารักษาพยาบาลผู้ป่วยนอก 5 ทะเบียน การตั้งหนี้ REP และการรับเงิน', icon: 'stethoscope', group: 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', live: true, routes: { dashboard: '#/ar/OPD' },
    sub: AR_SUB_OPD,
    extra: [
      // the import hub opens the OPD row for now; when PP comes in, this one line moves to a group between the modules
      { label: 'ศูนย์นำเข้าไฟล์', short: 'ศูนย์นำเข้าไฟล์', href: '#/import', cap: 'ar.import', icon: 'upload' },
      { label: 'ทะเบียน OPD', short: 'ทะเบียนลูกหนี้', href: '#/ar/OPD_UC/cases', cap: 'view.individual', icon: 'list-checks' },
      { label: 'นำเข้าตั้งหนี้ OPD', short: 'นำเข้าข้อมูลตั้งหนี้', href: '#/ar/OPD/setup', cap: 'ar.import', icon: 'upload' },
      { label: 'นำเข้า REP OPD', short: 'นำเข้า REP', href: '#/ar/OPD_UC/rep', cap: 'ar.import', icon: 'file-check' },
      { label: 'รับเงิน OPD', short: 'รับเงิน', href: '#/ar/OPD_UC/receipts', cap: 'view.reports', icon: 'receipt' },
      { label: 'รายงาน OPD', short: 'รายงานลูกหนี้', href: '#/ar/OPD_UC/reports', cap: 'view.reports', icon: 'line-chart' },
      { label: 'ตั้งค่าลูกหนี้ IPD', short: 'ผู้ป่วยใน (IPD)', sub: AR_SUB_SET, href: '#/ar/IPD/settings', cap: 'admin', icon: 'settings' },
      { label: 'ตั้งค่าลูกหนี้ OPD', short: 'ผู้ป่วยนอก (OPD)', sub: AR_SUB_SET, href: '#/ar/OPD_UC/settings', cap: 'admin', icon: 'settings' },
    ] },
  { code: 'CHART', title: 'ติดตามชาร์ต IP', desc: 'ติดตามการส่งชาร์ตผู้ป่วยในให้ทันเวลา', icon: 'clipboard-list', group: 'ระบบติดตาม Chart IP', live: true,
    routes: { dashboard: '#/chart', individual: '#/chart/patients' }, sub: { label: 'ติดตามชาร์ต IP', icon: 'clipboard-list' },
    extra: [{ label: 'รายงานส่งกลุ่ม LINE', href: '#/chart/report', cap: 'view.individual', icon: 'message-square' }] },
  { code: 'CT', title: 'ติดตาม CT Scan', desc: 'ต้นทุน CT เทียบเงินชดเชย และรายที่ยังรอเงิน', icon: 'activity', group: 'ระบบติดตาม CT Scan', live: true,
    routes: { summary: '#/ct', individual: '#/ct/items' }, short: { summary: 'แดชบอร์ด', individual: 'รายการ CT' },
    sub: { label: 'ติดตาม CT Scan', icon: 'activity' },
    extra: [
      { label: 'นำเข้าข้อมูล CT', href: '#/ct/import', cap: 'ct.import', icon: 'upload' },
      { label: 'ตั้งค่า CT', href: '#/ct/settings', cap: 'admin', icon: 'settings' },
    ] },
  { code: 'TLM', title: 'รักษาธาลัสซีเมีย', desc: 'ติดตามการเบิกและเงินชดเชยการรักษาผู้ป่วยธาลัสซีเมีย', icon: 'stethoscope', group: 'รายได้-การเงิน', live: true,
    routes: { dashboard: '#/tlm', individual: '#/tlm/patients' }, cardOn: '#/dmis',
    // Screening is paid through the DMIS thalassemia fund, so it opens that fund's REP dashboard.
    extra: [{ label: 'คัดกรองธาลัสซีเมีย', href: '#/dmis/DTDT/dashboard', cap: 'view.summary', icon: 'test-tube' }] },
  { code: 'INST', title: 'อุปกรณ์/อวัยวะเทียม', desc: 'รายการเบิกอุปกรณ์และอวัยวะเทียมพร้อมราคา', icon: 'wrench', group: 'ระบบงานอุปกรณ์และอวัยวะเทียม', live: true, routes: { dashboard: '#/inst' },
    sub: { label: 'อุปกรณ์/อวัยวะเทียม', icon: 'wrench' },
    extra: [
      { label: 'ประมาณราคาตามสิทธิ', href: '#/inst/calc', cap: 'view.summary', icon: 'calculator' },
      { label: 'ตารางอ้างอิงราคา', href: '#/inst/table', cap: 'view.summary', icon: 'table' },
      { label: 'วิเคราะห์ Excel รายคน', href: '#/inst/verify', cap: 'view.individual', icon: 'file-search' },
      { label: 'ตรวจกลุ่มรายเดือน', href: '#/inst/audit', cap: 'view.individual', icon: 'shield-check' },
      { label: 'รายงานการใช้อุปกรณ์', href: '#/inst/report', cap: 'view.reports', icon: 'bar-chart-3' },
      { label: 'ซิงก์ราคาตามประกาศ', href: '#/inst/sync', cap: 'inst.price.edit', icon: 'refresh-cw' },
    ] },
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
  ['dashboard', 'view.summary', '', 'แดชบอร์ด'],
  ['summary', 'view.reports', ' · สรุป', 'สรุป'],
  ['individual', 'view.individual', ' · รายชื่อผู้ป่วย', 'รายชื่อผู้ป่วย'],
];

export function navFor(caps, legacyUrls = LEGACY_URLS, modules = MODULES) {
  const byGroup = new Map(NAV_GROUPS.map((g) => [g, []]));
  const tails = new Map(NAV_GROUPS.map((g) => [g, []]));
  byGroup.get('หน้าหลัก').push({ label: 'หน้าแรก', href: '#/', locked: false, icon: 'home' });
  for (const m of modules) {
    const list = byGroup.get(m.group);
    // Items keep their full label (crumb, search); inside a submenu the menu shows `short` under `parent`,
    // below the heading of its `section` when it has one.
    const child = (item, short, section, sub = m.sub) => (m.cardOn ? { ...item, hidden: true, cardOn: m.cardOn }
      : sub ? { ...item, parent: sub.label, parentIcon: sub.icon, short, ...(section ? { section } : {}) } : item);
    if (m.live) {
      for (const [key, cap, suffix, short] of ROUTE_KINDS) {
        if (m.routes[key]) list.push(child({ label: m.title + suffix, href: m.routes[key], locked: !has(caps, cap), icon: m.icon }, (m.short && m.short[key]) || short, m.section && m.section[key]));
      }
      for (const x of m.extra || []) {
        const item = { label: x.label, href: x.href, locked: !has(caps, x.cap), icon: x.icon };
        if (x.tail) tails.get(m.group).push(item);
        else list.push(child(item, x.short || x.label, x.section, x.sub || m.sub));
      }
    } else {
      const url = legacyOf(m, legacyUrls);
      list.push(child(url
        ? { label: m.title, href: url, external: true, locked: false, icon: m.icon }
        : { label: m.title, href: '', soon: true, locked: false, icon: m.icon }, m.title));
    }
    for (const p of m.planned || []) list.push(child({ label: p.label, href: '', soon: true, locked: false, icon: p.icon || m.icon }, p.short || p.label));
  }
  for (const [g, items] of tails) byGroup.get(g).push(...items);
  if (has(caps, 'admin')) {
    byGroup.get('ผู้ดูแลระบบ').push(
      { label: 'จัดการผู้ใช้', href: '#/admin/users', locked: false, icon: 'users' },
      { label: 'ประวัติการใช้งาน', href: '#/admin/audit', locked: false, icon: 'history' },
      { label: 'ตั้งค่า AI', href: '#/admin/ai', locked: false, icon: 'settings' },
    );
  }
  // The manual: the hub, then one entry per topic, all under one parent row.
  const helpItem = { parent: HELP_PARENT.label, parentIcon: HELP_PARENT.icon };
  byGroup.get(HELP_GROUP).push({ label: HELP_HUB.title, short: HELP_HUB.title, href: HELP_HUB.href, locked: false, icon: HELP_HUB.icon, ...helpItem },
    ...HELP_TOPICS.map((t) => ({ label: t.label, short: t.title, href: t.href, locked: !has(caps, t.cap), icon: t.icon, ...helpItem })));
  return NAV_GROUPS.filter((g) => byGroup.get(g).length).map((g) => ({ group: g, items: byGroup.get(g) }));
}

export function searchIndex(caps, legacyUrls = LEGACY_URLS, modules = MODULES) {
  const out = [];
  for (const m of modules) {
    // The submenu names are what the sidebar shows (e.g. Claim Center), so search finds the module by them too.
    const subs = [...new Set([m.sub, ...(m.extra || []).map((x) => x.sub)].filter(Boolean).map((s) => s.label))];
    const keywords = [m.code, m.title, m.desc, ...subs];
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
    out.push({ label: 'ตั้งค่า AI', href: '#/admin/ai', keywords: ['admin', 'ai', 'gemini', 'IRIS', 'คีย์'] });
  }
  out.push({ label: HELP_HUB.title, href: HELP_HUB.href, keywords: ['คู่มือ', 'วิธีใช้', HELP_HUB.title], locked: false });
  for (const t of HELP_TOPICS) out.push({ label: t.label, href: t.href, keywords: ['คู่มือ', 'วิธีใช้', t.title, ...t.pages], locked: !has(caps, t.cap) });
  return out;
}

// Capability a menu page needs, by its hash (query ignored); null when the page is not in the menu.
export function capOf(href, modules = MODULES) {
  if (typeof href !== 'string') return null;
  const path = href.split('?')[0];
  if (path === '#/' || path === '#/login' || path === HELP_HUB.href) return 'view.summary';
  if (path === '#/account') return 'account';
  if (path === '#/admin' || path.startsWith('#/admin/')) return 'admin';
  if (path.startsWith('#/help/')) return helpTopic(path.slice('#/help/'.length))?.cap ?? null;
  for (const m of modules) {
    if (!m.live) continue;
    for (const [key, cap] of ROUTE_KINDS) if (m.routes[key] === path) return cap;
    const x = (m.extra || []).find((e) => e.href === path);
    if (x) return x.cap;
  }
  return null;
}

// Pages that exist but have no menu entry.
const EXTRA_TITLES = { '#/login': 'เข้าสู่ระบบ', '#/account': 'บัญชีของฉัน' };

// Pages with a parameter in the path and no menu entry of their own: [pattern, group, title from the match].
// A menu entry with the exact path (e.g. #/dmis/OVERVIEW/summary) still wins.
const DMIS_FUND_PAGES = { dashboard: 'แดชบอร์ด', summary: 'Summary', items: 'รายบุคคล' };
const PATTERN_TITLES = [
  [/^#\/dmis\/(OVERVIEW|[A-Z]{2,8})\/(dashboard|summary|items)$/, 'รายได้-การเงิน',
    (m) => `${DMIS_FUND_PAGES[m[2]]} · ${m[1] === 'OVERVIEW' ? 'ภาพรวม' : m[1]}`],
];

// Every OPD register shares one menu block: setup pages are matched as the all-registers setup page, other pages as the
// OPD_UC page; the old #/ar/settings path is the IPD settings page, so it opens the settings row, not the IPD row.
export const menuHashFor = (hash) => (typeof hash === 'string'
  ? hash.replace(/^#\/ar\/OPD_(?:UC|OFC|LGO|SSS|OTH)\/setup(?=$|\?)/, '#/ar/OPD/setup')
    .replace(/^#\/ar\/OPD_(?:OFC|LGO|SSS|OTH)\//, '#/ar/OPD_UC/')
    .replace(/^#\/ar\/settings(?=$|\?)/, '#/ar/IPD/settings') : '');

// Group and label of the menu item for a location hash; empty strings when the page is not in the menu.
export function pageTitleFor(hash, groups) {
  const bare = String(hash ?? '').split('?')[0];
  const path = bare === '' || bare === '#' ? '#/' : bare;
  if (path.startsWith('#/')) {
    for (const g of groups || []) {
      const hit = g.items.find((i) => !i.soon && !i.external && i.href === path);
      if (hit) return { group: g.group, title: hit.label };
    }
    if (Object.hasOwn(EXTRA_TITLES, path)) return { group: '', title: EXTRA_TITLES[path] };
    for (const [re, group, title] of PATTERN_TITLES) {
      const m = re.exec(path);
      if (m) return { group, title: title(m) };
    }
  }
  return { group: '', title: '' };
}

// A collapsed sidebar shows icons only, so it is allowed only when the icon library actually loaded.
export const shouldCollapse = (remembered, hasIcons) => !!remembered && !!hasIcons;

const K_COLLAPSED = 'irc.sideCollapsed';

// Sidebar collapsed flag. Storage may be missing or throw (private mode): then it is simply not remembered.
export function readCollapsed(storage) {
  try { return storage?.getItem(K_COLLAPSED) === '1'; } catch { return false; }
}
export function writeCollapsed(storage, on) {
  try {
    if (on) storage?.setItem(K_COLLAPSED, '1');
    else storage?.removeItem(K_COLLAPSED);
  } catch { /* not remembered */ }
}
