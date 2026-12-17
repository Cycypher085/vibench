import { useQuery } from '@tanstack/react-query';
import { useDevices, useProject, useProjects } from './queries.ts';
import { api } from './runtime.ts';

export function useClaudeBlocked(projectId: string, agent: string = 'claude'): boolean {
  const devices = useDevices();
  const project = useProject(projectId);
  return agent === 'claude' && Boolean(devices.data?.some(device => device.id === project.data?.deviceId && device.claudeGuard && device.claudeGuard.state !== 'clear'));
}

/** Fetch only immutable session identity, and only while a device is protected. */
export function useSessionClaudeBlocked(sessionId: string | null): boolean {
  const devices = useDevices();
  const projects = useProjects();
  const protectedDevices = devices.data?.filter(device => device.claudeGuard && device.claudeGuard.state !== 'clear') ?? [];
  const identity = useQuery({ queryKey: ['claude-guard-session', sessionId], queryFn: async () => {
    const session = await api.getSession(sessionId!);
    const issue = await api.getIssue(session.issueId);
    return { agent: session.agent, projectId: issue.projectId };
  }, enabled: Boolean(sessionId) && protectedDevices.length > 0, staleTime: Infinity });
  if (!sessionId || !protectedDevices.length) return false;
  if (!identity.data) return true;
  const deviceId = projects.data?.find(project => project.id === identity.data?.projectId)?.deviceId;
  return identity.data.agent === 'claude' && (!deviceId || protectedDevices.some(device => device.id === deviceId));
}
