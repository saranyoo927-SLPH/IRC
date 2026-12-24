// Patient-data guard for the IRIS help chatbot.
// A user question that looks like it holds patient data is refused and never
// reaches Gemini (no masking). Bot text from history is scrubbed instead, so
// IRIS's own earlier answers can never cause a refusal.
// Both functions read one rule list so they cannot drift apart.

// A bare นางสาว (no Thai word after it, even past spaces or punctuation, nor after "/" unless it is another bare
// title as in นางสาว/นาง) is not a title before a name, and นาง inside it is not one either.
var HELPBOT_PREFIX_ = '(?:นางสาว|นาง(?!พยาบาล|แบบ|สาว(?![\\s.:,()\\-]*[\\u0E01-\\u0E4E]|/\\s*(?!(?:นาง|นาย)(?![\\u0E01-\\u0E4E]))[\\u0E01-\\u0E4E]))|(?<!มิถุ|ทำ|เจ้า|(?<!บา)ท)นาย(?!จ้าง|ทะเบียน|แพทย์|ช่าง|ทหาร|ตำรวจ|ก(?:เทศมนตรี|รัฐมนตรี|สมาคม|องค์การ|สภา|คน|เมือง|อบ[ตจ](?![\\u0E01-\\u0E4E])|ฯ|(?![\\u0E01-\\u0E4E]))|หน้า|ทุน|อำเภอ)|น\\.ส\\.|ด\\.ช\\.|ด\\.ญ\\.)';
// Between two digits of an ID: one space or dash, " - " (a dash with a space on either side or both), or two spaces.
var HELPBOT_SEP_ = '(?: ?- ?| {1,2})';
// A compact date of a recent year (BE 2560-2579 or CE 2010-2029, month 01-12, day 01-31) and an ISO date with dashes.
var HELPBOT_YMD_ = '(?:25[67]|20[12])\\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])';
var HELPBOT_MD_ = '(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])';
var HELPBOT_ISO_ = '(?:25|20)\\d{2}-' + HELPBOT_MD_;
// The rest of an ISO date (or a range of two joined by a dash) that ends there: no digit follows, even after a space or dash.
var HELPBOT_ISO_END_ = '(?:-' + HELPBOT_ISO_ + ')?(?![ -]?\\d)';
// A 13-digit run never starts at the day or the month of a d-m-yyyy date that a dash joins to a second one
// (1-1-2568 - 30-9-2568, 1-10-2567 - 30-9-2568): such a range can add up to 13 digits from either.
var HELPBOT_DMY_END_ = HELPBOT_SEP_ + '\\d{1,2}[ -]\\d{1,2}[ -](?:25|20)\\d{2}(?!\\d)';
var HELPBOT_DMY_RANGE_ = '\\d{1,2}[ -]\\d{1,2}[ -](?:25|20)\\d{2}' + HELPBOT_DMY_END_ +
  '|(?<=(?<!\\d)\\d{1,2}[ -])\\d{1,2}[ -](?:25|20)\\d{2}' + HELPBOT_DMY_END_;

var HELPBOT_RULES_ = [
  // long digit run, unless part of an amount (after . or , or before .digit), a compact date (25681001) or a pair of
  // years (25682569, 20252026)
  { re: new RegExp('(?<![.,\\d])(?!(?:' + HELPBOT_YMD_ + '|25[67]\\d25[67]\\d|20[12]\\d20[12]\\d)(?!\\d))\\d{6,}(?!\\d)(?!\\.\\d)'), to: '[ตัวเลข]' },
  // ID card and phone numbers with separators: 13 digits in any grouping (space or dash between any two digits), the dotted 1.4.5.2.1 shape,
  // a Thai phone number of 9-10 digits starting with 0, and +66 numbers.
  // The 13-digit rule never ends right before ".digit", so two full account codes joined by a space or dash
  // (1102050101.103 1102050102.101) pass; a plain 13-digit run and the 1-4-5-2-1 shape are caught whatever follows them.
  // A phone number never starts at a dash date (d-m-yyyy, BE 25xx or CE 20xx), nor at the minutes of a time
  // followed by one, so a date with a time or a second date (01-10-2568 08:30, 09:00 03-10-2568) passes.
  // Nor at the month of a d-m-yyyy date (01-04-2566 - 02-10-2567), nor at the month or day of an ISO date (2568-10-01,
  // or a range 2568-10-01-2569-09-30) that ends there.
  { re: new RegExp('(?<!\\d)(?!' + HELPBOT_DMY_RANGE_ + ')\\d(?:' + HELPBOT_SEP_ + '?\\d){12}(?!\\d)(?!\\.\\d)'), to: '[ตัวเลข]' },
  { re: /(?<!\d)\d{13}(?!\d)/, to: '[ตัวเลข]' },
  { re: new RegExp('(?<!\\d)\\d' + HELPBOT_SEP_ + '\\d{4}' + HELPBOT_SEP_ + '\\d{5}' + HELPBOT_SEP_ + '\\d{2}' + HELPBOT_SEP_ + '\\d(?!\\d)'), to: '[ตัวเลข]' },
  { re: /(?<!\d)\d\.\d{4}\.\d{5}\.\d{2}\.\d(?!\d)/, to: '[ตัวเลข]' },
  { re: new RegExp('(?<!\\d)(?!\\d{1,2}[ -]\\d{1,2}[ -](?:25|20)\\d{2}(?!\\d)|(?<=(?<![\\d+])\\d{1,2}[ -])\\d{1,2}[ -](?:25|20)\\d{2}(?![ -]?\\d)|(?<=\\d[:.])\\d{2}[ -]\\d{1,2}[ -]\\d{1,2}[ -](?:25|20)\\d{2}(?!\\d)' +
      '|(?<=(?<!\\d)(?:25|20)\\d{2}-)' + HELPBOT_MD_ + HELPBOT_ISO_END_ +
      '|(?<=(?<!\\d)(?:25|20)\\d{2}-(?:0[1-9]|1[0-2])-)(?:0[1-9]|[12]\\d|3[01])' + HELPBOT_ISO_END_ + ')0(?:' + HELPBOT_SEP_ + '?\\d){8,9}(?!\\d)'), to: '[ตัวเลข]' },
  { re: /\+66[ -]?\d(?:[ -]?\d){7,8}(?!\d)/, to: '[ตัวเลข]' },
  // a mobile number written with 66 and no + (66 81 234 5678)
  { re: /(?<![\d+])66[ -]?[689](?:[ -]?\d){8}(?!\d)/, to: '[ตัวเลข]' },
  // HN / AN followed by a number of two digits or more (a space or dash may sit between them): "an 3" or "AN 5 ข้อ"
  // names no patient.
  { re: /(?<![A-Za-z])(?:H\.N\.?|HN|AN)\s*[:.]?\s*\d(?:[\s\-/.,:_]{0,3}\d)+/i, to: '[ตัวเลข]' },
  // title + Thai word (นายจ้าง, นายก… as an office title, etc. are accepted exceptions; นายกิตติ is still a name).
  // นาย inside an ordinary word is not a title: the lookbehind skips มิถุนายน, ทำนาย, เจ้านาย and ทนาย(ความ).
  // The (?<!บา)ท form keeps '…บาทนายสมชาย' refused: บาท ends in ท too.
  { re: new RegExp(HELPBOT_PREFIX_ + '\\s?[\\u0E01-\\u0E4E][^\\s]*'), to: '[ชื่อ]' },
];

function helpbotHasPatientData_(text) {
  var s = thaiToArabic_(String(text == null ? '' : text));
  return HELPBOT_RULES_.some(function (r) { return r.re.test(s); });
}

// Repeated until nothing changes (at most 5 passes): a rule's replacement can expose digits a rule before it skipped
// (an amount-looking number left bare once the digits after its dot are replaced).
function helpbotScrubBotText_(text) {
  var s = thaiToArabic_(String(text == null ? '' : text));
  for (var pass = 0; pass < 5; pass++) {
    var before = s;
    HELPBOT_RULES_.forEach(function (r) {
      s = s.replace(new RegExp(r.re.source, r.re.flags + 'g'), r.to);
    });
    if (s === before) break;
  }
  return s;
}
