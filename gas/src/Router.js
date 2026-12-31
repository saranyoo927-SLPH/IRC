const API_CODES_ = ['AUTH_REQUIRED', 'FORBIDDEN', 'LOCKED', 'INVALID_INPUT', 'CONFLICT', 'UPSTREAM_FAILED', 'INTERNAL'];

function actionTable_() {
  return {
    'meta.config': { fn: metaConfig_, cap: 'view.summary' },
    'auth.login': { fn: authLogin_, cap: 'view.summary' },
    'auth.me': { fn: authMe_, cap: 'view.summary' },
    'auth.logout': { fn: authLogout_, cap: 'account' },
    'auth.changePin': { fn: authChangePin_, cap: 'account' },
    'auth.unmask': { fn: authUnmask_, cap: 'unmask' },
    'admin.users.list': { fn: adminUsersList_, cap: 'admin' },
    'admin.users.save': { fn: adminUsersSave_, cap: 'admin' },
    'admin.users.resetPin': { fn: adminUsersResetPin_, cap: 'admin' },
    'admin.audit.list': { fn: adminAuditList_, cap: 'admin' },
    'admin.ai.get': { fn: adminAiGet_, cap: 'admin' },
    'admin.ai.save': { fn: adminAiSave_, cap: 'admin' },
    'admin.ai.test': { fn: adminAiTest_, cap: 'admin' },
    'admin.ai.clear': { fn: adminAiClear_, cap: 'admin' },
    'audit.export': { fn: auditExport_, cap: 'view.reports' },
    'home.summary': { fn: homeSummary_, cap: 'view.summary' },
    'tlm.summary': { fn: tlmSummary_, cap: 'view.summary' },
    'tlm.rows': { fn: tlmRows_, cap: 'view.individual' },
    'ar.cases.get': { fn: arCasesGet_, cap: 'view.individual' },
    'ar.cases.list': { fn: arCasesList_, cap: 'view.individual' },
    'ar.data': { fn: arData_, cap: 'view.summary' },
    'ar.opd.data': { fn: arOpdData_, cap: 'view.summary' },
    'ar.meta': { fn: arMeta_, cap: 'view.reports' },
    'ar.import.begin': { fn: arImportBegin_, cap: 'ar.import' },
    'ar.import.chunk': { fn: arImportChunk_, cap: 'ar.import' },
    'ar.import.preview': { fn: arImportPreview_, cap: 'ar.import' },
    'ar.import.commit': { fn: arImportCommit_, cap: 'ar.import' },
    'ar.import.cancel': { fn: arImportCancel_, cap: 'ar.import' },
    'ar.imports.list': { fn: arImportsList_, cap: 'ar.import' },
    'ar.templates.list': { fn: arTemplatesList_, cap: 'ar.import' },
    'ar.templates.save': { fn: arTemplatesSave_, cap: 'ar.import' },
    'ar.templates.delete': { fn: arTemplatesDelete_, cap: 'admin' },
    'ar.cases.adjust': { fn: arCasesAdjust_, cap: 'ar.edit' },
    'ar.report': { fn: arReport_, cap: 'view.reports' },
    'ar.mapping.save': { fn: arMappingSave_, cap: 'admin' },
    'ar.mappings': { fn: arMappingsList_, cap: 'ar.import' },
    'ct.import.preview': { fn: ctImportPreview_, cap: 'ct.import' },
    'ct.import.commit': { fn: ctImportCommit_, cap: 'ct.import' },
    'ct.summary': { fn: ctSummary_, cap: 'view.reports' },
    'ct.items': { fn: ctItems_, cap: 'view.individual' },
    'ct.settings.get': { fn: ctSettingsGet_, cap: 'admin' },
    'ct.settings.save': { fn: ctSettingsSave_, cap: 'admin' },
    'ct.sync': { fn: ctSyncAction_, cap: 'ct.import' },
    'ar.settings.save': { fn: arSettingsSave_, cap: 'admin' },
    'ar.refs.list': { fn: arRefsList_, cap: 'view.reports' },
    'ar.refs.receive': { fn: arRefsReceive_, cap: 'ar.edit' },
    'ar.refs.unreceive': { fn: arRefsUnreceive_, cap: 'admin' },
    'ar.refs.void': { fn: arRefsVoid_, cap: 'admin' },
    'inst.dashboard': { fn: instDashboard_, cap: 'view.summary' },
    'inst.table': { fn: instTable_, cap: 'view.summary' },
    'inst.search': { fn: instSearch_, cap: 'view.summary' },
    'inst.right': { fn: instRight_, cap: 'view.individual' },
    'inst.analyzeItems': { fn: instAnalyzeItems_, cap: 'view.individual' },
    'inst.analyzeBatch': { fn: instAnalyzeBatch_, cap: 'view.individual' },
    'inst.aiItem': { fn: instAiItem_, cap: 'view.individual' },
    'inst.aiBatch': { fn: instAiBatch_, cap: 'view.individual' },
    'inst.updatePrices': { fn: instUpdatePrices_, cap: 'inst.price.edit' },
    'erp.billing': { fn: billErp_, cap: 'view.summary' },
    'bill.nhso.get': { fn: billNhsoGet_, cap: 'admin' },
    'bill.nhso.preview': { fn: billNhsoPreview_, cap: 'admin' },
    'bill.nhso.save': { fn: billNhsoSave_, cap: 'admin' },
    'bill.nhso.activate': { fn: billNhsoActivate_, cap: 'admin' },
    'bill.nhso.source': { fn: billNhsoSource_, cap: 'admin' },
    'erp.fin': { fn: finErp_, cap: 'view.summary' },
    'erp.fkpi': { fn: fkpiErp_, cap: 'view.summary' },
    'erp.exec': { fn: execErp_, cap: 'view.summary' },
    'erp.ai': { fn: aiErp_, cap: 'view.reports' },
    'help.ask': { fn: helpbotAsk_, cap: 'account' },
    'chart.summary': { fn: chartSummary_, cap: 'view.summary' },
    'chart.patients': { fn: chartPatients_, cap: 'view.individual' },
    'chart.overdue': { fn: chartOverdue_, cap: 'view.individual' },
    'dmis.funds': { fn: dmisFunds_, cap: 'view.summary' },
    'dmis.dashboard': { fn: dmisDashboard_, cap: 'view.summary' },
    'dmis.compare': { fn: dmisCompare_, cap: 'view.summary' },
    'dmis.codes': { fn: dmisCodes_, cap: 'view.summary' },
    'dmis.reps': { fn: dmisRepsList_, cap: 'view.reports' },
    'dmis.items': { fn: dmisItems_, cap: 'view.individual' },
    'dmis.itemNames': { fn: dmisItemNames_, cap: 'view.individual' },
    'dmis.search': { fn: dmisSearch_, cap: 'view.individual' },
    'dmis.cases.list': { fn: dmisCasesList_, cap: 'view.individual' },
    'dmis.cases.update': { fn: dmisCasesUpdate_, cap: 'dmis.cases.edit' },
    'dmis.cases.bulkUpdate': { fn: dmisCasesBulkUpdate_, cap: 'dmis.cases.edit' },
    'dmis.cases.history': { fn: dmisCasesHistory_, cap: 'view.individual' },
    'dmis.assignees': { fn: dmisAssignees_, cap: 'dmis.cases.edit' },
    'dmis.precheck': { fn: dmisPrecheck_, cap: 'dmis.import' },
    'dmis.importBegin': { fn: dmisImportBegin_, cap: 'dmis.import' },
    'dmis.importChunk': { fn: dmisImportChunk_, cap: 'dmis.import' },
    'dmis.importCommit': { fn: dmisImportCommit_, cap: 'dmis.import' },
    'dmis.deleteRep': { fn: dmisDeleteRep_, cap: 'admin' },
    'dmis.imports.list': { fn: dmisImportsList_, cap: 'dmis.import' },
    'dmis.settings.get': { fn: dmisSettingsGet_, cap: 'admin' },
    'dmis.settings.saveFund': { fn: dmisSettingsSaveFund_, cap: 'admin' },
    'dmis.settings.saveCode': { fn: dmisSettingsSaveCode_, cap: 'admin' },
    'dmis.settings.saveHcode': { fn: dmisSettingsSaveHcode_, cap: 'admin' },
    'pp.import.begin': { fn: ppImportBegin_, cap: 'pp.import' },
    'pp.import.chunk': { fn: ppImportChunk_, cap: 'pp.import' },
    'pp.import.preview': { fn: ppImportPreview_, cap: 'pp.import' },
    'pp.import.commit': { fn: ppImportCommit_, cap: 'pp.import' },
    'pp.import.cancel': { fn: ppImportCancel_, cap: 'pp.import' },
    'pp.imports.list': { fn: ppImportsList_, cap: 'pp.import' },
    'pp.dashboard': { fn: ppDashboard_, cap: 'view.summary' },
    'pp.services.list': { fn: ppServicesList_, cap: 'view.individual' },
    'pp.services.get': { fn: ppServicesGet_, cap: 'view.individual' },
    'pp.settings.get': { fn: ppSettingsGet_, cap: 'admin' },
    'pp.ktbMap.save': { fn: ppKtbMapSave_, cap: 'admin' },
    'pp.prices.save': { fn: ppPricesSave_, cap: 'admin' },
    'pp.prices.copyFrom': { fn: ppPricesCopyFrom_, cap: 'admin' },
    'pp.prices.addOfficial': { fn: ppPricesAddOfficial_, cap: 'admin' },
    'pp.counted.save': { fn: ppCountedSave_, cap: 'admin' },
    'pp.sync.run': { fn: ppSyncRunAction_, cap: 'pp.import' },
    'pp.sync.log': { fn: ppSyncLogAction_, cap: 'admin' },
    'pp.work.list': { fn: ppWorkList_, cap: 'view.individual' },
    'pp.work.get': { fn: ppWorkGet_, cap: 'view.individual' },
    'pp.work.update': { fn: ppWorkUpdate_, cap: 'pp.cases.edit' },
    'pp.work.bulkUpdate': { fn: ppWorkBulkUpdate_, cap: 'pp.cases.edit' },
    'pp.work.assignees': { fn: ppWorkAssignees_, cap: 'pp.cases.edit' },
    'pp.verify.save': { fn: ppVerifySave_, cap: 'pp.verify' },
    'pp.verify.revoke': { fn: ppVerifyRevoke_, cap: 'pp.verify' },
    'pp.patterns.promote': { fn: ppPatternsPromote_, cap: 'admin' },
    'pp.patterns.setActive': { fn: ppPatternsSetActive_, cap: 'admin' },
  };
}

function metaConfig_(params, ctx, svc) {
  const today = svc.clock.today();
  const fy = fyOfYmd_(today);
  return { hospital: CONFIG.HOSPITAL_NAME, today: today, currentFy: fy, fyOptions: fyOptions_(fy), helpbot: helpbotPublicConfig_(svc) };
}

function errorResponse_(code, message) {
  return { ok: false, error: { code: code, message: message } };
}

function handle_(req, svc, table) {
  const actions = table || actionTable_();
  if (!req || typeof req !== 'object' || Array.isArray(req) || typeof req.action !== 'string') {
    return errorResponse_('INVALID_INPUT', ERROR_MESSAGES.INVALID_INPUT);
  }
  const action = req.action;
  if (!Object.prototype.hasOwnProperty.call(actions, action)) {
    return errorResponse_('INVALID_INPUT', 'ไม่รู้จักคำสั่ง');
  }
  try {
    const def = actions[action];
    const ctx = resolveSession_(svc, req.token);
    requireCap_(ctx, def.cap);
    const params = Object.create(null);
    Object.keys(req).forEach(function (k) { if (k !== 'action' && k !== 'token' && k !== '__proto__') params[k] = req[k]; });
    const data = def.fn(params, ctx, svc);
    return { ok: true, data: data, meta: { masked: !ctx.unmasked, cachedAt: ctx.cachedAt || null, unmaskUntil: ctx.unmaskUntil } };
  } catch (e) {
    if (isApiError_(e) && API_CODES_.indexOf(e.apiCode) !== -1) return errorResponse_(e.apiCode, e.apiMessage);
    if (!isApiError_(e)) console.error('INTERNAL', action, e && e.name);
    return errorResponse_('INTERNAL', ERROR_MESSAGES.INTERNAL);
  }
}
