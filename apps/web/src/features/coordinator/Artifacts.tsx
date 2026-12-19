import { Fragment, useContext, useState } from 'react';
import type { CoordinatorArtifact } from '../../lib/api/types.ts';
import {
  allCleared,
  type ArtifactKind,
  artifactFiles,
  artifactGroups,
  artifactKind,
  KIND_WORDS,
  newerThan,
  storedArtifact,
  storedId,
} from '../../lib/coordinator-artifacts.ts';
import { shortSpan } from '../../lib/coordinator-work.ts';
import { HoverTip } from './HoverTip.tsx';
import type { WorkerView } from '../../lib/coordinator-view.ts';
import { Artifacts, Ic, Section, WorkerName } from './parts.tsx';

// The Artifacts where the page lists them (kb/docs/coordinator/ui/02-work.md): the fifth section
// of the left column, and the tags under a Worker's reply and on the answer panel. Each opens the
// viewer, which whoever renders the page gives (the `Artifacts` context); without one they only show.

const ICON: Record<ArtifactKind, string> = {
  page: 'page',
  doc: 'doc',
  image: 'image',
  diff: 'diff',
  text: 'doc',
  other: 'file',
};

function KindIcon({ mime }: { mime: string | undefined }) {
  const kind = mime === undefined ? 'other' : artifactKind(mime);
  return <span className={`ic ic-${ICON[kind]}`} role="img" aria-label={KIND_WORDS[kind]} />;
}

/** How many rows by time are listed before 「显示其余 N 个」. */
const LISTED = 6;

/** The fifth section of the left column: every file once, by time, type or submitting Worker. Opening one shows its latest version. */
export function ArtifactSection({
  artifacts,
  now,
  workers,
}: {
  workers: readonly WorkerView[];
  artifacts: readonly CoordinatorArtifact[];
  now: Date;
}) {
  const { open } = useContext(Artifacts);
  const [by, setBy] = useState<'time' | 'type' | 'worker'>('time');
  const [all, setAll] = useState(false);
  const rows = artifactFiles(artifacts);
  const { groups, rest } = artifactGroups(rows, { by, now, limit: all ? null : LISTED });
  const gone = allCleared(artifacts);
  const choice = (value: typeof by, words: string) => (
    <button type="button" className={by === value ? 'on' : ''} aria-pressed={by === value} onClick={() => setBy(value)}>
      {words}
    </button>
  );
  return (
    <Section
      title="Artifacts"
      count={rows.length}
      aside={
        // With one row there is nothing to group.
        rows.length > 1 ? (
          <span className="sec-by" role="group" aria-label="Artifacts 的分组">
            {choice('time', '按时间')}
            {choice('type', '按类型')}
            {choice('worker', '按 Worker')}
          </span>
        ) : null
      }
    >
      {rows.length === 0 ? (
        <p className="sec-empty">Worker 交的文件会出现在这里</p>
      ) : (
        <>
          {gone ? <p className="sec-gone">内容都已清理，只留下编号和记录</p> : null}
          {groups.map((group) => (
            <Fragment key={group.label ?? ''}>
              {group.label ? (
                <p className="sec-sub">
                  {by === 'worker' ? <WorkerName name={group.label} workers={workers} /> : group.label}
                </p>
              ) : null}
              <div className="rows">
                {group.rows.map(({ versions }) => (
                  <Row
                    workers={workers}
                    key={versions[0]!.path}
                    versions={versions}
                    gone={gone}
                    now={now}
                    onOpen={open}
                  />
                ))}
              </div>
            </Fragment>
          ))}
          {rest > 0 ? (
            <button type="button" className="foldrow" onClick={() => setAll(true)}>
              <Ic name="chev" />
              显示其余 {rest} 个
            </button>
          ) : null}
        </>
      )}
    </Section>
  );
}

/** A file: its number, and what its latest version says. `gone`: every file's content is, said once above them. */
function Row({
  workers,
  versions,
  gone,
  now,
  onOpen,
}: {
  workers: readonly WorkerView[];
  versions: readonly CoordinatorArtifact[];
  gone: boolean;
  now: Date;
  onOpen?: (artifact: CoordinatorArtifact) => void;
}) {
  const artifact = versions[0]!;
  const id = `A${artifact.n}`;
  const cleared = artifact.clearedAt !== null;
  const given = {
    className: `row${cleared ? ' gone' : ''}`,
    // The whole title and where the file was, for a title cut short.
    title: `${artifact.title}\n${artifact.path}`,
    'data-artifact': id,
  };
  const body = (
    <>
      <span className="ico">
        <KindIcon mime={artifact.mime} />
      </span>
      <span className="main">
        <span className="t1">
          <span className="id">{id}</span>
          {artifact.title}
        </span>
        <span className="t2">
          <WorkerName name={artifact.worker} workers={workers} />
          {versions.length > 1 ? ` · 共 ${versions.length} 版` : null}
          {cleared && !gone ? (
            <>
              {' · '}
              <span className="whitespace-nowrap">内容已清理</span>
            </>
          ) : null}
        </span>
      </span>
      <span className="tm">{shortSpan(artifact.createdAt, now)}</span>
    </>
  );
  return onOpen ? (
    <button type="button" {...given} onClick={() => onOpen(artifact)}>
      {body}
    </button>
  ) : (
    <div {...given}>{body}</div>
  );
}

/**
 * Artifacts as tags, by the IDs a record holds (`A3-1`, a bare one from before versions): under the reply of the
 * turn that submitted them, and as what a Question is asked with. A tag is that very version and opens the viewer
 * on these Artifacts; one the file has a newer version of says so. One not in the list yet (the reply read before
 * the overview) or without a viewer only shows. Past `max`, 「还有 N 个」 opens the next one.
 */
export function ArtifactChips({
  items,
  max = Number.POSITIVE_INFINITY,
  label,
}: {
  items: readonly { id: string; title?: string }[];
  max?: number;
  label: string;
}) {
  const { list, open } = useContext(Artifacts);
  const tags = items.map(({ id, title }) => {
    const artifact = storedArtifact(id, list);
    return { id: storedId(id), artifact, words: title ?? artifact?.title ?? '' };
  });
  const among = tags.flatMap(({ artifact }) => artifact ?? []);
  const shown = tags.slice(0, max);
  const more = tags.length - shown.length;
  const next = tags[shown.length]?.artifact;
  return (
    <span className="achips" role="group" aria-label={label}>
      {shown.map(({ id, artifact, words }) => {
        const body = (
          <>
            <KindIcon mime={artifact?.mime} />
            <span className="id">{id}</span>
            <span className="at">{words}</span>
            {artifact && newerThan(artifact, list) ? <span className="nv">有新版</span> : null}
          </>
        );
        return artifact && open ? (
          <HoverTip key={id} tip={words} named>
            <button type="button" className="achip" onClick={() => open(artifact, among)}>
              {body}
            </button>
          </HoverTip>
        ) : (
          <HoverTip key={id} tip={words} named>
            <span className="achip">{body}</span>
          </HoverTip>
        );
      })}
      {more === 0 ? null : next && open ? (
        <button type="button" className="achip more" onClick={() => open(next, among)}>
          还有 {more} 个
        </button>
      ) : (
        <span className="achip more">还有 {more} 个</span>
      )}
    </span>
  );
}
