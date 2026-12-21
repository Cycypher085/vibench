import test from 'node:test';
import assert from 'node:assert/strict';
import form from '../../survey/form.json' with { type: 'json' };
import { validate } from '../worker/validate.ts';

const sample = {
  version: form.version,
  ...(form.version >= 2 ? { consent: true } : {}),
  email: ' name@example.org ',
  website: '',
  elapsed_ms: 3000,
  answers: {
    tools: ['none'],
    orchestration: ['other'],
    os: 'linux',
    machines: { mac: '0', windows: '0', linux: '1' },
    permission: 'all',
    sandbox: 'none',
  },
};
test('v3 requires fresh consent and distinct option IDs', () => {
  assert.equal(form.version, 3);
  assert.deepEqual(validate({ ...sample, version: 2 }), ['form']);
  assert.deepEqual(validate({ ...sample, consent: false }), ['form']);
  const answers = { ...sample.answers, tools: ['pi', 'grok-build'], orchestration: ['t3-code', 'herdr'] };
  assert.deepEqual(validate({ ...sample, answers }), []);
  const machines = { 'mac-arm': '1', 'mac-intel': '0', windows: '0', linux: '0' };
  assert.deepEqual(validate({ ...sample, answers: { ...answers, machines } }), ['machines']);
});
test('no Mac, optional other and message, exclusive none and bounded text', () => {
  assert.deepEqual(validate(sample), []);
  for (const answers of [
    { tools: ['none', 'other'] },
    { tools: ['other', 'other'] },
    { tools_other: 'hidden' },
    { orchestration_other: '文'.repeat(101) },
    { message: '文'.repeat(1001) },
    { machines: { ...sample.answers.machines, linux: '0' } },
    { extra: true },
  ])
    assert.ok(validate({ ...sample, answers: { ...sample.answers, ...answers } }).length);
  for (const email of ['a@', 'a @b.com', 'a@b..com', 'x\ny@example.org'])
    assert.deepEqual(validate({ ...sample, email }), ['email']);
});
test('seed 417: every permitted combination passes, corrupting one answer identifies it', () => {
  let seed = 417;
  const pick = (keys: string[]) => keys[(seed = (seed * 16807) % 2147483647) % keys.length];
  for (let i = 0; i < 200; i++) {
    const answers: Record<string, unknown> = {};
    for (const [key, q] of Object.entries(form.questions)) {
      const keys = Object.keys(q.options);
      const value = pick(keys);
      answers[key] =
        q.type === 'multi'
          ? [value]
          : q.type === 'counts'
            ? Object.fromEntries(keys.map((k, j) => [k, pick(j ? form.counts : form.counts.slice(1))]))
            : value;
    }
    assert.deepEqual(validate({ ...sample, answers }), []);
    const key = pick(Object.keys(answers));
    assert.deepEqual(validate({ ...sample, answers: { ...answers, [key]: 'constructor' } }), [key]);
  }
});
