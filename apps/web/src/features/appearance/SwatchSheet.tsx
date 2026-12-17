import { cn } from 'cn';
import type { CSSProperties } from 'react';
import { type Notice, NoticeLine } from '@/components/desk-notice.tsx';
import { Lamp, SignalMark } from '@/components/signals.tsx';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import type { AppearanceSettings } from '@/lib/api/types.ts';
import { hueChoices, SLOT_NAME, slotChanged, swatchColors, swatchNote } from '@/lib/appearance-page.ts';
import {
  type Contrast,
  HUE_LABEL,
  type Hue,
  LAMP_SLOTS,
  presetScheme,
  resolveScheme,
  type SignalSlot,
  withSlotColor,
} from '@/lib/signal-scheme.ts';

/**
 * The swatch sheet (spec「选色弹层」): a slot's colour picked from the palette, three to a row, eleven
 * for an Agent's lamp (never grey). Each swatch is drawn twice, by day above and by night below,
 * whatever the page's theme, from the palette's raw values (the halves set --s-* and paint the
 * lamp or the square and a tag in it); under it the colour's name and 当前, or what of the same group
 * is in that colour now. Picked, it holds at once and the sheet stays; 恢复默认 is the preset's colour,
 * 完成 closes. A save that fails is said in its footer as well as at the top of the page.
 */
export function SwatchSheet({
  slot,
  settings,
  failure,
  onSave,
  onDismissFailure,
  onClose,
}: {
  slot: SignalSlot | null;
  settings: AppearanceSettings;
  failure: Notice | undefined;
  onSave: (next: AppearanceSettings) => void;
  onDismissFailure: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={slot !== null} onOpenChange={(open) => !open && onClose()}>
      {slot && (
        <SheetContent className="px-4 pt-2.5">
          <div aria-hidden className="mx-auto mb-1 h-1 w-9 shrink-0 rounded-full bg-input" />
          <SheetHeader className="flex-col items-start gap-0.5 px-0">
            <SheetTitle className="text-[1.0625rem]">「{SLOT_NAME[slot]}」的颜色</SheetTitle>
            <SheetDescription>每格上半是浅色、下半是深色时的样子。选了马上生效。</SheetDescription>
          </SheetHeader>
          <Swatches slot={slot} settings={settings} onSave={onSave} />
          <SheetFooter slot={slot} settings={settings} failure={failure} onSave={onSave} onDismissFailure={onDismissFailure} onClose={onClose} />
        </SheetContent>
      )}
    </Sheet>
  );
}

function Swatches({
  slot,
  settings,
  onSave,
}: {
  slot: SignalSlot;
  settings: AppearanceSettings;
  onSave: (next: AppearanceSettings) => void;
}) {
  const { scheme, contrast } = resolveScheme(settings);
  return (
    <div className="min-h-0 overflow-y-auto pt-1 pb-3">
      <div role="group" aria-label="色板" className="grid grid-cols-3 gap-2">
        {hueChoices(slot).map((hue) => (
          <Swatch
            key={hue}
            slot={slot}
            hue={hue}
            contrast={contrast}
            current={scheme[slot] === hue}
            note={swatchNote(settings, slot, hue)}
            onPress={() => onSave(withSlotColor(settings, slot, hue))}
          />
        ))}
      </div>
    </div>
  );
}

function Swatch({
  slot,
  hue,
  contrast,
  current,
  note,
  onPress,
}: {
  slot: SignalSlot;
  hue: Hue;
  contrast: Contrast;
  current: boolean;
  note: string;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      data-hue={hue}
      aria-pressed={current}
      aria-label={`${HUE_LABEL[hue]}${note && note !== '当前' ? `，和${note}同色` : ''}`}
      onClick={onPress}
      className={cn(
        'flex min-w-0 flex-col overflow-hidden rounded-lg bg-card text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card',
        current ? 'border-2 border-foreground' : 'border border-input',
      )}
    >
      <Half slot={slot} hue={hue} contrast={contrast} theme="light" />
      <Half slot={slot} hue={hue} contrast={contrast} theme="dark" />
      <span className="flex h-7 min-w-0 items-center gap-1.5 border-t border-rule px-2 text-[0.8125rem] font-bold">
        {HUE_LABEL[hue]}
        <span className="ml-auto min-w-0 truncate text-[0.6875rem] font-normal text-muted-foreground">{note}</span>
      </span>
    </button>
  );
}

/** Half a swatch: the paper and the ink of one theme, and the slot's sample in the colour as that theme draws it. */
function Half({ slot, hue, contrast, theme }: { slot: SignalSlot; hue: Hue; contrast: Contrast; theme: 'light' | 'dark' }) {
  const style = {
    ...swatchColors(hue, theme, contrast),
    background: `var(--card-${theme})`,
    color: `var(--foreground-${theme})`,
  } as CSSProperties;
  const lamp = (LAMP_SLOTS as readonly SignalSlot[]).includes(slot);
  return (
    <span data-half={theme} style={style} className="flex h-[30px] min-w-0 items-center gap-1.5 px-2">
      {lamp ? (
        <>
          <Lamp tone={slot as (typeof LAMP_SLOTS)[number]} size="sm" swatch />
          <span className="min-w-0 truncate text-[0.6875rem] font-bold">{SLOT_NAME[slot]}</span>
        </>
      ) : (
        <>
          <SignalMark slot={slot} swatch />
          <span className="inline-flex h-[18px] min-w-0 items-center rounded-sm border border-s-edge bg-s-ground px-[5px] text-[0.6875rem] leading-none font-bold whitespace-nowrap text-s-ink">
            <span className="min-w-0 truncate">{SLOT_NAME[slot]}</span>
          </span>
        </>
      )}
    </span>
  );
}

function SheetFooter({
  slot,
  settings,
  failure,
  onSave,
  onDismissFailure,
  onClose,
}: {
  slot: SignalSlot;
  settings: AppearanceSettings;
  failure: Notice | undefined;
  onSave: (next: AppearanceSettings) => void;
  onDismissFailure: () => void;
  onClose: () => void;
}) {
  const preset = presetScheme(settings.preset)[slot];
  return (
    <div className="shrink-0 space-y-2 border-t border-rule pt-3 pb-4">
      {failure && <NoticeLine notice={failure} onDismiss={onDismissFailure} />}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="secondary"
          className="h-11 flex-1"
          disabled={!slotChanged(settings, slot)}
          onClick={() => onSave(withSlotColor(settings, slot, preset))}
        >
          恢复默认（{HUE_LABEL[preset]}）
        </Button>
        <Button type="button" className="h-11 flex-[1.4]" onClick={onClose}>
          完成
        </Button>
      </div>
    </div>
  );
}
