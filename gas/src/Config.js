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
};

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
  KPI: { url: 'https://script.google.com/macros/s/AKfycbzezVYrZszRyoPbmRzUg_Dwuc_Nwy6oTuCbBooS_RbIOUfygPaHvpusSaV3-JArfCpYlA/exec' },
};
