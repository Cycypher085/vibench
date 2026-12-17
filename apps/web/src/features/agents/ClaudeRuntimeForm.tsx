import { useMutation } from '@tanstack/react-query';
import { Plus, RotateCcw, X } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useId, useState } from 'react';
import { saveClaudeRuntimeSettings } from '@/app/queries.ts';
import { ApiFault, CautionBox, LatchButton, Plate } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ChangedAt, SaveBar } from '@/features/prompts/PromptEditor.tsx';
import { useReportDirty } from '@/features/prompts/use-leave-guard.ts';
import type { ClaudeRuntime, ClaudeRuntimeSettings } from '@/lib/api/types.ts';
import {
  ARTIFACT_MODES,
  ARTIFACT_NOTES,
  artifactLabel,
  listProblem,
  MANUAL_ONLY_NOTE,
  type RuntimeSwitch,
  sameRuntime,
  SWITCHES,
  SWITCH_TEXT,
  skillNameProblem,
} from '@/lib/claude-runtime.ts';

/**
 * Claude 运行方式 on the Agents page (plan PRD 2): the account's five items, the user's own or the
 * built-in default (内置默认, or 已修改 and when), 恢复内置默认 asked in place, and the bar at the
 * bottom that saves them together. What the user changes is a draft over the saved settings until
 * it is saved or dropped; saved or reset, it stays until the cache holds the same (the cache tells
 * its readers a moment later, so the page never shows the old values in between). A skill name typed
 * and not added holds the save back: it would otherwise be lost without a word. `onDirtyChange`
 * hears whether there is a change not saved.
 */
export function ClaudeRuntimeForm({
  settings,
  notice,
  onDirtyChange,
}: {
  settings: ClaudeRuntimeSettings;
  notice?: ReactNode;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<ClaudeRuntime | null>(null);
  const [pending, setPending] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  // The draft is what was just saved: nothing left to save while the cache catches up.
  const [saved, setSaved] = useState(false);
  const value = draft ?? settings.settings;
  const dirty = draft !== null && !sameRuntime(draft, settings.settings) && !saved;
  if (draft !== null && sameRuntime(draft, settings.settings)) setDraft(null);
  useReportDirty(dirty || pending !== '', onDirtyChange);

  const save = useMutation({
    mutationFn: () => saveClaudeRuntimeSettings({ settings: value }),
    onSuccess: () => setSaved(true),
  });
  const reset = useMutation({
    mutationFn: () => saveClaudeRuntimeSettings({ settings: null }),
    onSuccess: (stored) => {
      setDraft(stored.settings);
      setPending('');
      setConfirmReset(false);
      setSaved(false);
    },
  });
  const busy = save.isPending || reset.isPending;
  const edit = (next: ClaudeRuntime) => {
    setDraft(next);
    setSaved(false);
    save.reset();
  };
  const blocked =
    pending !== ''
      ? (skillNameProblem(pending, value.manualOnlySkills) ?? `「${pending}」还没添加到清单`)
      : listProblem(value.manualOnlySkills);

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-4">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <h2 id={`${id}-title`} className="text-[0.9375rem] font-bold">
            Claude 运行方式
          </h2>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-muted-foreground">
            <Plate tone={settings.customized ? 'ink' : 'faint'} className="h-5 px-1.5 text-[0.6875rem]">
              {settings.customized ? '已修改' : '内置默认'}
            </Plate>
            {settings.customized && settings.updatedAt ? (
              <ChangedAt iso={settings.updatedAt} />
            ) : (
              <span>还没改过，用的是 Vibench 的内置默认。</span>
            )}
          </p>
        </div>
        {settings.customized && !confirmReset && (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => setConfirmReset(true)}>
            <RotateCcw />
            恢复内置默认
          </Button>
        )}
      </div>
      <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
        Vibench 启动的每条 Claude 会话按这里运行，Issue 可以在表单「Agents」一节的「运行方式」里覆盖其中几项。设备上 Claude
        自己的配置里已经关掉的功能，在这里打开不会生效。
      </p>

      {confirmReset && (
        <CautionBox>
          <p className="font-bold">恢复内置默认的 Claude 运行方式？</p>
          <p className="mt-0.5">
            丢掉你保存的设置，五项都换回内置默认{dirty || pending !== '' ? '，没保存的修改也一起丢掉' : ''}
            。只影响之后新开的会话，已经开过的会话不变。
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" disabled={reset.isPending} onClick={() => reset.mutate()}>
              {reset.isPending ? '恢复中…' : '确认恢复内置默认'}
            </Button>
            <Button type="button" variant="ghost" disabled={reset.isPending} onClick={() => setConfirmReset(false)}>
              先不
            </Button>
          </div>
        </CautionBox>
      )}
      {reset.error && <ApiFault error={reset.error} title="没有恢复内置默认" />}

      <RuntimeItems>
        <ArtifactItem value={value.artifact} onChange={(artifact) => edit({ ...value, artifact })} disabled={busy} />
        {SWITCHES.map((key) => (
          <SwitchItem
            key={key}
            item={key}
            on={value[key]}
            onChange={(on) => edit({ ...value, [key]: on })}
            disabled={busy}
          />
        ))}
        <SkillList
          list={value.manualOnlySkills}
          builtIn={settings.builtIn.manualOnlySkills}
          onChange={(manualOnlySkills) => edit({ ...value, manualOnlySkills })}
          pending={pending}
          onPending={setPending}
          disabled={busy}
        />
      </RuntimeItems>

      <SaveBar
        label="保存 Claude 运行方式"
        notice={notice}
        error={save.error && <ApiFault error={save.error} title="没有保存" />}
        status={
          dirty
            ? blocked
              ? `不能保存：${blocked}`
              : '有没保存的修改，保存后只影响之后新开的会话。'
            : saved
              ? '已保存，之后新开的 Claude 会话按这些设置运行。'
              : '没有修改。'
        }
        secondary={{
          label: '撤销修改',
          disabled: (!dirty && pending === '') || busy,
          onClick: () => {
            setDraft(null);
            setPending('');
            save.reset();
          },
        }}
        primary={{
          label: save.isPending ? '保存中…' : '保存',
          disabled: !dirty || Boolean(blocked) || busy,
          onClick: () => save.mutate(),
        }}
      />
    </section>
  );
}

/** The items as one list card, ruled apart: the Agents page's, and the issue panel's. */
export function RuntimeItems({ children }: { children: ReactNode }) {
  return (
    <ul className="divide-y divide-rule overflow-hidden rounded-lg border border-panel-edge bg-card">{children}</ul>
  );
}

/**
 * One item of the list: its title, and beside it, on an issue's panel, 已改 and the account's
 * value when the issue's differs (`standard`); what it is under it; its control at the right
 * (`control`) or under all that (`below`).
 */
function RuntimeItem({
  labelFor,
  title,
  changed,
  standard,
  note,
  control,
  below,
}: {
  labelFor?: string;
  title: string;
  changed?: boolean;
  standard?: string;
  note: ReactNode;
  control?: ReactNode;
  below?: ReactNode;
}) {
  return (
    <li data-runtime-item={title} data-changed={changed || undefined} className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {labelFor ? (
              <Label htmlFor={labelFor} className="text-sm font-semibold">
                {title}
              </Label>
            ) : (
              <h3 className="text-sm font-semibold">{title}</h3>
            )}
            {changed && (
              <>
                <Plate className="h-5 px-1.5 text-[0.6875rem]">已改</Plate>
                <span className="text-xs text-muted-foreground">默认：{standard}</span>
              </>
            )}
          </div>
          <div className="text-[0.8125rem] leading-relaxed text-muted-foreground">{note}</div>
        </div>
        {control}
      </div>
      {below}
    </li>
  );
}

/**
 * Artifact: 关, 只要设计 skill or 全开 as a segmented strip, with what the chosen one brings under it.
 * A setting the web does not know yet (a newer server) is none of the three, said as written.
 */
export function ArtifactItem({
  value,
  onChange,
  standard,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  /** The account's, on an issue's panel. */
  standard?: string;
  disabled?: boolean;
}) {
  const known = (ARTIFACT_MODES as string[]).includes(value);
  return (
    <RuntimeItem
      title="Artifact"
      changed={standard !== undefined && value !== standard}
      standard={standard && artifactLabel(standard)}
      note={known ? ARTIFACT_NOTES[value as keyof typeof ARTIFACT_NOTES] : `现在是「${value}」，这个页面还不认识。`}
      below={
        <ToggleGroup
          type="single"
          variant="outline"
          spacing={0}
          aria-label="Artifact"
          value={known ? value : ''}
          onValueChange={(next) => next && onChange(next)}
          disabled={disabled}
          className="w-full"
        >
          {ARTIFACT_MODES.map((mode) => (
            <ToggleGroupItem key={mode} value={mode} className="h-10 flex-1 px-2">
              {artifactLabel(mode)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      }
    />
  );
}

/** One of the yes/no items as a latch, 开 or 关. */
export function SwitchItem({
  item,
  on,
  onChange,
  standard,
  disabled,
}: {
  item: RuntimeSwitch;
  on: boolean;
  onChange: (on: boolean) => void;
  standard?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const { title, note } = SWITCH_TEXT[item];
  return (
    <RuntimeItem
      labelFor={id}
      title={title}
      changed={standard !== undefined && on !== standard}
      standard={standard ? '开' : '关'}
      note={note}
      control={<LatchButton id={id} on={on} onChange={onChange} disabled={disabled} />}
    />
  );
}

/** A yes/no item other than the three (the issue panel's 隐藏清单里的 skill). */
export function LatchItem({
  title,
  on,
  onChange,
  changed,
  standard,
  note,
  disabled,
}: {
  title: string;
  on: boolean;
  onChange: (on: boolean) => void;
  changed?: boolean;
  standard?: string;
  note: ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <RuntimeItem
      labelFor={id}
      title={title}
      changed={changed}
      standard={standard}
      note={note}
      control={<LatchButton id={id} on={on} onChange={onChange} disabled={disabled} />}
    />
  );
}

/**
 * 只能手动调用的 skill: the names, each with its delete button, and a box to add one, which says on
 * the spot why a name cannot go in (not a name the server takes, there already, the list full);
 * 恢复内置清单 puts the built-in list back. `pending` is what the box holds, the form's to know.
 */
function SkillList({
  list,
  builtIn,
  onChange,
  pending,
  onPending,
  disabled,
}: {
  list: string[];
  builtIn: string[];
  onChange: (list: string[]) => void;
  pending: string;
  onPending: (name: string) => void;
  disabled: boolean;
}) {
  const id = useId();
  const problem = skillNameProblem(pending, list);
  const canAdd = pending !== '' && !problem && !disabled;
  const add = () => {
    if (!canAdd) return;
    onChange([...list, pending]);
    onPending('');
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    add();
  };
  const isBuiltIn = list.length === builtIn.length && list.every((name, index) => name === builtIn[index]);
  return (
    <RuntimeItem
      title="只能手动调用的 skill"
      note={MANUAL_ONLY_NOTE}
      below={
        <div className="space-y-3">
          {list.length ? (
            <ul
              aria-label="只能手动调用的 skill"
              className="divide-y divide-rule overflow-hidden rounded-md border border-input bg-background"
            >
              {list.map((name) => (
                <li key={name} className="flex min-h-10 items-center gap-2 pl-3">
                  <span className="min-w-0 flex-1 font-mono text-[0.8125rem] wrap-anywhere">{name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`从清单删除 ${name}`}
                    disabled={disabled}
                    onClick={() => onChange(list.filter((held) => held !== name))}
                  >
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-md border border-dashed border-input p-3 text-[0.8125rem] text-muted-foreground">
              清单是空的：模型能看到全部 skill。
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor={id} className="sr-only">
              添加 skill
            </Label>
            <div className="flex gap-2">
              <Input
                id={id}
                value={pending}
                placeholder="例如 dataviz"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                aria-invalid={problem ? true : undefined}
                aria-describedby={problem ? `${id}-problem` : undefined}
                disabled={disabled}
                onChange={(event) => onPending(event.target.value)}
                onKeyDown={onKey}
                className="min-w-0 flex-1 font-mono"
              />
              <Button type="button" variant="secondary" className="h-11 shrink-0" disabled={!canAdd} onClick={add}>
                <Plus />
                添加
              </Button>
            </div>
            {problem && (
              <p id={`${id}-problem`} className="text-[0.8125rem] leading-relaxed text-muted-foreground">
                {problem}
              </p>
            )}
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={disabled || isBuiltIn}
            onClick={() => onChange([...builtIn])}
          >
            <RotateCcw />
            恢复内置清单
          </Button>
        </div>
      }
    />
  );
}
