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
        <MoonStar aria-hidden="true" />
        VIBENCH
        <small>{mobileTrial ? '星蚀 · 测试' : '星蚀'}</small>
      </div>
    );
  return (
    <div className="mb-10">
      <Wordmark />
    </div>
  );
}
