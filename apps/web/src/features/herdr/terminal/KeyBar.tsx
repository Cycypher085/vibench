import { Button } from '@/components/ui/button.tsx';
import { terminalKeys } from './keys.ts';

export function KeyBar({
  ctrl,
  disabled,
  onCtrl,
  onKey,
}: {
  ctrl: boolean;
  disabled: boolean;
  onCtrl: () => void;
  onKey: (text: string) => void;
}) {
  return (
    <div
      role="toolbar"
      aria-label="终端按键"
      className="flex shrink-0 gap-1 overflow-x-auto border-t border-panel-edge bg-desk p-2"
    >
      <Button
        type="button"
        variant="secondary"
        aria-pressed={ctrl}
        disabled={disabled}
        onClick={onCtrl}
        // Held, it is pressed in like the latch, never the primary button (DESIGN.md「Components」Button).
        className="min-h-10 shrink-0 aria-pressed:border-foreground aria-pressed:bg-pressed aria-pressed:shadow-[inset_0_3px_0_oklch(0_0_0/0.14)] aria-pressed:hover:bg-pressed"
      >
        Ctrl
      </Button>
      {[...Object.keys(terminalKeys).filter(key => !/^[1-9]$/.test(key)), ...Array.from({ length: 9 }, (_, i) => String(i + 1))].map(key => (
        <Button
          type="button"
          variant="secondary"
          key={key}
          disabled={disabled}
          onClick={() => onKey(terminalKeys[key]!)}
          className="min-h-10 min-w-10 shrink-0 px-3"
        >
          {key}
        </Button>
      ))}
    </div>
  );
}
