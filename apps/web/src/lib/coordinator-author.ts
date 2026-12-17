import { coordinatorAuthorName } from '@vibench/prompts';

/**
 * A Coordinator as the page names it where it wrote, created or changed something: itself, or one of its
 * Workers. coordinatorAuthorName is the Agents' wording and names the Router, a word the page never says.
 */
export function authorName(by: Parameters<typeof coordinatorAuthorName>[0]): string {
  if (by.worker !== null) return coordinatorAuthorName(by);
  return by.title ? `Coordinator『${by.title}』` : 'Coordinator';
}
