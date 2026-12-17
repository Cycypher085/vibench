import { Link } from 'react-router';
import { cn } from 'cn';
import { Lamp, type LampTone } from '@/components/signals.tsx';
import { formatWhen } from '@/lib/format.ts';
import type { HerdrStatusValue } from '@vibench/http';
import type { AgentRowView } from './group.ts';
import { HERDR_STATUS, kindLabel } from './labels.ts';
const TONES: Record<HerdrStatusValue, LampTone> = { blocked: 'ask', done: 'done', working: 'work', idle: 'off', unknown: 'off' };
export function AgentRow({ row, to, selected, now }: { row: AgentRowView; to: string; selected: boolean; now: number }) {
  return <li>
    <Link to={to} preventScrollReset aria-current={selected ? 'true' : undefined} className={cn('flex min-h-20 gap-3 border-b border-rule px-4 py-3 outline-none last:border-b-0 hover:bg-secondary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', selected && 'bg-accent')}>
      <Lamp tone={TONES[row.agent.status]} breathe={row.agent.status === 'working'} className="mt-1.5" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2"><span className="text-xs text-muted-foreground">{kindLabel(row.agent.kind)}</span><span className="break-words text-[0.9375rem] font-bold">{row.name}</span></div>
        <div className="mt-1 break-words text-[0.8125rem] text-muted-foreground">{row.tab}</div>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-2 text-[0.8125rem]"><span>{HERDR_STATUS[row.agent.status]}</span><time dateTime={row.agent.statusSince} className="font-mono text-[0.6875rem] text-muted-foreground">{formatWhen(row.agent.statusSince, new Date(now))}</time></div>
      </div>
    </Link>
  </li>;
}
