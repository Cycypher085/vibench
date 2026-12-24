import { FeedbackLink } from '@/components/Feedback.tsx';
import { CLIENT_VERSIONS } from '@/lib/connection/versions.ts';
import { freezeSnapshot, type Source } from '@/lib/diagnostics.ts';
import type { PairingState } from '@/lib/pairing/flow.ts';
import { WEB_BUILD } from '@/lib/web-build.ts';

// Only the current step. No application runtime, pairing link, browser storage or host lookup.
function pairing(state: PairingState): Pick<Source, 'page' | 'connection' | 'version'> {
  switch (state.step) {
    case 'identity_failed':
    case 'storage_failed':
    case 'save_failed':
      return { page: state.step };
    case 'version':
      return { version: { status: 'mismatch', direction: state.direction, host: state.host } };
    case 'waiting':
      return { connection: state.connection };
    case 'ready':
      if (state.notice?.kind === 'unknown') return { page: 'unknown' };
      if (state.link.kind === 'problem') return { page: state.link.code };
  }
  return { page: 'pair' };
}

export function ShellFeedback({ page, step }: { page?: Source['page']; step?: () => PairingState }) {
  if (WEB_BUILD.appName) return null;
  return (
    <FeedbackLink
      className="mt-3 w-full text-muted-foreground"
      read={() =>
        freezeSnapshot(
          {
            mode: 'hosted',
            build: WEB_BUILD.build,
            ...CLIENT_VERSIONS,
            ...(step ? pairing(step()) : { page }),
          },
          Date.now(),
        )
      }
    />
  );
}
