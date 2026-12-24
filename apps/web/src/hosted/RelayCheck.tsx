import { Radio } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { WEB_BUILD } from '@/lib/web-build.ts';

// Keep the schema library out of the unpaired shell. Type-check against its wire literal.
const RELAY_SUBPROTOCOL: typeof import('@vibench/connection/relay').RELAY_SUBPROTOCOL = 'vibench-relay-v1';

// A deliberate tap opens a blank connection and closes it on upgrade.
// No pairing link, host id, application data, clipboard or persistent state.
export function RelayCheck() {
  const running = useRef<(() => void) | undefined>(undefined);
  const [status, say] = useState('');
  useEffect(() => () => running.current?.(), []);
  const gateway = WEB_BUILD.relayGateway;
  if (!gateway || location.origin !== WEB_BUILD.origin) return null;
  function check() {
    if (running.current || !gateway) return;
    if (!navigator.onLine) return say('手机似乎离线了。请先连上网络。');
    const failure = '未能建立长连接。试试切换 Wi-Fi 和蜂窝网络，再检查一次。';
    try {
      const socket = new WebSocket(gateway, RELAY_SUBPROTOCOL);
      say('正在检查…');
      const stop = () => {
        clearTimeout(timeout);
        socket.onopen = socket.onclose = socket.onerror = null;
        socket.close();
        running.current = undefined;
      };
      const finish = (value: string) => {
        stop();
        say(value);
      };
      const timeout = setTimeout(() => finish(failure), 8500);
      running.current = stop;
      socket.onopen = () =>
        finish(socket.protocol === RELAY_SUBPROTOCOL ? '中转已连通。配对时请保持 Mac 在线。' : failure);
      socket.onclose = socket.onerror = () => finish(failure);
    } catch {
      say(failure);
    }
  }
  return (
    <div className="mt-3 text-[13px] leading-relaxed text-muted-foreground">
      <button type="button" className="flex items-center gap-2" onClick={check} disabled={!!running.current}>
        <Radio aria-hidden="true" className="size-4" />
        检查连接
      </button>
      <p role="status">{status}</p>
    </div>
  );
}
