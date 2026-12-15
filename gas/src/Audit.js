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
