import { expect, it } from '@vibench/test-kit';
import { agyAdapter as adapter } from '../src/agents/agy/adapter.ts';
import type { RequestView } from '../src/agents/interface.ts';
it('encodes choices with the original schema constants and custom text separately', () => {
  let seed = 291216;
  const pick = (n: number) => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) % n;
  for (let i = 0; i < 100; i++) {
    const multi = pick(11) < 5;
    const choices = Array.from({ length: 2 + pick(6) }, (_, j) => ({ const: 'key' + j, title: 'label' + j }));
    const field = multi ? { type: 'array', items: { anyOf: choices } } : { type: 'string', oneOf: choices };
    const input = {
      mode: 'form',
      requestedSchema: {
        type: 'object',
        properties: { q1: { title: 'Pick', ...field }, q1_other: { type: 'string' } },
      },
    };
    const request = adapter.readRequest('elicitation/create', input);
    expect(request.kind).toBe('question');
    const item: RequestView = {
      kind: 'request',
      requestId: 'r',
      state: 'pending',
      toolName: 'elicitation/create',
      request,
      input,
    };
    const custom = pick(7) < 3 ? ' 正文 ' : undefined;
    const selected = multi ? choices.filter(() => pick(5) > 1) : custom ? [] : [choices[pick(choices.length)]!];
    if (!custom && !selected.length) selected.push(choices[0]!);
    const submission = { answers: [{ question: 'q1', labels: selected.map((c) => c.title), custom }] };
    expect(adapter.answerQuestion(item, submission)).toEqual({
      type: 'respond',
      response: {
        action: 'accept',
        content: {
          ...(selected.length && { q1: multi ? selected.map((c) => c.const) : selected[0]!.const }),
          ...(custom && { q1_other: custom }),
        },
      },
    });
    expect(adapter.answerQuestion({ ...item, detached: true }, submission)).toMatchObject({
      type: 'message',
      text: expect.not.stringContaining('request_user_input'),
    });
    expect(adapter.answerQuestion(item, { answers: [], comment: 'later' })).toMatchObject({
      type: 'interrupt_then_message',
    });
  }
});
it('declines unknown forms', () => {
  expect(adapter.readRequest('elicitation/create', {})).toMatchObject({
    kind: 'other',
    unsupportedReason: expect.any(String),
  });
});
