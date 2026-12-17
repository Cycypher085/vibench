import { Page, RowsSkeleton, TopBar } from '@/components/panel.tsx';
import { cn } from 'cn';

/** The width of the page being loaded: column (the narrow page), wide (as the home page), full (the issue page, the Workbench, herdr). */
export type PageLoadingWidth = 'column' | 'wide' | 'full';

/**
 * The stand-in for a page that is still being fetched: the bar with the way home and the menu, whose trail
 * the page fills in, and the rows, both as wide as the page, so that nothing jumps when the page arrives.
 */
export function PageLoading({ width = 'column' }: { width?: PageLoadingWidth }) {
  return (
    <>
      <TopBar crumbs={[{ label: '' }]} wide={width === 'wide'} full={width === 'full'} />
      <Page wide={width === 'wide'} className={cn(width === 'full' && 'max-w-none')}>
        <div role="status" className="space-y-4 py-4">
          <p className="text-sm text-muted-foreground">正在加载页面…</p>
          <RowsSkeleton />
        </div>
      </Page>
    </>
  );
}
