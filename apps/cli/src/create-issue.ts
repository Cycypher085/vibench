import { readFile } from 'node:fs/promises';
import type {
  AgentIssue,
  AttachmentUpload,
  ClaudeProvider,
  IssueChoicesView,
  IssueInput,
  Project,
  StartResult,
} from '@vibench/http';
import type { CreateCommand } from './args.ts';
import { prepareAttachments } from './attachments.ts';
import { api, CliError, UPLOAD_TIMEOUT_MS, type Access } from './client.ts';
import { renderCreatedIssue } from './render.ts';

function requestProvider(value: string | null | undefined): ClaudeProvider | null | undefined {
  return value === 'subscription' || value === 'api' || value === null ? value : undefined;
}

export async function createIssue(
  command: CreateCommand,
  access: Access,
  project?: Project,
  clientName?: string,
): Promise<void> {
  const description =
    command.descriptionFile === undefined ? command.description! : await readFile(command.descriptionFile, 'utf8');
  if (description !== '' && !description.trim()) throw new CliError('描述不能只有空白', 2);
  if (command.start && !description) throw new CliError('启动时描述不能为空', 2);
  const images = prepareAttachments(command.attach, description);
  const { choices } = await api<IssueChoicesView>(access, { method: 'GET', path: '/api/issue-choices' });
  const dependsOn: string[] = [];
  for (const number of new Set(command.dependsOn)) {
    const { issue } = await api<{ issue: AgentIssue }>(access, { method: 'GET', path: `/agent/v1/issues/${number}` });
    dependsOn.push(issue.id);
  }

  const attachments: string[] = [];
  for (const image of images) {
    const query = new URLSearchParams({ name: image.name, width: String(image.width), height: String(image.height) });
    const { upload } = await api<{ upload: AttachmentUpload }>(access, {
      method: 'POST', path: '/api/attachments?' + query, body: image.bytes, timeoutMs: UPLOAD_TIMEOUT_MS,
    });
    attachments.push(upload.id);
  }
  // API 61 supplies the defaults for fields absent from the account's last choices.
  const body = {
    ...choices,
    provider: requestProvider(choices?.provider),
    executeProvider: requestProvider(choices?.executeProvider),
    reviewProvider: requestProvider(choices?.reviewProvider),
    verificationProvider: requestProvider(choices?.verificationProvider),
    mergeProvider: requestProvider(choices?.mergeProvider),
    title: command.title,
    description,
    workspace: command.workspace,
    attachments,
    extraRequirements: command.requirements ?? null,
    dependsOn,
    start: command.start,
  } satisfies Partial<IssueInput> & { start: boolean };
  const result = await api<StartResult>(access, {
    method: 'POST', path: `/api/projects/${encodeURIComponent(project?.id ?? 'current')}/issues`, body: JSON.stringify(body),
  });
  process.stdout.write(command.json ? JSON.stringify(result, null, 2) + '\n' : renderCreatedIssue(result, project?.name, clientName));
}
