import { MessagesSquare, PanelRightOpen } from 'lucide-react';
import { type ComponentProps, type ReactNode, type RefObject, useState } from 'react';
import type { PanelImperativeHandle, PanelSize } from 'react-resizable-panels';
import { Button } from '@/components/ui/button';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import type { Issue } from '@/lib/api/types.ts';
import type { WorkbenchLayout } from '@/lib/workbench-layout.ts';
import { IssueColumn } from './IssueColumn.tsx';

/** The folded session pane: a strip this wide. */
const SESSION_STRIP = 48;

/**
 * The issue column and, beside it, the session pane: the Workbench's detail and the issue page on a
 * desktop alike. The seam between them drags, and the pane folds to a strip at the right edge (its
 * header's 收起会话栏) and opens again from it, whatever the issue is doing. Its width and fold are
 * the Workbench's layout, kept in this browser (lib/workbench-layout.ts), so either page shows the
 * pane as the user last left it on the other.
 */
export function IssueBesideSession({
  issue,
  panelRef,
  layout,
  update,
  session,
}: {
  issue: Issue;
  panelRef: RefObject<PanelImperativeHandle | null>;
  layout: WorkbenchLayout;
  update: (changes: Partial<WorkbenchLayout>) => void;
  /** The session pane, handed the fold for its header. */
  session: (onCollapse: () => void) => ReactNode;
}) {
  return (
    <ResizablePanelGroup id="workbench-detail" orientation="horizontal">
      <ResizablePanel id="issue" minSize={420} style={{ overflow: 'hidden' }}>
        <IssueColumn issue={issue} />
      </ResizablePanel>
      <ResizableHandle aria-label="调整会话栏宽度" />
      <OpeningPanel
        id="session"
        panelRef={panelRef}
        opening={layout.sessionCollapsed ? SESSION_STRIP : layout.session}
        minSize={360}
        maxSize={960}
        collapsible
        collapsedSize={SESSION_STRIP}
        groupResizeBehavior="preserve-pixel-size"
        onResize={folding(
          SESSION_STRIP,
          (width) => update({ session: width, sessionCollapsed: false }),
          () => update({ sessionCollapsed: true }),
        )}
        style={{ overflow: 'hidden' }}
      >
        {layout.sessionCollapsed ? (
          <SessionStrip onExpand={() => panelRef.current?.resize(layout.session)} />
        ) : (
          session(() => panelRef.current?.collapse())
        )}
      </OpeningPanel>
    </ResizablePanelGroup>
  );
}

/** Opens the folded session pane at its remembered width; an open one stays as it is. */
export function unfoldSession(panelRef: RefObject<PanelImperativeHandle | null>, layout: WorkbenchLayout) {
  if (layout.sessionCollapsed) panelRef.current?.resize(layout.session);
}

/** The session pane folded to a strip at the right edge: one press opens it again. */
function SessionStrip({ onExpand }: { onExpand: () => void }) {
  return (
    <div className="flex h-full w-12 flex-col items-center gap-2 bg-background py-1.5">
      <Button variant="ghost" size="icon" aria-label="展开会话栏" title="展开会话栏" onClick={onExpand}>
        <PanelRightOpen className="size-4.5" />
      </Button>
      <MessagesSquare aria-hidden className="size-4 text-muted-foreground" />
      <span className="text-xs font-bold text-muted-foreground [writing-mode:vertical-rl]">会话</span>
    </div>
  );
}

/**
 * A pane that folds to a strip, opening at the width the layout remembers. That width is read once,
 * when the pane mounts with its group (another breakpoint, back from a plan review): a panel
 * re-registers with its group whenever its size props change, and the pane's own onResize changes
 * the remembered width on every move of a drag, so following it would re-register the panel in the
 * middle of the drag and end the drag after its first move.
 */
export function OpeningPanel({ opening, ...props }: Omit<ComponentProps<typeof ResizablePanel>, 'defaultSize'> & { opening: number }) {
  const [size] = useState(opening);
  return <ResizablePanel defaultSize={size} {...props} />;
}

/** A panel's onResize that tells a fold (down to its strip) from a new width. */
export function folding(strip: number, widened: (width: number) => void, folded: () => void) {
  return (size: PanelSize) => {
    if (size.inPixels <= strip + 1) folded();
    else widened(Math.round(size.inPixels));
  };
}
