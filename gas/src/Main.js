function jsonOut_(x) {
  return ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return jsonOut_({ ok: false, error: { code: 'INVALID_INPUT', message: ERROR_MESSAGES.INVALID_INPUT } });
  }
  let svc;
  try {
    svc = makeServices_();
  } catch (err) {
    console.error('INTERNAL', 'services', err && err.name);
    return jsonOut_({ ok: false, error: { code: 'INTERNAL', message: ERROR_MESSAGES.INTERNAL } });
  }
  return jsonOut_(handle_(req, svc));
}

function doGet() {
  return jsonOut_({ ok: true, data: { service: 'IRC Hub', version: CONFIG.VERSION } });
}
