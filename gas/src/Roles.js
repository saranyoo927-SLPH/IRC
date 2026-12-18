const ROLES = ['VIEWER', 'EXECUTIVE', 'AUDITOR', 'CLAIM_STAFF', 'ADMIN'];

const ROLE_CAPS = {
  PUBLIC: ['view.summary'],
  VIEWER: ['view.summary', 'account', 'view.reports'],
  EXECUTIVE: ['view.summary', 'account', 'view.reports', 'view.individual'],
  AUDITOR: ['view.summary', 'account', 'view.reports', 'view.individual', 'unmask', 'view.hn', 'dmis.cases.edit'],
  CLAIM_STAFF: ['view.summary', 'account', 'view.reports', 'view.individual', 'unmask', 'view.hn', 'dmis.cases.edit',
    'dmis.import', 'inst.price.edit', 'dmis.dnap.individual', 'ar.import', 'ar.edit'],
  ADMIN: ['view.summary', 'account', 'view.reports', 'view.individual', 'unmask', 'view.hn', 'dmis.cases.edit',
    'dmis.import', 'inst.price.edit', 'dmis.dnap.individual', 'ar.import', 'ar.edit', 'admin'],
};

function capsOf_(role) {
  return Object.prototype.hasOwnProperty.call(ROLE_CAPS, role) ? ROLE_CAPS[role].slice() : [];
}

function can_(role, cap) {
  return capsOf_(role).indexOf(cap) !== -1;
}

function requireCap_(ctx, cap) {
  const role = ctx && ctx.role;
  if (can_(role, cap)) return;
  throw apiError_(role === 'PUBLIC' ? 'AUTH_REQUIRED' : 'FORBIDDEN');
}
