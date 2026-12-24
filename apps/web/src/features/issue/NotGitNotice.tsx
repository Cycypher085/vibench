import { useState } from 'react';
import { Link } from 'react-router';
import { paths } from '@/app/paths.ts';
import { useDevices, useProject } from '@/app/queries.ts';
import { Button } from '@/components/ui/button';
import { COPY_FAILED, copyText } from '@/lib/copy-text.ts';
import { gitInitCommand, notGitText } from '@/lib/project-git.ts';

export function NotGitNotice({ projectId }: { projectId: string }) {
  const project = useProject(projectId).data;
  const device = useDevices().data?.find((item) => item.id === project?.deviceId);
  const [copied, setCopied] = useState<string>();
  if (!project || project.git) return null;
  const command = gitInitCommand(project.path);
  async function copy() {
    try {
      await copyText(command);
      setCopied('已复制');
    } catch {
      setCopied(COPY_FAILED);
    }
  }
  return (
    <aside className="min-w-0 space-y-2 rounded-lg border border-panel-edge bg-secondary/50 p-3 text-sm leading-relaxed [overflow-wrap:anywhere]">
      <p>{notGitText(device?.name ?? project.deviceId)}</p>
      <code className="block select-all rounded bg-background px-2 py-1.5 font-mono text-xs whitespace-pre-wrap">
        {command}
      </code>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={copy}>
          复制
        </Button>
        <Button asChild size="sm">
          <Link to={paths.deck(project.id)}>去开 Coordinator</Link>
        </Button>
        <span role="status" className="text-xs">
          {copied}
        </span>
      </div>
    </aside>
  );
}
