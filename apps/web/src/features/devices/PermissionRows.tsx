import type { ReactNode } from 'react';
import {
  GROUPS,
  type PermissionAsks,
  type PermissionId,
  type PermissionReport,
  type PermissionState,
  type PermissionWords,
  permissionSummary,
  permissionWords,
  settingsPath,
  SUGGESTED,
} from '@/lib/permissions.ts';
import { Ic } from '../coordinator/parts.tsx';
import { Btn, Group, LinkButton, Note } from '../setup-guide/parts.tsx';
import '../setup-guide/setup-guide.css';

// The permissions of macOS, a row each, in 设置向导 and on the device page. Display only: whoever renders it
// asks the device, opens System Settings on it and looks again while one is waited for
// (kb/plans/2026-12-17-onboarding/permissions.md). Under `.crd .sg`.

export interface PermissionPanelProps {
  /** The device's name, as the user sees it. */
  device: string;
  /** What the device said last; null when it cannot be asked: then each row says where to turn it on by hand. */
  report: PermissionReport | null;
  asks: PermissionAsks;
  /** The device is away, or a press is on its way. */
  disabled?: boolean;
  /** Something above the rows comes first, so none of them has the black button. */
  quiet?: boolean;
  onOpen: (id: PermissionId) => void;
  onCheck: () => void;
}

const HOLDER = 'Vibench';

export function PermissionPanel({ device, report, asks, disabled, quiet, onOpen, onCheck }: PermissionPanelProps) {
  const summary = report && permissionSummary(report, asks);
  const holder = report?.holder.name ?? HOLDER;
  return GROUPS.map(({ name, about, ids }) => (
    <Group
      key={name}
      name={name}
      about={ids === SUGGESTED ? (summary?.suggested ?? about) : about}
      aside={
        ids === SUGGESTED &&
        report && (
          <LinkButton disabled={disabled} onClick={onCheck}>
            重新检查
          </LinkButton>
        )
      }
    >
      {ids.map((id) => (
        <PermissionRow
          key={id}
          id={id}
          state={summary?.states[id] ?? null}
          device={device}
          holder={holder}
          disabled={disabled}
          first={!quiet && summary?.next === id}
          onOpen={() => onOpen(id)}
        />
      ))}
    </Group>
  ));
}

const MARKS: Record<'off' | 'wait' | 'on' | 'na' | 'unknown', ReactNode> = {
  off: (
    <span className="mark">
      <span className="sg-ring" />
    </span>
  ),
  wait: (
    <span className="mark wait">
      <span className="si si-waiting_user" />
    </span>
  ),
  on: (
    <span className="mark on">
      <Ic name="check" />
    </span>
  ),
  na: (
    <span className="mark">
      <span className="sg-dash" />
    </span>
  ),
  unknown: (
    <span className="mark">
      <Ic name="ask" />
    </span>
  ),
};

interface RowProps {
  id: PermissionId;
  /** null: the device cannot say, the user turns it on by hand. */
  state: PermissionState | null;
  device: string;
  /** Whose name it is kept under, as System Settings lists it. */
  holder: string;
  disabled?: boolean;
  /** It has the page's black button. */
  first?: boolean;
  onOpen: () => void;
}

/** One permission. Its state becomes looks and words only here (setup-guide.md「一项授权的状态」). */
export function PermissionRow({ id, state, device, holder, disabled, first, onOpen }: RowProps) {
  const words = permissionWords(id, holder);
  const path = settingsPath(words.pane);
  const open = (text: string) => (
    <Btn kind={first ? 'go' : ''} disabled={disabled} onClick={onOpen}>
      {text}
    </Btn>
  );
  const row = ({
    mark,
    act,
    tone = '',
    hint,
    done,
    children,
  }: {
    mark: keyof typeof MARKS;
    act?: ReactNode;
    tone?: 'on' | 'wait' | 'muted' | '';
    hint?: string;
    done?: boolean;
    children: ReactNode;
  }) => (
    <div className={`sg-row${done ? ' done' : ''}`} role="group" aria-label={words.name} data-state={state ?? 'manual'}>
      {MARKS[mark]}
      <div className="name">
        {words.name}
        {hint && <small>{hint}</small>}
      </div>
      <div className={`act ${tone}`}>{act}</div>
      {children}
    </div>
  );
  switch (state) {
    case null:
      return row({
        mark: 'off',
        children: (
          <>
            <Facts words={words} />
            <p className="wide sg-after">
              要打开的话，在 {path} 里打开 {holder}。
            </p>
          </>
        ),
      });
    case 'on':
      return row({ mark: 'on', act: '已允许', tone: 'on', done: true, children: <p className="wide">{words.granted}</p> });
    case 'wait':
      return row({
        mark: 'wait',
        act: `等你在「${device}」上${words.asks ? '点「允许」' : '打开'}…`,
        tone: 'wait',
        children: <Waiting id={id} words={words} device={device} holder={holder} path={path} onAgain={onOpen} disabled={disabled} />,
      });
    case 'late':
      return row({
        mark: 'off',
        act: open('再去打开'),
        children: (
          <>
            <Facts words={words} />
            <Note icon="clock">
              等了 2 分钟，还没看到它打开。也可以自己去 {path}，打开 {holder}。
            </Note>
          </>
        ),
      });
    case 'locked':
      return row({
        mark: 'off',
        act: open('去打开'),
        children: (
          <>
            <Facts words={words} />
            <Note icon="alert">「{device}」锁着屏，现在弹框也看不到。先解锁，再点一次。</Note>
          </>
        ),
      });
    case 'denied':
      return row({
        mark: 'off',
        act: open('去设置里打开'),
        children: (
          <>
            <Facts words={words} />
            <Note>之前点过「不允许」，macOS 不会再弹框。要在 {path} 里打开。</Note>
          </>
        ),
      });
    case 'na':
      return row({
        mark: 'na',
        act: '不适用',
        tone: 'muted',
        done: true,
        children: <p className="wide">Vibench 是从终端启动的，连局域网不用单独授权。</p>,
      });
    case 'unknown':
      return row({
        mark: 'unknown',
        hint: '系统不让查开没开',
        act: open(words.asks ? '去点一下' : '去打开'),
        children: <Facts words={words} />,
      });
    case 'asked':
      return row({
        mark: 'unknown',
        act: (
          <LinkButton disabled={disabled} onClick={onOpen}>
            再点一次
          </LinkButton>
        ),
        done: true,
        children: <p className="wide">点过了，系统不让查结果。{words.blind}</p>,
      });
    case 'off':
      return row({ mark: 'off', act: open('去打开'), children: <Facts words={words} /> });
  }
}

/** What it allows, what goes wrong without it, and the price when it has one. */
function Facts({ words }: { words: PermissionWords }) {
  return (
    <dl className="sg-facts wide">
      <dt>打开</dt>
      <dd>{words.on}</dd>
      <dt>不开</dt>
      <dd>{words.off}</dd>
      {words.cost && (
        <>
          <dt>代价</dt>
          <dd className="cost">{words.cost}</dd>
        </>
      )}
    </dl>
  );
}

/** What to do on the Mac now, with a drawing of what is seen there. */
function Waiting({
  id,
  words,
  device,
  holder,
  path,
  disabled,
  onAgain,
}: {
  id: PermissionId;
  words: PermissionWords;
  device: string;
  holder: string;
  path: string;
  disabled?: boolean;
  onAgain: () => void;
}) {
  return (
    <div className="sg-wait wide">
      <div>
        {words.asks ? (
          <>
            <p>
              {id === 'automation' ? (
                <>
                  「{device}」上会先后弹出两个框，控制访达和 System Events，都点<b>「允许」</b>。
                </>
              ) : (
                <>
                  「{device}」上弹出了一个框，点<b>「允许」</b>。
                </>
              )}
            </p>
            <p>
              没看到框？在 {path} 里打开 {holder}。
            </p>
          </>
        ) : (
          <>
            <p>
              在「{device}」的系统设置里，打开 <b>{holder}</b> 旁边的开关。
              {words.blind ? '系统不让查这一项，打开后回来接着做就行。' : '打开后这里几秒内会变成「已允许」。'}
            </p>
            {id === 'screen_recording' && (
              <p>
                接着 macOS 会再弹一个框，说 {holder} 要「绕过系统私有的窗口选择器」。它说的是同一件事，点「允许」。
              </p>
            )}
            <p>
              没看到？自己去 {path}。
              <LinkButton disabled={disabled} onClick={onAgain}>
                再打开一次
              </LinkButton>
            </p>
          </>
        )}
      </div>
      {words.asks ? <Dialog text={words.asks} letter={holder} /> : <SettingsWindow pane={words.pane} holder={holder} />}
    </div>
  );
}

const letterOf = (name: string) => Array.from(name)[0]?.toUpperCase();

function SettingsWindow({ pane, holder }: { pane: string; holder: string }) {
  return (
    <div className="sg-mac" aria-hidden="true">
      <header>
        <i />
        <i />
        <i />
        <span>{pane}</span>
      </header>
      <div className="line">
        <span className="app" />
        {holder === '终端' ? '其他 App' : '终端'}
        <span className="tgl" />
      </div>
      <div className="line us">
        <span className="app">{letterOf(holder)}</span>
        {holder}
        <span className="tgl" />
      </div>
    </div>
  );
}

function Dialog({ text, letter }: { text: string; letter: string }) {
  return (
    <div className="sg-mac prompt" aria-hidden="true">
      <span className="app">{letterOf(letter)}</span>
      <b>{text}</b>
      <div className="btns">
        <span>不允许</span>
        <span className="hit">允许</span>
      </div>
    </div>
  );
}
