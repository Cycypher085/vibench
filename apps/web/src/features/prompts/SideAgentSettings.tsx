import { useMutation } from '@tanstack/react-query';
import { Bot } from 'lucide-react';
import { useId, useState } from 'react';
import { useDevices, useSideAgentSettings } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import { ApiFault, CautionBox, RowsSkeleton } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { AgentPicker } from '@/features/agents/AgentPicker.tsx';
import { useDeviceDirectory } from '@/features/session/AgentSelector.tsx';
import { useReportDirty } from './use-leave-guard.ts';
import { currentSelection, latestName, sameSelection } from '@/lib/agent-picker.ts';
import type { AgentSelection, SideAgentSettings as Settings } from '@/lib/api/types.ts';
import { isBlank } from '@/lib/forms.ts';
import { directoryDevice, REPORTER_DEFAULT, sideAgentEdited, sideAgentRequest } from '@/lib/side-agent.ts';

/**
 * Reporter 的模型, beside the Reporter prompt on its page (M2 PRD「辅助 Agent 用什么模型」): what the read-only side
 * agent that finds summaries runs on, one per account: the newest Sonnet (REPORTER_DEFAULT) until the
 * user picks another, and again once they pick 跟随. Claude only: Codex has no read-only side
 * sessions. The prompts page belongs to no project, so the models are those of one device's
 * directory, a master's unless the user picks another; a model that device lacks is said so, and
 * still saved if the user keeps it: the side agent runs where the session it looks for ran.
 * Saved on its own, apart from the prompt's text; `onDirtyChange` hears whether a choice is not saved.
 */
export function SideAgentSettings({ onDirtyChange }: { onDirtyChange?: (dirty: boolean) => void }) {
  const id = useId();
  const settings = useSideAgentSettings();
  return (
    <section aria-labelledby={`${id}-title`} className="scroll-mt-16 space-y-4">
      <div className="space-y-1.5">
        <h2 id={`${id}-title`} className="flex items-center gap-2 text-sm font-bold">
          <Bot className="size-4 text-muted-foreground" aria-hidden />
          Reporter 的模型
        </h2>
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
          Reporter 用这个模型。只能选 Claude：Codex
          不支持只读的辅助会话。它在要整理的那条会话所在的设备上运行，那台设备上没有这个模型时，回报会出错。改动只影响之后的回报。
        </p>
      </div>
      {settings.isPending ? (
        <RowsSkeleton rows={1} />
      ) : settings.error ? (
        <ApiFault error={settings.error} title="读不到 Reporter 的设置">
          <Button variant="secondary" onClick={() => void settings.refetch()}>
            再试一次
          </Button>
        </ApiFault>
      ) : (
        <SettingsForm settings={settings.data} onDirtyChange={onDirtyChange} />
      )}
    </section>
  );
}

/**
 * The choice is a draft over what is saved until it is saved or dropped. Saved, the draft stays until
 * the cache holds the same, as a prompt's text does: the selects never show the old choice between.
 * No effort is a choice of its own (`effortOptional`, saved as null): Claude's directory lists the
 * efforts but names no default one, so a choice of no effort would otherwise be refused.
 */
function SettingsForm({
  settings,
  onDirtyChange,
}: {
  settings: Settings;
  onDirtyChange: ((dirty: boolean) => void) | undefined;
}) {
  const id = useId();
  const devices = useDevices();
  const [chosenDevice, setChosenDevice] = useState<string>();
  const listed = devices.data?.filter((device) => !device.removed) ?? [];
  const deviceId = directoryDevice(devices.data, chosenDevice);
  const directory = useDeviceDirectory(deviceId);
  const [draft, setDraft] = useState<AgentSelection | null>(null);
  const [saved, setSaved] = useState(false);
  const value = draft ?? settings;
  const edited = draft !== null && sideAgentEdited(settings, draft) && !saved;
  if (draft !== null && !sideAgentEdited(settings, draft)) setDraft(null);
  useReportDirty(edited, onDirtyChange);

  const save = useMutation({
    mutationFn: () => api.saveSideAgentSettings(sideAgentRequest(value)),
    onSuccess: (next) => {
      sync.storeSideAgentSettings(next);
      setSaved(true);
    },
  });
  const choose = (next: AgentSelection) => {
    setDraft(next);
    setSaved(false);
    save.reset();
  };

  return (
    <div className="space-y-4">
      {devices.data && listed.length === 0 ? (
        <CautionBox>
          还没有接入设备，读不到模型目录。现在用的是 <span className="font-mono text-xs">{latestName(settings) ?? settings.model}</span>
          {settings.effort ? <span className="font-mono text-xs"> · {settings.effort}</span> : null}。
        </CautionBox>
      ) : (
        <>
          {listed.length > 1 && (
            <div className="space-y-2">
              <label htmlFor={`${id}-device`} className="text-sm font-semibold">
                按哪台设备的模型目录选
              </label>
              <select
                id={`${id}-device`}
                value={deviceId ?? ''}
                disabled={save.isPending}
                onChange={(event) => setChosenDevice(event.target.value)}
                className="h-11 w-full min-w-0 rounded-md border border-input bg-card px-3 text-base text-card-foreground shadow-[inset_0_1px_2px_oklch(0_0_0/0.08)] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                {listed.map((device) => (
                  <option key={device.id} value={device.id}>
                    {device.name}
                    {device.online ? '' : '（离线）'}
                  </option>
                ))}
              </select>
              <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
                各台设备的模型可能不同。这里只决定列出哪台的模型，保存的设置所有设备通用。
              </p>
            </div>
          )}
          <AgentPicker
            label="模型"
            directory={directory}
            value={sameSelection(value, REPORTER_DEFAULT) ? null : value}
            onChange={(next) => choose(next ?? REPORTER_DEFAULT)}
            follow={{ label: '跟随最新的 Sonnet', current: currentSelection(directory.data, REPORTER_DEFAULT) }}
            disabled={save.isPending}
            agents={['claude']}
            effortOptional
          />
        </>
      )}
      {save.error && <ApiFault error={save.error} title="没有保存" />}
      <div className="space-y-2">
        <p role="status" className="text-center text-[0.8125rem] text-muted-foreground">
          {edited
            ? '有没保存的修改，保存后之后的回报才会用它。'
            : saved
              ? '已保存，之后的回报用这个模型。'
              : '没有修改。'}
        </p>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="secondary"
            size="lg"
            className="flex-1"
            disabled={!edited || save.isPending}
            onClick={() => {
              setDraft(null);
              save.reset();
            }}
          >
            撤销修改
          </Button>
          <Button
            type="button"
            size="lg"
            className="flex-[1.4]"
            disabled={!edited || isBlank(value.model) || save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending ? '保存中…' : '保存'}
          </Button>
        </div>
      </div>
    </div>
  );
}
