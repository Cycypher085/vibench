import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { Sort } from '@/lib/issue-list.ts';

/** 排序: 编号 (new first, the default) or 最近动过. */
export function SortSwitch({ value, onChange }: { value: Sort; onChange: (sort: Sort) => void }) {
  return (
    <ToggleGroup
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next === 'number' || next === 'updated') onChange(next);
      }}
      aria-label="排序"
      variant="outline"
      spacing={0}
    >
      <ToggleGroupItem value="number">编号</ToggleGroupItem>
      <ToggleGroupItem value="updated">最近动过</ToggleGroupItem>
    </ToggleGroup>
  );
}
