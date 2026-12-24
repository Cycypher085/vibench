import type { CoordinatorQuota, QuotaAgent, QuotaReading } from '../../lib/coordinator-quota.ts';
import { resetWhen } from '../../lib/home.ts';
import { providerMark } from '../agents/ProviderLogo.tsx';
import { HoverPanel } from './HoverTip.tsx';
import type { MobileWork } from './use-mobile-work.ts';
import './quota.css';

// What is left of the quota the Coordinator lives on (kb/docs/coordinator/ui/02-work.md「额度」): a button in the
// head with a reading an agent in use, and the panel it opens with every window. What is read, and which number the
// button shows, is lib/coordinator-quota.ts's. The quota is the device's: the switch of this one Coordinator's quota
// alerts is in the title menu, not here.

interface PanelProps {
  quota: CoordinatorQuota;
  now: Date;
}

/** The button; on the desktop with its panel, which a mouse opens by resting on it and a click keeps open. */
export function QuotaButton({ quota, now, mobile }: PanelProps & { mobile?: MobileWork }) {
  const many = quota.readings.length > 2 || undefined;
  const readings = quota.readings.map((reading) => <Reading key={reading.agent} reading={reading} />);
  if (mobile)
    return (
      <button
        type="button"
        className="qt"
        data-many={many}
        aria-label={quota.spoken}
        aria-haspopup="dialog"
        aria-expanded={mobile.layer === 'quota'}
        onClick={() => mobile.open('quota')}
      >
        {readings}
      </button>
    );
  return (
    <HoverPanel label="剩余额度" className="qp-pop" panel={<QuotaPanel quota={quota} now={now} />}>
      <button type="button" className="qt" data-many={many} aria-label={quota.spoken}>
        {readings}
      </button>
    </HoverPanel>
  );
}

/** The phone's panel, a layer under the head: beside it or 后退 closes it. */
export function QuotaLayer({ onClose, ...panel }: PanelProps & { onClose: () => void }) {
  return (
    <>
      <button type="button" className="menu-back" aria-label="关掉剩余额度" onClick={onClose} />
      <div className="qp-layer" role="dialog" aria-label="剩余额度">
        <QuotaPanel {...panel} />
      </div>
    </>
  );
}

const LEVELS: Partial<Record<QuotaReading['kind'], string>> = { low: ' low', poor: ' low', out: ' out', none: ' none' };

/**
 * One agent: its mark in a ring of what is left and the number; paid for by use, no ring. On the phone
 * quota.css leaves the number and the words out.
 */
function Reading({ reading }: { reading: QuotaReading }) {
  const { agent, name, kind, left } = reading;
  const className = `q${LEVELS[kind] ?? ''}${reading.faded ? ' stale' : ''}`;
  if (kind === 'api' || kind === 'poor')
    return (
      <span className={className}>
        <Mark agent={agent} name={name} />
        <span className="n">
          {kind === 'api' ? (
            'API'
          ) : (
            <>
              <span className="w">API </span>余额不足
            </>
          )}
        </span>
      </span>
    );
  return (
    <span className={className}>
      <Ring agent={agent} name={name} left={left} />
      <span className="n">{left === null ? '—' : `${left}%`}</span>
    </span>
  );
}

/** A mark's width and height within the ring, and beside a name. An agent without one is named. */
const MARK_SIZES: Record<string, { ring: [number, number]; flat: [number, number] } | undefined> = {
  claude: { ring: [12, 8.25], flat: [15, 10.3] },
  codex: { ring: [12.5, 12.7], flat: [14, 14.2] },
  agy: { ring: [12, 11.06], flat: [14, 12.9] },
};

function Mark({ agent, name }: { agent: string; name?: string }) {
  const mark = providerMark(agent);
  const size = MARK_SIZES[agent]?.flat;
  if (!mark || !size) return name ? <span className="nm">{name}</span> : null;
  return (
    <svg className="mk" width={size[0]} height={size[1]} viewBox={mark.viewBox} aria-hidden="true">
      <path d={mark.d} />
    </svg>
  );
}

function Ring({ agent, name, left }: { agent: string; name: string; left: number | null }) {
  const mark = providerMark(agent);
  const size = MARK_SIZES[agent]?.ring;
  const circle = { cx: 13, cy: 13, r: 11.75, fill: 'none' };
  return (
    <>
      <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
        <circle className="trk" {...circle} strokeWidth={left === null ? 1.75 : 2.25} />
        {left ? (
          <circle
            className="arc"
            {...circle}
            strokeWidth="2.25"
            pathLength="100"
            strokeDasharray={`${left} 100`}
            transform="rotate(-90 13 13)"
          />
        ) : null}
        {mark && size && (
          <svg
            x={13 - size[0] / 2}
            y={13 - size[1] / 2}
            width={size[0]}
            height={size[1]}
            viewBox={mark.viewBox}
            className="mk"
          >
            <path d={mark.d} />
          </svg>
        )}
      </svg>
      {!(mark && size) && <span className="nm">{name}</span>}
    </>
  );
}

function QuotaPanel({ quota, now }: PanelProps) {
  return (
    <div className="qp">
      <div className="qp-h">
        <strong>剩余额度</strong>
        <span>{quota.device}</span>
      </div>
      {quota.offline && <p className="qp-off">{quota.device} 离线，下面是断开前最后收到的数字</p>}
      {quota.agents.map((agent) => (
        <AgentPart key={agent.agent} agent={agent} now={now} />
      ))}
    </div>
  );
}

function AgentPart({ agent, now }: { agent: QuotaAgent; now: Date }) {
  return (
    <section className="qa" aria-label={agent.name}>
      <div className="qa-h">
        <Mark agent={agent.agent} />
        <b>{agent.name}</b>
        {agent.plan && <span className="plan">{agent.plan}</span>}
        {agent.state && <span className={`st ${agent.state.tone}`}>{agent.state.text}</span>}
        {agent.updated && <span className="at">{agent.updated}</span>}
      </div>
      <p className="qa-who">{agent.who}</p>
      {agent.missing && <p className="qa-old">{agent.missing}</p>}
      {agent.text && <p className="qa-none">{agent.text}</p>}
      {agent.windows.length > 0 && (
        <div className="qw">
          {agent.windows.map((window) => (
            <WindowRow key={window.key} window={window} now={now} />
          ))}
        </div>
      )}
    </section>
  );
}

function WindowRow({ window, now }: { window: QuotaAgent['windows'][number]; now: Date }) {
  const { label, left, level } = window;
  if (left === null)
    return (
      <div className="qw-r" data-quota-window={window.key}>
        <span>{label}</span>
        <span className="wide">{window.note}</span>
      </div>
    );
  const tone = level === 'ok' ? '' : ` ${level}`;
  return (
    <div
      className={`qw-r${tone}${window.shown ? ' on' : ''}${window.faded ? ' stale' : ''}`}
      data-quota-window={window.key}
    >
      <span>{label}</span>
      <span
        className="bar"
        role="meter"
        aria-label={`${label}剩余`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={left}
      >
        <i style={{ width: `${left}%` }} />
      </span>
      <span className="pc">{left}%</span>
      <span className="at">{window.resetsAt && `${resetWhen(window.resetsAt, now)} 重置`}</span>
      {window.ageNote && <span className="wide">{window.ageNote}</span>}
    </div>
  );
}
