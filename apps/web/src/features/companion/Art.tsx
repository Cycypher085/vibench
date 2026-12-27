import { linkMetrics } from '../../lib/tunnel/metrics.ts';
import { useEffect, useRef, useState } from 'react';
import type { CompanionView } from '@vibench/http';
import { api } from '@/app/runtime.ts';
import { Pause, Play, RotateCw } from 'lucide-react';

type Assets = CompanionView['assets'];
type Slot = 'film' | 'poster' | 'icon';
type Transfer = { url?: string; failed?: boolean; folio?: boolean; transit?: boolean };
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Keep only verified blobs. A transport failure retries just the missing offset.
// No credentials, links, image bytes or blob URLs go into the PWA's public cache.
export async function readAsset(
  slot: Slot,
  size: number,
  sha256: string,
  signal: AbortSignal,
  ready: () => boolean,
  read = api.companion.asset,
  wait = sleep,
) {
  if (!Number.isSafeInteger(size) || size <= 0 || size > 10000000) throw Error('size');
  const bytes = new Uint8Array(size);
  let failures = 0;
  for (let offset = 0; offset < size; ) {
    signal.throwIfAborted();
    if (!ready()) {
      await wait(400);
      continue;
    }
    let part;
    try {
      linkMetrics.sample('asset');
      part = await read(slot, offset, signal);
    } catch (e) {
      signal.throwIfAborted();
      const status = (e as { status?: number }).status;
      if ((status && [400, 401, 403, 404].includes(status)) || ++failures > 5) throw e;
      await wait(Math.min(6000, 450 * 2 ** failures));
      continue;
    }
    if (part.offset !== offset || !part.data) throw Error('offset');
    const raw = atob(part.data);
    if (!raw.length || raw.length > size - offset) throw Error('length');
    for (let i = 0; i < raw.length; i++) bytes[offset + i] = raw.charCodeAt(i);
    offset += raw.length;
    failures = 0;
    if (offset < size) await wait(380);
  }
  const sum = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
  if (sum !== sha256) throw Error('incomplete');
  signal.throwIfAborted();
  const png = [137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n);
  return new Blob([bytes], { type: slot === 'film' ? 'video/mp4' : slot === 'icon' || png ? 'image/png' : 'image/webp' });
}

// Use this layout only with the authenticated matching canvas. A future PNG may have a different contact point.
export async function isOrbitPoster(blob: Blob, width=1402, height=1122) {
  if (blob.type !== 'image/png' || blob.size < 26) return false;
  const header = new DataView(await blob.slice(0, 24).arrayBuffer());
  return header.getUint32(12) === 0x49484452 && header.getUint32(16) === width && header.getUint32(20) === height;
}

function useArt(assets: Assets, slot: Slot, enabled: boolean) {
  const file = assets?.[slot];
  const [state, set] = useState<Transfer>({});
  const [retry, restart] = useState(0);
  const ready = useRef(enabled);
  useEffect(() => {
    ready.current = enabled;
  }, [enabled]);
  useEffect(() => {
    set({});
    if (!file) return;
    let owned = '';
    const ctrl = new AbortController();
    void readAsset(slot, file.size, file.sha256, ctrl.signal, () => ready.current && !document.hidden)
      .then(async (blob) => {
        const folio = slot === 'poster' && await isOrbitPoster(blob,1024,1536);
        const transit = folio || slot === 'poster' && await isOrbitPoster(blob);
        if (ctrl.signal.aborted) return;
        owned = URL.createObjectURL(blob);
        set({ url: owned, transit, folio });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) set({ failed: true });
      });
    return () => {
      ctrl.abort();
      if (owned) URL.revokeObjectURL(owned);
    };
  }, [slot, file?.sha256, file?.size, retry]);
  return { ...state, retry: () => restart((n) => n + 1) };
}
export function useAssets(assets: Assets, still: boolean, connected: boolean, inScene: boolean) {
  const poster = useArt(assets, 'poster', connected && inScene);
  const icon = useArt(assets, 'icon', connected && (!!poster.url || !assets?.poster || !!poster.failed));
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const f = () => setReduced(mq.matches);
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, []);
  const network = (navigator as Navigator & { connection?: { saveData?:boolean; effectiveType?:string } }).connection;
  const animated = !still && !reduced && !network?.saveData && !['slow-2g','2g'].includes(network?.effectiveType??'');
  const film = useArt(assets, 'film', connected && inScene && animated && !!poster.url);
  return {
    folio: !!poster.folio && !assets?.film,
    transit: !!poster.transit && !assets?.film,
    poster: poster.url,
    icon: icon.url,
    film: animated ? film.url : undefined,
    retry: poster.failed ? poster.retry : animated && film.failed ? film.retry : undefined,
  };
}
export function Art({ art, open, showing }: { art: ReturnType<typeof useAssets>; open: () => void; showing: boolean }) {
  const [paused, pause] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = video.current;
    if (!el || !art.film) return;
    if (!showing || paused) {
      el.pause();
      return;
    }
    let current = true;
    el.muted = true;
    void el.play().catch(() => {
      if (current) pause(true);
    });
    return () => {
      current = false;
      el.pause();
    };
  }, [art.film, showing, paused]);
  return (
    <div className="sky">
      {art.poster && <img src={art.poster} alt="" draggable={false} />}
      {art.film && (
        <video
          ref={video}
          playsInline
          muted
          loop
          poster={art.poster}
          src={art.film}
          onError={() => pause(true)}
          onPlay={() => pause(false)}
        />
      )}
      {art.retry ? (
        <button className="motion" aria-label="重新载入画面" onClick={art.retry}>
          <RotateCw />
        </button>
      ) : (
        art.film && (
          <button
            className="motion"
            aria-label={paused ? '播放背景' : '暂停背景'}
            onClick={() => {
              if (paused && video.current) {
                // Start inside the user gesture on iOS, including after a low-power autoplay refusal.
                void video.current.play().catch(() => pause(true));
              } else pause(true);
            }}
          >
            {paused ? <Play /> : <Pause />}
          </button>
        )
      )}
      <button className="nova" aria-label="打开今日简报" onClick={open}>
        ✦
      </button>
    </div>
  );
}
