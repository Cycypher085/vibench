import { MoonStar } from 'lucide-react';
import { Wordmark } from '@/components/wordmark.tsx';
import { WEB_BUILD } from '@/lib/web-build.ts';
import './pair-brand.css';

export const mobileTrial =
  import.meta.env.VITE_COMPANION === '1' &&
  /^https:\/\/vb-mobile-[a-f0-9]{10}\.pages\.dev$/.test(WEB_BUILD.origin ?? '');

export function PairBrand() {
  if (import.meta.env.VITE_COMPANION === '1')
    return (
      <div className="mb-brand">
        {WEB_BUILD.appName ? (
          <img alt="" className="size-9 rounded-[10px]" src="/icons/companion-apple-touch-icon.png" />
        ) : (
          <MoonStar aria-hidden="true" />
        )}
        {WEB_BUILD.appName ?? 'VIBENCH'}
        <small>星蚀</small>
      </div>
    );
  return (
    <div className="mb-10">
      <Wordmark />
    </div>
  );
}

export function CompanionLoading() {
  return (
    <main className="flex min-h-dvh flex-col justify-center px-5">
      <PairBrand />
      <p role="status" className="text-sm text-muted-foreground">正在连接你的 Mac…</p>
    </main>
  );
}
