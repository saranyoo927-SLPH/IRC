import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
const { ctx: G, ev } = loadGas();

test('arParseReg_ accepts the known registers and rejects anything else', () => {
  assert.equal(G.arParseReg_('IPD'), 'IPD');
  assert.equal(G.arParseReg_('OPD_UC'), 'OPD_UC');
  assert.throws(() => G.arParseReg_('opd_uc'), (e) => e.apiCode === 'INVALID_INPUT' && e.apiMessage === 'ไม่พบทะเบียนนี้');
  assert.throws(() => G.arParseReg_(undefined), (e) => e.apiCode === 'INVALID_INPUT');
  assert.throws(() => G.arParseReg_('toString'), (e) => e.apiCode === 'INVALID_INPUT');
});

test('arRound2_ rounds like Excel ROUND (M7): 8.575, -8.575, 1.005, 0.1 + 0.2', () => {
  assert.equal(G.arRound2_(8.575), 8.58);
  assert.equal(G.arRound2_(-8.575), -8.58);
  assert.equal(G.arRound2_(1.005), 1.01);
  assert.equal(G.arRound2_(0.1 + 0.2), 0.3);
  assert.equal(G.arRound2_(1234567.125), 1234567.13);
  assert.equal(G.arRound2_(2.675), 2.68);
});

test('arRound2_ rounds half away from zero and never returns -0', () => {
  assert.equal(G.arRound2_(0.1 + 0.2), 0.3);
  assert.equal(G.arRound2_(-1.005), -1.01);
  assert.equal(G.arRound2_(1.005), 1.01);
  assert.equal(G.arRound2_(-0.001), 0);
  assert.ok(Object.is(G.arRound2_(-0.001), 0));
  assert.equal(G.arRound2_(12), 12);
});

test('arNormRight_ collapses inner whitespace and trims', () => {
  assert.equal(G.arNormRight_('  32 รถมี  พ.ร.บ. '), '32 รถมี พ.ร.บ.');
  assert.equal(G.arNormRight_(null), '');
});

test('arVersion_ / arBumpVersion_ count 0 -> 1 -> 2', () => {
  const { svc } = makeFakeSvc();
  assert.equal(G.arVersion_(svc, 'IPD'), '0');
  G.arBumpVersion_(svc, 'IPD');
  assert.equal(G.arVersion_(svc, 'IPD'), '1');
  G.arBumpVersion_(svc, 'IPD');
  assert.equal(G.arVersion_(svc, 'IPD'), '2');
  assert.equal(svc.props.get('AR_IPD_VER'), '2');
});

test('arRegSettings_ uses defaults, SETTINGS overlay, blank keeps default', () => {
  const f = makeFakeSvc(); const st = G.arStore_(f.svc, 'IPD');
  assert.deepEqual(plain(G.arRegSettings_(st)), { cr_right: 'กองทุนย่อยCENTRAL REIMBURSE', prb_right: '32 รถมี พ.ร.บ. (ส่งหลักฐานครบ)' });
  st.append('SETTINGS', [{ key: 'cr_right', value: 'X' }, { key: 'prb_right', value: '' }]);
  assert.deepEqual(plain(G.arRegSettings_(st)), { cr_right: 'X', prb_right: '32 รถมี พ.ร.บ. (ส่งหลักฐานครบ)' });
});

test('arNewCaseId_ is 12 lowercase hex chars', () => {
  const { svc } = makeFakeSvc();
  const a = G.arNewCaseId_(svc), b = G.arNewCaseId_(svc);
  assert.match(a, /^[0-9a-f]{12}$/);
  assert.notEqual(a, b);
  assert.equal(G.arNewCaseId_({ crypto: { uuid: () => 'ABCDEF01-2345-6789-abcd-ef0123456789' } }), 'abcdef012345');
});

test('arTemplateSignature_ lists referenced columns, unique and sorted', () => {
  assert.equal(G.arTemplateSignature_({ an: 'AN', ref: { col: 'REP' }, comp: ['พึงรับทั้งหมด'], cr: [] }), ['AN', 'REP', 'พึงรับทั้งหมด'].sort().join('|'));
  assert.equal(G.arTemplateSignature_({ an: 'AN', ref: { fixed: true }, comp: ['b', 'a'], cr: ['a', 'c'] }), 'AN|a|b|c');
  assert.equal(G.arTemplateSignature_({ an: 'AN', ref: { fileName: true }, comp: ['x'], cr: [] }), 'AN|x');
});

test('arTemplateSignature_ of a typed spec: type, then every column (key included), unique and sorted', () => {
  assert.equal(G.arTemplateSignature_({ type: 'CR', key: { hn: 'HN', date: 'D', time: 'T' }, amount: { col: 'Q', factor: 3 } }), 'CR:D|HN|Q|T');
  assert.equal(G.arTemplateSignature_({ type: 'CR', key: { col: 'K' }, amount: { fixed: 10000 } }), 'CR:K');
  assert.equal(G.arTemplateSignature_({ type: 'REP', key: { col: 'K' }, ref: { fixed: true }, comp: ['b', 'a'], cr: ['a'] }), 'REP:K|a|b');
  assert.equal(G.arTemplateSignature_({ type: 'SETUP', key: { hn: 'HN', vn: 'VN' }, vn: 'VN', right: 'R', amount: { cost: 'C', paid: 'P' } }), 'SETUP:C|HN|P|R|VN');
});

// Pinned from the code before R2 (arSetupRows_('IPD') at commit 0515233): the IPD seed templates must keep these exactly.
test('IPD seed templates keep their R1 signatures and stored specs', () => {
  const r = plain(G.arSetupRows_('IPD'));
  assert.deepEqual(r.TEMPLATES.map((t) => [t.name, t.signature, t.spec]), [
    ['จ่ายตรง IP', 'AN|REP|พึงรับทั้งหมด', '{"an":"AN","ref":{"col":"REP"},"comp":["พึงรับทั้งหมด"],"cr":[]}'],
    ['อปท. IP', 'AN|REP|ชดเชยสุทธิ', '{"an":"AN","ref":{"col":"REP"},"comp":["ชดเชยสุทธิ"],"cr":[]}'],
    ['ประกันสังคม IP', 'AN|REP|พึงรับทั้งหมด', '{"an":"AN","ref":{"col":"REP"},"comp":["พึงรับทั้งหมด"],"cr":[]}'],
    ['UC IP Statement', 'AN|ยอดชดเชยทั้งสิ้น', '{"an":"AN","ref":{"fixed":true},"comp":["ยอดชดเชยทั้งสิ้น"],"cr":[]}'],
  ]);
  // Saved again into IPD, each spec comes back byte for byte with the same signature.
  r.TEMPLATES.forEach((t) => {
    const spec = G.arTemplateSpec_(JSON.parse(t.spec), 'IPD');
    assert.equal(JSON.stringify(spec), t.spec);
    assert.equal(G.arTemplateSignature_(spec), t.signature);
  });
});

test('arSetupRows_ gives 2 SETTINGS and 4 TEMPLATES rows matching the schema', () => {
  const r = plain(G.arSetupRows_('IPD'));
  const schema = plain(ev('SCHEMA.ar'));
  assert.deepEqual(r.SETTINGS.map((s) => [s.key, s.value]), [['cr_right', 'กองทุนย่อยCENTRAL REIMBURSE'], ['prb_right', '32 รถมี พ.ร.บ. (ส่งหลักฐานครบ)']]);
  assert.equal(r.TEMPLATES.length, 4);
  assert.deepEqual(r.TEMPLATES.map((t) => t.name), ['จ่ายตรง IP', 'อปท. IP', 'ประกันสังคม IP', 'UC IP Statement']);
  r.SETTINGS.forEach((s) => assert.deepEqual(Object.keys(s), schema.SETTINGS));
  r.TEMPLATES.forEach((t) => {
    assert.deepEqual(Object.keys(t), schema.TEMPLATES);
    const spec = JSON.parse(t.spec);
    assert.equal(t.signature, G.arTemplateSignature_(spec));
  });
  assert.equal(r.TEMPLATES[3].payer, 'UC');
  assert.deepEqual(JSON.parse(r.TEMPLATES[3].spec).ref, { fixed: true });
});

test('arRule_ maps a register to its rule', () => {
  assert.equal(G.arRule_('OPD_UC'), 'OPD');
  assert.equal(G.arRule_('IPD'), 'IPD');
});

test('arSetupRows_ for OPD_UC seeds only cr_right and no templates', () => {
  const r = plain(G.arSetupRows_('OPD_UC'));
  assert.deepEqual(r.SETTINGS.map((s) => [s.key, s.value]), [['cr_right', 'กองทุนย่อยCENTRAL REIMBURSE']]);
  assert.deepEqual(r.TEMPLATES, []);
});

test('SCHEMA.ar and AR constants', () => {
  assert.deepEqual(Object.keys(plain(ev('SCHEMA.ar'))), ['CASES', 'RESULTS', 'REFS', 'LOG', 'MAPPING', 'TEMPLATES', 'IMPORTS', 'STAGE', 'SETTINGS']);
  assert.equal(ev('SCHEMA.ar.CASES.length'), 22);
  assert.equal(ev('CONFIG.AR_MAX_ROWS'), 30000);
  assert.deepEqual(plain(ev('AR_REGISTERS')), {
    IPD: { prop: 'AR_IPD_SPREADSHEET_ID', title: 'IRC-AR-IPD', label: 'ผู้ป่วยใน', rule: 'IPD' },
    OPD_UC: { prop: 'AR_OPD_UC_SPREADSHEET_ID', title: 'IRC-AR-OPD-UC', label: 'ผู้ป่วยนอก UC', rule: 'OPD' },
    OPD_OFC: { prop: 'AR_OPD_OFC_SPREADSHEET_ID', title: 'IRC-AR-OPD-OFC', label: 'ผู้ป่วยนอก จ่ายตรง', rule: 'OPD' },
    OPD_LGO: { prop: 'AR_OPD_LGO_SPREADSHEET_ID', title: 'IRC-AR-OPD-LGO', label: 'ผู้ป่วยนอก อปท./กทม./ขสมก.', rule: 'OPD' },
    OPD_SSS: { prop: 'AR_OPD_SSS_SPREADSHEET_ID', title: 'IRC-AR-OPD-SSS', label: 'ผู้ป่วยนอก ประกันสังคม', rule: 'OPD' },
    OPD_OTH: { prop: 'AR_OPD_OTH_SPREADSHEET_ID', title: 'IRC-AR-OPD-OTH', label: 'ผู้ป่วยนอก สิทธิอื่น', rule: 'OPD' },
  });
  assert.equal(ev('AR_PAYERS.length'), 9);
});
