import type { ReactNode } from 'react';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import { CategoryTag } from '@/components/attention-filter.tsx';
import { Lamp, type LampTone, SignalMark } from '@/components/signals.tsx';
import { WorkflowPlate } from '@/components/workflow-state.tsx';
import { VerdictTag } from '@/features/submissions/verdict.tsx';
import { IssueSection } from '@/features/workbench/IssueSection.tsx';
import type { AppearanceSettings, AttentionReason } from '@/lib/api/types.ts';
import { reasonsIn } from '@/lib/appearance-page.ts';
import { ATTENTION_CATEGORIES, attentionHeading, attentionLamp, attentionTasks, categorySlot } from '@/lib/attention.ts';
import { slotClass, VERDICT_SLOT, WORKFLOW_SLOT } from '@/lib/signal-scheme.ts';
import { type WorkflowType, workflowStateByType } from '@/lib/workflow-state.ts';

// The desktop's sample (spec「桌面」): the real components in the page's colours, in the theme in
// force only (to see the other, switch 明暗 at the top; the swatch sheet draws both anyway). Issues
// that wait on you are lit in their reasons' categories, as the user grouped them (2026-11-11). The page
// holds it still beside the settings (sticky), so a change shows here at once; taller than the window,
// it scrolls on its own.

/** The session list. The main session that asks (`ask`) is lit as its issue waits: in the category of 提问. */
const SESSIONS: { tone: LampTone; name: string; state: string; breathe?: boolean }[] = [
  { tone: 'work', name: 'execution', state: '工作中', breathe: true },
  { tone: 'ask', name: 'planning', state: '等你回答' },
  { tone: 'idle', name: 'review', state: '空闲' },
];
/**
 * The home page's 待你处理, the latest first, a reason of each kind, one of them stopped by default
 * and often moved; only the one that has waited over 8 hours says how long.
 */
const HOME_ROWS: { title: string; reason: AttentionReason; waited?: string }[] = [
  { title: '#41 支付回调重试', reason: 'error' },
  { title: '#38 订单导出 CSV', reason: 'plan' },
  { title: '#36 导出权限', reason: 'verification_missing' },
  { title: '#33 退款对账', reason: 'merge_ready', waited: '1 天 2 小时' },
];
const WORKFLOW_TYPES = Object.keys(WORKFLOW_SLOT) as WorkflowType[];
const VERDICTS = Object.keys(VERDICT_SLOT);

export function Sample({ settings }: { settings: AppearanceSettings }) {
  const categoryOf = useCategoryOf();
  return (
    <section
      aria-label="样张"
      className="max-h-[calc(100dvh-var(--top-banners-height,0px)-env(safe-area-inset-top)-5.25rem)] space-y-5 overflow-y-auto rounded-lg border border-panel-edge bg-desk p-4"
    >
      <div>
        <h2 className="text-sm font-bold text-muted-foreground">样张</h2>
        <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted-foreground">只显示当前的明暗，要看另一种，在最上面切换。</p>
      </div>
      <Part title="会话">
        <ul aria-label="会话样张" className="rounded-lg border border-panel-edge bg-card">
          {SESSIONS.map(({ tone, name, state, breathe }, index) => (
            <li key={name} className="flex min-h-11 items-center gap-2.5 px-2.5 text-sm not-first:border-t not-first:border-rule">
              <Lamp tone={tone === 'ask' ? attentionLamp('question', categoryOf) : tone} size="sm" breathe={breathe} label={state} />
              <span className="font-mono text-[0.8125rem] tabular opacity-75">#{index + 1}</span>
              <span className="font-mono text-[0.8125rem] font-bold">{name}</span>
              <span className="ml-auto text-[0.8125rem] text-muted-foreground">{state}</span>
            </li>
          ))}
        </ul>
      </Part>
      <Part title="Issue 列表的灯">
        <ul aria-label="Issue 列表样张" className="rounded-lg border border-panel-edge bg-card">
          {HOME_ROWS.map(({ title, reason }) => (
            <li key={reason} data-reason={reason} className="flex items-start gap-2.5 px-3 py-2.5 not-first:border-t not-first:border-rule">
              <Lamp tone={attentionLamp(reason, categoryOf)} className="mt-0.5" />
              <div className="min-w-0">
                <div className="text-sm font-bold">{title}</div>
                <div className="mt-0.5 text-[0.8125rem] text-muted-foreground">{attentionHeading(reason)}</div>
              </div>
            </li>
          ))}
          <li data-draft className="flex items-start gap-2.5 px-3 py-2.5 not-first:border-t not-first:border-rule">
            <Lamp tone="idle" className="mt-0.5" />
            <div className="min-w-0">
              <div className="text-sm font-bold">#45 首页改版</div>
              <div className="mt-0.5 text-[0.8125rem] text-muted-foreground">草稿，还没有启动</div>
            </div>
          </li>
        </ul>
      </Part>
      <Part title="Issue 栏的待你处理">
        <div className="space-y-3">
          {ATTENTION_CATEGORIES.map(({ id, label }) => {
            const reason = reasonsIn(settings, id)[0];
            return (
              <IssueSection
                key={id}
                name={`样张：${label}`}
                title="待你处理"
                mark={<SignalMark slot={categorySlot(id)} />}
                note={reason ? attentionHeading(reason) : label}
                look="pending"
                signal={slotClass(categorySlot(id))}
              >
                <p className="text-[0.8125rem] text-muted-foreground">{reason ? attentionTasks[reason].content : '没有原因归在这一类'}</p>
              </IssueSection>
            );
          })}
        </div>
      </Part>
      <Part title="首页的轮到你">
        <ul aria-label="首页样张" className="rounded-lg border border-panel-edge bg-card">
          {HOME_ROWS.map(({ title, reason, waited }) => (
            <li key={reason} data-reason={reason} className="px-3 py-2.5 not-first:border-t not-first:border-rule">
              <div className="text-sm font-bold">{title}</div>
              <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[0.8125rem] text-muted-foreground">
                <CategoryTag category={categoryOf(reason)} text={attentionHeading(reason)} />
                {waited && (
                  <>
                    等了 <span className="font-mono text-xs tabular">{waited}</span>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Part>
      <Part title="工作流状态">
        <div className="flex flex-wrap gap-1.5">
          {WORKFLOW_TYPES.map((type) => (
            <WorkflowPlate key={type} state={workflowStateByType(type)} />
          ))}
        </div>
      </Part>
      <Part title="验证结论">
        <div className="flex flex-wrap gap-2">
          {VERDICTS.map((verdict) => (
            <VerdictTag key={verdict} verdict={verdict} />
          ))}
        </div>
      </Part>
    </section>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-bold text-muted-foreground">{title}</div>
      {children}
    </div>
  );
}
