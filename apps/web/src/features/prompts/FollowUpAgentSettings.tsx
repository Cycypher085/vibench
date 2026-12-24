import { useMutation } from '@tanstack/react-query';
import { Bot } from 'lucide-react';
import { useId, useState } from 'react';
import { saveFollowUpAgentSettings, useDevices, useFollowUpAgentSettings } from '@/app/queries.ts';
import { ApiFault, RowsSkeleton } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { AgentPicker } from '@/features/agents/AgentPicker.tsx';
import { useDeviceDirectory } from '@/features/session/AgentSelector.tsx';
import { useReportDirty } from './use-leave-guard.ts';
import type { AgentDefaultKind, AgentSelection, FollowUpAgentSettings as Settings } from '@/lib/api/types.ts';
import { selectionRequest } from '@/lib/claude-provider.ts';
import { builtInExecution, followUpEdited } from '@/lib/follow-ups.ts';
import { directoryDevice } from '@/lib/side-agent.ts';

/** The prompts that bring a default agent: execute, Code Review, verification and merge. */
export const AGENT_DEFAULT_KINDS = [
  'execute',
  'review',
  'verification',
  'merge',
] as const satisfies readonly AgentDefaultKind[];

/** What the block is called and what it is for, by the kind of session. */
const TEXT: Record<AgentDefaultKind, { title: string; note: string }> = {
  execute: {
    title: '执行的默认 Agent',
    note: 'Issue 的执行这一行选「跟随提示词页」时用它；Issue 上单独选了的，用 Issue 上的。没有另选时跟随最新的 Opus，effort 用 xhigh。改动只影响之后开的会话。',
  },
  review: {
    title: 'Code Review 的默认 Agent',
    note: 'Issue 的 Code Review 这一行选「跟随提示词页」时用它；Issue 上单独选了的，用 Issue 上的。与执行相同：用 Issue 执行这一行的配置。改动只影响之后开的会话。',
  },
  verification: {
    title: '验证的默认 Agent',
    note: 'Issue 的验证这一行选「跟随提示词页」时用它；Issue 上单独选了的，用 Issue 上的。与执行相同：用 Issue 执行这一行的配置。改动只影响之后开的会话。',
  },
  merge: {
    title: '合并的默认 Agent',
    note: 'Issue 的合并这一行选「跟随提示词页」时用它，合并弹层默认也是它；Issue 上单独选了的，用 Issue 上的。与执行相同：用 Issue 执行这一行的配置。改动只影响之后开的合并会话。',
  },
};

/**
 * The default agent of a session after the initial one, beside its prompt on its page (follow-up
 * PRD「提示词页」, To Merge plan「Agents 区块的合并行」, session-kinds spec A「提示词页」): what execute,
 * Code Review, verification or merge sessions run on when the issue's row follows the prompts page. At
 * first (null) the execute row's follows the newest Opus at xhigh (the built-in default), and the others'
 * 与执行相同, what the issue's execute row runs on; or a preset, or a choice of its own. One per
 * account and kind, for every project. The prompts page belongs to no project, so the models are those of one device's
 * directory (`directoryDevice`); a model that device lacks is said so and still saved: the session
 * runs where the session that asked ran, and the server checks it as it starts. Saved on its own,
 * apart from the prompt's text; `onDirtyChange` hears whether a choice is not saved.
 */
export function FollowUpAgentSettings({
  kind,
  onDirtyChange,
}: {
  kind: AgentDefaultKind;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const id = useId();
  const settings = useFollowUpAgentSettings();
  return (
    <section aria-labelledby={`${id}-title`} className="scroll-mt-16 space-y-4">
      <div className="space-y-1.5">
        <h2 id={`${id}-title`} className="flex items-center gap-2 text-sm font-bold">
          <Bot className="size-4 text-muted-foreground" aria-hidden />
          {TEXT[kind].title}
        </h2>
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">{TEXT[kind].note}</p>
      </div>
      {settings.isPending ? (
        <RowsSkeleton rows={1} />
      ) : settings.error ? (
        <ApiFault error={settings.error} title={`读不到${TEXT[kind].title}`}>
          <Button variant="secondary" onClick={() => void settings.refetch()}>
            再试一次
          </Button>
        </ApiFault>
      ) : (
        <SettingsForm kind={kind} settings={settings.data} onDirtyChange={onDirtyChange} />
      )}
    </section>
  );
}

/**
 * The choice is a draft over what is saved until it is saved or dropped (undefined: none). Saved,
 * the draft stays until the cache holds the same, as a prompt's text does.
 */
function SettingsForm({
  kind,
  settings,
  onDirtyChange,
}: {
  kind: AgentDefaultKind;
  settings: Settings;
  onDirtyChange: ((dirty: boolean) => void) | undefined;
}) {
  const devices = useDevices();
  const deviceId = directoryDevice(devices.data);
  const directory = useDeviceDirectory(deviceId);
  const held = settings[kind];
  const savedValue: AgentSelection | null = held && { ...held, effort: held.effort ?? null };
  const [draft, setDraft] = useState<AgentSelection | null | undefined>(undefined);
  const [saved, setSaved] = useState(false);
  const value = draft === undefined ? savedValue : draft;
  const edited = draft !== undefined && followUpEdited(held, draft) && !saved;
  if (draft !== undefined && !followUpEdited(held, draft)) setDraft(undefined);
  useReportDirty(edited, onDirtyChange);

  const save = useMutation({
    mutationFn: () => saveFollowUpAgentSettings({ kind, selection: value ? selectionRequest(value) : null }),
    onSuccess: () => setSaved(true),
  });
  const choose = (next: AgentSelection | null) => {
    setDraft(next);
    setSaved(false);
    save.reset();
  };

  return (
    <div className="space-y-4">
      <AgentPicker
        label="Agent 配置"
        directory={directory}
        value={value}
        onChange={choose}
        // The built-in default as that device has it: its newest Opus, at xhigh or the highest without it.
        follow={
          kind === 'execute'
            ? { label: '跟随最新的 Opus', current: builtInExecution(directory.data) }
            : { label: '与执行相同', current: null }
        }
        disabled={save.isPending}
      />
      {save.error && <ApiFault error={save.error} title="没有保存" />}
      <div className="space-y-2">
        <p role="status" className="text-center text-[0.8125rem] text-muted-foreground">
          {edited
            ? '有没保存的修改，保存后之后开的会话才会用它。'
            : saved
              ? '已保存，只影响之后开的会话。'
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
              setDraft(undefined);
              save.reset();
            }}
          >
            撤销修改
          </Button>
          <Button
            type="button"
            size="lg"
            className="flex-[1.4]"
            disabled={!edited || save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending ? '保存中…' : '保存'}
          </Button>
        </div>
      </div>
    </div>
  );
}
