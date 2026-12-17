import { cn } from 'cn';
import { useState } from 'react';
import { CautionBox } from '@/components/signals.tsx';
import { Button } from '@/components/ui/button';
import type { AppearancePreset, AppearanceSettings } from '@/lib/api/types.ts';
import { presetQuestion } from '@/lib/appearance-page.ts';
import { changedColors, huePaint, PRESETS, presetScheme, type SignalSlot, withPreset } from '@/lib/signal-scheme.ts';
import { Section } from './parts.tsx';

const ORDER: AppearancePreset[] = ['signal', 'colorblind', 'contrast'];
/** What a card's squares show of its preset: working, waiting on you, stopped, done, a fault. */
const DOTS: SignalSlot[] = ['work', 'ask', 'cat-stopped', 'done', 'fault'];

/**
 * 方案: the three built-in schemes, the one in use framed in ink, 已微调 on it once a colour was
 * changed from it. Another preset is taken at once, but when colours were changed (they would be
 * dropped): then a caution under the cards asks first (The Ask In Place Rule), 先不 changing nothing.
 */
export function PresetCards({ settings, onSave }: { settings: AppearanceSettings; onSave: (next: AppearanceSettings) => void }) {
  const [asking, setAsking] = useState<AppearancePreset | null>(null);
  const tuned = changedColors(settings).length > 0;
  const pick = (preset: AppearancePreset) => {
    if (preset === settings.preset) return setAsking(null);
    if (presetQuestion(settings, preset) !== undefined) return setAsking(preset);
    setAsking(null);
    onSave(withPreset(settings, preset));
  };
  const question = asking && asking !== settings.preset ? (presetQuestion(settings, asking) ?? `换成「${PRESETS[asking].label}」？`) : undefined;
  return (
    <Section title="方案" hint="选一个方案再微调。颜色存在账号上，手机和电脑一起变，改了马上生效。">
      <div role="group" aria-label="方案" className="grid grid-cols-3 gap-2">
        {ORDER.map((preset) => (
          <PresetCard key={preset} preset={preset} chosen={preset === settings.preset} tuned={tuned} onPress={() => pick(preset)} />
        ))}
      </div>
      {asking && question && (
        <CautionBox className="mt-2.5">
          <p>{question}</p>
          <div className="mt-2.5 flex gap-2">
            <Button
              type="button"
              onClick={() => {
                setAsking(null);
                onSave(withPreset(settings, asking));
              }}
            >
              换方案
            </Button>
            <Button type="button" variant="ghost" onClick={() => setAsking(null)}>
              先不
            </Button>
          </div>
        </CautionBox>
      )}
    </Section>
  );
}

function PresetCard({
  preset,
  chosen,
  tuned,
  onPress,
}: {
  preset: AppearancePreset;
  chosen: boolean;
  tuned: boolean;
  onPress: () => void;
}) {
  const { label, note, contrast } = PRESETS[preset];
  const scheme = presetScheme(preset);
  return (
    <button
      type="button"
      aria-pressed={chosen}
      data-preset={preset}
      onClick={onPress}
      className={cn(
        'flex min-w-0 flex-col items-start gap-2 rounded-lg bg-card text-left outline-none transition-colors duration-150 hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring',
        chosen ? 'border-2 border-foreground p-[9px]' : 'border border-input p-2.5',
      )}
    >
      <span aria-hidden className="flex gap-[3px]">
        {DOTS.map((slot) => {
          const paint = huePaint(scheme[slot], contrast);
          return (
            <span
              key={slot}
              className={cn('size-3 rounded-[2px]', contrast === 'high' ? 'border-[1.5px]' : 'border')}
              style={{
                background: paint.lamp,
                borderColor: contrast === 'high' ? paint.ink : `color-mix(in oklch, ${paint.lamp}, black 25%)`,
              }}
            />
          );
        })}
      </span>
      <span className="text-[0.8125rem] leading-tight font-bold">{label}</span>
      <span className="-mt-1 text-xs leading-snug text-muted-foreground">
        {note}
        {chosen && tuned && <span className="font-bold text-foreground"> · 已微调</span>}
      </span>
    </button>
  );
}
