// Real Google adapters behind the svc contract. Google globals are referenced only inside function bodies.

function makeServices_() {
  const props = PropertiesService.getScriptProperties();
  const coreId = props.getProperty('CORE_SPREADSHEET_ID');
  if (!coreId) throw new Error('CORE_SPREADSHEET_ID is not set');
  const cache = CacheService.getScriptCache();
  const stores = {};
  return {
    store: function (db) {
      if (db !== 'core') throw new Error('unknown db: ' + db);
      if (!stores.core) stores.core = makeSheetStore_(coreId);
      return stores.core;
    },
    cache: {
      get: function (k) { return cache.get(k); },
      put: function (k, v, ttl) { cache.put(k, v, ttl); },
      remove: function (k) { cache.remove(k); },
      getAll: function (keys) { return cache.getAll(keys); },
      putAll: function (map, ttl) { cache.putAll(map, ttl); },
      removeAll: function (keys) { cache.removeAll(keys); },
    },
    lock: {
      withLock: function (fn) {
        const lock = LockService.getScriptLock();
        if (!lock.tryLock(10000)) throw apiError_('CONFLICT', 'ระบบกำลังทำงานอื่นอยู่ กรุณาลองใหม่อีกครั้ง');
        try { return fn(); } finally { lock.releaseLock(); }
      },
    },
    props: {
      get: function (k) { return props.getProperty(k); },
      set: function (k, v) { props.setProperty(k, String(v)); },
      remove: function (k) { props.deleteProperty(k); },
    },
    http: {
      fetchText: function (url) {
        const resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
        return { status: resp.getResponseCode(), text: resp.getContentText() };
      },
    },
    clock: {
      nowMs: function () { return Date.now(); },
      nowIso: function () { return toBangkokIso_(Date.now()); },
      today: function () { return toBangkokIso_(Date.now()).slice(0, 10); },
    },
    crypto: {
      sha256Hex: function (s) {
        const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
        return bytes.map(function (b) { return ((b < 0 ? b + 256 : b)).toString(16).padStart(2, '0'); }).join('');
      },
      uuid: function () { return Utilities.getUuid(); },
    },
  };
}
