function audit_(svc, ctx, action, module, target, detail) {
  svc.store('core').append('AUDIT', [{
    ts: svc.clock.nowIso(),
    username: ctx && ctx.user ? ctx.user.username : '-',
    role: ctx ? ctx.role : 'PUBLIC',
    action: action,
    module: module,
    target: target,
    detail: JSON.stringify(detail || {}),
  }]);
}

function auditExport_(params, ctx, svc) {
  const mod = params && params.module;
  const rowCount = params && params.rowCount;
  // module is a short code (tlm, dmis.rep ...), never free text that could carry a name or ID into AUDIT.
  if (typeof mod !== 'string' || !/^[a-z][a-z0-9._-]{0,31}$/.test(mod)) throw apiError_('INVALID_INPUT');
  if (typeof rowCount !== 'number' || !Number.isInteger(rowCount) || rowCount < 0) throw apiError_('INVALID_INPUT');
  // The client's masked flag can only add the unmasked label; an unmasked session is always logged as such.
  const action = (params.masked === false || (ctx && ctx.unmasked)) ? 'export.unmasked' : 'export';
  audit_(svc, ctx, action, mod, '-', { rowCount: rowCount });
  return {};
}
