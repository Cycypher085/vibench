import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { QueueStrip } from '@/features/queue/QueueStrip.tsx';
import type { Category } from '@/lib/api/types.ts';
import { EnumInfo, categoryInfo, statusInfo } from './enum-info.tsx';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';

/**
 * 列表 / 看板, the way to read the enums, `summary` after them (the issue count), then the project's
 * main-branch queue strip; on a narrow screen what does not fit goes to the next line.
 */
export function ProjectViewSwitch({ projectId, view, categories, summary }: { projectId: string; view: 'list' | 'board'; categories: Category[]; summary?: ReactNode }) {
  const navigate = useNavigate();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ToggleGroup type="single" value={view} onValueChange={value => {
        if (value && value !== view) navigate(value === 'board' ? v1.projectBoard(projectId) : v1.project(projectId));
      }} aria-label="项目视图" variant="outline" spacing={0}>
        <ToggleGroupItem value="list">列表</ToggleGroupItem>
        <ToggleGroupItem value="board">看板</ToggleGroupItem>
      </ToggleGroup>
      <EnumInfo groups={[categoryInfo(categories), statusInfo()]} />
      {summary}
      <QueueStrip projectId={projectId} />
    </div>
  );
}
