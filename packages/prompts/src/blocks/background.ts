/**
 * What the server tells a Claude whose background tasks still ran a long while after its turn ended
 * (origin background_timeout): it stopped them, which ones, and that the agent should look at where
 * things stand and end the turn. Sent before the tasks are stopped, so the notices of the stops come
 * into the turn this message begins (kb/plans/2026-11-12-background-task-timeout.md, decision 5).
 * tasks: each one as the server describes it, a line each, as given.
 */
export function backgroundTimeoutMessage(minutes: number, tasks: string[]): string {
  return [
    `These background tasks were still running ${minutes} minute${minutes === 1 ? '' : 's'} after your turn ended, so Vibench stopped them:`,
    ...tasks.map((task) => `- ${task}`),
    'Check the current state, then end this turn soon.',
  ].join('\n');
}
