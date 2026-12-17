import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { v1 } from '@/app/paths.ts';
import type { WorkbenchCard, WorkbenchList } from '@/lib/api/types.ts';
import { type AttentionSeen, attentionLabel, newAttentions } from '@/lib/attention.ts';
import { tabCounts } from '@/lib/workbench.ts';

const TITLE = 'Vibench';

/**
 * What tells the user, while the Workbench is open, that issues wait for them: the count of the
 * attention tab in the tab's title ("(3) Vibench"), and a system notification for every issue that
 * starts waiting while the page is in the background or without focus, the user's own interrupt or
 * reopen included. It lives as long as the Workbench page, across issues, tabs and plans: the time
 * it opened and the waits already seen (`newAttentions`) are kept for that long and dropped when
 * the user leaves. Every batch of cards is consumed, in front too and without permission, so a
 * wait is never announced twice nor late. Permission is asked on the first press in the Workbench
 * (Safari wants a gesture); without the API or permission nothing is shown and nothing else
 * changes. A notification opens its issue in the attention tab. Leaving restores the title and
 * closes the notifications this page put up.
 */
export function useAttentionAlerts(workbench: WorkbenchList | undefined, issueId?: string) {
  const navigate = useNavigate();
  const [openedAt] = useState(() => new Date().toISOString());
  const seen = useRef<AttentionSeen | undefined>(undefined);
  const shown = useRef(new Set<Notification>());

  useEffect(() => {
    const original = document.title;
    return () => {
      document.title = original;
    };
  }, []);

  const count = workbench ? tabCounts(workbench.cards).attention : undefined;
  const selected = workbench?.cards.find(card => card.issue.id === issueId)?.issue;
  const title = selected ? `#${selected.number} ${selected.title} · ${TITLE}` : TITLE;
  useEffect(() => {
    if (count !== undefined) document.title = count > 0 ? `(${count}) ${title}` : title;
  }, [count, title]);

  useEffect(() => {
    if (!('Notification' in window)) return;
    const ask = () => {
      window.removeEventListener('pointerdown', ask, true);
      if (Notification.permission !== 'default') return;
      try {
        void Promise.resolve(Notification.requestPermission()).catch(() => {});
      } catch {
        // A browser that cannot ask: notifications stay off, the title still counts.
      }
    };
    window.addEventListener('pointerdown', ask, true);
    return () => window.removeEventListener('pointerdown', ask, true);
  }, []);

  useEffect(() => {
    if (!workbench) return;
    const next = newAttentions(seen.current, workbench.cards, openedAt);
    seen.current = next.seen;
    if (next.cards.length === 0 || !away() || !allowed()) return;
    for (const card of next.cards) {
      const { issue } = card;
      try {
        const notification = new Notification(alertTitle(card, workbench), {
          body: attentionLabel(issue.run.attention!.reason),
          tag: `${issue.id}:${issue.run.attention!.since}`,
        });
        notification.onclick = () => {
          window.focus();
          navigate(v1.workbench(issue.id, 'attention'));
          notification.close();
        };
        notification.onclose = () => shown.current.delete(notification);
        shown.current.add(notification);
      } catch {
        // Some browsers only notify from a service worker. The wait is consumed all the same: the
        // title counts it, and it is not announced again later.
      }
    }
  }, [workbench, openedAt, navigate]);

  useEffect(() => {
    const held = shown.current;
    return () => {
      for (const notification of held) {
        notification.onclick = null;
        notification.onclose = null;
        notification.close();
      }
      held.clear();
    };
  }, []);
}

/** The page is in the background, or another window has the focus. */
function away(): boolean {
  return document.visibilityState !== 'visible' || !document.hasFocus();
}

function allowed(): boolean {
  return 'Notification' in window && Notification.permission === 'granted';
}

/** "项目 / Issue". */
function alertTitle({ issue }: WorkbenchCard, workbench: WorkbenchList): string {
  const project = workbench.projects.find((held) => held.id === issue.projectId);
  return `${project?.name ?? issue.projectId} / #${issue.number} ${issue.title}`;
}
