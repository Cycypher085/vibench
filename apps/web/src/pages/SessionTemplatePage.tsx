import { useMutation } from '@tanstack/react-query';
import { cn } from 'cn';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useSessionTemplates } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import { crumbLabel } from '@/components/app-header.tsx';
import { ApiFault, CautionBox, RowsSkeleton, TopBar, WIDE_PAGE } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { ChangedAt, LeaveQuestion } from '@/features/prompts/PromptEditor.tsx';
import { TemplateEditor } from '@/features/prompts/TemplateEditor.tsx';
import { useLeaveGuard } from '@/features/prompts/use-leave-guard.ts';
import type { SessionTemplate } from '@/lib/api/types.ts';
import { Missing, PROMPTS_CRUMB } from './PromptPage.tsx';

/**
 * A session template's page (prompts-pages spec「会话模板的页面」, kb/docs/server-api.md「会话模板」):
 * a new one at `/prompts/templates/new`, which once saved becomes its own page, or one of the user's
 * own at `/prompts/templates/:templateId`, with 删除 at the top, asked in place, back to the list once
 * gone. Each built-in template's id goes on to its corresponding prompt's page. Leaving with a
 * change not saved asks first. The editor is keyed by the address's id: its fields start from the
 * template once, so a new one saved (its address now its own) gets a fresh editor over what was saved.
 */
export function SessionTemplatePage() {
  const { templateId } = useParams() as { templateId?: string };
  const navigate = useNavigate();
  const templates = useSessionTemplates();
  const list = templates.data;
  const template = templateId === undefined ? undefined : list?.find((held) => held.id === templateId);
  const { blocker, release, report } = useLeaveGuard();
  const missing = templateId !== undefined && list !== undefined && !template;

  if (template?.builtin) return <Navigate to={v1.prompt(template.id)} replace />;
  const title =
    templateId === undefined
      ? '新建模板'
      : (template?.title ?? (missing ? '没有这个模板' : crumbLabel(undefined, templates.error, '模板')));

  return (
    <>
      <TopBar crumbs={[PROMPTS_CRUMB, { label: title }]} wide phoneTitle />
      <main className={cn('mx-auto w-full space-y-4 px-4 pt-4', WIDE_PAGE, (!list || missing) && 'pb-16')}>
        {templates.isPending ? (
          <RowsSkeleton rows={3} />
        ) : templates.error ? (
          <ApiFault error={templates.error} title="读不到会话模板">
            <Button variant="secondary" onClick={() => void templates.refetch()}>
              再试一次
            </Button>
          </ApiFault>
        ) : missing ? (
          <Missing what="模板" asked={templateId} />
        ) : (
          <>
            <TemplateHead
              template={template}
              onDeleted={() => {
                release();
                navigate(v1.promptsTemplates(), { replace: true });
                sync.dropSessionTemplate(template!.id);
              }}
            />
            <TemplateEditor
              key={templateId ?? 'new'}
              template={template}
              templates={list!}
              // User templates take the rework variables (the first built-in).
              variables={list![0]?.variables ?? []}
              onDirtyChange={(next) => report('template', next)}
              notice={<LeaveQuestion blocker={blocker} />}
              onSaved={(saved) => {
                if (template) return;
                release();
                navigate(v1.sessionTemplate(saved.id), { replace: true });
              }}
            />
          </>
        )}
      </main>
    </>
  );
}

/**
 * The top of the page: what templates are for and, for one of the user's own, when it was changed,
 * with 删除 at the right, which asks in place first. `onDeleted` once the server has deleted it.
 */
function TemplateHead({ template, onDeleted }: { template: SessionTemplate | undefined; onDeleted: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.deleteSessionTemplate(template!.id),
    onSuccess: onDeleted,
  });
  return (
    <>
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1 space-y-1.5 text-[0.8125rem] leading-relaxed text-muted-foreground">
          <p>
            在 Issue 的会话列表里新建会话时可以选它起草：Server 按那个 Issue 填好变量，作为第一条消息的草稿，可以再改。
          </p>
          {template?.updatedAt && (
            <p>
              <ChangedAt iso={template.updatedAt} />
            </p>
          )}
        </div>
        {template && !confirming && (
          <Button variant="secondary" size="sm" disabled={remove.isPending} onClick={() => setConfirming(true)}>
            <Trash2 />
            删除
          </Button>
        )}
      </div>
      {template && confirming && (
        <CautionBox>
          <p className="font-bold">删除模板「{template.title}」？</p>
          <p className="mt-0.5">删除后不能恢复。已经用它新建的会话不受影响。</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" disabled={remove.isPending} onClick={() => remove.mutate()}>
              {remove.isPending ? '删除中…' : '确认删除'}
            </Button>
            <Button type="button" variant="ghost" disabled={remove.isPending} onClick={() => setConfirming(false)}>
              先不
            </Button>
          </div>
        </CautionBox>
      )}
      {remove.error && <ApiFault error={remove.error} title="没有删除" />}
    </>
  );
}
