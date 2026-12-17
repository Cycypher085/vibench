import { expect, it } from '@vibench/test-kit';
import { ChallengeStore, MAX_USED_CHALLENGES } from '../src/auth/challenges.ts';
import { Clock } from './support/harness.ts';

it('签名挑战绑定用途、cookie 和链接，不能篡改，成功消费后不能重放', () => {
  const clock = new Clock(); const store = new ChallengeStore(clock.now);
  const challenge = store.issue({ purpose: 'register', linkId: 'pkl_test' }, 'browser');
  expect(store.check(challenge, 'register', 'browser')).toMatchObject({ linkId: 'pkl_test' });
  expect(store.check(challenge, 'login', 'browser')).toBeUndefined();
  expect(store.check(challenge, 'register', 'other')).toBeUndefined();
  expect(store.check(challenge, 'register', '')).toBeUndefined();
  const fields = Buffer.from(challenge, 'base64url').toString().split('.');
  for (const index of [0, 1, 2, 3, 4]) {
    const tampered = [...fields]; tampered[index] += 'x';
    expect(store.check(Buffer.from(tampered.join('.')).toString('base64url'), 'register', 'browser')).toBeUndefined();
  }
  expect(store.consume(challenge, 'register', 'browser')).toBe(true);
  expect(store.consume(challenge, 'register', 'browser')).toBe(false);
});

it('签名和外层 base64url 都要求规范编码，不能换一种编码重放', () => {
  const store = new ChallengeStore(() => new Date(0));
  const challenge = store.issue({ purpose: 'login' }, 'browser');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const fields = Buffer.from(challenge, 'base64url').toString().split('.');
  const signature = fields[4]!;
  fields[4] = signature.slice(0, -1) + alphabet[alphabet.indexOf(signature.at(-1)!) + 1];
  expect(Buffer.from(fields[4]!, 'base64url')).toEqual(Buffer.from(signature, 'base64url'));
  expect(store.check(Buffer.from(fields.join('.')).toString('base64url'), 'login', 'browser')).toBeUndefined();
  expect(store.check(`${challenge}=`, 'login', 'browser')).toBeUndefined();
});

it('匿名申请不占存储，已成功消费的防重放记录有固定上限且到期可回收', () => {
  const clock = new Clock(); clock.freeze(); const store = new ChallengeStore(clock.now);
  const victim = store.issue({ purpose: 'login' }, 'victim');
  for (let n = 0; n < MAX_USED_CHALLENGES * 2; n++) store.issue({ purpose: 'login' }, 'attacker');
  expect(store.consume(victim, 'login', 'victim')).toBe(true);
  for (let n = 1; n < MAX_USED_CHALLENGES; n++) {
    const challenge = store.issue({ purpose: 'login' }, 'verified-browser');
    expect(store.consume(challenge, 'login', 'verified-browser')).toBe(true);
  }
  const extra = store.issue({ purpose: 'login' }, 'verified-browser');
  expect(() => store.consume(extra, 'login', 'verified-browser')).toThrow('暂时繁忙');
  expect(store.consume(victim, 'login', 'victim')).toBe(false);
  clock.advance(300_000);
  expect(store.check(extra, 'login', 'verified-browser')).toBeUndefined();
  expect(store.consume(store.issue({ purpose: 'login' }, 'fresh'), 'login', 'fresh')).toBe(true);
});

it('Server 重启丢弃签名密钥，旧挑战与其重放均不可用', () => {
  const now = () => new Date(); const old = new ChallengeStore(now); const fresh = new ChallengeStore(now);
  const challenge = old.issue({ purpose: 'login' }, 'browser');
  expect(fresh.check(challenge, 'login', 'browser')).toBeUndefined();
});
