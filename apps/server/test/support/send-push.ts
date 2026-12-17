import { createECDH, randomBytes } from 'node:crypto';
import webPush from 'web-push';
import { webPushSender } from '../../src/domain/push.ts';

// Sends one push with the Server's sender, through the proxy named in the argument (push-proxy.test.ts). A process
// of its own because web-push takes no CA: the test's certificate is trusted through NODE_EXTRA_CA_CERTS.

const [proxy] = process.argv.slice(2);
const receiver = createECDH('prime256v1');
receiver.generateKeys();
await webPushSender(
  {
    // A name that resolves nowhere: without the proxy there is nowhere to go.
    endpoint: 'https://push.example.invalid/send/fixture',
    keys: { p256dh: receiver.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') },
  },
  '{"fixture":true}',
  {
    vapidDetails: { ...webPush.generateVAPIDKeys(), subject: 'mailto:test@example.com' },
    TTL: 60,
    timeout: 5000,
    contentEncoding: 'aes128gcm',
    proxy,
  },
);
