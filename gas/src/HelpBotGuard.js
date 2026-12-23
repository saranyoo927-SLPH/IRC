// Patient-data guard for the IRIS help chatbot.
// A user question that looks like it holds patient data is refused and never
// reaches Gemini (no masking). Bot text from history is scrubbed instead, so
// IRIS's own earlier answers can never cause a refusal.
// Both functions read one rule list so they cannot drift apart.

var HELPBOT_PREFIX_ = '(?:นางสาว|นาง(?!พยาบาล)|นาย(?!จ้าง|ทะเบียน|แพทย์|ก|หน้า|ทุน|อำเภอ)|น\\.ส\\.|ด\\.ช\\.|ด\\.ญ\\.)';

var HELPBOT_RULES_ = [
  // long digit run, unless part of an amount (after . or , or before .digit)
  { re: /(?<![.,\d])\d{6,}(?!\d)(?!\.\d)/, to: '[ตัวเลข]' },
  // ID card and phone numbers with separators
  { re: /(?<!\d)\d[ -]?\d{4}[ -]?\d{5}[ -]?\d{2}[ -]?\d(?!\d)/, to: '[ตัวเลข]' },
  { re: /(?<!\d)0\d{1,2}[ -]\d{3}[ -]\d{4}(?!\d)/, to: '[ตัวเลข]' },
  { re: /(?<!\d)0[ -]\d{4}[ -]\d{4}(?!\d)/, to: '[ตัวเลข]' },
  // HN / AN followed by a number
  { re: /(?<![A-Za-z])(?:HN|AN)\s*[:.]?\s*\d+/i, to: '[ตัวเลข]' },
  // title + Thai word (นาย + ก etc. are accepted exceptions)
  { re: new RegExp(HELPBOT_PREFIX_ + '\\s?[\\u0E01-\\u0E4E][^\\s]*'), to: '[ชื่อ]' },
];

function helpbotHasPatientData_(text) {
  var s = thaiToArabic_(String(text == null ? '' : text));
  return HELPBOT_RULES_.some(function (r) { return r.re.test(s); });
}

function helpbotScrubBotText_(text) {
  var s = thaiToArabic_(String(text == null ? '' : text));
  HELPBOT_RULES_.forEach(function (r) {
    s = s.replace(new RegExp(r.re.source, r.re.flags + 'g'), r.to);
  });
  return s;
}
