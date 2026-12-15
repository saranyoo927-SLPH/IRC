const CONFIG = {
  VERSION: '1.0.0',
  HOSPITAL_NAME: 'รพ.เสลภูมิ',
  TIMEZONE: 'Asia/Bangkok',
  SESSION_TTL_SEC: 21600,
  UNMASK_TTL_SEC: 900,
  LOCK_AFTER_FAILS: 5,
  LOCK_MINUTES: 15,
  PIN_RE: /^\d{6,12}$/,
  USERNAME_RE: /^[a-z0-9._-]{3,32}$/,
};

const SCHEMA = {
  core: {
    USERS: ['username', 'display_name', 'role', 'pin_hash', 'salt', 'active', 'failed_count', 'locked_until', 'created_at'],
    AUDIT: ['ts', 'username', 'role', 'action', 'module', 'target', 'detail'],
    SETTINGS: ['key', 'value', 'updated_at', 'updated_by'],
  },
};
