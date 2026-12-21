// Run against a fresh local wrangler dev process only.
import assert from 'node:assert/strict';
import form from '../../survey/form.json' with { type: 'json' };
const origin = 'http://127.0.0.1:8787';
const sample = {
  version: form.version,
  ...(form.version >= 2 ? { consent: true } : {}),
  website: '',
  elapsed_ms: 3000,
  email: ' normal@example.org ',
  answers: {
    tools: [],
    orchestration: [],
    personal_agents: ['none'],
    personal_agent_intent: 'yes',
    os: 'linux',
    machines: { mac: '0', linux: '1', windows: '0' },
    permission: 'all',
    sandbox: 'none',
  },
};
async function post(expected: number, fields = {}, source = origin, route = 'submit') {
  const res = await fetch(origin + '/survey/' + route, {
    method: 'POST',
    headers: { origin: source, 'content-type': 'application/json' },
    body: JSON.stringify(route === 'submit' ? { ...sample, ...fields } : { email: sample.email }),
  });
  console.log(res.status);
  assert.equal(res.status, expected);
}
await post(403, {}, 'https://example.org');
await post(400, { email: '' });
await post(413, { website: '字'.repeat(3000) });
const paused = process.argv.includes('--public-paused');
await post(paused ? 503 : 403, {}, origin, 'resend');
const submission = paused ? (form.version === 1 ? 204 : 503) : 403;
await post(submission, { elapsed_ms: 2999 });
await post(submission);
await post(429);
