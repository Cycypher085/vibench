import { describe, expect, it } from '@vibench/test-kit';
import { artifactRefusalText, artifactSubmitted, renderWithAttachments, submitArtifactText } from '../src/index.ts';

// submit_artifact's words and the user's words with attachments (kb/plans/coordinator/artifacts.md,
// coordinator-interactions.md 9b).

describe('submit_artifact', () => {
  it('returns the ID to refer to', () => {
    expect(artifactSubmitted('A3')).toBe('A3. Refer to it by this ID in your reply.');
    expect(submitArtifactText).toContain('Changed source code is not an Artifact');
    expect(submitArtifactText).not.toMatch(/such as|screenshot/i);
  });

  it('a refusal that waiting might fix allows one more try and no scheduled retry (rl-att-mcp)', () => {
    for (const kind of ['timeout', 'unreachable'] as const) {
      const text = artifactRefusalText({ kind });
      expect(text).toContain('Try once more at most');
      expect(text).toContain('say so in your reply');
      expect(text).toContain('Do not schedule a retry');
      expect(text).not.toMatch(/in a (while|moment)/);
    }
    expect(artifactRefusalText({ kind: 'too_large', maxBytes: 16 * 1024 * 1024 })).toContain('16 MiB');
  });
});

describe('renderWithAttachments', () => {
  const shot = { itemId: 'cfl_1', name: 'shot.png', mime: 'image/png', size: 3, path: '/att/c/cfl_1/shot.png' };
  const notes = { itemId: 'cfl_2', name: 'notes.md', mime: 'text/markdown', size: 3, path: '/att/c/cfl_2/notes.md' };

  it('each placeholder becomes the path; those not mentioned follow the words; the rest unchanged', () => {
    const text = renderWithAttachments('  See ![[shot.png]]  \n', [shot, notes]);
    expect(text.startsWith('  See [Image: /att/c/cfl_1/shot.png]  \n')).toBe(true);
    expect(text).toContain('[File: /att/c/cfl_2/notes.md]');
    expect(text).not.toContain('![[shot.png]]');
  });

  it('no attachments delivered: the words as they are', () => {
    expect(renderWithAttachments('See ![[shot.png]]', [])).toBe('See ![[shot.png]]');
  });
});
