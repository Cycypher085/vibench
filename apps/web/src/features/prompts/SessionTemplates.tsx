import { Layers, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useSessionTemplates } from '@/app/queries.ts';
import { ApiFault } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { changedWhen, firstLine } from '@/lib/prompts.ts';
import { ListRow, RowPlate } from './PromptRow.tsx';

/**
 * 会话模板, the last group of the prompts list (prompts-pages spec「列表页」, kb/docs/server-api.md
 * 「会话模板」): what the new-session form drafts its first message from, each row a link to its page.
 * The three built-ins first: each row opens its corresponding prompt's page, where it is
 * changed and reset, never deleted. Then the user's own, made from 新建模板. `id="templates"` is where
 * the new-session form's link lands.
 */
export function TemplateList() {
  const templates = useSessionTemplates();
  const list = templates.data;
  return (
    <section id="templates" aria-labelledby="templates-title" className="scroll-mt-16 space-y-2.5 pb-16">
      <div className="flex min-h-8 items-center gap-2">
        <h2 id="templates-title" className="text-sm font-bold text-muted-foreground">
          会话模板
        </h2>
        {list && <span className="text-sm font-bold text-muted-foreground tabular">{list.length}</span>}
        <Button asChild variant="secondary" size="sm" className="ml-auto">
          <Link to={v1.newSessionTemplate()}>
            <Plus />
            新建模板
          </Link>
        </Button>
      </div>
      <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
        在会话列表里新建会话时可以选一个起草，Server 按 Issue 填好变量。
      </p>

      {templates.isPending ? (
        <ListSkeleton rows={2} />
      ) : templates.error ? (
        <ApiFault error={templates.error} title="读不到会话模板">
          <Button variant="secondary" onClick={() => void templates.refetch()}>
            再试一次
          </Button>
        </ApiFault>
      ) : (
        <>
          <ul className="overflow-hidden rounded-lg border border-panel-edge bg-card">
            {list!.map((template) =>
              template.builtin ? (
                <ListRow
                  key={template.id}
                  to={v1.prompt(template.id)}
                  icon={Layers}
                  title={template.title}
                  plate={
                    <>
                      <RowPlate tone="faint">内置</RowPlate>
                      <SessionName name={template.sessionName} />
                    </>
                  }
                  line={`正文就是上面的「${template.title}」提示词，在那里改，不能删除。`}
                />
              ) : (
                <ListRow
                  key={template.id}
                  to={v1.sessionTemplate(template.id)}
                  icon={Layers}
                  title={template.title}
                  plate={<SessionName name={template.sessionName} />}
                  when={template.updatedAt ? `修改于 ${changedWhen(template.updatedAt)}` : undefined}
                  line={firstLine(template.content)}
                />
              ),
            )}
          </ul>
          {list!.every((template) => template.builtin) && (
            <p className="text-[0.8125rem] text-muted-foreground">还没有自己的模板。</p>
          )}
        </>
      )}
    </section>
  );
}

/** The name a session made from the template gets, beside its title. */
function SessionName({ name }: { name: string }) {
  return <code className="font-mono text-xs font-bold text-muted-foreground">{name}</code>;
}

/** Grey rows in a list card while the list is read. */
export function ListSkeleton({ rows }: { rows: number }) {
  return (
    <div aria-label="读取中" className="overflow-hidden rounded-lg border border-panel-edge bg-card">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-start gap-3 border-b border-rule px-3.5 py-3 last:border-b-0">
          <div className="mt-1 size-4 animate-pulse rounded-sm bg-muted" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-4 w-1/3 animate-pulse rounded-sm bg-muted" />
            <div className="h-3.5 w-3/4 animate-pulse rounded-sm bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}
