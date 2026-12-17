import { Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';

/** Whether `/` is meant for the page: not when it is being typed into a field, or with a modifier held. */
function typingTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('input, textarea, select, [contenteditable]') !== null;
}

/**
 * The search box: a title fragment, or a number (`12`, `#12`) for exactly that issue. `/` anywhere
 * on the page (when no field has the focus) jumps here, Esc clears it, and a button clears it when
 * it holds something.
 */
export function IssueSearch({ value, onChange, className }: { value: string; onChange: (value: string) => void; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  // What is typed is kept here and sent on: the address follows a keystroke later (and not at all
  // in the middle of an IME composition), so a field that showed the address would eat characters.
  const [text, setText] = useState(value);
  const change = (next: string) => {
    setText(next);
    onChange(next);
  };
  // The address changed by something else (back, a button that clears it): the field follows, unless it is being typed in.
  useEffect(() => {
    if (document.activeElement !== input.current) setText(value);
  }, [value]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || typingTarget(event.target)) return;
      event.preventDefault();
      input.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className={`relative ${className ?? ''}`}>
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={input}
        type="search"
        value={text}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && text !== '') {
            event.preventDefault();
            change('');
          }
        }}
        placeholder="搜索标题，或 #编号"
        aria-label="搜索 Issue"
        autoComplete="off"
        className="px-9 [&::-webkit-search-cancel-button]:hidden"
      />
      {text !== '' ? (
        <button
          type="button"
          aria-label="清除搜索词"
          onClick={() => {
            change('');
            input.current?.focus();
          }}
          className="absolute top-1/2 right-1.5 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" />
        </button>
      ) : (
        <kbd
          aria-hidden
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded-sm border border-input px-1.5 font-mono text-xs text-muted-foreground max-lg:hidden"
        >
          /
        </kbd>
      )}
    </div>
  );
}
