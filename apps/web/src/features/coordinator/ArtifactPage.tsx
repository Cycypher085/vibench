import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { paths } from '@/app/paths.ts';
import type { CoordinatorArtifact, CoordinatorDetail } from '@/lib/api/types.ts';
import { artifactId, namedArtifact } from '@/lib/coordinator-artifacts.ts';
import { requestOpens, reviewGroup } from '@/lib/coordinator-reviews.ts';
import { CoordinatorFileViewer } from './CoordinatorFileViewer.tsx';
import { isViewerWindow, leaveViewerWindow } from './window.ts';

/**
 * The viewer on a page of its own (`?artifact=A3-2`), where the Deck, the phone's list and a notification
 * (RequestPage) lead: with the files that wait beside the one it names, and the Coordinator behind it once the last is
 * dealt with. The address is always the version shown, and the file that came along with it when one is open
 * (`&file=plan%2Findex.md`): one it does not have is as none. In the window 「在新窗口打开」 opened (window.ts) closing
 * it closes the window, and nothing is said of the Questions that wait: they are answered in the window it came from.
 * `fresh`: read since the page opened, so that a file it lacks is not there.
 */
export function ArtifactPage({
  version,
  member,
  detail,
  fresh,
}: {
  version: string;
  member: string | null;
  detail: CoordinatorDetail;
  fresh: boolean;
}) {
  const { id } = detail.summary;
  const file = namedArtifact(version, detail.artifacts);
  if (file) return <Shown key={id} file={file} member={member ?? undefined} detail={detail} />;
  return <NoFile id={id} words={fresh ? '找不到这个版本。' : READING} />;
}

const READING = '正在读这个文件。';

function NoFile({ id, words }: { id: string; words: string }) {
  return (
    <main className="p-6">
      {words}
      <Link className="underline" to={paths.coordinator(id)} replace>
        回到 Coordinator
      </Link>
    </main>
  );
}

/** The address a notification gives (`?request=12`, the seq of a request to review): goes on to one of its files. */
export function RequestPage({ entry, detail, fresh }: { entry: number; detail: CoordinatorDetail; fresh: boolean }) {
  const { id } = detail.summary;
  const { state } = useLocation();
  const artifact = requestOpens(entry, detail.reviews, detail.artifacts);
  if (artifact === null && !fresh) return <NoFile id={id} words={READING} />;
  const to = artifact === null ? paths.coordinator(id) : paths.coordinatorArtifact(id, artifact);
  return <Navigate to={to} replace state={state} />;
}

function Shown({
  file,
  member,
  detail,
}: {
  file: CoordinatorArtifact;
  member: string | undefined;
  detail: CoordinatorDetail;
}) {
  const navigate = useNavigate();
  // The phone's round goes on after the file (use-mobile-work.ts).
  const { state } = useLocation();
  const { summary, artifacts, reviews, tasks, questions } = detail;
  const { id } = summary;
  const ended = summary.state === 'ended';
  const asked = () => (ended ? null : reviewGroup(file, { reviews, list: artifacts }));
  const [held, setHeld] = useState(asked);
  // The address was changed to a file of none of the tabs, or what waits was read only now.
  if (!held?.some(({ n }) => n === file.n)) {
    const group = asked();
    if (group !== null || held !== null) setHeld(group);
  }
  const files = (held ?? [file]).map((each) =>
    each.n === file.n ? file : (namedArtifact(`A${each.n}`, artifacts) ?? each),
  );
  const to = (where: string) => void navigate(where, { replace: true, state });
  const show = (artifact: string) => to(paths.coordinatorArtifact(id, artifact));
  const leave = (where: string) => {
    leaveViewerWindow();
    to(where);
  };
  const close = () => {
    if (isViewerWindow()) window.close();
    // Where the browser keeps it open, it is the Coordinator's.
    if (!window.closed) leave(paths.coordinator(id));
  };
  const open = ended || isViewerWindow() ? [] : questions.filter(({ status }) => status === 'open');
  const title = `${artifactId(file)} ${file.title}`;
  useEffect(() => {
    const original = document.title;
    document.title = title;
    return () => {
      document.title = original;
    };
  }, [title]);
  return (
    <CoordinatorFileViewer
      coordinatorId={id}
      files={files}
      list={artifacts}
      ended={ended}
      page
      index={Math.max(
        files.findIndex(({ n }) => n === file.n),
        0,
      )}
      onIndex={(index, artifact) => show(artifact ?? artifactId(files[index]!))}
      onVersion={show}
      member={member}
      onMember={(path) => {
        if (path !== member) to(paths.coordinatorArtifact(id, artifactId(file), path));
      }}
      onClose={close}
      onWorker={(worker) => leave(`${paths.coordinator(id)}?${new URLSearchParams({ worker })}`)}
      onTurn={(entry) => leave(paths.coordinator(id, { target: { kind: 'reply', n: entry } }))}
      review={{
        reviews,
        tasks,
        questions: open.length,
        onAnswer: open[0] && (() => leave(paths.coordinator(id, { target: { kind: 'question', n: open[0]!.n } }))),
        together: held !== null,
      }}
    />
  );
}
