import type { ApiClient } from '@/lib/api/client.ts';
import type { CliAuthorization, CliClient } from '@/lib/api/types.ts';
import { checkPasskeyName } from '@/lib/passkey.ts';
import { requirePasskeyVerification } from './account.ts';
import { apiError, type Stage } from './stage.ts';

// The command-line clients as kb/docs/server-api.md「命令行客户端」has them, from the page's side: a
// request to log one in, read by its code, approved with a permission or denied; and the approved
// ones, renamed, given another permission or revoked. The requests are `world.cliAuthorizations`,
// each good for twenty minutes after it was made; approving one adds a client to `world.cliClients`.
// Approving and a new permission are sensitive operations (a passkey login proves its user first);
// denying, renaming and revoking are not. What the terminal does (asking, polling, the token) is no
// call of the page's.

const WINDOW_MS = 20 * 60_000;

/** A request a terminal made, as the world holds it. */
export interface HeldCliAuthorization extends CliAuthorization {
  /** The permission it was approved with. */
  permission?: CliClient['permission'];
}

export function cliClientCalls(
  stage: Stage,
): Pick<
  ApiClient,
  | 'cliAuthorization'
  | 'approveCliAuthorization'
  | 'denyCliAuthorization'
  | 'listCliClients'
  | 'updateCliClient'
  | 'revokeCliClient'
> {
  return {
    cliAuthorization: (userCode) => stage.answer('cliAuthorization', () => view(held(stage, userCode))),
    approveCliAuthorization: (userCode, permission) =>
      stage.answer('approveCliAuthorization', () => {
        requirePasskeyVerification(stage);
        const request = undecided(stage, userCode);
        request.status = 'approved';
        request.permission = permission;
        const client: CliClient = {
          id: `cli_${stage.newId()}`,
          name: request.name,
          permission,
          approvedAt: stage.now(),
          lastUsedAt: null,
        };
        (stage.world.cliClients ??= []).push(client);
        return view(request);
      }),
    denyCliAuthorization: (userCode) =>
      stage.answer('denyCliAuthorization', () => {
        const request = undecided(stage, userCode);
        request.status = 'denied';
        return view(request);
      }),
    listCliClients: () => stage.answer('listCliClients', () => [...(stage.world.cliClients ?? [])]),
    updateCliClient: (clientId, update) =>
      stage.answer('updateCliClient', () => {
        if (update.permission !== undefined) requirePasskeyVerification(stage);
        if (update.name !== undefined && !checkPasskeyName(update.name).ok)
          throw apiError({ status: 400, code: 'invalid_request', message: '名字需要 1 到 60 个字符' });
        const client = found(stage, clientId);
        Object.assign(client, update);
        return { ...client };
      }),
    revokeCliClient: (clientId) =>
      stage.answer('revokeCliClient', () => {
        found(stage, clientId);
        stage.world.cliClients = stage.world.cliClients!.filter((client) => client.id !== clientId);
      }),
  };
}

function view({ name, userCode, requestedAt, status }: HeldCliAuthorization): CliAuthorization {
  return { name, userCode, requestedAt, status };
}

/** The request with this code while it lasts; past its twenty minutes, or a code never given, 410 as the server answers. */
function held(stage: Stage, userCode: string): HeldCliAuthorization {
  const request = stage.world.cliAuthorizations?.find((one) => one.userCode === userCode);
  if (!request || Date.parse(request.requestedAt) + WINDOW_MS <= Date.parse(stage.now()))
    throw apiError({ status: 410, code: 'authorization_expired', message: '验证码已失效，请重新申请' });
  return request;
}

function undecided(stage: Stage, userCode: string): HeldCliAuthorization {
  const request = held(stage, userCode);
  if (request.status !== 'pending')
    throw apiError({ status: 409, code: 'authorization_processed', message: '这个申请已经处理过' });
  return request;
}

function found(stage: Stage, clientId: string): CliClient {
  const client = stage.world.cliClients?.find((one) => one.id === clientId);
  if (!client) throw apiError({ status: 404, code: 'not_found', message: '命令行客户端不存在' });
  return client;
}
