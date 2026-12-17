import { ListFilter } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import type { Category, Issue } from '@/lib/api/types.ts';
import { filterLabel, listIssues, type Selection, type Sort, type StateNames } from '@/lib/issue-list.ts';
import type { WorkflowType } from '@/lib/workflow-state.ts';
import { SortSwitch } from './SortSwitch.tsx';
import { StateFilter } from './StateFilter.tsx';

/**
 * 筛选 on a phone: the button says what is lit (or how many states a mix has) and opens a sheet with
 * the same groups and states, then the sort. What is changed in the sheet is a draft: 看 N 个 applies
 * it (N is what it would list), 取消 or closing it drops it.
 */
export function FilterSheet({
  issues,
  categories,
  counts,
  names,
  selection,
  query,
  sort,
  onApply,
}: {
  issues: Issue[];
  categories: Category[];
  counts: Record<WorkflowType, number> | undefined;
  names: StateNames;
  selection: Selection;
  query: string;
  sort: Sort;
  onApply: (next: { selection: Selection; sort: Sort }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ selection, sort });
  const would = listIssues(issues, categories, { selection: draft.selection, query, sort: draft.sort }).length;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft({ selection, sort });
        setOpen(next);
      }}
    >
      <SheetTrigger asChild>
        <Button variant="outline" className="h-11 shrink-0" aria-label={`筛选：${filterLabel(selection, categories)}`}>
          <ListFilter />
          {filterLabel(selection, categories)}
        </Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>筛选</SheetTitle>
        </SheetHeader>
        <SheetDescription className="sr-only">选工作流状态和排序，点「看 {would} 个」后生效。</SheetDescription>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-3">
          <StateFilter
            selection={draft.selection}
            counts={counts}
            names={names}
            onChange={(next) => setDraft((current) => ({ ...current, selection: next }))}
            variant="sheet"
          />
          <div className="flex items-center gap-3">
            <span className="text-sm font-bold text-muted-foreground">排序</span>
            <SortSwitch value={draft.sort} onChange={(next) => setDraft((current) => ({ ...current, sort: next }))} />
          </div>
        </div>
        <div className="flex gap-2 border-t border-rule px-4 pt-3">
          <SheetClose asChild>
            <Button variant="outline" size="lg" className="flex-1">
              取消
            </Button>
          </SheetClose>
          <SheetClose asChild>
            <Button size="lg" className="flex-[2]" onClick={() => onApply(draft)}>
              看 {would} 个
            </Button>
          </SheetClose>
        </div>
      </SheetContent>
    </Sheet>
  );
}
