import { ROLES, roleLabel } from '../auth-ui.js';

// Copy of ROLE_CAPS in gas/src/Roles.js (a test keeps them equal); used only to say who can open a page.
export const ROLE_CAPS = {
  PUBLIC: ['view.summary'],
  VIEWER: ['view.summary', 'account', 'view.reports'],
  EXECUTIVE: ['view.summary', 'account', 'view.reports', 'view.individual'],
  AUDITOR: ['view.summary', 'account', 'view.reports', 'view.individual', 'unmask', 'view.hn', 'dmis.cases.edit', 'pp.cases.edit'],
  CLAIM_STAFF: ['view.summary', 'account', 'view.reports', 'view.individual', 'unmask', 'view.hn', 'dmis.cases.edit',
    'dmis.import', 'inst.price.edit', 'dmis.dnap.individual', 'ar.import', 'ar.edit', 'pp.cases.edit', 'pp.verify', 'pp.import', 'ct.import'],
  ADMIN: ['view.summary', 'account', 'view.reports', 'view.individual', 'unmask', 'view.hn', 'dmis.cases.edit',
    'dmis.import', 'inst.price.edit', 'dmis.dnap.individual', 'ar.import', 'ar.edit', 'pp.cases.edit', 'pp.verify', 'pp.import', 'ct.import', 'admin'],
};

export const rolesWith = (cap) => ROLES.filter((r) => ROLE_CAPS[r].includes(cap));

export function whoCanOpen(cap) {
  if (typeof cap !== 'string') return '';
  if (ROLE_CAPS.PUBLIC.includes(cap)) return 'ทุกคน ไม่ต้องเข้าสู่ระบบ';
  return rolesWith(cap).map(roleLabel).join(', ');
}
