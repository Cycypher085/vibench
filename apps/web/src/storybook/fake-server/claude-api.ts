import type { ApiClient } from '@/lib/api/client.ts';
import type { AgentSelection, ClaudeApiCredentialsView, ProtocolError } from '@/lib/api/types.ts';
import { claudeApiAvailable } from '@/lib/claude-provider.ts';
import { requirePasskeyVerification } from './account.ts';
import { apiError, type Stage } from './stage.ts';

const EMPTY: ClaudeApiCredentialsView = {
  configured: false,
  keyPreview: null,
  unreadable: false,
  balanceLowAt: null,
  updatedAt: null,
};

function credentialsOf(stage: Stage): ClaudeApiCredentialsView {
  return stage.world.claudeApiCredentials ?? EMPTY;
}

function store(stage: Stage, credentials: ClaudeApiCredentialsView) {
  stage.world.claudeApiCredentials = credentials;
  stage.push({ type: 'claude_api.updated', credentials });
  return credentials;
}

function validate(key: string) {
  if (!/^[!-~]{1,1024}$/.test(key)) {
    throw apiError({ status: 400, code: 'invalid_request', message: 'API Key 必须是 1 到 1024 个可见 ASCII 字符' });
  }
}

const MISSING = { code: 'claude_api_key_missing', message: '请先配置 Claude API Key' };
const TRANSPORT = {
  code: 'claude_api_transport_unprotected',
  message: 'Claude API 需要受保护的 Dispatcher 连接，请检查本机启动配置或子设备的 TLS 入口',
};

/** Directory inspection checks the device connection before it reads the account's Key status. */
export function apiReadiness(stage: Stage, deviceId: string): ProtocolError | undefined {
  if (!stage.world.devices.some((device) => device.id === deviceId && device.online)) {
    return { code: 'dispatcher_offline', message: 'Dispatcher 不在线' };
  }
  if (stage.world.claudeApiUnprotectedDevices?.includes(deviceId)) return TRANSPORT;
  const credentials = credentialsOf(stage);
  if (credentials.unreadable) return { ...MISSING, message: 'Claude API 凭证无法读取，请重新录入' };
  if (!claudeApiAvailable(credentials)) return MISSING;
}

export function providerFailure(
  stage: Stage,
  choice: Pick<AgentSelection, 'provider'> & { agent: string },
  deviceId: string,
): ProtocolError | null {
  if (choice.agent !== 'claude' && choice.provider != null) {
    throw apiError({ status: 400, code: 'invalid_request', message: '只有 Claude 可以选择 Provider' });
  }
  if (choice.agent !== 'claude' || choice.provider !== 'api') return null;
  if (!claudeApiAvailable(credentialsOf(stage))) return MISSING;
  return stage.world.claudeApiUnprotectedDevices?.includes(deviceId) ? TRANSPORT : null;
}

export function claudeApiCalls(
  stage: Stage,
): Pick<
  ApiClient,
  'getClaudeApiCredentials' | 'saveClaudeApiCredentials' | 'clearClaudeApiCredentials' | 'testClaudeApiCredentials'
> {
  return {
    getClaudeApiCredentials: () => stage.answer('getClaudeApiCredentials', () => credentialsOf(stage)),
    saveClaudeApiCredentials: ({ apiKey }) =>
      stage.answer('saveClaudeApiCredentials', () => {
        requirePasskeyVerification(stage);
        validate(apiKey);
        const keyPreview = apiKey.length <= 11 ? '…' : `${apiKey.slice(0, 7)}…${apiKey.slice(-4)}`;
        return store(stage, { ...EMPTY, configured: true, keyPreview, updatedAt: stage.now() });
      }),
    clearClaudeApiCredentials: () =>
      stage.answer('clearClaudeApiCredentials', () => {
        requirePasskeyVerification(stage);
        if (credentialsOf(stage).configured) store(stage, { ...EMPTY });
      }),
    testClaudeApiCredentials: (input) =>
      stage.answer('testClaudeApiCredentials', () => {
        if (input?.apiKey !== undefined) {
          validate(input.apiKey);
          requirePasskeyVerification(stage);
        } else if (!claudeApiAvailable(credentialsOf(stage))) {
          throw apiError({ status: 409, ...MISSING });
        }
        const result = stage.world.claudeApiTestResult ?? { ok: true };
        const credentials = credentialsOf(stage);
        if (input?.apiKey === undefined && result.ok && credentials.balanceLowAt) {
          store(stage, { ...credentials, balanceLowAt: null });
        }
        return result;
      }),
  };
}
