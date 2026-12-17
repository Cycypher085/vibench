import { cn } from 'cn';
import * as ResizablePrimitive from 'react-resizable-panels';

// shadcn's Resizable (react-resizable-panels v4: Group, Panel, Separator), as the seams of the
// signal panel: a 1px Panel Seam between panes. Pointing at it darkens it to Track Grey; holding
// or focusing it turns it Signal Focus Amber, the colour of where the user has put a hand.

function ResizablePanelGroup({ className, ...props }: ResizablePrimitive.GroupProps) {
  return (
    <ResizablePrimitive.Group
      data-slot="resizable-panel-group"
      className={cn('flex h-full w-full aria-[orientation=vertical]:flex-col', className)}
      {...props}
    />
  );
}

function ResizablePanel({ ...props }: ResizablePrimitive.PanelProps) {
  return <ResizablePrimitive.Panel data-slot="resizable-panel" {...props} />;
}

function ResizableHandle({ className, ...props }: ResizablePrimitive.SeparatorProps) {
  return (
    <ResizablePrimitive.Separator
      data-slot="resizable-handle"
      className={cn(
        'relative z-10 flex w-px items-center justify-center bg-panel-edge transition-colors duration-150 outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-2 after:-translate-x-1/2',
        'data-[separator=hover]:bg-track data-[separator=active]:w-0.5 data-[separator=active]:bg-ring data-[separator=focus]:w-0.5 data-[separator=focus]:bg-ring',
        className,
      )}
      {...props}
    />
  );
}

export { ResizableHandle, ResizablePanel, ResizablePanelGroup };
