const CONFIG = {
  VERSION: '1.0.0',
  HOSPITAL_NAME: 'รพ.เสลภูมิ',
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
};

const SCHEMA = {
  core: {
    USERS: ['username', 'display_name', 'role', 'pin_hash', 'salt', 'active', 'failed_count', 'locked_until', 'created_at'],
    AUDIT: ['ts', 'username', 'role', 'action', 'module', 'target', 'detail'],
    SETTINGS: ['key', 'value', 'updated_at', 'updated_by'],
  },
};

const UPSTREAMS = {
  TLM: { url: 'https://script.google.com/macros/s/AKfycbxhNa_7IHWSZbk53HLB2cuv4fcet9NI-x8iGg0cFziSdln8V0nRVbTwsp_Oa8yDi70k/exec' },
};
