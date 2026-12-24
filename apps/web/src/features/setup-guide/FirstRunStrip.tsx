import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { paths } from '@/app/paths.ts';
import { useProject, useSetupGuide } from '@/app/queries.ts';
import { COMMUNITY_URL, DiscordMark } from '@/components/community.tsx';
import { AGENT_NAMES } from '@/lib/devices.ts';
import { firstRun } from '@/lib/first-run.ts';
import { DONE_CLOSED_KEY, stepStatus } from '@/lib/setup-guide.ts';
import { usePhone } from '../coordinator/CoordinatorFrame.tsx';
import type { CoordinatorWork } from '../coordinator/CoordinatorWorkPage.tsx';
import { Ic } from '../coordinator/parts.tsx';
import { Btn } from './parts.tsx';
import './setup-guide.css';

function closedBefore(id: string): boolean {
  try {
    return localStorage.getItem(DONE_CLOSED_KEY) === id;
  } catch {
    return false;
  }
}

/** The guide's line under the head of the Coordinator its last step opened; nothing on any other. */
export function FirstRunStrip({
  id,
  work,
  now,
  onRetry,
  onMenu,
}: {
  id: string;
  work: CoordinatorWork;
  now: number;
  onRetry?: () => void;
  /** Opens the title menu, where the configuration is. */
  onMenu: () => void;
}) {
  const guide = useSetupGuide().data;
  const navigate = useNavigate();
  const phone = usePhone();
  const [closed, setClosed] = useState(() => closedBefore(id));
  const visible = guide?.firstCoordinatorId === id && !closed;
  const project = useProject(visible && !guide.completedAt ? work.projectId ?? undefined : undefined).data;
  if (!visible || !work.meta) return null;
  const agent = work.meta.defaults.router.agent;
  const run = firstRun({
    completed: guide.completedAt !== null,
    ended: work.life.state === 'ended',
    router: work.router,
    workers: work.workers,
    asking: work.questions.some((question) => question.status === 'open'),
    reviewing: work.reviews.filter(({ state }) => state === 'waiting').length,
    agent: { id: agent, name: AGENT_NAMES[agent] ?? agent },
    startedAt: Date.parse(work.meta.createdAt),
    now,
  });
  const close = () => {
    setClosed(true);
    try {
      localStorage.setItem(DONE_CLOSED_KEY, id);
    } catch {
      // Closed for this page, then.
    }
  };
  if (run.kind === 'done')
    return (
      <section className="sg-strip end" aria-label="设置向导" role="status">
        <Ic name="check" />
        <b>设置完成</b>
        <p>
          以后在首页写一句话就能开工。
          {!phone && stepStatus(guide, 'phone') === 'skipped' && (
            <>
              手机还没连，想连时去
              <Link className="sg-link" to={paths.account()}>
                账号页
              </Link>
              。
            </>
          )}
        </p>
        <p className="sg-comm">
          <DiscordMark size={14} />
          新版本的消息和用户之间的交流都在 Discord。{' '}
          <a href={COMMUNITY_URL} target="_blank" rel="noopener noreferrer">
            加入 Vibench 社区 ↗
          </a>
        </p>
        <div className="acts">
          <Btn kind="quiet" onClick={onMenu}>
            看配置
          </Btn>
          <Btn
            onClick={() => {
              close();
              void navigate(paths.home());
            }}
          >
            去首页
          </Btn>
          <button type="button" className="x" aria-label="关掉" onClick={close}>
            ×
          </button>
        </div>
      </section>
    );
  if (run.kind === 'failed')
    return (
      <section className="sg-strip red" aria-label="设置向导" role="alert">
        <span className="si si-error" />
        <b>{run.title}</b>
        <p>{run.text}</p>
        <div className="acts">
          {work.life.state === 'ended' ? (
            <Btn kind="go" onClick={() => void navigate(paths.welcome('first_run'))}>
              回到向导
            </Btn>
          ) : (
            <>
              <Btn onClick={() => void navigate(paths.welcome('agents'))}>换个 Agent</Btn>
              {run.retry && onRetry && (
                <Btn kind="go" onClick={onRetry}>
                  再试一次
                </Btn>
              )}
            </>
          )}
        </div>
      </section>
    );
  return (
    <section className="sg-strip" aria-label="设置向导" role="status">
      <span className="si si-doing" />
      <b>设置向导 · 最后一步</b>
      <p>{project?.git === false ? run.text.replace('去读仓库', '去读文件夹') : run.text}</p>
      <div className="acts">
        <Btn kind="quiet" onClick={() => void navigate(paths.welcome('first_run'))}>
          回到向导
        </Btn>
      </div>
    </section>
  );
}
