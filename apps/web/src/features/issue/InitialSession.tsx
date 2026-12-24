import { cn } from 'cn';
import { type KeyboardEvent, useId, useRef } from 'react';
import { v1 } from '@/app/paths.ts';
import { CautionBox, LatchButton } from '@/components/panel.tsx';
import { Label } from '@/components/ui/label';
import { type AgentDirectory, AgentPicker } from '@/features/agents/AgentPicker.tsx';
import { BUILT_IN_EXECUTION, sameSelection } from '@/lib/agent-picker.ts';
import type { AgentSelection, InitialKind, Issue } from '@/lib/api/types.ts';
import { builtInExecution } from '@/lib/follow-ups.ts';
import {
  designNote,
  configNote,
  configTitle,
  DESIGN_SKILLS_NOTE,
  firstMessageLine,
  INITIAL_KIND_NAMES,
  INITIAL_KIND_NOTES,
  INITIAL_KIND_TAGLINES,
  INITIAL_KINDS,
  type InitialSetting,
  lacksPlanMode,
  MODEL_LABEL,
  PLAN_MODE_LACKING_NOTE,
  PLAN_MODE_NOTE,
  planModeSent,
  startedConfigLine,
  withKind,
} from '@/lib/initial-session.ts';
import { GroupHeading, NewTabLink, Note } from './agents-parts.tsx';

/** A new issue's or a draft's initial session, chosen here. */
interface Editing {
  /** The kind, the two switches and the agent 模型配置 chose. */
  setting: InitialSetting;
  /** 模型配置: what the first session runs on. */
  selection: AgentSelection;
  onSelection: (selection: AgentSelection) => void;
  /** Another kind, or a switch moved; the agent is left to `onSelection`. */
  onSetting: (setting: Pick<InitialSetting, 'initialKind' | 'planMode' | 'designSkills'>) => void;
}

/** The initial session to choose, or a started issue's, read only. */
export type InitialSource = { editing: Editing; started?: never } | { started: Issue; editing?: never };

export type InitialSessionProps = { directory: AgentDirectory; disabled?: boolean } & InitialSource;

/**
 * 初始会话 (session-kinds spec A「初始会话」): what the issue's first session does, one of three cards
 * in a row (规划, 设计, 默认; a new issue 规划), what the one chosen does, and its configuration card:
 * 模型配置, plan mode for 规划 (on unless turned off; off and held while the agent has none on the
 * device, spec B), the design skills for 设计 with Claude (Codex has none: the 设计 prompt), and what
 * the first message is, with a link to the prompt it comes from. Each switch keeps its own value
 * whatever kind is chosen (`withKind`). A started
 * issue's (`started`) is fixed: the other cards greyed out, the configuration as it ran, read only.
 * The words are `lib/initial-session.ts`'s.
 */
export function InitialSession({ directory, editing, started, disabled = false }: InitialSessionProps) {
  const id = useId();
  const setting: InitialSetting = started ? started.run : editing.setting;
  const kind = setting.initialKind;
  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3">
      <GroupHeading id={`${id}-title`} title="初始会话" link={<NewTabLink to={v1.prompts()}>提示词页</NewTabLink>} />
      <KindCards
        kind={kind}
        onKind={editing && ((next) => editing.onSetting(withKind(editing.setting, next)))}
        fixed={Boolean(started)}
        disabled={disabled}
      />
      {known(kind) && <Note>{INITIAL_KIND_NOTES[kind]}</Note>}
      <div data-initial-config className="space-y-3 rounded-lg border border-panel-edge bg-card p-3">
        <div className="space-y-0.5 border-b border-rule pb-2.5">
          <h4 className="text-[0.9375rem] font-bold">{known(kind) ? configTitle(kind) : `${kind} 会话的配置`}</h4>
          <Note>{configNote(Boolean(started))}</Note>
        </div>
        {started ? (
          <div className="space-y-1">
            <p className="text-sm font-semibold">{MODEL_LABEL}</p>
            <p data-initial-started className="text-[0.8125rem] leading-relaxed text-muted-foreground">
              {startedConfigLine(started.run)}
            </p>
          </div>
        ) : (
          <InitialChoice directory={directory} editing={editing} disabled={disabled} />
        )}
      </div>
    </section>
  );
}

const known = (kind: string): kind is InitialKind => Object.hasOwn(INITIAL_KIND_NAMES, kind);

/**
 * The three cards, a radio group: arrows move the choice as in any radio group. `fixed`: the issue
 * started, the card chosen shown as it is and the others greyed out; `onKind` undefined then.
 */
function KindCards({
  kind,
  onKind,
  fixed,
  disabled,
}: {
  kind: string;
  onKind: ((kind: InitialKind) => void) | undefined;
  fixed: boolean;
  disabled: boolean;
}) {
  const id = useId();
  const group = useRef<HTMLDivElement>(null);
  const pick = (next: InitialKind) => {
    if (fixed || disabled || !onKind) return;
    onKind(next);
  };
  const move = (event: KeyboardEvent) => {
    const step = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[event.key];
    if (!step || fixed || disabled) return;
    event.preventDefault();
    const at = Math.max(0, INITIAL_KINDS.indexOf(kind as InitialKind));
    const next = INITIAL_KINDS[(at + step + INITIAL_KINDS.length) % INITIAL_KINDS.length]!;
    pick(next);
    group.current?.querySelector<HTMLElement>(`[data-kind="${next}"]`)?.focus();
  };
  return (
    <div ref={group} role="radiogroup" aria-label="初始会话" className="grid grid-cols-3 gap-2" onKeyDown={move}>
      {INITIAL_KINDS.map((each, index) => {
        const on = each === kind;
        return (
          <button
            key={each}
            type="button"
            role="radio"
            data-kind={each}
            aria-checked={on}
            aria-labelledby={`${id}-${each}`}
            aria-describedby={`${id}-${each}-tagline`}
            tabIndex={on || (!known(kind) && index === 0) ? 0 : -1}
            disabled={fixed ? !on : disabled}
            onClick={() => pick(each)}
            className={cn(
              'flex min-h-14 min-w-0 flex-col items-start gap-px rounded-lg border px-2.5 py-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-45',
              on
                ? 'border-foreground bg-accent shadow-[inset_0_0_0_1px_var(--foreground)]'
                : 'border-input bg-card hover:bg-secondary disabled:hover:bg-card',
              fixed && 'cursor-default',
            )}
          >
            <span id={`${id}-${each}`} className="text-[0.9375rem] leading-tight font-bold">
              {INITIAL_KIND_NAMES[each]}
            </span>
            <span id={`${id}-${each}-tagline`} className="text-xs leading-snug text-muted-foreground">
              {INITIAL_KIND_TAGLINES[each]}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * The configuration card of an issue not started: 模型配置, the switch of the kind chosen, and the 首条消息 line.
 * Its first card follows the newest Opus: chosen, the issue keeps the name without a version (BUILT_IN_EXECUTION),
 * and so runs the newest one whenever it starts.
 * The agent checks plan mode while the planning session uses it. An agent without plan mode on the
 * device holds the switch off and says so; the user's value stays in `setting`, back once the agent has it.
 */
function InitialChoice({
  directory,
  editing,
  disabled,
}: {
  directory: AgentDirectory;
  editing: Editing;
  disabled: boolean;
}) {
  const { setting } = editing;
  const kind = setting.initialKind;
  const lacking = lacksPlanMode(directory.data, setting.agent, editing?.selection.provider);
  const planMode = planModeSent(setting.planMode, lacking);
  const message = firstMessageLine({ ...setting, planMode });
  return (
    <>
      <AgentPicker
        label={MODEL_LABEL}
        directory={directory}
        value={sameSelection(editing.selection, BUILT_IN_EXECUTION) ? null : editing.selection}
        onChange={(next) => editing.onSelection(next ?? BUILT_IN_EXECUTION)}
        follow={{ label: '跟随最新的 Opus', current: builtInExecution(directory.data) }}
        planMode={kind === 'planning' && planMode}
        disabled={disabled}
      />
      {kind === 'planning' && (
        <>
          <Switch
            label="plan mode"
            note={PLAN_MODE_NOTE}
            on={planMode}
            onChange={(on) => editing.onSetting({ ...setting, planMode: on })}
            disabled={disabled || lacking}
          />
          {lacking && <CautionBox>{PLAN_MODE_LACKING_NOTE}。</CautionBox>}
        </>
      )}
      {kind === 'design' &&
        (setting.agent === 'claude' ? (
          <Switch
            label="设计 skill"
            note={DESIGN_SKILLS_NOTE}
            on={setting.designSkills}
            onChange={(designSkills) => editing.onSetting({ ...setting, designSkills })}
            disabled={disabled}
          />
        ) : (
          <CautionBox>{designNote(setting.agent)}。</CautionBox>
        ))}
      <p data-first-message className="rounded-md bg-secondary px-3 py-2 text-[0.8125rem] leading-relaxed">
        <span className="font-bold">首条消息</span>
        <span aria-hidden>　</span>
        {message.text}
        {message.prompt && known(message.prompt) && (
          <>
            <span aria-hidden>　</span>
            <NewTabLink to={v1.prompt(message.prompt)}>「{INITIAL_KIND_NAMES[message.prompt]}」提示词</NewTabLink>
          </>
        )}
      </p>
    </>
  );
}

/** A yes/no setting of the configuration card: its name and what it does, the latch at the right. The new-session form's 设计 skill too. */
export function Switch({
  label,
  note,
  on,
  onChange,
  disabled,
}: {
  label: string;
  note: string;
  on: boolean;
  onChange: (on: boolean) => void;
  disabled: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0 space-y-0.5">
        <Label htmlFor={id}>{label}</Label>
        <Note>{note}</Note>
      </div>
      <LatchButton id={id} on={on} onChange={onChange} disabled={disabled} />
    </div>
  );
}
