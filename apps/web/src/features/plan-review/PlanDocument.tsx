import { type ReactNode, type RefObject, useMemo, useState } from 'react';
import type { Components, Options } from 'react-markdown';
import { ArtifactEmbed } from '@/features/artifact-embed/ArtifactEmbed.tsx';
import { FileDialog, opensInViewer } from '@/features/files/FileViewer.tsx';
import { PathTail, PlanSource } from '@/features/timeline/PlanCard.tsx';
import type { IssueItem } from '@/lib/api/types.ts';
import { ARTIFACT_EMBED, artifactFiles, boundNotice, boundVersion, rehypePlanArtifacts } from '@/lib/plan-artifacts.ts';
import type { Plan } from '@/lib/plan-review.ts';
import { PLAN_COMPONENTS, type PlanArtifacts, PlanArtifactsContext } from './PlanArtifactRefs.tsx';
import { PlanMarkdown } from './PlanMarkdown.tsx';

/** The artifacts a plan's version can name, as the page that shows it knows them. */
export interface PlanRefs {
  /** The issue's artifacts (`artifactsOf`). */
  artifacts: IssueItem[];
  /** What the plan's version recorded of them (`IssueItemVersion.artifactVersions`); undefined when it kept no record. */
  recorded: Record<string, string> | undefined;
  /** `artifactsKey(artifacts)`: the plan is marked again only when it changes; the annotator follows the same key. */
  key: string;
}

/**
 * What the plan's elements are drawn as: the tags (`PLAN_COMPONENTS`), and the preview the plugin
 * puts after the block that first names an image or an HTML page (`ARTIFACT_EMBED`, an element of
 * the plugin's own, which react-markdown's types do not know). Defined once: react-markdown mounts
 * the whole plan again when it is given another component.
 */
const COMPONENTS = { ...PLAN_COMPONENTS, [ARTIFACT_EMBED]: ArtifactEmbed } as Components;

/**
 * The rendered plan, which the annotator marks through `containerRef`. `children` is what opens at
 * a selection or a mark: it is laid over the plan, inside the same element. The issue's artifacts
 * the plan names (`refs`) are tags that open the viewer here, at the version the plan means; the
 * viewer steps through that artifact's versions and says, at the one it opened, when that is not
 * simply the latest. An image or an HTML page among them is also shown where it is first named, in
 * a preview (features/artifact-embed/) that opens the same viewer.
 */
export function PlanDocument({
  issueId,
  plan,
  refs,
  containerRef,
  children,
}: {
  issueId: string;
  plan: Plan;
  refs: PlanRefs;
  containerRef: RefObject<HTMLDivElement | null>;
  children?: ReactNode;
}) {
  const { artifacts, recorded } = refs;
  /** The artifact in the viewer and which of its files. */
  const [viewing, setViewing] = useState<{ itemId: string; fileId: string }>();
  const named = useMemo<PlanArtifacts>(() => {
    const find: PlanArtifacts['find'] = (itemId) => {
      const item = artifacts.find((held) => held.id === itemId);
      const bound = item && boundVersion(item, recorded);
      const file = bound && artifactFiles(item).find((held) => held.artifact?.version === bound.version.version);
      return file && { item, bound, file };
    };
    return {
      issueId,
      find,
      open: (itemId) => {
        const found = find(itemId);
        if (found) setViewing({ itemId, fileId: found.file.id });
      },
    };
  }, [issueId, artifacts, recorded]);
  const plugins = useMemo<Options['rehypePlugins']>(
    () => [[rehypePlanArtifacts, { planFilePath: plan.filePath, artifacts, embeds: true }]],
    // The same marks for the same key, whichever copy of the artifacts brought it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plan.filePath, refs.key],
  );
  const viewed = viewing && named.find(viewing.itemId);
  const files = viewed ? artifactFiles(viewed.item).filter(opensInViewer) : [];
  const index = files.findIndex((file) => file.id === viewing?.fileId);
  return (
    <>
      {/* Below 640px the paper reaches the screen's edges, like the register. */}
      <article className="-mx-4 border-y border-panel-edge bg-card px-4 py-4 sm:mx-0 sm:rounded-lg sm:border-x min-[960px]:px-6 min-[960px]:py-5">
        {/* The library adds classes to this element: its className never changes. */}
        <div ref={containerRef} className="plan-doc">
          <PlanArtifactsContext.Provider value={named}>
            <PlanMarkdown text={plan.text} rehypePlugins={plugins} components={COMPONENTS} />
          </PlanArtifactsContext.Provider>
          {children}
        </div>
      </article>
      <p className="flex min-w-0 gap-2 font-mono text-xs text-muted-foreground">
        {plan.filePath && !plan.via && <PathTail path={plan.filePath} />}
        <span className="shrink-0 tabular">{plan.lines} 行</span>
      </p>
      <PlanSource plan={plan} />
      {viewed && index >= 0 && (
        <FileDialog
          issueId={issueId}
          files={files}
          index={index}
          onIndex={(next) => setViewing({ itemId: viewed.item.id, fileId: files[next]!.id })}
          onClose={() => setViewing(undefined)}
          notice={files[index]!.id === viewed.file.id ? boundNotice(viewed.bound)?.text : undefined}
        />
      )}
    </>
  );
}
