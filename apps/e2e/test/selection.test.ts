import { describe, expect, it } from 'vitest';
import { e2eSelection } from '../src/selection.ts';

describe('real Agent verification selection', () => {
  it('keeps all real suites opt-in by default', () => {
    expect(e2eSelection({})).toEqual({ claude: false, codex: false, crossAgent: false });
  });

  it('preserves the existing Claude and Codex opt-ins', () => {
    expect(e2eSelection({ VIBENCH_E2E: '1' })).toEqual({ claude: true, codex: false, crossAgent: false });
    expect(e2eSelection({ VIBENCH_CODEX_E2E: '1' })).toEqual({ claude: false, codex: true, crossAgent: true });
  });

  it('skips Claude and both cross-Agent directions while keeping Codex enabled', () => {
    expect(e2eSelection({ VIBENCH_E2E: '1', VIBENCH_CODEX_E2E: '1', VIBENCH_SKIP_CLAUDE_E2E: '1' }))
      .toEqual({ claude: false, codex: true, crossAgent: false });
  });

  it('does not implicitly opt into Codex when Claude is skipped', () => {
    expect(e2eSelection({ VIBENCH_E2E: '1', VIBENCH_SKIP_CLAUDE_E2E: '1' }))
      .toEqual({ claude: false, codex: false, crossAgent: false });
  });

  it('only the literal 1 enables the skip switch', () => {
    expect(e2eSelection({ VIBENCH_E2E: '1', VIBENCH_CODEX_E2E: '1', VIBENCH_SKIP_CLAUDE_E2E: '0' }))
      .toEqual({ claude: true, codex: true, crossAgent: true });
  });
});
