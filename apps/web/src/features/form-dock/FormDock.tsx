import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router';
import { cn } from 'cn';
import { Minus, PinOff } from 'lucide-react';
import { dock } from '@/app/runtime.ts';
import { useIssue, useProject } from '@/app/queries.ts';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip.tsx';
import { IssueStatusPlate } from '@/components/issue-state.tsx';
import { SESSION_BESIDE, useMediaQuery } from '@/components/use-media-query.ts';
import { chipDetails, chipLabel, clampWidth, isRewritten, type DockEntry } from '@/lib/form-dock.ts';
import { ProjectPicker } from '@/features/issue-form/ProjectPicker.tsx';
import { useWindowWidth } from './use-window-width.ts';
import { displayStatus } from '@/lib/workflow-state.ts';

const DockBody = lazy(() => import('./DockBody.tsx'));
export function FormDock({ children }: { children: ReactNode }) {
  const state = useSyncExternalStore(dock.watch, dock.get);
  const desktop = useMediaQuery(SESSION_BESIDE);
  const beforeOpen = useRef<HTMLElement | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const lastOutside = useRef<HTMLElement | null>(null);
  const previousActive = useRef<string | undefined>(undefined);
  const serial = state.focus?.serial;
  useLayoutEffect(() => {
    if (!desktop || !state.focus) return;
    if (state.active && !previousActive.current) beforeOpen.current = lastOutside.current ?? content.current;
    previousActive.current = state.active;
    const target =
      state.focus.target === 'restore'
        ? beforeOpen.current?.isConnected
          ? beforeOpen.current
          : content.current
        : state.focus.target === 'field'
          ? // The form's title field; its window's title while the form is still loading (the field takes it with autoFocus).
            (document.getElementById(`dock-window-${state.focus.id}`)?.querySelector<HTMLElement>('[data-dock-field]') ??
            document.getElementById(`dock-title-${state.focus.id}`))
          : document.getElementById(`${state.focus.target === 'chip' ? 'dock-chip' : 'dock-title'}-${state.focus.id}`);
    target?.focus();
  }, [serial, desktop]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (desktop && state.active && event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        dock.minimize();
      }
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [desktop, state.active]);
  const visible = desktop && state.entries.length > 0;
  return (
    <>
      <div
        ref={content}
        tabIndex={-1}
        className={visible ? 'pr-10 outline-none' : 'outline-none'}
        onFocusCapture={(event) => {
          lastOutside.current = event.target as HTMLElement;
        }}
      >
        {children}
      </div>
      {visible && (
        <nav
          aria-label="钉住的 Issue"
          className="fixed right-0 bottom-0 top-[var(--top-banners-height,0px)] z-40 flex w-10 flex-col border-l border-panel-edge bg-desk"
        >
          {state.storageError && (
            <div
              role="alert"
              className="border-b border-panel-edge px-1 py-3 text-xs text-destructive [writing-mode:vertical-rl]"
            >
              无法保存到浏览器，关闭页面会丢失修改
            </div>
          )}
          <div className="mt-auto flex min-h-0 flex-col overflow-y-auto">
            {state.entries.map((entry) => (
              <DockChip key={entry.id} entry={entry} />
            ))}
          </div>
        </nav>
      )}
      {visible &&
        state.entries.map((entry) => (entry.id === state.active ? <DockWindow key={entry.id} entry={entry} /> : null))}
    </>
  );
}
function DockChip({ entry }: { entry: DockEntry }) {
  const state = useSyncExternalStore(dock.watch, dock.get);
  const issue = useIssue(entry.issueId ?? '').data;
  const project = useProject(entry.projectId).data;
  const { pathname } = useLocation();
  const details = chipDetails(entry, project?.name ?? '项目', issue);
  return (
    // At the window's right edge, one under another: beside it, not over the next.
    <Tooltip content={details} side="left" align="center">
      <button
        id={`dock-chip-${entry.id}`}
        type="button"
        disabled={state.busy}
        aria-label={details}
        aria-expanded={state.active === entry.id}
        aria-controls={`dock-window-${entry.id}`}
        aria-current={entry.issueId && pathname.includes(`/issues/${entry.issueId}`) ? 'page' : undefined}
        className={cn(
          'flex min-h-24 max-h-52 w-full shrink-0 items-center gap-2 border-t border-panel-edge px-2 py-3 text-[0.8125rem] outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-50 [writing-mode:vertical-rl]',
          state.active === entry.id && 'bg-secondary text-foreground',
        )}
        onClick={() => (state.active === entry.id ? dock.minimize() : dock.open(entry.id))}
      >
        {entry.form && isRewritten(entry.form) && <span aria-hidden className="size-1.5 shrink-0 bg-current" />}
        <span className="min-h-0 truncate">{chipLabel(entry, issue)}</span>
      </button>
    </Tooltip>
  );
}
function DockWindow({ entry }: { entry: DockEntry }) {
  const state = useSyncExternalStore(dock.watch, dock.get);
  const issue = useIssue(entry.issueId ?? '').data;
  const project = useProject(entry.projectId).data;
  const viewport = useWindowWidth();
  const width = clampWidth(state.width, viewport);
  const [confirm, setConfirm] = useState<'unpin' | 'detail' | null>(null);
  const dragging = useRef<{ x: number; width: number } | null>(null);
  // A new issue's project is on the title line, in the picker it is changed in.
  const label = entry.issueId ? chipLabel(entry, issue) : '新建 Issue';
  const picking = !entry.issueId && entry.view === 'form';
  const details = chipDetails(entry, project?.name ?? '项目', issue);
  const dirty = entry.form && isRewritten(entry.form);
  const act = (action: 'unpin' | 'detail') => {
    if (dirty) setConfirm(action);
    else finish(action);
  };
  const finish = (action: 'unpin' | 'detail') => {
    setConfirm(null);
    if (action === 'unpin') dock.unpin(entry.id);
    else dock.toDetail(entry.id);
  };
  return (
    <section
      id={`dock-window-${entry.id}`}
      role="dialog"
      aria-modal="false"
      aria-labelledby={`dock-title-${entry.id}`}
      aria-describedby={`dock-description-${entry.id}`}
      style={{ width }}
      className="fixed right-10 bottom-0 top-[var(--top-banners-height,0px)] z-40 flex flex-col border border-panel-edge bg-background"
    >
      <div
        role="separator"
        aria-label="钉住窗口宽度"
        aria-orientation="vertical"
        aria-valuemin={Math.min(420, viewport - 360)}
        aria-valuemax={viewport - 360}
        aria-valuenow={width}
        tabIndex={0}
        className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none outline-none hover:bg-ring/30 focus-visible:bg-ring/50"
        onPointerDown={(event) => {
          if (event.button !== 0 || state.busy) return;
          dragging.current = { x: event.clientX, width };
          event.currentTarget.setPointerCapture(event.pointerId);
          event.preventDefault();
        }}
        onPointerMove={(event) => {
          if (dragging.current)
            dock.resize(clampWidth(dragging.current.width + dragging.current.x - event.clientX, viewport));
        }}
        onPointerUp={(event) => {
          dragging.current = null;
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
          dock.flush();
        }}
        onLostPointerCapture={() => {
          dragging.current = null;
        }}
        onKeyDown={(event) => {
          if (state.busy) return;
          const step = event.shiftKey ? 64 : 16;
          const next =
            event.key === 'ArrowLeft'
              ? width + step
              : event.key === 'ArrowRight'
                ? width - step
                : event.key === 'Home'
                  ? 420
                  : event.key === 'End'
                    ? viewport - 360
                    : undefined;
          if (next !== undefined) {
            event.preventDefault();
            dock.resize(clampWidth(next, viewport));
          }
        }}
      />
      <header className="shrink-0 border-b border-panel-edge bg-desk px-3 py-2">
        <div className={cn('flex justify-between gap-2', picking ? 'items-center' : 'items-start')}>
          <div className="min-w-0 flex-1">
            <h2
              id={`dock-title-${entry.id}`}
              tabIndex={-1}
              className="font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring wrap-anywhere"
            >
              {label}
            </h2>
            {issue && <IssueStatusPlate status={displayStatus(issue)} />}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {picking && (
              <span className="mr-1">
                <ProjectPicker
                  value={entry.projectId}
                  entryId={entry.id}
                  size="sm"
                  disabled={state.busy}
                  onChange={(next) => dock.retarget(entry.id, next)}
                />
              </span>
            )}
            <Button
              variant="ghost"
              size="icon"
              aria-label="最小化"
              disabled={state.busy}
              onClick={() => dock.minimize()}
            >
              <Minus />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="取消钉住"
              disabled={state.busy}
              onClick={() => act('unpin')}
            >
              <PinOff />
            </Button>
          </div>
        </div>
        <p id={`dock-description-${entry.id}`} className="mt-1 text-xs text-muted-foreground">
          {details}
        </p>
        {entry.view === 'form' && entry.issueId && (
          <Button variant="ghost" size="sm" disabled={state.busy} onClick={() => act('detail')}>
            回到详情
          </Button>
        )}
        {confirm && (
          <div role="alert" className="mt-2 border border-panel-edge p-2 text-sm">
            <p>{confirm === 'unpin' ? '取消钉住会丢掉没保存的修改' : '回到详情会丢掉没保存的修改'}</p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" disabled={state.busy} onClick={() => finish(confirm)}>
                丢掉
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setConfirm(null)}>
                留着
              </Button>
            </div>
          </div>
        )}
        {entry.recovered && (
          <details className="mt-2 text-sm">
            <summary>钉住时没保存的标题和描述不会再生效</summary>
            <label className="block">
              标题
              <input readOnly value={entry.recovered.title} className="w-full border border-input bg-background p-2" />
            </label>
            <label className="block">
              描述
              <textarea
                readOnly
                value={entry.recovered.description}
                className="min-h-32 w-full border border-input bg-background p-2"
              />
            </label>
          </details>
        )}
      </header>
      <div
        className={cn('flex min-h-0 flex-1 flex-col', entry.view === 'form' ? 'overflow-y-auto' : 'overflow-hidden')}
      >
        <Suspense
          fallback={
            <p role="status" className="p-4 text-sm">
              正在加载…
            </p>
          }
        >
          <DockBody entry={entry} />
        </Suspense>
      </div>
    </section>
  );
}
