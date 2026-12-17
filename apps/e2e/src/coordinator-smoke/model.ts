export function smokeChoice(agent = 'claude', model?: string) {
  if (model !== undefined) {
    if (agent === 'agy' && (model === 'gemini-hydrogen/high' || model === 'gemini-4-hydrogen/high'))
      return { agent, model: 'gemini-4-hydrogen', effort: 'high' } as const;
    throw new Error('--model 仅支持 --agent agy --model gemini-hydrogen/high，其他情况省略 --model');
  }
  switch (agent) {
    case 'claude':
      return { agent, model: 'claude-sonnet-5', effort: 'high' } as const;
    case 'codex':
      return { agent, model: 'gpt-6.2-sol', effort: 'medium' } as const;
    case 'agy':
      return { agent, model: 'gemini-4-neon', effort: 'medium' } as const;
    default:
      throw new Error('--agent 只接受 claude、codex 或 agy');
  }
}
export type SmokeChoice = ReturnType<typeof smokeChoice>;
