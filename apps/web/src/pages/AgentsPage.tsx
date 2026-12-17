import { useClaudeRuntimeSettings } from '@/app/queries.ts';
import { ApiFault, Page, RowsSkeleton, TopBar } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { ClaudeRuntimeForm } from '@/features/agents/ClaudeRuntimeForm.tsx';
import { ClaudeApiCredentialsCard } from '@/features/agents/ClaudeApiCredentialsCard.tsx';
import { LeaveQuestion } from '@/features/prompts/PromptEditor.tsx';
import { useLeaveGuard } from '@/features/prompts/use-leave-guard.ts';

/**
 * Agents (plan PRD 2, `/agents`): the settings of the agents Vibench starts, one copy per account
 * shared by every project. For now one group, Claude 运行方式 (`ClaudeRuntimeForm`). Changes reach
 * only the sessions opened after; leaving with a change not saved asks first, as on a prompt's page.
 */
export function AgentsPage() {
  const settings = useClaudeRuntimeSettings();
  const { blocker, report } = useLeaveGuard();
  return (
    <>
      <TopBar crumbs={[{ label: 'Agents' }]} wide />
      <Page wide className="space-y-6 pb-0">
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
          Vibench 启动 Agent
          时用的设置，账号内一份，所有项目共用。改动只影响之后新开的会话，已有的会话（包括重试和恢复）照旧。
        </p>
        <ClaudeApiCredentialsCard />
        {settings.isPending ? (
          <RowsSkeleton rows={4} />
        ) : settings.error ? (
          <ApiFault error={settings.error} title="读不到 Claude 运行方式">
            <Button variant="secondary" onClick={() => void settings.refetch()}>
              再试一次
            </Button>
          </ApiFault>
        ) : (
          <ClaudeRuntimeForm
            settings={settings.data}
            onDirtyChange={(dirty) => report('claude-runtime', dirty)}
            notice={<LeaveQuestion blocker={blocker} />}
          />
        )}
      </Page>
    </>
  );
}
