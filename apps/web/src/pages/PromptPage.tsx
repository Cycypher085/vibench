import { cn } from 'cn';
import { Link, useParams } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { usePrompts } from '@/app/queries.ts';
import { crumbLabel } from '@/components/app-header.tsx';
import { ApiFault, RowsSkeleton, TopBar, WIDE_PAGE } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { AGENT_DEFAULT_KINDS, FollowUpAgentSettings } from '@/features/prompts/FollowUpAgentSettings.tsx';
import { LeaveQuestion, PromptEditor } from '@/features/prompts/PromptEditor.tsx';
import { SideAgentSettings } from '@/features/prompts/SideAgentSettings.tsx';
import { useLeaveGuard } from '@/features/prompts/use-leave-guard.ts';

/** The trail's first crumb on a prompt's or a template's page: the list. */
export const PROMPTS_CRUMB = { label: '提示词', to: v1.prompts() };

/**
 * One prompt (prompts-pages spec「一个提示词的页面」), `/prompts/:promptKey`: its text to edit and
 * preview, the variables, and what the prompt brings with it, saved apart: the Reporter prompt the side
 * agent's model, the Code Review, verification and merge prompts their default agent. The prompt is the list's
 * (no read of its own: the list has seven). Leaving with a change not saved, of the text or of a
 * setting, asks first. A key the server has no prompt for says so, with the way back to the list.
 */
export function PromptPage() {
  const { promptKey } = useParams() as { promptKey: string };
  const prompts = usePrompts();
  const prompt = prompts.data?.find((held) => held.key === promptKey);
  const { blocker, report } = useLeaveGuard();
  const title = prompt?.title ?? (prompts.data ? '没有这个提示词' : crumbLabel(undefined, prompts.error, '提示词'));
  const followUp = AGENT_DEFAULT_KINDS.find((kind) => kind === promptKey);

  return (
    <>
      <TopBar crumbs={[PROMPTS_CRUMB, { label: title }]} wide phoneTitle />
      <main className={cn('mx-auto w-full px-4 pt-4', WIDE_PAGE, !prompt && 'pb-16')}>
        {prompts.isPending ? (
          <RowsSkeleton rows={3} />
        ) : prompts.error ? (
          <ApiFault error={prompts.error} title="读不到提示词">
            <Button variant="secondary" onClick={() => void prompts.refetch()}>
              再试一次
            </Button>
          </ApiFault>
        ) : !prompt ? (
          <Missing what="提示词" asked={promptKey} />
        ) : (
          <PromptEditor
            key={prompt.key}
            prompt={prompt}
            onDirtyChange={(next) => report('prompt', next)}
            notice={<LeaveQuestion blocker={blocker} />}
            aside={
              prompt.key === 'reporter' ? (
                <SideAgentSettings onDirtyChange={(next) => report('side-agent', next)} />
              ) : followUp ? (
                <FollowUpAgentSettings kind={followUp} onDirtyChange={(next) => report(followUp, next)} />
              ) : null
            }
          />
        )}
      </main>
    </>
  );
}

/** An address naming a prompt or a template that is not there: what was asked, and the way back. */
export function Missing({ what, asked }: { what: '提示词' | '模板'; asked: string }) {
  return (
    <div className="space-y-4">
      <p className="text-muted-foreground">
        地址里的「<span className="font-mono text-sm wrap-anywhere">{asked}</span>」不是任何一个{what}
        {what === '模板' ? '，它可能已经被删除' : ''}。
      </p>
      <Button asChild variant="secondary">
        <Link to={what === '模板' ? v1.promptsTemplates() : v1.prompts()}>回到提示词列表</Link>
      </Button>
    </div>
  );
}
