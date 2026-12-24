import { useEffect, useState } from 'react';
import type { CompanionView } from '@vibench/http';
import { api } from '@/app/runtime.ts';
import { Pause, Play } from 'lucide-react';
type Assets = CompanionView['assets'];
async function load(slot: 'film' | 'poster' | 'icon', data: { size: number; sha256: string }, signal: AbortSignal) {
  if (data.size <= 0 || data.size > 10000000) throw Error('size');
  const bytes = new Uint8Array(data.size);
  for (let offset = 0; offset < data.size; ) {
    if (offset > 0) await new Promise((r) => setTimeout(r, 380));
    signal.throwIfAborted();
    const part = await api.companion.asset(slot, offset, signal);
    if (part.offset !== offset || !part.data) throw Error('offset');
    const raw = atob(part.data);
    bytes.set(
      Uint8Array.from(raw, (x) => x.charCodeAt(0)),
      offset,
    );
    offset += raw.length;
  }
  const sum = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
  if (sum !== data.sha256) throw Error('incomplete');
  signal.throwIfAborted();
  return URL.createObjectURL(
    new Blob([bytes], { type: slot === 'film' ? 'video/mp4' : slot === 'icon' ? 'image/png' : 'image/webp' }),
  );
}
function useArt(assets: Assets, slot: 'film' | 'poster' | 'icon') {
  const [url, set] = useState<string>();
  const file = assets?.[slot];
  useEffect(() => {
    set(undefined);
    if (!file) return;
    let owned = '';
    const ctrl = new AbortController();
    load(slot, file, ctrl.signal)
      .then((u) => {
        if (ctrl.signal.aborted) return URL.revokeObjectURL(u);
        owned = u;
        set(u);
      })
      .catch(() => {});
    return () => {
      ctrl.abort();
      if (owned) URL.revokeObjectURL(owned);
    };
  }, [slot, file?.sha256, file?.size]);
  return url;
}
export function useAssets(assets: Assets, still: boolean) {
  const poster = useArt(assets, 'poster'),
    icon = useArt(assets, 'icon');
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const f = () => setReduced(mq.matches);
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, []);
  const film = useArt(poster && !still && !reduced ? assets : undefined, 'film');
  return { poster, film, icon };
}
export function Art({ art, open }: { art: ReturnType<typeof useAssets>; open: () => void }) {
  const [paused, pause] = useState(false),
    [failed, fail] = useState(false);
  return (
    <div className="sky">
      {art.poster && <img src={art.poster} alt="" />}
      {art.film && !paused && !failed && (
        <video
          playsInline
          muted
          autoPlay
          loop
          poster={art.poster}
          src={art.film}
          onError={() => fail(true)}
          ref={(node) => {
            if (node) {
              node.muted = true;
              node.play().catch(() => {
                if (node.isConnected) pause(true);
              });
            }
          }}
        />
      )}
      {art.film && !failed && (
        <button className="motion" aria-label={paused ? '播放背景' : '暂停背景'} onClick={() => pause(!paused)}>
          {paused ? <Play /> : <Pause />}
        </button>
      )}
      <button className="nova" aria-label="打开今日简报" onClick={open}>
        ✦
      </button>
    </div>
  );
}
