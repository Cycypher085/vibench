import { gitInitCommand, notGitText } from '@/lib/project-git.ts';
import { apiError, type Stage } from './stage.ts';

export function requireGit(stage: Stage, projectId: string) {
  const project = stage.project(projectId);
  if (project.git) return;
  throw apiError({
    status: 409,
    code: 'project_not_git',
    message: notGitText(stage.device(project.deviceId).name) + '\n' + gitInitCommand(project.path),
  });
}
