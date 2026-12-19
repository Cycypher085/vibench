import { NotGitNotice } from '@/features/issue/NotGitNotice.tsx';
import { refreshRejectedProject } from '@/lib/issue-edit.ts';
import { useMutation } from '@tanstack/react-query';
import { cn } from 'cn';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useClaudeBlocked } from '@/app/claude-guard.ts';
import { v1 } from '@/app/paths.ts';
import { useAgentPresets, useDevices, useProject, useFollowUpAgentSettings, useSessionTemplates } from '@/app/queries.ts';
import { api, queryClient } from '@/app/runtime.ts';
import { keptText, useHandedOverDraft, useReloadDraft } from '@/app/use-reload-draft.ts';
import { FieldLabel, fieldInfoId } from '@/components/field-info.tsx';
import { ApiFault, CautionBox, FaultBox, LatchButton, Lamp } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { AgentPicker } from '@/features/agents/AgentPicker.tsx';
import { Switch } from '@/features/issue/InitialSession.tsx';
import { presetOf, selectionText } from '@/lib/agent-picker.ts';
import { ApiError } from '@/lib/api/client.ts';
import type { AgentSelection, Issue, RenderedTemplate, Session } from '@/lib/api/types.ts';
import { checkNewSession, SESSION_GOAL_MAX } from '@/lib/forms.ts';
import { designNote, DESIGN_SKILLS_NOTE } from '@/lib/initial-session.ts';
import {
  BLANK_TEMPLATE,
  defaultSessionSelection,
  designDraft,
  designDrafts,
  draftEdited,
  formDraft,
  formWritten,
  GOAL_TAG,
  GOAL_VARIABLE,
  goalDraft,
  keptNewSession,
  newSessionHandover,
  type NewSessionForm,
  newSessionRequest,
  PLANNING_PLACEHOLDER,
  planModeFixed,
  planningDraft,
  promptEdited,
  refilledForm,
  renderedDraft,
  REWORK_TEMPLATE,
  sentDraft,
  switchedDesignDraft,
  switchedPlanningDraft,
  type TemplateBase,
  templateDraft,
  templateGoal,
  templatePlanMode,
  templateSwitchNote,
  unlistedTemplate,
  withPrompt,
  writesCodeSwitch,
} from '@/lib/new-session.ts';
import { SessionPromptField } from '@/features/prompt-text/index.tsx';
import type { CreateSessionInput } from '@/lib/api/types.ts';
import { NoticeLine } from '@/components/desk-notice.tsx';
import { mainBusyNotice } from '@/features/queue/main-busy.ts';
import { useIssueHref } from '@/features/workbench/workbench-context.ts';
import { agentWorking, issueSessions } from '@/lib/session-state.ts';
import { FAULT_TEXT, worktreeFault } from '@/lib/worktree.ts';
import { selectionProblem } from '@/lib/selection-problem.ts';
import { useAgentDirectory } from './AgentSelector.tsx';
import { startedInDialog } from './start-dialog.ts';

/** What 空白 renders: nothing, the first message only the Goal paragraph. */
const EMPTY_RENDER: RenderedTemplate = { name: '', text: '', segments: [], variables: [] };

/**
 * 新建会话 (M1「新建会话」, the Goal's plan「新建 session 与快捷返工」): a session added after the
 * issue's others, which becomes its main session. The form goes template, Goal, Name (left empty, the
 * server names it after the template), the whole first message, then how it runs. The first message
 * ends with the Goal paragraph, its tag bound to the Goal box (each follows the other); another
 * template keeps the Goal the user wrote. A template rendered by the server fills in the draft and,
 * for verification/review, its kind and agent configuration; the 规划 template the initial session's
 * configuration, plan mode on with only the Goal paragraph (the Goal says what to plan), or off with
 * the 规划 prompt before it (the draft follows the switch until the user changes it, spec B); the 设计
 * template the same configuration, no plan mode, its own Goal before the user writes one, and the 设计
 * prompt with a design skill switch (Claude; Codex has none), the draft following the switch and the
 * agent until the user changes it (kb/plans/2026-11-10-new-session-design-template.md); what goes out
 * is the Goal and the whole first message as the user leaves them, exactly, with the template it was
 * filled from. The agent, model and effort start from the issue's execute row (执行的配置), once the
 * prompts page's defaults and the device's models are read; plan mode is off. The session runs where
 * the main session runs. While the main session works the button interrupts it first, and so does a
 * 409 issue_busy from a page that did not know. `onCreated`: the session was made (its start may still
 * have failed: that shows where a failed start always does). `rework`: opened by 返工 on 待你处理
 * (kb/docs/web/workbench.md「返工」), folded: the 返工 template with its Goal 按本次验证结果返工 shown and
 * editable, and how it starts; 更多设置 unfolds the whole form with the same Goal and first message.
 */
export function NewSessionDialog({
  issue,
  rework = false,
  onClose,
  onCreated,
}: {
  issue: Issue;
  rework?: boolean;
  onClose: () => void;
  onCreated?: () => void;
}) {
  const [pending, setPending] = useState(false);
  // Unfolded by 更多设置, it stays so.
  const [quick, setQuick] = useState(rework);
  const main = issue.run.session;
  const notGit = useProject(issue.projectId).data?.git === false;
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{quick ? '返工' : '新建会话'}</SheetTitle>
        </SheetHeader>
        {notGit ? (
          <div className="p-4">
            <SheetDescription className="sr-only">Issue 不能单独开会话</SheetDescription>
            <NotGitNotice projectId={issue.projectId} />
          </div>
        ) : (
          <>
            <SheetDescription className="px-4">
              {quick
                ? '开一条新会话接着改，它成为主会话，原来的主会话停下。第一条消息是「返工」提示词，带着最近一次验证的报告，最后一段是下面的 Goal。'
                : '在这个 Issue 后面追加一条会话，它成为主会话。原来的主会话停下，更早的会话不受影响。'}
            </SheetDescription>
            {main ? (
              <Form
                issue={issue}
                main={main}
                template={rework ? REWORK_TEMPLATE : undefined}
                quick={quick}
                onMore={() => setQuick(false)}
                onClose={onClose}
                onCreated={onCreated}
                onPending={setPending}
              />
            ) : (
              <div className="p-4">这个 Issue 还没有启动过，先启动它。</div>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

interface Props {
  issue: Issue;
  /** The main session, which the new one takes over from. */
  main: Session;
  /** The template picked as the form opens. */
  template?: string;
  /** 返工, folded: the Goal and how it starts; the 返工 draft goes out with the Goal in its tag (sentDraft). */
  quick: boolean;
  /** 更多设置: the whole form, with the same Goal and the first message the Goal is already in. */
  onMore: () => void;
  onClose: () => void;
  onCreated?: () => void;
  onPending: (pending: boolean) => void;
}

function Form({ issue, main, template: opening, quick, onMore, onClose, onCreated, onPending }: Props) {
  const id = useId();
  // Opened unfolded, the sheet starts in the Goal (autoFocus, so that iOS opens the keyboard);
  // unfolded later by 更多设置, it stays where it was.
  const [focusGoal] = useState(!quick);
  const sessions = issueSessions(issue);
  const mainName = `#${sessions.findIndex((held) => held.id === main.id) + 1} ${main.name}`;
  // The Goal before the user writes one: 返工 opened from 待你处理 has its own, 空白 none.
  const openingGoal = templateGoal(opening ?? BLANK_TEMPLATE, opening === REWORK_TEMPLATE);
  // What the user wrote survives the reload a version change asks for, back when the form is next
  // opened blank (a template picked as it opens fills it in itself): the template, the Goal and whether
  // the user wrote it, the whole first message and its tags as they were, and what the template filled
  // in, which the switches and the template choice go on judging the form by.
  const draftKey = `new-session:${issue.id}`;
  const kept = useHandedOverDraft(draftKey, keptNewSession, opening === undefined);
  // Folded, only the Goal is the user's: the 返工 template fills in the rest again.
  const reworkKey = `rework:${issue.id}`;
  const keptGoal = useHandedOverDraft(reworkKey, keptText, quick);
  const [form, setForm] = useState<NewSessionForm>(
    () =>
      kept?.form ?? {
        ...templateDraft(EMPTY_RENDER, BLANK_TEMPLATE, keptGoal ?? openingGoal),
        ...(keptGoal !== undefined && { goalWritten: true }),
      },
  );
  const [planMode, setPlanMode] = useState(() => kept?.planMode ?? false);
  // A draft from before Goals: its first message as it was, the Goal still to be written.
  const goalMissing = kept?.goalMissing === true && form.goal === '';
  // It runs where the main session runs: that device's agents and models.
  const devices = useDevices();
  const deviceId = useProject(issue.projectId).data?.deviceId;
  const legacy = deviceId !== undefined && main.deviceId !== deviceId;
  const device = devices.data?.find((held) => held.id === deviceId);
  const directory = useAgentDirectory(issue.projectId, deviceId);
  // The execute row as it runs on that device: once the prompts page's defaults and the device's models are read.
  const defaults = useFollowUpAgentSettings();
  const followUpDefaults = defaults.data;
  const entries = directory.data;
  // A draft kept over a reload comes back with the configuration it was written for (the 设计 template's
  // first message is filled for its agent).
  const [value, setValue] = useState<AgentSelection | null>(
    () => kept?.selection ?? (followUpDefaults && entries ? defaultSessionSelection(issue, followUpDefaults, entries) : null),
  );
  useEffect(() => {
    if (followUpDefaults && entries) setValue((held) => held ?? defaultSessionSelection(issue, followUpDefaults, entries));
  }, [issue, followUpDefaults, entries]);
  const readingDefault = value === null && (defaults.isPending || (!entries && !directory.error));
  const presets = useAgentPresets();
  const preset = presetOf(presets.data?.presets ?? [], value, directory.data);
  const blocked = useClaudeBlocked(issue.projectId, value?.agent ?? 'claude');
  const where = legacy ? '旧的子设备会话仅供查看，不能接着新建会话。' : whereProblem(issue, device);
  // A checking session never plans.
  const fixedPlanMode = planModeFixed(form);
  const planning = fixedPlanMode ?? planMode;
  const problem = blocked
    ? 'Claude 已暂停，等待保护解除后手动恢复'
    : (where ?? (readingDefault ? '正在读取执行的配置…' : selectionProblem(directory.data, value, { planMode: planning, device: directory.device })));
  // What is checked is what goes out: the whole first message with the Goal in its tag.
  const check = checkNewSession({ name: form.name, prompt: sentDraft(form).text, goal: form.goal ?? '' });
  // 改代码（占用主分支）: on again whenever a template fills the form in.
  const [writesCode, setWritesCode] = useState(true);
  const codeSwitch = writesCodeSwitch(issue, form, planning);

  // The page knew the main session was at work, or the server said so (409 issue_busy): confirming interrupts it.
  const [busyAnswered, setBusyAnswered] = useState(false);
  const interrupting = agentWorking(issue) || busyAnswered;
  const create = useMutation({
    onMutate: () => onPending(true),
    onSettled: () => onPending(false),
    mutationFn: async (flags: Pick<CreateSessionInput, 'queue' | 'acknowledgeMainBusy'> | void) => {
      // A preset chosen is the one used last, as executing a plan records it.
      if (preset) await api.useAgentPreset(preset.id);
      return api.createSession(
        issue.id,
        newSessionRequest(form, value!, planMode, interrupting, { ...(codeSwitch === 'open' && { writesCode }), ...flags }),
      );
    },
    onSuccess: (result) => {
      refreshRejectedProject(queryClient, issue.projectId, result.startError);
      startedInDialog(result, { onClose, onCreated });
    },
    onError: (error) => {
      refreshRejectedProject(queryClient, issue.projectId, error);
      if (refusedAs(error, 'issue_busy')) setBusyAnswered(true);
    },
  });
  // 主分支被占用 answered what was sent then: another template or configuration is another request,
  // so the answer goes (排队 and 仍然开始 with it) and the user sends again.
  const forgetBusy = () => {
    if (refusedAs(create.error, 'main_branch_busy')) create.reset();
  };
  const template = useTemplateChoice(
    issue,
    form,
    planMode,
    value?.agent,
    (rendered, refill) => {
      // `form` is the one the template was picked from; the Goal is the one written by now.
      setPlanMode((held) => templatePlanMode(rendered, form, held));
      setWritesCode(true);
      setForm((current) => refill(current));
      if (rendered.selection) setValue({ ...rendered.selection, effort: rendered.selection.effort ?? null });
    },
    // A draft kept over a reload: what its template filled in, as handed over with it; without it, as
    // 空白 opens (its first message then the user's).
    kept?.base ?? { filled: templateDraft(EMPTY_RENDER, BLANK_TEMPLATE, kept ? '' : openingGoal), variables: [] },
    forgetBusy,
    opening,
  );
  // A planning session's plan mode goes with it: on or off, it decides what the session is.
  useReloadDraft(
    draftKey,
    !quick && formWritten(form) ? newSessionHandover(form, { planMode, base: template.base, selection: value }) : undefined,
  );
  useReloadDraft(reworkKey, quick && form.goalWritten ? form.goal : undefined);

  const nameRefused = refusedAs(create.error, 'invalid_session_name') ? (create.error as ApiError) : undefined;
  const goalRefused = refusedAs(create.error, 'invalid_session_goal') ? (create.error as ApiError) : undefined;
  const busy = create.isPending || template.rendering;
  // While it asks whether to replace what was written, nothing goes out: the answer decides what would.
  const ready = check.ok && !problem && !directory.error && !busy && !template.renderError && template.asking === undefined;
  // Others hold the main branch: 排队 first, not while the main session works (the server refuses it), or start alongside.
  // Both send the form as it is now, so only when the button below could.
  const mainAtWork = main.busy && main.waitingForUser !== 'question' && main.waitingForUser !== 'plan';
  const issueHref = useIssueHref();
  const branchBusy = mainBusyNotice(
    create.error,
    [
      {
        label: '排队',
        run: () => create.mutate({ queue: true }),
        disabled: mainAtWork || !ready,
        reason: mainAtWork ? 'Agent 正在工作，等它停下或打断后再排队' : undefined,
      },
      { label: '仍然开始', secondary: true, run: () => create.mutate({ acknowledgeMainBusy: true }), disabled: !ready },
    ],
    '会改代码的会话要占用主分支。排队：前面的 Issue 结束、验证通过或释放后自动开始，你写的和选的都保留。',
    issueHref,
  );
  const edit = (changes: Partial<NewSessionForm>) => {
    setForm((current) => ({ ...current, ...changes }));
    if (create.error && !refusedAs(create.error, 'issue_busy')) create.reset();
  };
  // Under the 规划 template the draft follows the switch, between empty and the 规划 prompt, until the user changes it.
  const switchPlanMode = (on: boolean) => {
    setPlanMode(on);
    forgetBusy();
    if (form.purpose !== 'planning' || template.planning === undefined) return;
    const current = formDraft(form);
    const next = switchedPlanningDraft(current, template.planning, on);
    if (next !== current) edit(withPrompt(next));
  };
  // Under the 设计 template the draft follows the design skill switch and the agent (Claude or Codex),
  // between the draft with the skills and the one with the page format, until the user changes it.
  const designing = form.purpose === 'design';
  const designSkills = form.designSkills ?? true;
  const followDesign = (after: { agent: AgentSelection['agent']; designSkills: boolean }): Partial<NewSessionForm> => {
    const before = { agent: value?.agent ?? 'claude', designSkills };
    const current = formDraft(form);
    const next = designing && template.design ? switchedDesignDraft(current, template.design, before, after) : current;
    return next === current ? {} : withPrompt(next);
  };
  const switchDesignSkills = (on: boolean) =>
    edit({ designSkills: on, ...followDesign({ agent: value?.agent ?? 'claude', designSkills: on }) });
  // 更多设置: the Goal written folded is in its tag already when the editor takes the first message over.
  const unfold = () => {
    setForm((current) => ({ ...current, ...withPrompt(sentDraft(current)) }));
    onMore();
  };
  const changeAgent = (next: AgentSelection | null) => {
    const changes = next ? followDesign({ agent: next.agent, designSkills }) : {};
    if (changes.prompt !== undefined) edit(changes);
    setValue(next);
    forgetBusy();
  };
  const status = quick
    ? template.rendering
      ? '正在按这个 Issue 填写「返工」提示词…'
      : (check.hint ?? problem ?? '确认后新会话成为主会话。')
    : (check.hint ??
      (template.rendering ? '正在按这个 Issue 填写模板…' : (problem ?? '确认后新会话成为主会话。')));
  const goalField = (
    <GoalField
      id={`${id}-goal`}
      value={form.goal ?? ''}
      // Written while a template renders, it stays: the template's own Goal does not replace it (refilledForm).
      readOnly={create.isPending}
      autoFocus={focusGoal}
      placeholder={form.purpose === 'planning' ? PLANNING_PLACEHOLDER : undefined}
      invalid={check.invalid.includes('goal') || goalRefused !== undefined}
      hint={
        quick
          ? '原样接在「返工」提示词最后的 Goal: 后面，可以改成这次具体要改什么。'
          : `必填，可以写几行，最多 ${SESSION_GOAL_MAX} 个字符。原样接在第一条消息最后的 Goal: 后面，改哪边另一边都跟着变；会话列表里代替 title 显示。`
      }
      goalMissing={goalMissing}
      refused={goalRefused}
      onChange={(goal) => edit({ goal, goalWritten: true })}
    />
  );

  return (
    <div className="flex min-h-0 flex-col">
      <div className="min-h-0 space-y-4 overflow-y-auto p-4">
        {quick ? (
          <>
            {goalField}
            {template.renderError && (
              <ApiFault error={template.renderError} title="没能按这个 Issue 填写「返工」提示词">
                <Button variant="secondary" onClick={template.retry}>
                  再试一次
                </Button>
              </ApiFault>
            )}
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold">Agent 配置</p>
                <p className="text-[0.8125rem] leading-relaxed wrap-anywhere text-muted-foreground">
                  {value ? selectionText(value, directory.data) : readingDefault ? '正在读取执行的配置…' : '还没有选'}
                  {value && '（执行的配置）'}
                </p>
                <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
                  在项目主设备{device ? `「${device.name}」` : ''}上运行，沿用主会话{' '}
                  <span className="font-mono text-xs font-bold text-foreground">{mainName}</span> 的目录。
                </p>
              </div>
              <Button type="button" variant="secondary" size="sm" onClick={unfold} disabled={busy}>
                更多设置
              </Button>
            </div>
            {defaults.error && value === null && (
              <ApiFault error={defaults.error} title="读不到执行的配置，点更多设置自己选 Agent">
                <Button variant="secondary" onClick={() => void defaults.refetch()}>
                  再试一次
                </Button>
              </ApiFault>
            )}
            {where && <CautionBox>{where}</CautionBox>}
          </>
        ) : (
          <>
            <TemplatePicker id={`${id}-template`} template={template} form={form} disabled={create.isPending} />

            {goalField}

            <div className="space-y-2">
              <Label htmlFor={`${id}-name`}>Name（可选）</Label>
              <Input
                id={`${id}-name`}
                value={form.name}
                readOnly={busy}
                spellCheck={false}
                autoComplete="off"
                placeholder="自动命名"
                aria-invalid={check.invalid.includes('name') || nameRefused !== undefined || undefined}
                aria-describedby={`${id}-name-hint`}
                className="font-mono"
                onChange={(event) => edit({ name: event.target.value })}
              />
              <p id={`${id}-name-hint`} className="text-[0.8125rem] leading-relaxed text-muted-foreground">
                不填就按模板自动起名并编号（design、design-1…）。填的话一行，最多 24 个字符，原样显示在会话列表里，建好后不能改。
              </p>
              {nameRefused && (
                <FaultBox title="Server 不接受这个 name" code={nameRefused.code} detail={nameRefused.message} />
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor={`${id}-prompt`}>第一条消息</Label>
              <SessionPromptField
                id={`${id}-prompt`}
                label="第一条消息"
                value={formDraft(form)}
                bound={{ name: GOAL_TAG, value: form.goal ?? '' }}
                onChange={(draft) => edit(promptEdited(draft, form.goal))}
                variables={[...template.variables, GOAL_VARIABLE]}
                readOnly={busy}
                invalid={check.invalid.includes('prompt')}
                describedBy={`${id}-prompt-hint`}
              />
              <p id={`${id}-prompt-hint`} className="text-[0.8125rem] leading-relaxed text-muted-foreground">
                发出去的就是框里的全文，一字不改，不裁剪首尾空白，算作你写的。删掉 Goal 标签只是消息里不再写它，Goal 照样留给这条会话。
              </p>
            </div>

            {readingDefault ? (
              <div className="space-y-2">
                <p className="text-sm font-semibold">Agent 配置</p>
                <p role="status" className="text-[0.8125rem] text-muted-foreground">
                  正在读取执行的配置…
                </p>
              </div>
            ) : (
              <AgentPicker
                label="Agent 配置"
                directory={directory}
                value={value}
                onChange={changeAgent}
                planMode={planning}
                disabled={create.isPending || template.rendering}
              />
            )}
            {defaults.error && value === null && (
              <ApiFault error={defaults.error} title="读不到执行的配置，先自己选 Agent">
                <Button variant="secondary" onClick={() => void defaults.refetch()}>
                  再试一次
                </Button>
              </ApiFault>
            )}

            <div className="flex items-start justify-between gap-4">
              <div>
                <Label htmlFor={`${id}-plan-mode`}>以 plan mode 启动</Label>
                <p className="mt-1 text-[0.8125rem] leading-relaxed text-muted-foreground">
                  {form.kind
                    ? '验证和 Code Review 会话直接开始检查，不使用 plan mode。'
                    : designing
                      ? '设计会话不用 plan mode。'
                      : form.purpose === 'planning'
                      ? '「规划」开的是规划会话，交出的 plan 进审阅页，和初始会话的规划一样审阅、执行。开：Agent 自己的 plan mode；关：第一条消息填上「规划」提示词，写好的 plan 由 Reporter 交上来。'
                      : 'Agent 先写 plan，写好后等你审阅，执行时另开一条 execution 会话。'}
                </p>
              </div>
              <LatchButton
                id={`${id}-plan-mode`}
                on={planning}
                onChange={switchPlanMode}
                disabled={create.isPending || template.rendering || fixedPlanMode !== undefined}
              />
            </div>

            {codeSwitch !== 'hidden' && (
              <div className="flex items-start justify-between gap-4">
                <div>
                  <Label htmlFor={`${id}-writes-code`}>改代码（占用主分支）</Label>
                  <p className="mt-1 text-[0.8125rem] leading-relaxed text-muted-foreground">
                    {codeSwitch === 'fixed'
                      ? '验证会话总是算改代码。'
                      : '会改代码的会话要占用主分支，被别的 Issue 占着时要排队。只讨论、不改代码就关掉。'}
                  </p>
                </div>
                <LatchButton
                  id={`${id}-writes-code`}
                  on={codeSwitch === 'fixed' || writesCode}
                  onChange={(on) => {
                    setWritesCode(on);
                    forgetBusy();
                  }}
                  disabled={create.isPending || template.rendering || codeSwitch === 'fixed'}
                />
              </div>
            )}

            {designing &&
              (value && value.agent !== 'claude' ? (
                <CautionBox>{designNote(value.agent)}。</CautionBox>
              ) : (
                <Switch
                  label="设计 skill"
                  note={DESIGN_SKILLS_NOTE}
                  on={designSkills}
                  onChange={switchDesignSkills}
                  disabled={create.isPending || template.rendering}
                />
              ))}

            <div className="space-y-1.5">
              <p className="text-sm font-semibold">在哪里运行</p>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] leading-relaxed text-muted-foreground">
                {device && (
                  <Lamp tone={device.online ? 'done' : 'off'} size="sm" label={device.online ? '在线' : '离线'} />
                )}
                <span>
                  新会话在项目主设备{device ? `「${device.name}」` : ''}上运行，沿用主会话{' '}
                  <span className="font-mono text-xs font-bold text-foreground">{mainName}</span> 的目录。
                </span>
                {issue.run.worktree && <code className="font-mono text-xs wrap-anywhere">{issue.run.worktree.path}</code>}
              </p>
              {where && <CautionBox>{where}</CautionBox>}
            </div>
          </>
        )}
      </div>

      <div className="shrink-0 space-y-3 border-t border-panel-edge px-4 pt-3">
        {interrupting && (
          <CautionBox>
            <p className="font-bold">主会话正在工作</p>
            <p className="mt-0.5">新建会先打断 {mainName}，再停掉它，然后开始新会话。</p>
          </CautionBox>
        )}
        {branchBusy && <NoticeLine notice={branchBusy} onDismiss={() => create.reset()} />}
        {create.error && !refusedAs(create.error, 'issue_busy') && !nameRefused && !goalRefused && !branchBusy && (
          <div className="max-h-[35dvh] overflow-y-auto">
            <ApiFault error={create.error} title="没有新建会话" />
          </div>
        )}
        <p data-form-status role="status" className="text-center text-[0.8125rem] text-muted-foreground">
          {status}
        </p>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={create.isPending}>
            取消
          </Button>
          <Button
            type="button"
            className="min-h-11 flex-1 whitespace-normal"
            disabled={!ready}
            onClick={() => create.mutate()}
          >
            {create.isPending ? '正在新建…' : quick ? (interrupting ? '打断并返工' : '开始返工') : interrupting ? '打断并新建' : '新建'}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Where the main session runs cannot take a session now: its device offline, or the worktree gone. */
function whereProblem(issue: Issue, device: { name: string; online: boolean } | undefined): string | undefined {
  const fault = worktreeFault(issue);
  if (fault) return `${FAULT_TEXT[fault]}，再新建会话。`;
  if (device && !device.online) return `${device.name} 离线，不能在它上面启动。等它连上再新建会话。`;
  return undefined;
}

/** The server turned the request down with this code. */
function refusedAs(error: unknown, code: string): boolean {
  return error instanceof ApiError && error.code === code;
}

/**
 * The Goal box, folded and unfolded alike: what the session is to get done, as written. A draft from
 * before Goals (`goalMissing`) says why it is empty; the server's refusal shows under it.
 */
function GoalField({
  id,
  value,
  readOnly,
  autoFocus,
  placeholder,
  invalid,
  hint,
  goalMissing,
  refused,
  onChange,
}: {
  id: string;
  value: string;
  readOnly: boolean;
  autoFocus: boolean;
  placeholder?: string;
  invalid: boolean;
  hint: string;
  goalMissing: boolean;
  refused: ApiError | undefined;
  onChange: (goal: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Goal</Label>
      <Textarea
        id={id}
        value={value}
        readOnly={readOnly}
        // The sheet's start when it opens unfolded: autoFocus, not code, so that iOS opens the keyboard.
        autoFocus={autoFocus}
        placeholder={placeholder ?? '这条会话要做成什么，比如：只修登录失败时的计数'}
        aria-invalid={invalid || undefined}
        aria-describedby={`${id}-hint`}
        className="min-h-20"
        onChange={(event) => onChange(event.target.value)}
      />
      <p id={`${id}-hint`} className="text-[0.8125rem] leading-relaxed text-muted-foreground">
        {hint}
      </p>
      {goalMissing && <CautionBox>这份草稿是加 Goal 之前留下的，第一条消息原样留着。填好 Goal 才能开始。</CautionBox>}
      {refused && <FaultBox title="Server 不接受这个 Goal" code={refused.code} detail={refused.message} />}
    </div>
  );
}

type TemplateChoice = ReturnType<typeof useTemplateChoice>;

/**
 * Which template the form was filled from, and picking another: the server renders it for the issue,
 * its text goes into the form with the Goal paragraph after it. The Goal the user wrote stays; one the
 * last template put in gives way to the next one's (refilledForm). When the user changed what the last
 * one filled in or wrote the Goal, picking another asks first (`asking`, templateSwitchNote), so
 * nothing they wrote is thrown away without a word. Under the 规划 template what it filled in is as the
 * plan mode switch (`planMode`) now has it; under the 设计 one, as the design skill switch and the
 * agent have it. What it filled in (`base`) goes over a reload with the form.
 */
function useTemplateChoice(
  issue: Issue,
  form: NewSessionForm,
  planMode: boolean,
  /** The agent chosen now, which picks the 设计 template's draft. */
  agent: AgentSelection['agent'] | undefined,
  /** The form the template fills in, from the form as it is by then (`refill`). */
  fill: (rendered: RenderedTemplate, refill: (current: NewSessionForm) => NewSessionForm) => void,
  /** What the form opens filled in from: 空白 with the Goal it opens with, or what a reload handed over. */
  start: TemplateBase,
  /** Another template picked (asked about too): what the last request was told no longer holds. */
  onPick: () => void,
  /** Picked as the form opens, before anything is written. */
  opening?: string,
) {
  const templates = useSessionTemplates();
  const [chosen, setChosen] = useState(form.templateId ?? BLANK_TEMPLATE);
  // What the last template filled in (its Goal the one it put in), the 规划 template's first message
  // without plan mode, the 设计 template's two drafts, the variables' hints, its title.
  const [base, setBase] = useState<TemplateBase>(start);
  const { filled, planning, design, variables } = base;
  // The Goal the form opens with, which a template picked as it opens puts in.
  const startGoal = start.filled.goal ?? '';
  const [asking, setAsking] = useState<string>();
  // Only the latest pick fills the form: an answer that comes back after another pick is dropped.
  const latest = useRef(0);
  const render = useMutation({
    // `goal`: the one this template puts in before the user writes one (templateGoal).
    mutationFn: async ({ templateId }: { templateId: string; goal: string }) => {
      const pick = ++latest.current;
      const rendered = templateId === BLANK_TEMPLATE ? EMPTY_RENDER : await api.renderSessionTemplate(issue.id, templateId);
      return { pick, rendered };
    },
    onSuccess: ({ pick, rendered }, { templateId, goal }) => {
      if (pick !== latest.current) return;
      const drafts = designDrafts(rendered);
      const title = templates.data?.find((held) => held.id === templateId)?.title;
      setChosen(templateId);
      setBase({
        filled: templateDraft(rendered, templateId, goal),
        ...(rendered.purpose === 'planning' && { planning: renderedDraft(rendered) }),
        ...(drafts && { design: drafts }),
        variables: rendered.variables ?? [],
        ...(title !== undefined && { title }),
      });
      fill(rendered, (current) => refilledForm(rendered, templateId, current, goal));
    },
  });
  const pick = (templateId: string) => {
    onPick();
    setAsking(undefined);
    const body =
      planning !== undefined
        ? planningDraft(planning, planMode)
        : design !== undefined
          ? designDraft(design, agent ?? 'claude', form.designSkills ?? true)
          : undefined;
    const expected = body ? { ...filled, ...withPrompt(goalDraft(body, filled.goal ?? '')) } : filled;
    if (draftEdited(form, expected)) setAsking(templateId);
    else render.mutate({ templateId, goal: templateGoal(templateId) });
  };
  // Once, as it opens: nothing is written yet, so nothing is asked.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || opening === undefined || opening === BLANK_TEMPLATE) return;
    opened.current = true;
    render.mutate({ templateId: opening, goal: startGoal });
  }, [opening, startGoal, render]);
  return {
    templates,
    /** The template shown as chosen: the one asked about while asking. */
    shown: asking ?? (render.isPending || render.isError ? (render.variables?.templateId ?? chosen) : chosen),
    /** The one the form was filled from. */
    chosen,
    asking,
    rendering: render.isPending,
    renderError: render.error,
    base,
    planning,
    design,
    variables,
    pick,
    confirm: () => {
      if (asking === undefined) return;
      setAsking(undefined);
      render.mutate({ templateId: asking, goal: templateGoal(asking) });
    },
    keep: () => setAsking(undefined),
    retry: () => render.variables !== undefined && render.mutate(render.variables),
  };
}

/**
 * The template choice, with what asks before throwing away what the user wrote. The template the form
 * was filled from shows even when the list does not have it (unlistedTemplate): the user's own,
 * deleted since, still goes out as it is, until another is picked.
 */
function TemplatePicker({
  id,
  template,
  form,
  disabled,
}: {
  id: string;
  template: TemplateChoice;
  form: NewSessionForm;
  disabled: boolean;
}) {
  const list = template.templates.data;
  const titleOf = (templateId: string) => list?.find((held) => held.id === templateId)?.title ?? '空白';
  const builtin = list?.find((held) => held.id === template.shown)?.builtin ?? false;
  const unlisted = unlistedTemplate(template.shown, list, template.shown === template.chosen ? template.base.title : undefined);
  return (
    <div className="space-y-2">
      <FieldLabel
        htmlFor={id}
        className="font-semibold"
        info={
          <>
            <ul>
              <li>按这个 Issue 填好第一条消息，之后都能改；最后一段是 Goal，和 Goal 框是同一个值。换模板时你写的 Goal 留着。</li>
              <li>
                验证、Code Review 还会填好 Agent 配置；规划、设计换成初始会话的 Agent 配置，规划开着 plan mode
                时第一条消息只有 Goal 段，由 Goal 说要规划什么；设计预填一句 Goal。
              </li>
              <li>Name 不填就按模板自动起名。</li>
            </ul>
            <p className="mt-1.5">
              模板在
              <Link
                // Each built-in template is edited on its corresponding prompt's page.
                to={builtin ? v1.prompt(template.shown) : v1.promptsTemplates()}
                className="mx-0.5 underline decoration-input underline-offset-4 hover:decoration-foreground"
              >
                提示词
              </Link>
              页管理。
            </p>
          </>
        }
      >
        模板
      </FieldLabel>
      <select
        id={id}
        aria-describedby={fieldInfoId(id)}
        value={template.shown}
        disabled={disabled || template.rendering}
        onChange={(event) => template.pick(event.target.value)}
        className={cn(
          'h-11 w-full min-w-0 rounded-md border border-input bg-card px-3 text-base text-card-foreground shadow-[inset_0_1px_2px_oklch(0_0_0/0.08)] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50',
        )}
      >
        <option value={BLANK_TEMPLATE}>空白</option>
        {list?.map((held) => (
          <option key={held.id} value={held.id}>
            {held.builtin ? `${held.title}（内置）` : held.title}
          </option>
        ))}
        {unlisted && <option value={unlisted.value}>{unlisted.label}</option>}
      </select>
      {unlisted && list && (
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
          这个模板已经删掉了：第一条消息照原样留着，照样能新建，不填 Name 时按 manual 起名；也可以改选别的模板。
        </p>
      )}
      {template.templates.isPending && (
        <p role="status" className="text-[0.8125rem] text-muted-foreground">
          正在读取模板…
        </p>
      )}
      {template.templates.error && (
        <ApiFault error={template.templates.error} title="读不到会话模板，可以从空白开始写">
          <Button variant="secondary" onClick={() => void template.templates.refetch()}>
            再试一次
          </Button>
        </ApiFault>
      )}
      {template.asking !== undefined && (
        <div role="alertdialog" aria-label="换模板">
          <CautionBox>
            <p className="font-bold">换成「{titleOf(template.asking)}」？</p>
            <p className="mt-0.5">{templateSwitchNote(template.asking, form)}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" onClick={template.confirm}>
                替换
              </Button>
              <Button type="button" variant="ghost" onClick={template.keep}>
                先不
              </Button>
            </div>
          </CautionBox>
        </div>
      )}
      {template.renderError && (
        <ApiFault error={template.renderError} title="没能按这个 Issue 填写模板">
          <Button variant="secondary" onClick={template.retry}>
            再试一次
          </Button>
        </ApiFault>
      )}
    </div>
  );
}
