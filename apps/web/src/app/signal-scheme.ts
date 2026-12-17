import { useLayoutEffect, useMemo } from 'react';
import { type CategoryOf, categoryOfReasons } from '@/lib/attention.ts';
import { applySignalCss, saveSignalCss } from '@/lib/signal-cache.ts';
import { resolveScheme, schemeCss } from '@/lib/signal-scheme.ts';
import { useAppearance } from './queries.ts';

/**
 * Which category of 待你处理 a reason is in, the one way components ask it: the account's grouping
 * (外观, the reasons the user moved), the default one until it is read.
 */
export function useCategoryOf(): CategoryOf {
  const reasons = useAppearance().data?.settings.reasons;
  return useMemo(() => categoryOfReasons(reasons), [reasons]);
}

/**
 * Paints the page in the account's colours (AppLayout, once logged in): the CSS of its scheme over
 * index.css's assignment layer, in <style id="vibench-signals">, and kept for the next open's first
 * frame (lib/signal-cache.ts). Before a layout effect, so that no frame is drawn in the colours
 * before. Until the appearance is read, what the first frame put in stays; logging out leaves the
 * last colours for the login page.
 */
export function useAppliedSignals(enabled: boolean): void {
  const settings = useAppearance(enabled).data?.settings;
  const css = useMemo(() => (settings ? schemeCss(resolveScheme(settings)) : undefined), [settings]);
  useLayoutEffect(() => {
    if (css === undefined) return;
    applySignalCss(css);
    saveSignalCss(css);
  }, [css]);
}
