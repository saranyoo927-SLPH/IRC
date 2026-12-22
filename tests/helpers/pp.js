// Shared PP Claim test data. Every identifier here is synthetic: HNs start with 99, ID numbers are at most 9 digits.
export const PP_FIXED_NOW_ISO = '2026-12-15T10:00:00+07:00';

// HN ×3, ID number ×2, name ×3. assertNoPpPii fails when any of them shows up.
export const PP_PII = ['990000301', '990000302', '990000303', '99003011', '99003012', 'สมปอง ทดสอบ', 'มาลี ตัวอย่าง', 'จันทร์เพ็ญ สมมติ'];

export function assertNoPpPii(value) {
  const json = JSON.stringify(value);
  PP_PII.forEach((p) => {
    if (json.includes(p)) throw new Error('PII found in output: ' + p.slice(0, 2) + '***');
  });
}
