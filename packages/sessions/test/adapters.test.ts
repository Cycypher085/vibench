import type { SessionEvent } from '../src/runner.ts';
import { summarizeToolCall } from '../src/adapters/claude/index.ts';
import { describe, expect, it } from '@vibench/test-kit';
import { type CodexDeclined, claudeViewAdapter, codexViewAdapter, type ViewContext } from '../src/index.ts';

// The package's own surface; what each adapter reads is tested in the server (apps/server/test/
// session-view, codex-adapter, context-usage and the rest), which uses the same code.

const event = (name: string, payload: unknown) =>
  ({ kind: 'event', name, sessionId: 's', seq: 1, ts: '2026-12-01T00:00:00.000Z', payload }) as SessionEvent;
const request = (name: string, input: Record<string, unknown>) =>
  event('session.request', { requestId: 'r', toolUseId: 'call', name, input });
const context: ViewContext = { agentSessionId: 'thread', interruptPending: false, resumed: false };
const question = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  question: `Q ${id}?`,
  isOther: false,
  isSecret: false,
  options: [{ label: 'A' }],
  ...extra,
});

describe('a Codex request Vibench cannot answer', () => {
  const asked: CodexDeclined[] = [];
  const words = (why: CodexDeclined) => {
    asked.push(why);
    return `declined ${JSON.stringify(why)}`;
  };
  const adapter = codexViewAdapter({ declined: words });

  it.each<[string, string, Record<string, unknown>, CodexDeclined]>([
    [
      'another kind of request',
      'item/commandExecution/requestApproval',
      { command: 'ls' },
      { kind: 'unsupported_request', name: 'item/commandExecution/requestApproval' },
    ],
    ['questions that are not a list', 'item/tool/requestUserInput', { questions: 'x' }, { kind: 'question_format' }],
    [
      'a secret question',
      'item/tool/requestUserInput',
      { questions: [question('a', { isSecret: true })] },
      { kind: 'secret_question' },
    ],
    [
      'an option without a label',
      'item/tool/requestUserInput',
      { questions: [question('a', { options: [{ label: 1 }] })] },
      { kind: 'option_format' },
    ],
    [
      'two questions with one id',
      'item/tool/requestUserInput',
      { questions: [question('a'), question('a')] },
      { kind: 'duplicate_question_id' },
    ],
  ])('%s: the timeline shows it, and the request carries it, in the words the host gave', (_case, name, input, why) => {
    asked.length = 0;
    const view = adapter.deriveView(request(name, input), context);
    expect(asked).toEqual([why]);
    expect(view.items).toEqual([
      {
        requestId: 'r',
        toolUseId: 'call',
        data: {
          kind: 'request',
          requestId: 'r',
          toolName: name,
          input,
          state: 'pending',
          request: { kind: 'other', native: true, unsupportedReason: `declined ${JSON.stringify(why)}` },
        },
      },
      { data: { kind: 'assistant_text', text: `[请求未获支持] declined ${JSON.stringify(why)}` } },
    ]);
  });

  it('a question it can answer asks for no words', () => {
    asked.length = 0;
    const view = adapter.deriveView(request('item/tool/requestUserInput', { questions: [question('a')] }), context);
    expect(asked).toEqual([]);
    expect(view.items.map((item) => item.data.kind)).toEqual(['request']);
  });
});

describe('the view adapters', () => {
  it('name their agent, derive the view and read the quota', () => {
    const codex = codexViewAdapter({ declined: () => '' });
    expect([claudeViewAdapter.agent, codex.agent]).toEqual(['claude', 'codex']);
    for (const adapter of [claudeViewAdapter, codex]) {
      expect(adapter.deriveView(event('session.started', { model: 'm' }), context).items).toEqual([
        { data: { kind: 'session_started', resumed: false, model: 'm' } },
      ]);
      expect(adapter.readQuota?.(event('session.started', { model: 'm' }))).toEqual([]);
    }
  });
});

it('keeps a separator between Bash commands when flattening Claude summaries', () => {
  expect(summarizeToolCall('Bash', { command: 'cd /tmp/project\n  pnpm test' })).toBe('cd /tmp/project ; pnpm test');
  const command = 'pnpm test &&\n  git diff |\n  head \\\n    -5\npwd';
  expect(summarizeToolCall('Bash', { command })).toBe('pnpm test && git diff | head -5 ; pwd');
});

it('records the Codex image filename without the parent path, keeping full detail', () => {
  const item = { id: 'image', type: 'imageView', path: '/tmp/screenshots/mobile view.png' };
  const view = codexViewAdapter({ declined: () => '' }).deriveView(
    event('session.message', { message: { method: 'item/started', params: { item } } }),
    context,
  );
  expect(view.items[0]?.detail?.input).toEqual(item);
  expect(view.items[0]?.data).toMatchObject({ summary: 'mobile view.png' });
});

describe('Codex fileChange summaries', () => {
  const adapter = codexViewAdapter({ declined: () => '' });
  function summary(changes: unknown[]) {
    const item = { id: 'edit', type: 'fileChange', changes };
    const view = adapter.deriveView(
      event('session.message', { message: { method: 'item/started', params: { item } } }),
      context,
    );
    expect(view.items[0]?.detail?.input).toEqual(item);
    return (view.items[0]?.data as { summary: string }).summary;
  }

  it('names files, counts patch lines, and counts plain contents for added or deleted files', () => {
    expect(
      summary([
        {
          path: '/a/main.ts',
          kind: { type: 'update' },
          diff: '--- a/main.ts\n+++ b/main.ts\n@@ -1 +1,2 @@\n-old\n+new\n+++counter\n',
        },
        { path: '/b/test.ts', kind: { type: 'add' }, diff: 'a\n\nb\n' },
        { path: '/c/old.ts', kind: { type: 'delete' }, diff: 'old' },
      ]),
    ).toBe('main.ts, test.ts, old.ts +5 −2');
    expect(summary([{ path: '/a/main.ts' }, null])).toBe('main.ts');
    expect(summary([])).toBe('fileChange');
  });

  it('preserves totals and whole characters within the item limit for any filename', () => {
    let seed = 47;
    for (let n = 0; n < 60; n++) {
      seed = (seed * 48271) % 2147483647;
      const count = (seed % 300) + 1;
      const text = summary([{ path: '/a/' + '📄'.repeat(count), diff: '@@\n' + '+x\n'.repeat(count) }]);
      expect(text.length).toBeLessThanOrEqual(200);
      expect(text.isWellFormed()).toBe(true);
      expect(text.endsWith(` +${count} −0`)).toBe(true);
    }
  });
});
