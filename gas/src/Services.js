// Real Google adapters behind the svc contract. Google globals are referenced only inside function bodies.

// Re-entrant wrapper around a LockService lock: only the outermost withLock acquires, and it alone releases.
function makeReentrantLock_(rawLock, timeoutMs) {
  let depth = 0;
  return {
    withLock: function (fn) {
      if (depth === 0 && !rawLock.tryLock(timeoutMs)) {
        throw apiError_('CONFLICT', 'ระบบกำลังทำงานอื่นอยู่ กรุณาลองใหม่อีกครั้ง');
      }
      depth++;
      try {
        return fn();
      } finally {
        depth--;
        if (depth === 0) rawLock.releaseLock();
      }
    },
    depth: function () { return depth; },
  };
}

// Store whose writes (append, writeAll, ensureSheet) are serialised by the lock. read/update/cellCount pass through.
function lockedStore_(store, lock) {
  return {
    read: function (name) { return store.read(name); },
    append: function (name, rows) {
      return lock.withLock(function () { return store.append(name, rows); });
    },
    update: function (name, keyCol, key, patch) { return store.update(name, keyCol, key, patch); },
    patchMany: function (name, keyCol, patches) {
      return lock.withLock(function () { return store.patchMany(name, keyCol, patches); });
    },
    writeAll: function (name, rows) {
      return lock.withLock(function () { return store.writeAll(name, rows); });
    },
    ensureSheet: function (name, columns, opts) {
      return lock.withLock(function () { return store.ensureSheet(name, columns, opts); });
    },
    cellCount: function () { return store.cellCount(); },
  };
}

function makeServices_() {
  const props = PropertiesService.getScriptProperties();
  const coreId = props.getProperty('CORE_SPREADSHEET_ID');
  if (!coreId) throw new Error('CORE_SPREADSHEET_ID is not set');
  const cache = CacheService.getScriptCache();
  const lock = makeReentrantLock_(LockService.getScriptLock(), 10000);
  const stores = {};
  return {
    store: function (db) {
      if (db === 'core') {
        if (!stores.core) stores.core = lockedStore_(makeSheetStore_(coreId), lock);
        return stores.core;
      }
      if (db === 'dmis') {
        if (!stores.dmis) {
          const dmisId = props.getProperty('DMIS_SPREADSHEET_ID');
          if (!dmisId) throw apiError_('INTERNAL', 'ยังไม่ได้ติดตั้งส่วน DMIS กรุณารัน setup อีกครั้ง');
          stores.dmis = lockedStore_(makeSheetStore_(dmisId), lock);
        }
        return stores.dmis;
      }
      if (typeof db === 'string' && db.indexOf('ar:') === 0) {
        const reg = db.slice(3);
        if (!Object.prototype.hasOwnProperty.call(AR_REGISTERS, reg)) throw new Error('unknown db: ' + db);
        if (!stores[db]) {
          const arId = props.getProperty(AR_REGISTERS[reg].prop);
          if (!arId) throw apiError_('INTERNAL', 'ยังไม่ได้ติดตั้งทะเบียน ' + AR_REGISTERS[reg].label + ' กรุณารัน setup อีกครั้ง');
          stores[db] = lockedStore_(makeSheetStore_(arId), lock);
        }
        return stores[db];
      }
      if (db === 'pp' || db === 'pp:raw') {
        if (!stores[db]) {
          const ppId = props.getProperty('PP_SPREADSHEET_ID');
          if (!ppId) throw apiError_('INTERNAL', 'ยังไม่ได้ติดตั้งส่วน PP Claim กรุณารัน setup อีกครั้ง');
          stores[db] = db === 'pp' ? lockedStore_(makeSheetStore_(ppId), lock) : makeSheetStore_(ppId, { fit: true });
        }
        return stores[db];
      }
      if (db === 'ct') {
        if (!stores[db]) {
          const ctId = props.getProperty('CT_SPREADSHEET_ID');
          if (!ctId) throw apiError_('INTERNAL', 'ยังไม่ได้ติดตั้งส่วน CT Scan กรุณารัน setup อีกครั้ง');
          stores[db] = lockedStore_(makeSheetStore_(ctId), lock);
        }
        return stores[db];
      }
      if (db === 'bill') {
        if (!stores[db]) {
          const billId = props.getProperty('BILL_SPREADSHEET_ID');
          if (!billId) throw apiError_('INTERNAL', BILL_NHSO_NOT_INSTALLED);
          stores[db] = lockedStore_(makeSheetStore_(billId), lock);
        }
        return stores[db];
      }
      if (db === 'pp:data') {
        if (!stores[db]) {
          const dataId = props.getProperty('PP_DATA_SPREADSHEET_ID');
          if (!dataId) throw apiError_('INTERNAL', 'ยังไม่ได้ติดตั้งส่วนข้อมูล PP กรุณารัน setup อีกครั้ง');
          stores[db] = makeSheetStore_(dataId, { fit: true });
        }
        return stores[db];
      }
      throw new Error('unknown db: ' + db);
    },
    cache: {
      get: function (k) { return cache.get(k); },
      put: function (k, v, ttl) { cache.put(k, v, ttl); },
      remove: function (k) { cache.remove(k); },
      getAll: function (keys) { return cache.getAll(keys); },
      putAll: function (map, ttl) { cache.putAll(map, ttl); },
      removeAll: function (keys) { cache.removeAll(keys); },
    },
    lock: lock,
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
      postText: function (url, bodyObj) {
        const resp = UrlFetchApp.fetch(url, {
          method: 'post',
          contentType: 'text/plain;charset=utf-8',
          payload: JSON.stringify(bodyObj),
          muteHttpExceptions: true,
          followRedirects: true,
        });
        return { status: resp.getResponseCode(), text: resp.getContentText() };
      },
      postJson: function (url, bodyObj, headers) {
        const resp = UrlFetchApp.fetch(url, {
          method: 'post',
          contentType: 'application/json',
          headers: headers || {},
          payload: JSON.stringify(bodyObj),
          muteHttpExceptions: true,
          followRedirects: true,
        });
        return { status: resp.getResponseCode(), text: resp.getContentText() };
      },
    },
    clock: {
      nowMs: function () { return Date.now(); },
      nowIso: function () { return toBangkokIso_(Date.now()); },
      today: function () { return toBangkokIso_(Date.now()).slice(0, 10); },
      sleep: function (ms) { Utilities.sleep(ms); },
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
