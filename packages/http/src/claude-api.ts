/** Which Claude credentials a selection uses. */
export type ClaudeProvider = 'subscription' | 'api';

export interface ClaudeApiCredentialsView {
  configured: boolean;
  keyPreview: string | null;
  unreadable: boolean;
  balanceLowAt: string | null;
  updatedAt: string | null;
}

export interface SaveClaudeApiCredentialsInput {
  apiKey: string;
}

export interface TestClaudeApiCredentialsInput {
  /** Omit to use the account's saved Key. */
  apiKey?: string;
}

export type TestClaudeApiCredentialsError = 'invalid_key' | 'balance_low' | 'network' | 'upstream';

export interface TestClaudeApiCredentialsResult {
  ok: boolean;
  error?: { code: TestClaudeApiCredentialsError; message: string };
}
