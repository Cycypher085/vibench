// Test-only: the Server it is loaded into hands every Web Push to the check's push service
// (src/hosted/push-sink.ts at VIBENCH_E2E_PUSH_SINK) instead of encrypting it for a real one: the
// subscription, the final payload before encryption and the options the Server chose. The sink's
// answer stands for the push service's: 2xx sent, 404/410 gone, another status a failure, 0 a
// connection that failed. With VIBENCH_E2E_PUSH_RETRY_MS the one retry after a failure waits that
// many milliseconds instead of 30 seconds. The harness loads it with BUN_OPTIONS=--preload; nothing
// in production does (kb/plans/2026-10-29-hosted-pwa-relay/hosted-push.md「测试与验证」: a fake PushSender).
import { rewriteOnLoad } from './rewrite-on-load.ts';

const PUSH_MODULE = /\/apps\/server\/src\/domain\/push\.ts$/;
const sink = process.env.VIBENCH_E2E_PUSH_SINK;
const retryMs = Number(process.env.VIBENCH_E2E_PUSH_RETRY_MS);

const SEND = 'webPush.sendNotification(subscription, payload, options)';
const RETRY = '}, 30_000);';

/** Sends to the sink, from inside the Server's push module; plain JavaScript. */
const SINK_SENDER = `
async function vibenchE2ePushSink(subscription, payload, options) {
  const response = await fetch(process.env.VIBENCH_E2E_PUSH_SINK, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      subscription,
      payload,
      options: {
        TTL: options.TTL,
        urgency: options.urgency,
        topic: options.topic ?? null,
        contentEncoding: options.contentEncoding,
        subject: options.vapidDetails.subject,
        publicKey: options.vapidDetails.publicKey,
      },
    }),
  });
  const { status } = await response.json();
  if (status >= 200 && status < 300) return { statusCode: status };
  throw Object.assign(new Error(status ? 'push service answered ' + status : 'push service unreachable'), status ? { statusCode: status } : {});
}
`;

/** The push module's source sending to the sink (and retrying sooner); throws when an expression is not found. */
export function withPushSink(source: string, retryAfterMs?: number): string {
  if (source.split(SEND).length !== 2) throw new Error(`apps/server/src/domain/push.ts no longer sends with ${SEND}`);
  let changed = source.replace(SEND, 'vibenchE2ePushSink(subscription, payload, options)') + SINK_SENDER;
  if (retryAfterMs !== undefined) {
    if (changed.split(RETRY).length !== 2)
      throw new Error('apps/server/src/domain/push.ts no longer retries after 30_000 ms');
    changed = changed.replace(RETRY, `}, ${retryAfterMs});`);
  }
  return changed;
}

if (sink)
  rewriteOnLoad(PUSH_MODULE, (source) => withPushSink(source, Number.isInteger(retryMs) && retryMs > 0 ? retryMs : undefined));
