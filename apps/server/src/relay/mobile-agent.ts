import { HttpsProxyAgent } from 'https-proxy-agent';

// Opt-in on an isolated mobile instance. Only CONNECT to the configured TLS
// relay goes through the local proxy. Keep TLS verification and the host name.
export function mobileAgent(url: string, env: NodeJS.ProcessEnv = process.env) {
  const proxy = env.VIBENCH_MOBILE_RELAY_PROXY;
  if (!env.VIBENCH_MOBILE_DIR || !proxy || !url.startsWith('wss://')) return {};
  const port = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/?$/.exec(proxy)?.[1];
  if (!port || Number(port) > 65535) throw new Error('Invalid mobile relay proxy');
  return { agent: new HttpsProxyAgent(proxy) };
}

// Opt-in isolated control/data sockets only. Never change the pairing URL,
// enrollment, or a production host. The destination is derived, not user input.
export function mobileTransport(url: string, env: NodeJS.ProcessEnv = process.env): string {
  const tag = env.VIBENCH_COMPANION_EDGE || env.VIBENCH_SYNTHETIC_EDGE;
  const dir = env.VIBENCH_COMPANION_EDGE ? env.VIBENCH_RELAY_STATE_DIR : env.VIBENCH_EDGE_LAB;
  if (env.VIBENCH_PAGE_RELAY !== '1' || !tag || !dir || !env.VIBENCH_MOBILE_DIR) return url;
  if (env.VIBENCH_COMPANION_EDGE && env.VIBENCH_SYNTHETIC_EDGE) throw new Error('Ambiguous relay');
  if (
    !/^[a-f0-9]{10}$/.test(tag) ||
    env.VIBENCH_WEB_ORIGIN !== 'https://vb-mobile-' + tag + '.pages.dev' ||
    env.VIBENCH_RELAY_URL !== url ||
    !/^wss:\/\/vb-relay-[0-9a-f]{10}\.[a-z0-9-]+\.workers\.dev\/ws$/.test(url) ||
    new URL(url).hostname.split('.')[0] !== 'vb-relay-' + tag
  )
    throw new Error('Mismatched isolated relay');
  return 'wss://vb-mobile-' + tag + '.pages.dev/host-ws';
}
