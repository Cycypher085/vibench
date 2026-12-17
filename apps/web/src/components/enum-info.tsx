import { Info } from 'lucide-react';
import type { Category } from '@/lib/api/types.ts';
import { issueStatusDescription, issueStatusLabel } from '@/lib/labels.ts';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { useHoverOpen } from './use-hover-open.ts';

export interface EnumGroup {
  title: string;
  current?: string;
  values: Array<{ value: string; name: string; description: string }>;
}

export function categoryInfo(categories: Category[], current?: string): EnumGroup {
  return { title: '工作流状态', current, values: [...categories].sort((a, b) => a.position - b.position).map(c => ({
    value: c.id, name: c.name, description: c.description + (c.type === 'done' ? ' 不显示在看板上。' : ''),
  })).concat([{ value: 'cancelled', name: 'Cancelled', description: '已取消，类别归入 Done。' }]) };
}

export function statusInfo(current?: string): EnumGroup {
  return { title: '状态', current, values: Object.entries(issueStatusDescription).map(([value, description]) => ({ value, name: issueStatusLabel(value), description })) };
}

/** Click and keyboard are primary; delayed hover also works without toggling away on click. */
export function EnumInfo({ groups, label = '类别与状态说明' }: { groups: EnumGroup[]; label?: string }) {
  const hover = useHoverOpen();
  return (
    <Popover open={hover.open} onOpenChange={hover.onOpenChange}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={label} {...hover.trigger}
          className="grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring">
          <Info className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent aria-label={label} align="start" {...hover.content}
        className="max-h-[70dvh] w-[min(350px,calc(100vw-32px))] overflow-y-auto p-4">
        {groups.map(group => (
          <section key={group.title} className="space-y-2">
            <h2 className="text-sm font-bold">{group.title}</h2>
            <ul className="space-y-3">
              {group.values.map(item => (
                <li key={item.value} aria-current={group.current === item.value ? 'true' : undefined}>
                  <div className="flex items-center gap-2 text-sm font-bold">
                    {item.name}{group.current === item.value && <span className="text-xs text-muted-foreground">当前</span>}
                  </div>
                  <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">{item.description}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </PopoverContent>
    </Popover>
  );
}
