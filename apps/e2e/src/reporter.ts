import type { Api } from './api.ts';

/** Short facts-only report for scenarios that are not testing follow-up decisions. */
const QUICK_REPORTER = 'Immediately run {{cli}} report --development unfinished --verification none --conclusion "No follow-up required", then end this turn. Do not use other tools.';

export async function configureReporter(api: Api, prompt = QUICK_REPORTER, model = process.env.VIBENCH_E2E_REPORTER_MODEL ?? 'claude-haiku-5-5'): Promise<void> {
  await api.ok('PUT', '/api/side-agent-settings', { agent: 'claude', model, effort: null });
  await api.ok('PUT', '/api/prompts/reporter', { content: prompt });
}
