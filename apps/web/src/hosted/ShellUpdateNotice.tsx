import { RefreshCw, X } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { shellNotice, type ShellUpdates } from '@/lib/shell-update.ts';

/**
 * 新版本已就绪 across the top of a hosted page (lib/shell-update.ts): 刷新, which hands the drafts over
 * first, and 关闭 for the rest of this page. Without the runtime, so the pages before the app (连接你的
 * Mac, the probe page) have it too; the app's pages through app/ShellUpdateBanner.tsx.
 */
export function ShellUpdateNotice({ updates }: { updates: ShellUpdates }) {
  const view = useSyncExternalStore(updates.watch, () => updates.view);
  const notice = shellNotice(view);
  if (!notice) return null;
  const act = { refresh: updates.refresh, force_refresh: updates.forceRefresh };
  return (
    <section role="status" aria-label="新版本提示" className="border-b border-panel-edge bg-desk px-4 py-3">
      <div className="mx-auto flex max-w-screen-2xl items-start gap-3">
        <RefreshCw className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold">{notice.title}</p>
          <p className="mt-1 leading-relaxed text-muted-foreground">{notice.body}</p>
          {notice.action && (
            <Button variant="secondary" size="sm" className="mt-2.5" onClick={act[notice.action.kind]}>
              {notice.action.label}
            </Button>
          )}
        </div>
        {view.outcome !== 'reloading' && (
          <Button variant="ghost" size="icon-sm" className="-mt-1 -mr-2" aria-label="关闭" onClick={updates.dismiss}>
            <X />
          </Button>
        )}
      </div>
    </section>
  );
}
