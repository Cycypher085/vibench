import type { ProtocolError } from '@vibench/protocol';

/** An error that is meant to reach the web client. Everything else becomes a 500. */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  /** Raw error text, passed on as is. */
  readonly detail: string | undefined;
  readonly headers: Record<string, string>;
  /** More fields of the error object, for the few errors whose contract has them. */
  readonly fields: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    detail?: string,
    headers: Record<string, string> = {},
    fields: Record<string, unknown> = {},
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.detail = detail;
    this.headers = headers;
    this.fields = fields;
  }
}

/** An expected start failure in a response that also returns the saved issue. */
export function startErrorOf(error: AppError): ProtocolError {
  return { code: error.code, message: error.message, ...(error.detail ? { detail: error.detail } : {}) };
}

export function notFound(what: string): AppError {
  return new AppError(404, 'not_found', `${what}不存在`);
}

export function invalidRequest(message: string): AppError {
  return new AppError(400, 'invalid_request', message);
}

const STATUS_BY_COMMAND_ERROR: Record<string, number> = {
  claude_api_key_missing: 409,
  claude_api_transport_unprotected: 409,
  claude_halted: 409,
  // The device waits for someone to answer a macOS privacy prompt, or was refused by it (ri-tcc-back).
  privacy_pending: 409,
  privacy_denied: 409,
  dispatcher_offline: 503,
  // The check before a start got no answer: nothing went out, try again (KI-122, domain/agent-selection.ts).
  agent_check_unanswered: 503,
  dispatcher_disconnected: 502,
  command_timeout: 504,
  invalid_result: 502,
  internal_error: 502,
  invalid_command: 502,
  session_not_found: 409,
  session_exists: 409,
  request_not_found: 409,
};

/** Turns a failed command into the error the web client sees. The raw error text is passed on as is. */
export function commandFailed(error: ProtocolError): AppError {
  return new AppError(STATUS_BY_COMMAND_ERROR[error.code] ?? 422, error.code, error.message, error.detail);
}

/** The raw error text when there is one: that is what the user gets to see. */
export function errorText(error: ProtocolError): string {
  return error.detail ?? error.message;
}
