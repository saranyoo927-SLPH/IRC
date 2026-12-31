const CONFIG = {
  VERSION: '1.0.0',
  HOSPITAL_NAME: 'รพ.เสลภูมิ',
  FIRST_FY: 2569, // earliest fiscal year offered in the year filter
  TIMEZONE: 'Asia/Bangkok',
  SESSION_TTL_SEC: 21600,
  SESSION_RECHECK_SEC: 300,
  UNMASK_TTL_SEC: 900,
  LOCK_AFTER_FAILS: 5,
  LOCK_MINUTES: 15,
  UPSTREAM_TTL_SEC: 300,
  CACHE_CHUNK_CHARS: 30000,
  PIN_RE: /^\d{6,12}$/,
  USERNAME_RE: /^[a-z0-9][a-z0-9._-]{2,31}$/,
  DMIS_HCODE: '11069',
  DMIS_CHUNK_MAX: 500,
  DMIS_MAX_ROWS: 20000,
  DMIS_IMPORT_IDLE_SEC: 600,
  DMIS_CELL_WARN: 8000000,
  DMIS_CELL_LIMIT: 10000000,
  DMIS_CACHE_TTL_SEC: 600,
  DMIS_PAGE_SIZE: 100,
  DMIS_ITEM_NAMES_MAX: 500,
  AR_CHUNK_MAX: 500,
  AR_MAX_ROWS: 30000,
  AR_MIGRATE_MAX_ROWS: 60000, // the one-time move of a whole register (the UC sheet holds about 40,000 rows)
  AR_WRITE_ROWS: 5000, // rows per setValues of the register move
  AR_IMPORT_IDLE_SEC: 600,
  AR_CELL_WARN: 8000000,
  AR_CELL_LIMIT: 10000000,
  AR_CACHE_TTL_SEC: 600,
  AR_PAGE_SIZE: 100,
  PP_SYNC_LEASE_MS: 480000,
  PP_SYNC_BUDGET_MS: 240000,
  PP_PAGE_SIZE: 100,
  PP_CACHE_MAX_CHARS: 1000000, // a result sheet bigger than this as JSON (about 34 cache chunks) is not cached
  PP_CELL_LIMIT: 10000000, // a spreadsheet's cell limit: a sync slot that would pass it is refused
  PP_NOTE_MAX: 500,
  PP_BULK_MAX: 5000,
  PP_PATTERN_MIN_CASES: 3,
  PP_PREV_FY_UNTIL_MMDD: '03-31',
  PP_NIGHTLY_HOURS: [2, 3],
  PP_NIGHTLY_WAITS_MS: [5000, 15000], // the waits before the 2nd and 3rd try of a small nightly step
  PP_NIGHTLY_RESYNC_WAIT_MS: 15000,
  PP_NIGHTLY_RESYNC_UNTIL_MS: 120000, // no second sync starts later than this: Apps Script stops a run at 6 minutes
  CT_NIGHTLY_HOURS: [4],
  CT_PAGE_SIZE: 100,
  CT_MAX_ROWS: 20000,
  PP_DATA_CELL_LIMIT: 10000000, // IRC-PP-DATA: an import write that would pass it is refused
  PP_IMPORT_MAX_ROWS: 30000,
  PP_IMPORT_CHUNK_MAX: 500,
  PP_STAGE_MAX_AGE_MS: 86400000,
  PP_WINDOW_DAYS: 120,
  PP_KTB_WAIT_DAYS: 180,
  PP_KTB_STALE_DAYS: 31,
};

const SCHEMA = {
  core: {
    USERS: ['username', 'display_name', 'role', 'pin_hash', 'salt', 'active', 'failed_count', 'locked_until', 'created_at'],
    AUDIT: ['ts', 'username', 'role', 'action', 'module', 'target', 'detail'],
    SETTINGS: ['key', 'value', 'updated_at', 'updated_by'],
  },
  dmis: {
    REPS: ['rep_no', 'fund', 'period', 'rep_date', 'fy', 'rep_month', 'hcode', 'normal_claim_n', 'normal_claim', 'normal_pay_n', 'normal_pay', 'normal_deny_n', 'normal_deny', 'appeal_orig_claim_n', 'appeal_orig_claim', 'appeal_orig_pay_n', 'appeal_orig_pay', 'appeal_new_claim_n', 'appeal_new_claim', 'appeal_new_pay_n', 'appeal_new_pay', 'appeal_add_n', 'appeal_add', 'appeal_recall_n', 'appeal_recall', 'row_count', 'file_name', 'state', 'import_id', 'imported_at', 'imported_by', 'chunks_done', 'rows_received'],
    CASES: ['case_key', 'case_id', 'fund', 'pid', 'name', 'right', 'service_date', 'item', 'claim_amount', 'first_rep', 'first_rep_date', 'first_code', 'last_rep', 'last_rep_date', 'last_code', 'resubmit_count', 'derived_state', 'deny_rep_dates', 'trans_ids', 'manual_state', 'manual_state_at', 'manual_by', 'assignee', 'note', 'recovered_amount', 'paid_rep', 'paid_rep_date', 'deadline_date', 'state', 'failed_n', 'updated_at'],
    CASE_LOG: ['ts', 'case_key', 'case_id', 'username', 'from_state', 'to_state', 'note', 'source'],
    DENY_CODES: ['code', 'fund', 'description', 'fixable', 'first_seen_rep', 'updated_by'],
    FUNDS: ['code', 'name_th', 'description', 'icon', 'deadline_days', 'assignee', 'sort', 'active'],
    AGG: ['rep_no', 'fund', 'fy', 'rep_month', 'dimension', 'key', 'n', 'claim', 'pay', 'deny'],
    IMPORTS: ['import_id', 'username', 'started_at', 'finished_at', 'files', 'result', 'rep_no', 'fund', 'row_count'],
  },
  ar: {
    CASES: ['case_key', 'case_id', 'an', 'hn', 'name', 'admit_date', 'disch_date', 'right_name', 'origin_right', 'kind', 'setup_amount', 'gross_amount', 'adj_amount', 'comp', 'refs', 'received_date', 'receipt_no', 'source', 'import_id', 'note', 'created_at', 'updated_at'],
    RESULTS: ['case_key', 'ref', 'payer', 'comp', 'import_id', 'created_at', 'void'],
    REFS: ['ref', 'payer', 'n_cases', 'total_comp', 'received_date', 'receipt_no', 'voucher_no', 'note', 'updated_at', 'updated_by'],
    LOG: ['ts', 'username', 'case_key', 'action', 'field', 'before', 'after', 'amount', 'right', 'ref', 'reason'],
    MAPPING: ['right_name', 'group', 'ar_account', 'rev_account'],
    TEMPLATES: ['name', 'payer', 'signature', 'spec', 'updated_at', 'updated_by'],
    IMPORTS: ['import_id', 'kind', 'username', 'started_at', 'finished_at', 'file_names', 'row_count', 'rows_received', 'chunks_done', 'state', 'meta', 'result'],
    STAGE: ['import_id', 'seq', 'i', 'data'],
    SETTINGS: ['key', 'value', 'updated_at', 'updated_by'],
  },
  pp: {
    SETTINGS: ['key', 'value', 'updated_at', 'updated_by'],
    PRICES: ['fy', 'code', 'category', 'name', 'rate', 'unit', 'source', 'evidence', 'updated_at', 'updated_by'],
    CASES: ['case_key', 'case_id', 'fy', 'anchor_kind', 'exc_type', 'fund', 'month', 'service_label', 'svc_keys', 'manual_state', 'assignee', 'note', 'open', 'first_seen_run', 'last_seen_run', 'updated_at', 'updated_by'],
    CASE_LOG: ['ts', 'case_key', 'case_id', 'username', 'from_state', 'to_state', 'note', 'source'],
    VERIFY: ['verify_id', 'fy', 'stm_key', 'alloc_json', 'note', 'status', 'by', 'at', 'revoked_by', 'revoked_at', 'revoke_note'],
    KTB_MAP: ['item', 'ppfs_code', 'active', 'updated_at', 'updated_by'],
    PATTERNS: ['pattern_id', 'fy', 'components_json', 'total', 'cases_n', 'active', 'promoted_by', 'promoted_at'],
    // tabs_read: how many FYs of IRC-PP-DATA the run read; tabs_skipped stays blank. Both are named after the Sheets tabs
    // the sync read before PR #61; a sheet keeps its header, so the names stay.
    SYNC_LOG: ['run_id', 'fy', 'trigger', 'by', 'started_at', 'finished_at', 'status', 'slot', 'svc_rows', 'stm_rows', 'tabs_read', 'tabs_skipped', 'warnings', 'ms'],
    IMPORTS: ['import_id', 'kind', 'state', 'fys', 'file_names', 'ranges', 'date_from', 'date_to', 'rows_in', 'rows_added', 'rows_replaced', 'rows_dup', 'pp_sum', 'chunks', 'by', 'began_at', 'committed_at', 'result'],
  },
  // IRC-PP-DATA: VISITS_<fy>_<A|B> and STMROWS_<fy>_<A|B> are made on demand (PP_VISIT_COLUMNS / PP_STMROW_COLUMNS).
  ppdata: {
    STAGE: ['import_id', 'i', 'data'],
  },
  ct: {
    ORDERS: ['type', 'ep_key', 'hn', 'ct_date', 'ct_time', 'ct_order', 'qty', 'price', 'billed', 'right_name', 'import_id'],
    LEGACY: ['ep_key', 'comp', 'total', 'import_id'],
    EPISODES: ['ep_key', 'type', 'ar_reg', 'ar_found', 'has_rep', 'comp', 'total', 'match', 'synced_at'],
    RIGHTS: ['right_name', 'main_right', 'billing', 'updated_at', 'updated_by'],
    COSTS: ['ct_order', 'cost', 'from_date', 'updated_at', 'updated_by'],
    IMPORTS: ['import_id', 'username', 'started_at', 'finished_at', 'file_names', 'kind', 'row_count', 'range', 'result'],
    SYNC: ['key', 'value'],
  },
  // IRC-BILL: Claim Center figures pulled from the NHSO sites (BillNhsoStore.js). FUNDMAP and SOURCES: the last row wins.
  bill: {
    SMT: ['import_id', 'row_no', 'fy', 'code', 'postingDate', 'batchNo', 'refDocNo', 'mophId', 'fundDescr', 'efundDesc', 'amount', 'wait', 'debt', 'bond', 'vat', 'total', 'odbt'],
    FIG: ['import_id', 'row_no', 'fy', 's', 'k', 'm', 'label', 'n', 'v'],
    FUNDMAP: ['fund', 'sub', 'code', 'updated_at', 'updated_by'],
    IMPORTS: ['import_id', 'fy', 'part', 'state', 'username', 'at', 'row_count', 'total'],
    SOURCES: ['fy', 'source', 'updated_at', 'updated_by'],
  },
};

// CT Scan tracking: the six main rights, the three billing kinds, the compensation statuses (spec 6.6) and the keys an
// import row may carry (spec 6.11). Right names, CT names and costs have no defaults in code.
const CT_MAIN_RIGHTS = ['UC ในCUP', 'UC นอกCUP', 'จ่ายตรง', 'ประกันสังคม', 'พรบ.', 'ชำระเงินเอง'];
const CT_BILLINGS = ['เหมาจ่ายรายหัวใน CUP', 'UC ในเครือข่ายจ.ร้อยเอ็ด', 'เรียกเก็บได้'];
const CT_STATUSES = ['AR_PAID', 'LEGACY', 'CAPITATION', 'SELF_PAY', 'WAIT_REP', 'AMBIGUOUS', 'NOT_FOUND'];
const CT_WAITING = ['WAIT_REP', 'AMBIGUOUS', 'NOT_FOUND'];
const CT_ROW_KEYS = ['n', 'type', 'ep', 'hn', 'date', 'time', 'order', 'qty', 'price', 'billed', 'right', 'main_right', 'billing', 'cost', 'comp', 'total'];
// Columns of the data sheets in IRC-PP-DATA: one row per HOSxP visit, one per Statement row.
const PP_VISIT_COLUMNS = ['visit_key', 'fy', 'vn', 'hn', 'cid', 'name', 'age', 'date', 'time', 'right_main', 'rep', 'seq', 'clinic', 'lmp', 'gravida', 'bh', 'pdx', 'sdx', 'op', 'labs', 'fp_drugs', 'fp_charge', 'pp_bill', 'import_id'];
const PP_STMROW_COLUMNS = ['stm_key', 'fy', 'rep', 'tran', 'hn', 'cid', 'name', 'date', 'maininscl', 'pp_paid', 'total_paid', 'source', 'seq', 'pp_col', 'file', 'sheet', 'import_id'];

// Result sheets written per sync run (slot A/B); the columns of each kind. STM hn/cid are for the backend's patient
// check (pp.verify.save) only: no response maps them.
const PP_RESULT_COLUMNS = {
  SVC: ['run_id', 'svc_id', 'svc_key', 'case_id', 'date', 'month', 'fund', 'service', 'hn', 'cid', 'name', 'rep', 'seq', 'ref_source', 'expected', 'paid', 'status', 'rule', 'stm_ids', 'reason', 'route'],
  STM: ['run_id', 'stm_id', 'stm_key', 'hn', 'cid', 'rep', 'date', 'month', 'pp', 'status', 'svc_ids'],
  EXC: ['run_id', 'case_id', 'type', 'score', 'level', 'risk', 'days', 'reason', 'recommendation', 'fund', 'month', 'service', 'hn', 'cid', 'name', 'svc_ids', 'stm_ids'],
  AGG: ['run_id', 'kind', 'key', 'value_json'],
};

// Receivable registers: key -> Script Property holding the spreadsheet id, file title, Thai label.
const AR_REGISTERS = {
  IPD: { prop: 'AR_IPD_SPREADSHEET_ID', title: 'IRC-AR-IPD', label: 'ผู้ป่วยใน', rule: 'IPD' },
  OPD_UC: { prop: 'AR_OPD_UC_SPREADSHEET_ID', title: 'IRC-AR-OPD-UC', label: 'ผู้ป่วยนอก UC', rule: 'OPD' },
  OPD_OFC: { prop: 'AR_OPD_OFC_SPREADSHEET_ID', title: 'IRC-AR-OPD-OFC', label: 'ผู้ป่วยนอก จ่ายตรง', rule: 'OPD' },
  OPD_LGO: { prop: 'AR_OPD_LGO_SPREADSHEET_ID', title: 'IRC-AR-OPD-LGO', label: 'ผู้ป่วยนอก อปท./กทม./ขสมก.', rule: 'OPD' },
  OPD_SSS: { prop: 'AR_OPD_SSS_SPREADSHEET_ID', title: 'IRC-AR-OPD-SSS', label: 'ผู้ป่วยนอก ประกันสังคม', rule: 'OPD' },
  OPD_OTH: { prop: 'AR_OPD_OTH_SPREADSHEET_ID', title: 'IRC-AR-OPD-OTH', label: 'ผู้ป่วยนอก สิทธิอื่น', rule: 'OPD' },
};

const AR_SETTING_DEFAULTS = { cr_right: 'กองทุนย่อยCENTRAL REIMBURSE', prb_right: '32 รถมี พ.ร.บ. (ส่งหลักฐานครบ)' };

const AR_PAYERS = ['UC', 'จ่ายตรง', 'อปท.', 'กทม.', 'ขสมก./รฟท./ครูเอกชน', 'ประกันสังคม', 'พ.ร.บ.', 'ชำระเงิน', 'อื่น ๆ'];

// Built-in REP/Statement column templates (spec shape per plan 7 task 4).
const AR_TEMPLATE_SEED = [
  { name: 'จ่ายตรง IP', payer: 'จ่ายตรง', spec: { an: 'AN', ref: { col: 'REP' }, comp: ['พึงรับทั้งหมด'], cr: [] } },
  { name: 'อปท. IP', payer: 'อปท.', spec: { an: 'AN', ref: { col: 'REP' }, comp: ['ชดเชยสุทธิ'], cr: [] } },
  { name: 'ประกันสังคม IP', payer: 'ประกันสังคม', spec: { an: 'AN', ref: { col: 'REP' }, comp: ['พึงรับทั้งหมด'], cr: [] } },
  { name: 'UC IP Statement', payer: 'UC', spec: { an: 'AN', ref: { fixed: true }, comp: ['ยอดชดเชยทั้งสิ้น'], cr: [] } },
];

// Columns of each ITEMS_<FUND> sheet; created lazily with store.ensureSheet.
const DMIS_ITEM_COLUMNS = ['rep_no', 'trans_id', 'hn', 'an', 'pid', 'name', 'right', 'hmain', 'date_j', 'service_date', 'item_seq', 'item', 'qty', 'unit_price', 'ceiling', 'claim', 'ps_code', 'ps_pct', 'pay', 'deny', 'add', 'recall', 'status', 'deny_code', 'stm_note', 'hsend', 'case_key', 'import_id'];

// [code, name_th, description, icon, deadline_days, sort]
const DMIS_FUND_SEED = [
  ['DCKD', 'ไตวายเรื้อรัง', 'บริการผู้ป่วยไตวายเรื้อรัง', 'droplet', '', 10],
  ['DDSA', 'ฟื้นฟูสมรรถภาพ', 'บริการฟื้นฟูสมรรถภาพด้านการแพทย์', 'activity', '', 20],
  ['DTTM', 'แพทย์แผนไทย', 'บริการการแพทย์แผนไทย', 'leaf', '', 30],
  ['DMOR', 'หมอพร้อม', 'บริการผ่านระบบหมอพร้อม', 'smartphone', '', 40],
  ['DMTB', 'วัณโรค', 'บริการผู้ป่วยวัณโรค', 'microscope', '360', 50],
  ['DTDT', 'ธาลัสซีเมีย', 'บริการผู้ป่วยธาลัสซีเมีย', 'test-tube', '', 60],
  ['DKTP', 'Krungthai Digital Health', 'บริการผ่าน Krungthai Digital Health', 'monitor', '', 70],
  ['DNAP', 'เอชไอวี/เอดส์', 'บริการป้องกันและดูแลเอชไอวี/เอดส์', 'heart-pulse', '', 80],
];

const DMIS_UNFIXABLE_DEFAULT = ['TB104', 'TB311', 'TB312', 'NA002', 'NA034', 'KT005', 'KT006', 'KT099'];

const DMIS_MANUAL_STATES = ['TODO', 'IN_PROGRESS', 'RESUBMITTED', 'WONT_FIX'];

const UPSTREAMS = {
  TLM: { url: 'https://script.google.com/macros/s/AKfycbxhNa_7IHWSZbk53HLB2cuv4fcet9NI-x8iGg0cFziSdln8V0nRVbTwsp_Oa8yDi70k/exec' },
  CHART: { url: 'https://script.google.com/macros/s/AKfycbxRrW3kgp-GxbNSDElaxc_6Cn-RMgkA0kR4mvKMc0XHHPwAJS0JxglhGxoYlh48cDDIcg/exec' },
  AR: { url: 'https://script.google.com/macros/s/AKfycbzaOXfpHvN6UGV_nc-5Tm5QBKLGskYDET6fzoePRGub9VU5XhDDfZutxSlP7yMnCF1j/exec' },
  INST: { url: 'https://script.google.com/macros/s/AKfycbxLy8-GzLbliBTDsQBLa1D0vDxyNbdiGSSAtPeOuOwQvZ9qyu70SuVcwy-dHbciwPU2jQ/exec' },
  BILL: { url: 'https://script.google.com/macros/s/AKfycbx_yyoCV0PONUepW6R4jIYP_0dkepKBdk5AGQqEN-AouPLT2LaJDfBW_axvORe6gTN2HQ/exec' },
  D70: { url: 'https://script.google.com/macros/s/AKfycbyMOLe9Dv8tbAbDPlybZW0z1E8UekssbqQ1LMToivA_PvuGvKAIEcc9OF-qtxnQx2iPMA/exec' },
};
