import { type ReactNode, useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useFollowUpAgentSettings, usePrompts, useSessionTemplates, useSideAgentSettings } from '@/app/queries.ts';
import { ApiFault, Page, TopBar } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { AGENT_DEFAULT_KINDS } from '@/features/prompts/FollowUpAgentSettings.tsx';
import { ListRow, promptIcon, RowPlate } from '@/features/prompts/PromptRow.tsx';
import { ListSkeleton, TemplateList } from '@/features/prompts/SessionTemplates.tsx';
import { latestName } from '@/lib/agent-picker.ts';
import type { AgentDefaultKind, PromptView } from '@/lib/api/types.ts';
import { followUpDefaultText } from '@/lib/follow-ups.ts';
import { changedWhen, groupPrompts } from '@/lib/prompts.ts';

/**
 * 提示词 (prompts-pages spec「列表页」; worktree PRD「提示词页」, M1, M2, M3): the prompts the server
 * sends agents in the user's words, one copy per account shared by every project, as a list grouped
 * by the session each is for (`groupPrompts`), each row with whether the user changed it and when,
 * what it is for, and the setting it brings: the execute, Code Review, verification and merge prompts
 * the agent they run on by default, the Reporter prompt the side agent's model. A row opens the
 * prompt's page, where it is changed.
 * Then the session templates (SessionTemplates.tsx). Landing on `#templates` (the new-session form's
 * link) scrolls to them once the lists are read.
 */
export function PromptsPage() {
  const prompts = usePrompts();
  const templates = useSessionTemplates();
  useScrollToTemplates(!prompts.isPending && !templates.isPending);
  return (
    <>
      <TopBar crumbs={[{ label: '提示词' }]} wide />
      <Page wide className="space-y-6 pb-0">
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
          Server 按这里的提示词给 Agent
          发消息。账号内一份，所有项目共用；项目自己的做法（检查命令、提交规范）写在仓库的说明里。改动只影响之后新开的会话。
        </p>
        {prompts.isPending ? (
          <ListSkeleton rows={4} />
        ) : prompts.error ? (
          <ApiFault error={prompts.error} title="读不到提示词">
            <Button variant="secondary" onClick={() => void prompts.refetch()}>
              再试一次
            </Button>
          </ApiFault>
        ) : (
          groupPrompts(prompts.data).map((group) => (
            <PromptGroup key={group.title} title={group.title}>
              <ul className="overflow-hidden rounded-lg border border-panel-edge bg-card">
                {group.prompts.map((prompt) => (
                  <PromptRow key={prompt.key} prompt={prompt} />
                ))}
              </ul>
            </PromptGroup>
          ))
        )}
        <TemplateList />
      </Page>
    </>
  );
}

/** A group of the list: its name as a small heading over its list card. */
function PromptGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2.5">
      <h2 className="text-sm font-bold text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

/** One prompt: 默认 or 已修改 and when, what it is for, and the setting it brings. */
function PromptRow({ prompt }: { prompt: PromptView }) {
  return (
    <ListRow
      to={v1.prompt(prompt.key)}
      icon={promptIcon(prompt.key)}
      title={prompt.title}
      plate={<RowPlate tone={prompt.customized ? 'ink' : 'faint'}>{prompt.customized ? '已修改' : '默认'}</RowPlate>}
      when={prompt.customized && prompt.updatedAt ? `修改于 ${changedWhen(prompt.updatedAt)}` : undefined}
      line={prompt.purpose}
      setting={promptSetting(prompt.key)}
    />
  );
}

/**
 * The setting a prompt brings, under its purpose: the default agent of the execute, Code Review,
 * verification and merge prompts, the side agent's model under Reporter; … while it is read, 读不到
 * when it cannot be. Nothing for the other prompts.
 */
function promptSetting(promptKey: string): ReactNode {
  const followUp = AGENT_DEFAULT_KINDS.find((kind) => kind === promptKey);
  if (followUp) return <FollowUpSetting kind={followUp} />;
  if (promptKey === 'reporter') return <SideAgentSetting />;
  return undefined;
}

function FollowUpSetting({ kind }: { kind: AgentDefaultKind }) {
  const settings = useFollowUpAgentSettings();
  const saved = settings.data?.[kind];
  return (
    <>
      默认 Agent：
      {settings.data ? (
        <span className={saved ? 'font-mono text-foreground' : 'font-semibold text-foreground'}>
          {followUpDefaultText(saved ?? null, kind)}
        </span>
      ) : settings.error ? (
        '读不到'
      ) : (
        '…'
      )}
    </>
  );
}

function SideAgentSetting() {
  const settings = useSideAgentSettings();
  const latest = settings.data && latestName(settings.data);
  return (
    <>
      模型：
      {settings.data ? (
        <span className={latest ? 'font-semibold text-foreground' : 'font-mono text-foreground'}>
          {latest ?? settings.data.model}
        </span>
      ) : settings.error ? (
        '读不到'
      ) : (
        '…'
      )}
    </>
  );
}

/**
 * On `/prompts#templates` the page goes down to the session templates once, after the lists above
 * them are read (`ready`), so that they do not push the templates down afterwards.
 */
function useScrollToTemplates(ready: boolean) {
  const { hash } = useLocation();
  const done = useRef(false);
  useEffect(() => {
    if (hash !== '#templates' || !ready || done.current) return;
    done.current = true;
    document.getElementById('templates')?.scrollIntoView({ block: 'start' });
  }, [hash, ready]);
}
