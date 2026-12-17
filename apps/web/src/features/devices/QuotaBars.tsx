import { cn } from 'cn';
import { TriangleAlert } from 'lucide-react';
import { Plate } from '@/components/panel.tsx';
import { Dot } from '@/features/home/parts.tsx';
import type { ClaudeApiCredentialsView, Device, DeviceAgent } from '@/lib/api/types.ts';
import { noQuotaYet, quotaAgents, quotaUpdated, quotaView, type QuotaWindowView } from '@/lib/devices.ts';
import { agentLine, resetWhen } from '@/lib/home.ts';
import type { ReactNode } from 'react';

/**
 * A device's quota, as the home page's 设备与额度 card and the devices page both say it: one grid for
 * every signed-in agent of the device, so that their bars line up. Each agent is a line (Claude · Max,
 * 最近一次已知 when the device is offline) and a row a window. `children` go at the end of the grid
 * (the home card's 几点断开); `className` lays the grid out for where it is.
 */
export function QuotaBars({
  device,
  now,
  className,
  children,
  credentials,
}: {
  device: Device;
  now: number;
  className?: string;
  children?: ReactNode;
  credentials?: ClaudeApiCredentialsView;
}) {
  const agents = quotaAgents(device, credentials?.configured);
  return (
    <div
      data-quota-bars
      className={cn('grid grid-cols-[max-content_minmax(0,1fr)_2.5rem] items-center gap-x-2 gap-y-1.5', className)}
    >
      {agents.map((agent, index) => (
        <AgentQuota
          key={agent.agent}
          agent={agent}
          first={index === 0}
          offline={!device.online}
          now={now}
          credentials={agent.agent === 'claude' ? credentials : undefined}
        />
      ))}
      {children}
    </div>
  );
}

/**
 * One agent: Claude · Max (最近一次已知 when the device is offline, when it was last heard of when that is
 * over an hour ago), then a row a window: its name, a bar, the share left. Little left, a line in the
 * caution's ink; none, the ink plate; a number that may not hold now, the bar dims. No data is said not to
 * be a zero, a window without a number why it has none.
 */
function AgentQuota({
  agent,
  first,
  offline,
  now,
  credentials,
}: {
  agent: DeviceAgent;
  first: boolean;
  offline: boolean;
  now: number;
  credentials?: ClaudeApiCredentialsView;
}) {
  const view = quotaView({ agent: agent.agent, quota: { offline, windows: agent.quota.windows } }, now);
  const line = agentLine(agent);
  const cut = line.indexOf(' · ');
  return (
    <section aria-label={`${line} 的额度`} className="contents">
      <p className={cn('col-span-full text-xs text-muted-foreground', !first && 'mt-1')}>
        <span className="font-bold text-foreground">{cut < 0 ? line : line.slice(0, cut)}</span>
        {cut >= 0 && (
          <>
            <Dot />
            {line.slice(cut + 3)}
          </>
        )}
        {offline ? (
          <>
            <Dot />
            最近一次已知
          </>
        ) : (
          agent.authenticated &&
          view.old && (
            <>
              <Dot />
              {quotaUpdated(view.observedAt!, now)}
            </>
          )
        )}
        {credentials?.configured && (
          <>
            <span className="ml-2 inline-block">
              <Plate tone={credentials.unreadable || credentials.balanceLowAt ? 'amber' : 'ink'}>API</Plate>
            </span>
            {credentials.unreadable ? ' · Key 无法读取' : credentials.balanceLowAt ? ' · 最近余额不足' : null}
          </>
        )}
      </p>
      {!agent.authenticated ? null : view.kind === 'empty' ? (
        <p className="col-span-full text-xs text-muted-foreground">{noQuotaYet(agent.agent)}</p>
      ) : (
        view.windows.map((window) => <WindowRow key={window.key} window={window} now={now} />)
      )}
    </section>
  );
}

function WindowRow({ window, now }: { window: QuotaWindowView; now: number }) {
  const resets = window.resetsAt && (
    <span>
      <time className="font-mono tabular" dateTime={window.resetsAt}>
        {resetWhen(window.resetsAt, new Date(now))}
      </time>{' '}
      重置
    </span>
  );
  return (
    <div data-quota-window={window.key} data-quota-level={window.level ?? undefined} className="contents">
      <span className="text-xs font-bold">{window.label}</span>
      {window.left === null ? (
        <span className="col-start-2 col-end-4 text-xs text-muted-foreground">{window.note}</span>
      ) : (
        <>
          <div
            role="meter"
            aria-label={`${window.label}剩余`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={window.left}
            className={cn('h-1.5 overflow-hidden rounded-sm bg-muted', window.faded && 'opacity-35')}
          >
            <div className="h-full bg-foreground" style={{ width: `${window.left}%` }} />
          </div>
          <span className={cn('text-right font-mono text-xs tabular', window.faded && 'text-muted-foreground')}>
            {window.left}%
          </span>
        </>
      )}
      {window.level === 'low' && (
        <p data-quota-low className="col-start-2 col-end-4 flex items-center gap-1 text-xs text-caution-ink">
          <TriangleAlert aria-hidden className="size-3 shrink-0" />
          <span>
            快用完
            {resets && <>，{resets}</>}
          </span>
        </p>
      )}
      {window.level === 'out' && (
        <p className="col-start-2 col-end-4 flex items-center gap-2 text-xs text-muted-foreground">
          <Plate>用完了</Plate>
          {resets}
        </p>
      )}
      {window.ageNote && <p className="col-start-2 col-end-4 text-xs text-muted-foreground">{window.ageNote}</p>}
    </div>
  );
}
