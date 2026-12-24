import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
const { ctx: G } = loadGas();

const OFTEN = 'ถามบ่อยเกินไป กรุณารอสักครู่';
const FULL = 'วันนี้มีการถามครบโควตาแล้ว ลองใหม่พรุ่งนี้';
let fake, svc, setNow;
const start = (props) => {
  fake = makeFakeSvc({ props: props || {}, now: '2026-12-23T09:00:00+07:00' });
  svc = fake.svc; setNow = fake.setNow;
};
const as = (u) => ({ user: { username: u } });
const th = (u) => G.helpbotThrottle_(svc, as(u || 'u1'));
const msg = (m) => (e) => e.apiMessage === m;
const adv = (s) => setNow(new Date(svc.clock.nowMs() + s * 1000).toISOString());
beforeEach(() => start());

test('cooldown of 5 seconds', () => {
  th();
  assert.throws(() => th(), msg(OFTEN));
  adv(5.001);
  th();
});

test('20 per hour per user by default, other users unaffected', () => {
  for (let i = 0; i < 20; i++) { th('a'); adv(6); }
  assert.throws(() => th('a'), msg(OFTEN));
  th('b');
});

test('30 per day for everyone by default; the count restarts at Bangkok midnight', () => {
  for (let i = 0; i < 30; i++) th('user' + i);
  assert.throws(() => th('user99'), msg(FULL));
  setNow('2026-12-24T00:00:01+07:00');
  th('user99');
  assert.deepEqual(JSON.parse(fake.propsMap.get('HELPBOT_DAY')), { d: '2026-12-24', n: 1 });
});

test('a failed check records nothing', () => {
  th('a');
  assert.throws(() => th('a'), msg(OFTEN));
  assert.deepEqual(JSON.parse(fake.propsMap.get('HELPBOT_DAY')), { d: '2026-12-23', n: 1 });
});

test('settings override defaults and bad values fall back', () => {
  start({ HELPBOT_DAILY_MAX: '2' });
  th('a'); th('b');
  assert.throws(() => th('c'), msg(FULL));
  for (const bad of ['abc', '0', '-1', '1.5']) {
    start({ HELPBOT_DAILY_MAX: bad, HELPBOT_USER_HOURLY: bad });
    for (let i = 0; i < 30; i++) th('u' + i);
    assert.throws(() => th('x'), msg(FULL), bad);
  }
  start({ HELPBOT_USER_HOURLY: '2' });
  th('a'); adv(6); th('a'); adv(6);
  assert.throws(() => th('a'), msg(OFTEN));
});

test('a damaged day record counts as 0', () => {
  for (const bad of ['{oops', '[]', '{"d":"2026-12-23","n":"x"}', 'null']) {
    start({ HELPBOT_DAY: bad });
    th('a');
    assert.deepEqual(JSON.parse(fake.propsMap.get('HELPBOT_DAY')), { d: '2026-12-23', n: 1 });
  }
});

test('the daily count is written under the lock', () => {
  const before = fake.lockCalls;
  th();
  assert.ok(fake.lockCalls > before);
});

// PR #53 deferred items: what each rejection leaves behind
const hourKeys = () => Array.from(fake.cacheMap.keys()).filter((k) => k.startsWith('hb:hour:'));
test('an hourly rejection leaves the day count as it was; the cooldown and the hourly cap are told apart', () => {
  start({ HELPBOT_USER_HOURLY: '1' });
  th('a');
  assert.throws(() => th('a'), msg(OFTEN), 'cooldown');
  const day = fake.propsMap.get('HELPBOT_DAY');
  adv(6);
  assert.equal(G.cacheGetJson_(svc, 'hb:cool:a'), null, 'the cooldown has passed');
  assert.throws(() => th('a'), msg(OFTEN), 'hourly cap, not the cooldown');
  assert.equal(fake.propsMap.get('HELPBOT_DAY'), day);
});
test('a full day leaves no cooldown and no hourly count for the one refused', () => {
  start({ HELPBOT_DAILY_MAX: '1' });
  th('a');
  assert.throws(() => th('b'), msg(FULL));
  assert.equal(G.cacheGetJson_(svc, 'hb:cool:b'), null);
  assert.ok(!hourKeys().some((k) => k.startsWith('hb:hour:b:')));
});
test('a bad hourly setting falls back to 20; a missing user counts as "-"', () => {
  start({ HELPBOT_USER_HOURLY: 'abc', HELPBOT_DAILY_MAX: '100' });
  for (let i = 0; i < 20; i++) { th('a'); adv(6); }
  assert.throws(() => th('a'), msg(OFTEN));
  G.helpbotThrottle_(svc, {});
  assert.ok(G.cacheGetJson_(svc, 'hb:cool:-'));
});
