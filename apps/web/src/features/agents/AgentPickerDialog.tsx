import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useAgentPresets } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import { ApiFault } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { AgentSelector } from '@/features/session/AgentSelector.tsx';
import { modelOf, presetOf, resolvedSelection } from '@/lib/agent-picker.ts';
import type { AgentSelection } from '@/lib/api/types.ts';
import { selectionRequest } from '@/lib/claude-provider.ts';
import { selectionProblem } from '@/lib/selection-problem.ts';
import type { AgentDirectory } from './AgentPicker.tsx';

/**
 * 细选 of the agent picker: the full agent, model and effort choice of the device's directory.
 * 存为 preset saves it (the server keeps one per agent, model and effort), reads the presets again
 * so every picker on the page lists it, and closes with it chosen; 只用于这一行 closes with the
 * choice as it is, a 自定义 card on the picker's row; 取消 changes nothing.
 */
export function AgentPickerDialog({
  directory,
  initial,
  agents,
  planMode,
  effortOptional,
  providerLocked,
  label,
  onClose,
  onPick,
}: {
  directory: AgentDirectory;
  /** What the row runs now: the dialog starts from it. */
  initial: AgentSelection | null;
  agents: AgentSelection['agent'][];
  planMode: boolean;
  effortOptional: boolean;
  providerLocked: boolean;
  label: string;
  onClose: () => void;
  onPick: (value: AgentSelection) => void;
}) {
  const presets = useAgentPresets();
  const [draft, setDraft] = useState(initial);
  const model = draft ? modelOf(directory.data, draft) : undefined;
  const problem = selectionProblem(directory.data, draft, { planMode, effortOptional, device: directory.device });
  const existing = presetOf(presets.data?.presets ?? [], draft, directory.data);
  const save = useMutation({
    mutationFn: async () => {
      const preset = resolvedSelection(directory.data, draft!);
      await api.saveAgentPreset({ ...selectionRequest(preset), modelName: model!.displayName });
      // Closed once the list is read again: the row shows the new preset, not a 自定义 card for a moment.
      await sync.refreshAgentPresets();
      return preset;
    },
    onSuccess: onPick,
  });
  const busy = save.isPending;

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <SheetContent>
        <SheetHeader>
          <SheetTitle>细选：{label}</SheetTitle>
        </SheetHeader>
        <SheetDescription className="px-4">
          按这台设备的模型目录选。存为 preset 后，各处的「全部 preset」里都有它；只用于这一行就不存。
        </SheetDescription>
        <div className="min-h-0 overflow-y-auto p-4">
          <AgentSelector
            directory={directory}
            value={draft}
            onChange={(next) => {
              setDraft(next);
              save.reset();
            }}
            planMode={planMode}
            agents={agents}
            effortOptional={effortOptional}
            providerLocked={providerLocked}
            disabled={busy}
          />
        </div>
        <div className="shrink-0 space-y-3 border-t border-panel-edge px-4 pt-3">
          {save.error && <ApiFault error={save.error} title="未能保存 preset" />}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              取消
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="min-h-11 flex-1 whitespace-normal"
              disabled={busy || !model || Boolean(problem) || Boolean(existing)}
              onClick={() => save.mutate()}
            >
              {busy ? '正在保存…' : existing ? '已有这个 preset' : '存为 preset'}
            </Button>
            <Button
              type="button"
              className="min-h-11 flex-[1.4] whitespace-normal"
              disabled={busy || !draft}
              onClick={() => onPick(draft!)}
            >
              只用于这一行
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
