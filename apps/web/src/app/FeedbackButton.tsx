import { FeedbackLink } from '@/components/Feedback.tsx';
import { freezeSnapshot, incidents, type Source, type WorkSource } from '@/lib/diagnostics.ts';
import { WEB_BUILD } from '@/lib/web-build.ts';
import { hosted, stream, version } from './runtime.ts';

export function captureFeedback(page?: Source['page'], work?: WorkSource) {
  return freezeSnapshot(
    {
      mode: hosted.connection ? 'hosted' : WEB_BUILD.mode,
      build: WEB_BUILD.build,
      apiVersion: version.client.apiVersion,
      tunnelVersion: version.client.tunnelVersion,
      version: version.state,
      connection: hosted.connection?.state,
      push: stream.state,
      page,
      history: page ? undefined : incidents,
      work,
    },
    Date.now(),
  );
}

export function FeedbackButton({ page, className }: { page?: Source['page']; className?: string }) {
  return <FeedbackLink read={() => captureFeedback(page)} className={className} />;
}
