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
