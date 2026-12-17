import { cn } from 'cn';
import { Check, ChevronDown, ListTree, X } from 'lucide-react';
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { SignalMark } from '@/components/signals.tsx';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { type BlockKey, currentBlock } from '@/lib/issue-blocks.ts';
import { slotClass, type SignalPaint } from '@/lib/signal-scheme.ts';

// The block navigation in the issue column's header (issue header plan「4. 区块导航」): which block
// is being read as the column scrolls, and a table of the blocks to jump to. Each block registers
// itself from its `IssueSection` (`block`), only while it is drawn; their order is the page's.

/** How a block is listed: its name (待你处理's is the reason), its note, the paint of 待你处理. */
export interface BlockEntry {
  key: BlockKey;
  label: string;
  note?: string;
  paint?: SignalPaint;
}

interface Registered extends BlockEntry {
  mark: ReactNode;
  element: HTMLElement;
}

/** The registry of one issue column's blocks, with the column that scrolls them. */
export interface BlockRegistry {
  subscribe: (listener: () => void) => () => void;
  /** The blocks in the page's order; the same array until one comes, goes or changes. */
  blocks: () => readonly Registered[];
  set: (block: Registered) => void;
  remove: (key: BlockKey, element: HTMLElement) => void;
  /**
   * Scrolls the column to the block, at once when the user asks for less motion: the first to the
   * very top, the brief above it too; any other to 16px under the top (its scroll margin).
   */
  jump: (key: BlockKey) => void;
}

export function createBlockRegistry(scroller: RefObject<HTMLElement | null>): BlockRegistry {
  const held = new Map<BlockKey, Registered>();
  const listeners = new Set<() => void>();
  let ordered: readonly Registered[] = [];
  const changed = () => {
    ordered = [...held.values()].sort((a, b) =>
      a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    );
    for (const listener of listeners) listener();
  };
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    blocks: () => ordered,
    set: (block) => {
      held.set(block.key, block);
      changed();
    },
    remove: (key, element) => {
      if (held.get(key)?.element !== element) return;
      held.delete(key);
      changed();
    },
    jump: (key) => {
      const column = scroller.current;
      const block = held.get(key);
      if (!column || !block) return;
      const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      const behavior = still ? 'auto' : 'smooth';
      if (ordered[0] === block) column.scrollTo({ top: 0, behavior });
      else block.element.scrollIntoView({ block: 'start', behavior });
    },
  };
}

const RegistryContext = createContext<BlockRegistry | null>(null);

/** The issue column's registry, for its blocks and its header. */
export const BlockRegistryProvider = RegistryContext.Provider;

/**
 * Registers the block drawn in `element` while it is drawn. Outside an issue column (待你处理 on the
 * home page, the samples of the appearance page) it does nothing.
 */
export function useBlockRegistration(
  block: BlockEntry | undefined,
  mark: ReactNode,
  element: RefObject<HTMLElement | null>,
) {
  const registry = useContext(RegistryContext);
  const { key, label, note, paint } = block ?? {};
  // The mark goes with the rest; it changes only with the paint, which is a dependency.
  const markRef = useRef(mark);
  markRef.current = mark;
  useLayoutEffect(() => {
    const drawn = element.current;
    if (!registry || !key || !label || !drawn) return;
    registry.set({ key, label, note, paint, mark: markRef.current, element: drawn });
    return () => registry.remove(key, drawn);
  }, [registry, element, key, label, note, paint]);
}

/** The blocks of the issue column the header is in, in their order. */
export function useBlocks(): readonly Registered[] {
  const registry = useContext(RegistryContext);
  return useSyncExternalStore(registry?.subscribe ?? noSubscribe, registry?.blocks ?? noBlocks);
}

const noSubscribe = () => () => {};
const NO_BLOCKS: readonly Registered[] = [];
const noBlocks = () => NO_BLOCKS;

/**
 * The block being read (`currentBlock`), measured as the column scrolls (once a frame), as its size
 * or its content's changes (a block opened, the column dragged wider), and as blocks come and go; a
 * scroll restored on the way back is a scroll too.
 */
function useCurrentBlock(blocks: readonly Registered[], scroller: RefObject<HTMLElement | null>): BlockKey | undefined {
  const [current, setCurrent] = useState<BlockKey>();
  useLayoutEffect(() => {
    const column = scroller.current;
    if (!column) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const top = column.getBoundingClientRect().top - column.scrollTop;
      const tops = blocks.map((block) => block.element.getBoundingClientRect().top - top);
      const index = currentBlock(tops, column.scrollTop, column.clientHeight, column.scrollHeight);
      setCurrent(blocks[index]?.key);
    };
    const later = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    column.addEventListener('scroll', later, { passive: true });
    const resize = new ResizeObserver(later);
    resize.observe(column);
    if (column.firstElementChild) resize.observe(column.firstElementChild);
    return () => {
      cancelAnimationFrame(frame);
      column.removeEventListener('scroll', later);
      resize.disconnect();
    };
  }, [blocks, scroller]);
  return current;
}

/**
 * The navigation at the left of the header: the mark and name of the block being read, on a desktop
 * its note beside (`noted`: the header had room); 待你处理 in its category's colour and square, as
 * its card. Pressed, the table of the blocks: a menu on a desktop, a bottom sheet on a phone
 * (`phone`), the one read ticked; picking one jumps there and closes it. Whether the table is open
 * is held here, above the choice between the two (R9), and the button is the same element either way.
 */
export function BlockNav({
  scroller,
  phone,
  noted,
}: {
  scroller: RefObject<HTMLElement | null>;
  phone: boolean;
  noted: boolean;
}) {
  const registry = useContext(RegistryContext);
  const blocks = useBlocks();
  const currentKey = useCurrentBlock(blocks, scroller);
  const [open, setOpen] = useState(false);
  const shown = blocks.find((block) => block.key === currentKey) ?? blocks[0];
  if (!registry || !shown) return <div className="min-w-0" />;
  const pick = (key: BlockKey) => {
    setOpen(false);
    registry.jump(key);
  };
  const painted = shown.paint !== undefined;
  return (
    <DropdownMenu open={open && !phone} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-block-nav={shown.key}
          aria-label={`区块导航：${shown.label}${noted && shown.note ? ` · ${shown.note}` : ''}。点开跳到别的区块`}
          aria-haspopup={phone ? 'dialog' : 'menu'}
          aria-expanded={open}
          title={shown.label}
          // Never narrower than its icon and chevron (`PART.nav` in lib/issue-header.ts): the name gives way, they do not.
          className={cn(
            'inline-flex h-8 min-w-16 max-w-full items-center gap-1.5 rounded-md px-2.5 text-sm font-bold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
            painted
              ? cn(slotClass(shown.paint!), 'bg-s-ground text-s-ink shadow-[inset_0_0_0_1px_var(--s-edge)]')
              : 'border border-input bg-secondary text-secondary-foreground hover:bg-accent',
          )}
        >
          <Mark block={shown} />
          <span className="min-w-0 truncate">{shown.label}</span>
          {noted && shown.note && (
            <span className={cn('shrink-0 text-xs font-semibold', painted ? 'text-s-ink' : 'text-muted-foreground')}>
              {shown.note}
            </span>
          )}
          <ChevronDown aria-hidden className="size-3.5 shrink-0 opacity-70" />
        </button>
      </DropdownMenuTrigger>
      {!phone && (
        <DropdownMenuContent align="start" className="w-[300px]" data-block-table="menu">
          <DropdownMenuLabel>跳到</DropdownMenuLabel>
          {blocks.map((block) => (
            <DropdownMenuItem
              key={block.key}
              data-block-item={block.key}
              aria-current={block.key === shown.key ? 'true' : undefined}
              onSelect={() => pick(block.key)}
              className={cn('h-10 py-0', block.paint && cn(slotClass(block.paint), ITEM_PAINT))}
            >
              <TableRow block={block} read={block.key === shown.key} />
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      )}
      {phone && (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent data-block-table="sheet" aria-describedby={undefined}>
            <SheetHeader className="border-b border-panel-edge">
              <ListTree aria-hidden className="size-4 text-muted-foreground" />
              <SheetTitle>跳到</SheetTitle>
              <SheetClose asChild>
                <Button variant="secondary" size="icon-sm" aria-label="关闭">
                  <X />
                </Button>
              </SheetClose>
            </SheetHeader>
            <nav aria-label="跳到区块" className="min-h-0 overflow-y-auto p-2">
              {blocks.map((block) => (
                <button
                  key={block.key}
                  type="button"
                  data-block-item={block.key}
                  aria-current={block.key === shown.key ? 'true' : undefined}
                  onClick={() => pick(block.key)}
                  className={cn(
                    'flex h-13 w-full items-center gap-2.5 rounded-[3px] px-3 text-left text-[0.9375rem] outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring',
                    block.paint && cn(slotClass(block.paint), ITEM_PAINT),
                  )}
                >
                  <TableRow block={block} read={block.key === shown.key} />
                </button>
              ))}
            </nav>
          </SheetContent>
        </Sheet>
      )}
    </DropdownMenu>
  );
}

/** 待你处理's row in the table, as its card: the category's ground, edge and ink. */
const ITEM_PAINT =
  'bg-s-ground text-s-ink shadow-[inset_0_0_0_1px_var(--s-edge)] focus:bg-s-ground focus:text-s-ink hover:bg-s-ground';

/** A block's mark: its icon, or the square of 待你处理's category. */
function Mark({ block }: { block: Registered }) {
  if (block.paint) return <SignalMark slot={block.paint} />;
  return (
    <span aria-hidden className="flex shrink-0 text-muted-foreground [&_svg]:size-4">
      {block.mark}
    </span>
  );
}

/** One row of the table: the mark, the name, the note, a tick on the one read. */
function TableRow({ block, read }: { block: Registered; read: boolean }) {
  return (
    <>
      <Mark block={block} />
      <span className="min-w-0 truncate font-bold">{block.label}</span>
      {block.note && (
        <span className={cn('shrink-0 text-xs', block.paint ? 'text-s-ink' : 'text-muted-foreground')}>
          {block.note}
        </span>
      )}
      {read ? <Check aria-hidden className="ml-auto size-4 shrink-0" /> : <span className="ml-auto" />}
    </>
  );
}
