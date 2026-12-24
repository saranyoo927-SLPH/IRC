// Patient-data guard for the IRIS help chatbot.
// A user question that looks like it holds patient data is refused and never
// reaches Gemini (no masking). Bot text from history is scrubbed instead, so
// IRIS's own earlier answers can never cause a refusal.
// Both functions read one rule list so they cannot drift apart.

var HELPBOT_PREFIX_ = '(?:นางสาว|นาง(?!พยาบาล)|(?<!มิถุ|ทำ|เจ้า|(?<!บา)ท)นาย(?!จ้าง|ทะเบียน|แพทย์|ก(?:เทศมนตรี|รัฐมนตรี|สมาคม|องค์การ|อบ[ตจ](?![\\u0E01-\\u0E4E])|ฯ|(?![\\u0E01-\\u0E4E]))|หน้า|ทุน|อำเภอ)|น\\.ส\\.|ด\\.ช\\.|ด\\.ญ\\.)';

var HELPBOT_RULES_ = [
  // long digit run, unless part of an amount (after . or , or before .digit)
  { re: /(?<![.,\d])\d{6,}(?!\d)(?!\.\d)/, to: '[ตัวเลข]' },
  // ID card and phone numbers with separators: 13 digits in any grouping (space or dash between any two digits), the dotted 1.4.5.2.1 shape,
  // a Thai phone number of 9-10 digits starting with 0, and +66 numbers.
  // The 13-digit rule never ends right before ".digit", so two full account codes joined by a space or dash
  // (1102050101.103 1102050102.101) pass; a plain 13-digit run and the 1-4-5-2-1 shape are caught whatever follows them.
  // A phone number never starts at a dash date (d-m-yyyy, BE 25xx or CE 20xx), nor at the minutes of a time
  // followed by one, so a date with a time or a second date (01-10-2568 08:30, 09:00 03-10-2568) passes.
  { re: /(?<!\d)\d(?:[ -]?\d){12}(?!\d)(?!\.\d)/, to: '[ตัวเลข]' },
  { re: /(?<!\d)\d{13}(?!\d)/, to: '[ตัวเลข]' },
  { re: /(?<!\d)\d[ -]\d{4}[ -]\d{5}[ -]\d{2}[ -]\d(?!\d)/, to: '[ตัวเลข]' },
  { re: /(?<!\d)\d\.\d{4}\.\d{5}\.\d{2}\.\d(?!\d)/, to: '[ตัวเลข]' },
  { re: /(?<!\d)(?!\d{1,2}[ -]\d{1,2}[ -](?:25|20)\d{2}(?!\d)|(?<=\d[:.])\d{2}[ -]\d{1,2}[ -]\d{1,2}[ -](?:25|20)\d{2}(?!\d))0(?:[ -]?\d){8,9}(?!\d)/, to: '[ตัวเลข]' },
  { re: /\+66[ -]?\d(?:[ -]?\d){7,8}(?!\d)/, to: '[ตัวเลข]' },
  // HN / AN followed by a number
  { re: /(?<![A-Za-z])(?:H\.N\.?|HN|AN)\s*[:.]?\s*\d+/i, to: '[ตัวเลข]' },
  // title + Thai word (นายจ้าง, นายก… as an office title, etc. are accepted exceptions; นายกิตติ is still a name).
  // นาย inside an ordinary word is not a title: the lookbehind skips มิถุนายน, ทำนาย, เจ้านาย and ทนาย(ความ).
  // The (?<!บา)ท form keeps '…บาทนายสมชาย' refused: บาท ends in ท too.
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
