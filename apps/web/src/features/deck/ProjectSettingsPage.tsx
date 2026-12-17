import { Link, useParams } from 'react-router';
import { paths } from '@/app/paths.ts';
import { useDevices, useProject } from '@/app/queries.ts';
import { ApiFault, Page, RowsSkeleton, TopBar } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';

export function ProjectSettingsPage() {
  const { projectId = '' } = useParams();
  const project = useProject(projectId);
  const devices = useDevices();
  const device = devices.data?.find((item) => item.id === project.data?.deviceId);
  return (
    <>
      <TopBar
        crumbs={[
          { label: project.data?.name ?? 'Project', project: projectId, to: paths.deck(projectId) },
          { label: '项目设置' },
        ]}
        phoneTitle
      />
      <Page className="space-y-5">
        {project.error ? (
          <ApiFault title="读不到项目" error={project.error}>
            <Button onClick={() => void project.refetch()}>重试</Button>
            <Button variant="secondary" asChild>
              <Link to={paths.deck()}>回到全部</Link>
            </Button>
          </ApiFault>
        ) : project.data ? (
          <>
            <dl className="grid grid-cols-[auto_1fr] gap-4 text-sm [&_dt]:text-muted-foreground [&_dd]:break-all">
              <dt>名称</dt>
              <dd>{project.data.name}</dd>
              <dt>设备</dt>
              <dd>{device?.name ?? project.data.deviceId}</dd>
              <dt>目录</dt>
              <dd className="font-mono">{project.data.path}</dd>
            </dl>
            {devices.error && (
              <ApiFault error={devices.error} title="读不到设备">
                <Button onClick={() => void devices.refetch()}>重试</Button>
              </ApiFault>
            )}
          </>
        ) : (
          <RowsSkeleton />
        )}
      </Page>
    </>
  );
}
