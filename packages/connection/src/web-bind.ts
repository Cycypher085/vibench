import { isIP } from 'node:net';

/** Tailscale's addresses: 100.64.0.0/10 and fd7a:115c:a1e0::/48. */
export function inTailnet(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b] = address.split('.').map(Number);
    return a === 100 && b! >= 64 && b! <= 127;
  }
  return address.toLowerCase().startsWith('fd7a:115c:a1e0:');
}

/** Shared by the installed CLI and the Server. Unlike devices.bind, there is no wildcard override. */
export function webBindProblem(address: string): string | undefined {
  if (address === '0.0.0.0' || address === '::') return '不接受通配地址，请指定这台 Mac 的局域网 IPv4 地址';
  if (isIP(address) === 6) return '不支持 IPv6，请指定这台 Mac 的局域网 IPv4 地址';
  if (isIP(address) !== 4) return '必须是这台 Mac 的局域网 IPv4 地址';
  const [a, b] = address.split('.').map(Number);
  if (a === 127) return '不接受回环地址，本机入口已经开放';
  if (
    a === 10 ||
    (a === 172 && b! >= 16 && b! <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    inTailnet(address)
  )
    return;
  return '只接受局域网或 Tailscale 的 IPv4 地址，不接受公网地址';
}
