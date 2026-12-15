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
  if (typeof mod !== 'string' || mod.length < 1 || mod.length > 32) throw apiError_('INVALID_INPUT');
  if (typeof rowCount !== 'number' || !Number.isInteger(rowCount) || rowCount < 0) throw apiError_('INVALID_INPUT');
  const action = params.masked === false ? 'export.unmasked' : 'export';
  audit_(svc, ctx, action, mod, '-', { rowCount: rowCount });
  return {};
}
