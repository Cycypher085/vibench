import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { useProjects } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import { ApiError } from '@/lib/api/client.ts';
import type { ProjectSummary } from '@/lib/api/types.ts';
import { queryKeys } from '@/lib/query-keys.ts';
import { guideProject, projectFault, wholePath } from '@/lib/setup-guide.ts';
import { ProjectAddedNotice } from '@/pages/ProjectsPage.tsx';
import { Ic } from '../coordinator/parts.tsx';
import { Btn, Group, Note, StepPage, useDeviceWords, useGuide, useOffline } from './parts.tsx';
import { useKept } from './use-kept.ts';

/** 第 5 步: one question, which folder. Its name comes from the folder and the device is this one. */
export function ProjectStep() {
  const { guide, go } = useGuide();
  const device = useDeviceWords();
  const offline = useOffline();
  const projects = useProjects();
  const added = guideProject(projects.data, guide.device?.id);
  const client = useQueryClient();
  const [path, setPath] = useKept('project-path', '');
  const add = useMutation({
    mutationFn: () => api.addProject({ path: path.trim(), deviceId: guide.device!.id }),
    retry: false,
    onSuccess: ({ dir: _dir, ...project }) => {
      sync.deck.refresh();
      const summary: ProjectSummary = { ...project, categoryCounts: [], lastActivityAt: null, lastIssueCreatedAt: null };
      client.setQueryData<ProjectSummary[]>(queryKeys.projects, (list) =>
        list && !list.some(({ id }) => id === project.id) ? [...list, summary] : list,
      );
      client.setQueryData(queryKeys.project(project.id), project);
      void client.invalidateQueries({ queryKey: queryKeys.projects });
      sync.refreshSetupGuide();
    },
  });
  const whole = wholePath(path.trim());
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (whole && !offline && !add.isPending) add.mutate();
  };
  const fault =
    add.error &&
    projectFault(add.error instanceof ApiError ? add.error : { message: String(add.error) }, device);
  return (
    <StepPage
      title="选一个你熟悉的 Project"
      lede="Project 就是这台 Mac 上的一个文件夹，代码仓库或文档文件夹都行。下一步 Coordinator 会去读它，选一个你熟悉的，它说得对不对你一眼就能看出来。"
      offline={offline}
      foot={{
        why: added ? '' : '添加一个 Project 才能继续。',
        acts: (
          <Btn kind={added ? 'go' : ''} disabled={!added} onClick={() => go('first_run')}>
            继续
          </Btn>
        ),
      }}
    >
      {added ? (
        <Group name="已添加">
          <div className="sg-row">
            <span className="mark on">
              <Ic name="check" />
            </span>
            <div className="name">
              {added.name} {added.currentBranch && <small>{added.currentBranch}</small>}
            </div>
            <div className="act" />
            <p className="wide break-words">
              {device} · {added.path}
            </p>
            {(!added.git || (add.data?.id === added.id && add.data.dir !== added.path)) && (
              <div className="wide mt-2 break-words">
                <ProjectAddedNotice project={added} />
              </div>
            )}
          </div>
        </Group>
      ) : (
        !projects.isPending && (
          <form onSubmit={submit}>
            <label className={`sg-field${fault ? ' bad' : ''}`}>
              <span>文件夹</span>
              <div>
                <input
                  value={path}
                  placeholder="~/code/my-app"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={add.isPending}
                  aria-invalid={!!fault || undefined}
                  onChange={(event) => setPath(event.target.value)}
                />
                <Btn type="submit" kind="go" disabled={!whole || offline || add.isPending}>
                  {add.isPending ? '正在检查…' : fault ? '再试一次' : '添加'}
                </Btn>
              </div>
              {!fault && (
                <small>
                  {path.trim() && !whole
                    ? '要从 / 或 ~/ 开始写完整的路径。'
                    : '在访达里选中文件夹，按 ⌥⌘C 就能复制它的路径。'}
                </small>
              )}
            </label>
            {fault && (
              <Note icon="alert" red>
                {fault.text}
              </Note>
            )}
          </form>
        )
      )}
    </StepPage>
  );
}
