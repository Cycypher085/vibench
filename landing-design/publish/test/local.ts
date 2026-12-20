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
    tools: ['none'],
    orchestration: ['none'],
    os: 'linux',
    machines: { 'mac-arm': '0', 'mac-intel': '0', linux: '1', windows: '0' },
    permission: 'all',
    sandbox: 'none',
  },
};
async function post(expected: number, fields = {}, source = origin) {
  const res = await fetch(origin + '/survey/submit', {
    method: 'POST',
    headers: { origin: source, 'content-type': 'application/json' },
    body: JSON.stringify({ ...sample, ...fields }),
  });
  console.log(res.status);
  assert.equal(res.status, expected);
}
await post(403, {}, 'https://example.org');
await post(400, { email: '' });
await post(413, { website: '字'.repeat(3000) });
await post(form.version === 1 ? 204 : 503, { email: 'bot@example.org', website: 'spam' });
await post(form.version === 1 ? 204 : 503, { email: 'fast@example.org', elapsed_ms: 2999 });
await post(form.version === 1 ? 204 : 503);
await post(429);
