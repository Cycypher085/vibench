import { useState } from 'react';
import type { Notice } from '@/components/desk-notice.tsx';
import type { AppearanceSettings } from '@/lib/api/types.ts';
import type { SignalSlot } from '@/lib/signal-scheme.ts';
import { CategoryCards } from './CategoryCards.tsx';
import { PresetCards } from './PresetCards.tsx';
import { ResetAll } from './ResetAll.tsx';
import { LampGroup, VerdictGroup, WorkflowGroup } from './SlotGroups.tsx';
import { SwatchSheet } from './SwatchSheet.tsx';

/**
 * What the account's appearance is set to, top to bottom as the spec lays it out: the preset, the
 * Agent's lamps, the categories of 待你处理, the workflow states, the verdicts, 全部恢复默认. Every
 * change is the whole new settings (`onSave`; null back to the default), shown and saved at once.
 * A colour button opens the swatch sheet for its slot.
 */
export function AppearanceSettingsForm({
  settings,
  failure,
  onSave,
  onDismissFailure,
}: {
  settings: AppearanceSettings;
  failure: Notice | undefined;
  onSave: (next: AppearanceSettings | null) => void;
  onDismissFailure: () => void;
}) {
  const [picking, setPicking] = useState<SignalSlot | null>(null);
  return (
    <>
      <PresetCards settings={settings} onSave={onSave} />
      <LampGroup settings={settings} onPick={setPicking} />
      <CategoryCards settings={settings} onPick={setPicking} onSave={onSave} />
      <WorkflowGroup settings={settings} onPick={setPicking} />
      <VerdictGroup settings={settings} onPick={setPicking} />
      <ResetAll settings={settings} onReset={() => onSave(null)} />
      <SwatchSheet
        slot={picking}
        settings={settings}
        failure={failure}
        onSave={onSave}
        onDismissFailure={onDismissFailure}
        onClose={() => setPicking(null)}
      />
    </>
  );
}
