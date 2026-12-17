/**
 * What the server sends to a claude that was working when its dispatcher restarted, so that it
 * picks its work up again after the resume. Not written by the user: one of the texts the server
 * puts together itself, listed in AGENTS.md under 用户写的内容原样发送. The timeline marks the
 * message as the server's (origin auto_resume).
 */
export const CONTINUE_PROMPT = 'Continue.';

/**
 * What Claude Code itself sends to continue once a usage limit has reset: the server sends it when the
 * limit resets or the user continues (origin usage_limit_auto, usage_limit_manual).
 */
export const USAGE_LIMIT_CONTINUE_PROMPT = 'Your claude.ai usage limit has reset. Continue the task you were working on when the limit was reached; do not repeat work that is already complete.';
