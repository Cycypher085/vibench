import {
  type ComponentProps,
  type FocusEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Tooltip as Primitive } from 'radix-ui';
import { cn } from 'cn';

/** Where what opens on hover stands: under the element, their left edges in line; elsewhere only without the room. */
export const UNDER = { side: 'bottom', align: 'start', sideOffset: 6, collisionPadding: 8 } as const;

/**
 * True while a Tab press moves the focus. Focus the page sets itself (a dialog opening or closing) is not the
 * user asking, and a hint it opened would take the Escape meant for the dialog.
 */
let tabbing = false;
export function isTabbing() {
  return tabbing;
}

if (typeof document !== 'undefined')
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Tab') return;
      tabbing = true;
      setTimeout(() => (tabbing = false));
    },
    true,
  );

/**
 * Words over the page while a mouse rests on the trigger, or Tab has moved the focus to it; never on touch.
 * Its content must also be available on the trigger or in the visible window. Without content it does not open.
 * `inButton`: the trigger is a part of a button, whose focus shows it too. `focusable`: whether focus shows it at all.
 */
export function Tooltip({
  children,
  content,
  inButton = false,
  focusable = true,
  className,
  side = UNDER.side,
  align = UNDER.align,
  ...trigger
}: {
  children: ReactElement;
  content: ReactNode;
  inButton?: boolean;
  focusable?: boolean;
} & Pick<ComponentProps<typeof Primitive.Content>, 'className' | 'side' | 'align'> &
  Pick<ComponentProps<typeof Primitive.Trigger>, 'aria-description'>) {
  const [open, setOpen] = useState(false);
  const part = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = inButton ? part.current?.closest('button') : null;
    if (!button) return;
    const focus = () => tabbing && setOpen(true);
    const blur = () => setOpen(false);
    button.addEventListener('focus', focus);
    button.addEventListener('blur', blur);
    return () => {
      button.removeEventListener('focus', focus);
      button.removeEventListener('blur', blur);
    };
  }, [inButton]);
  return (
    <Primitive.Provider delayDuration={300}>
      {/* Above the element it lies over what the mouse goes to next: it leaves with the mouse, not staying under it. */}
      <Primitive.Root open={open && !!content} onOpenChange={setOpen} disableHoverableContent={side === 'top'}>
        <Primitive.Trigger
          asChild
          ref={part}
          onFocus={(event: FocusEvent) => {
            if (!focusable || !tabbing) event.preventDefault();
          }}
          {...trigger}
        >
          {children}
        </Primitive.Trigger>
        <Primitive.Portal>
          <Primitive.Content
            {...UNDER}
            side={side}
            align={align}
            className={cn(
              'z-50 max-w-xs rounded-sm border border-panel-edge bg-popover px-3 py-2 text-sm text-popover-foreground',
              className,
            )}
          >
            {content}
          </Primitive.Content>
        </Primitive.Portal>
      </Primitive.Root>
    </Primitive.Provider>
  );
}
