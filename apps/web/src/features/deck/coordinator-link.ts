import { paths } from '../../app/paths.ts';
import { middleLink } from '../coordinator/window.ts';

export type DeckCoordinatorTarget = NonNullable<NonNullable<Parameters<typeof paths.coordinator>[1]>['target']>;

/** The page the user came from, independent of the project selected in the composer. */
export function deckCoordinatorLink(id: string, sourceProjectId: string | null, target?: DeckCoordinatorTarget) {
  return {
    to: paths.coordinator(id, { target }),
    state: { deck: { projectId: sourceProjectId } },
    onAuxClick: middleLink,
  };
}
