import { afterEach, expect, it } from '@vibench/test-kit';
import { decide, roundOf, type DecisionContext } from '../src/domain/issue-sessions/report-decision.ts';
import { reportFixture, T, addSession } from './support/report-fixture.ts';

const context: DecisionContext = { source: 'start', verificationMode: 'auto', autoReview: false, round: { review: false, verification: false } };
for (const source of ['start', 'execute', 'manual', 'review', 'verification'] as const)
  for (const verificationMode of ['auto', 'off'] as const)
    for (const verdict of ['pass', 'fail', 'needs_user'] as const)
      it(`${source}/${verificationMode}/${verdict}：已有验证直接用结论`, () => {
        expect(decide({ development: 'done', verification: 'done', verdict, reviewReport: true }, { ...context, source, verificationMode, autoReview: true })).toEqual({ verdict });
      });
for (const development of ['none', 'unfinished'] as const)
  it(`${development}：回合结束`, () => expect(decide({ development, verification: 'none' }, { ...context, autoReview: true })).toEqual({ attention: 'turn_end' }));
for (const verificationMode of ['auto', 'off'] as const)
  for (const autoReview of [true, false])
    for (const review of [true, false])
      for (const verification of [true, false])
        it(`完成：${verificationMode}/${autoReview}/${review}/${verification}`, () => {
          const expected = autoReview && !review ? { followUp: 'review' } : verificationMode === 'auto' && !verification ? { followUp: 'verification' } : { attention: 'development_done' };
          expect(decide({ development: 'done', verification: 'none' }, { ...context, verificationMode, autoReview, round: { review, verification } })).toEqual(expected);
        });
it('Code Review 没报告优先于验证结论', () => expect(decide({ verification: 'done', verdict: 'pass' }, { ...context, source: 'review' })).toEqual({ attention: 'review_missing' }));
for (const verificationMode of ['auto', 'off'] as const)
  for (const verification of [true, false])
    it(`Code Review 有报告：${verificationMode}/${verification}`, () => expect(decide({ verification: 'none', reviewReport: true }, { ...context, source: 'review', autoReview: true, verificationMode, round: { review: false, verification } })).toEqual(verificationMode === 'auto' && !verification ? { followUp: 'verification' } : { attention: 'development_done' }));
it('验证会话没结论不再开会话', () => expect(decide({ verification: 'none' }, { ...context, source: 'verification', autoReview: true })).toEqual({ attention: 'verification_missing' }));

for (const autoVerification of [false, true])
  it(`手动 Code Review 不开始新一轮、不占自动次数，已有自动验证=${autoVerification}`, () => {
    const f = reportFixture(); fixtures.push(f);
    addSession(f.db, 'auto-review', 'review', 'review');
    if (autoVerification) addSession(f.db, 'auto-verification', 'verification', 'verification');
    const manual = addSession(f.db, 'manual-review', 'review');
    const round = roundOf(f.db, manual);
    expect(round).toEqual({ review: true, verification: autoVerification });
    expect(decide({ verification: 'none', reviewReport: true }, { ...context, source: manual.source, autoReview: true, round })).toEqual(autoVerification ? { attention: 'development_done' } : { followUp: 'verification' });
  });
for (const verdict of ['pass', 'fail', 'needs_user'] as const)
  it(`手动验证 ${verdict} 直接生效，不自动接力，也不开始新一轮`, () => {
    const f = reportFixture(); fixtures.push(f);
    addSession(f.db, 'auto-review', 'review', 'review');
    const manual = addSession(f.db, 'manual-verification', 'verification');
    const round = roundOf(f.db, manual);
    expect(round).toEqual({ review: true, verification: false });
    expect(decide({ verification: 'done', verdict }, { ...context, source: manual.source, autoReview: true, round })).toEqual({ verdict });
  });
it('仅有手动 review 和 verification 都不占自动次数', () => {
  const f = reportFixture(); fixtures.push(f);
  const review = addSession(f.db, 'manual-review', 'review');
  expect(roundOf(f.db, review)).toEqual({ review: false, verification: false });
  const verification = addSession(f.db, 'manual-verification', 'verification');
  expect(roundOf(f.db, verification)).toEqual({ review: false, verification: false });
});

const fixtures: ReturnType<typeof reportFixture>[] = [];
afterEach(() => fixtures.splice(0).forEach(({ db }) => db.$client.close()));
it('一轮从最近的做事会话起，只数第一条消息 origin 匹配的自动会话，不计 side 和后来的会话', () => {
  const f = reportFixture(); fixtures.push(f);
  const review = addSession(f.db, 'review', 'review', 'review');
  const manualVerification = addSession(f.db, 'manual-verification', 'verification');
  expect(roundOf(f.db, manualVerification)).toEqual({ review: true, verification: false });
  const verification = addSession(f.db, 'auto-verification', 'verification', 'verification');
  expect(roundOf(f.db, verification)).toEqual({ review: true, verification: true });
  expect(roundOf(f.db, review)).toEqual({ review: true, verification: false });
  const next = addSession(f.db, 'next', 'manual');
  expect(roundOf(f.db, next)).toEqual({ review: false, verification: false });
  const wrong = addSession(f.db, 'wrong', 'review', 'verification');
  expect(roundOf(f.db, wrong)).toEqual({ review: false, verification: false });
});

for (const plan of [false, true])
  for (const development of ['none', 'unfinished', 'done'] as const)
    it(`规划 plan=${plan}/${development} 不接力`, () => {
      expect(decide({ verification: 'none', development, plan }, { ...context, planning: true, autoReview: true }))
        .toEqual({ attention: plan ? 'plan' : 'turn_end' });
    });
it('规划回报仍以事实上的验证结论优先', () => {
  expect(decide({ verification: 'done', verdict: 'pass', plan: true }, { ...context, planning: true })).toEqual({ verdict: 'pass' });
});
