/**
 * The environment of every claude and codex process the dispatcher starts, sessions and probes,
 * and of git and other device-check tools: the dispatcher's own without its VIBENCH_ variables, plus the session's env
 * (session.start, v9; git gets none).
 * Those variables configure the dispatcher; in dev, stack and e2e VIBENCH_DISPATCHER_TOKEN is the
 * server's dispatcherSecret, and a dispatcher started inside a Vibench session carries that
 * session's VIBENCH_SESSION and VIBENCH_SESSION_AUTH.
 */
export function agentEnvironment(env: Record<string, string> = {}): Record<string, string | undefined> {
  const inherited = Object.entries(process.env).filter(([name]) => !name.startsWith('VIBENCH_'));
  return { ...Object.fromEntries(inherited), ...env };
}

/**
 * Tells every session the Vibench home this Dispatcher runs from. The command line replaces itself with the
 * Server's version only when it is `<that home>/bin/vibench` (apps/cli/src/update.ts, same name; KI-94): a
 * session that writes out another home's command line, ~/.vibench/bin/vibench in a dev or stack session, then
 * reads as usual and leaves that binary alone. Ours wins over the Server's env.
 */
export const DEVICE_HOME_VARIABLE = 'VIBENCH_DEVICE_HOME';

export function sessionEnvironment(env: Record<string, string> | undefined, vibenchHome: string): Record<string, string> {
  return { ...env, [DEVICE_HOME_VARIABLE]: vibenchHome };
}
