import type { ReactNode } from 'react';
import type { DevicePermissionReport, DevicePermissionRequestMode } from '@/lib/api/types.ts';
import {
  GROUPS,
  type PermissionAsks,
  type PermissionId,
  type PermissionRequestError,
  type PermissionState,
  type PermissionWords,
  permissionSummary,
  permissionWords,
  settingsPath,
  SUGGESTED,
} from '@/lib/permissions.ts';
import { Ic } from '../coordinator/parts.tsx';
import { Btn, Cmd, Group, LinkButton, Note } from '../setup-guide/parts.tsx';
import '../setup-guide/setup-guide.css';

// The permissions of macOS, a row each, in 设置向导 and on the device page. Display only: whoever renders it
// asks the device, opens System Settings on it and looks again while one is waited for
// (kb/plans/2026-12-17-onboarding/permissions.md). Under `.crd .sg` or `.crd.sg-embed`.

export interface PermissionPanelProps {
  /** The device's name, as the user sees it. */
  device: string;
  /** What the device said last; null when never checked yet. */
  report: DevicePermissionReport | null;
  asks: PermissionAsks;
  /** The device is away, or buttons should be disabled. */
  disabled?: boolean;
  /** Something above the rows comes first (or on the device page), so none of them has the black button. */
  quiet?: boolean;
  /** True while a manual re-check is in flight. */
  checking?: boolean;
  /** Error from the last manual re-check, if any. */
  checkError?: Error | null;
  onOpen: (id: PermissionId, mode?: DevicePermissionRequestMode) => void;
  onCheck: () => void;
}

const HOLDER = 'Vibench';

export function PermissionPanel({
  device,
  report,
  asks,
  disabled,
  quiet,
  checking,
  checkError,
  onOpen,
  onCheck,
}: PermissionPanelProps) {
  const summary = report && permissionSummary(report, asks);
  const holder = report?.holder.name || HOLDER;
  const holderPath = report?.holder.path ?? '';
  return (
    <>
      {checkError && (
        <Note icon="alert" red>
          没能重新检查：{checkError.message}
        </Note>
      )}
      {GROUPS.map(({ name, about, ids }) => (
        <Group
          key={name}
          name={name}
          about={ids === SUGGESTED ? (summary?.suggested ?? about) : about}
          aside={
            ids === SUGGESTED &&
            (report || !disabled) && (
              <LinkButton disabled={disabled || checking} onClick={onCheck}>
                {checking ? '正在检查…' : report ? '重新检查' : '立即检查'}
              </LinkButton>
            )
          }
        >
          {ids.map((id) => (
            <PermissionRow
              key={id}
              id={id}
              state={summary?.states[id] ?? null}
              blind={summary?.blind.includes(id)}
              noDialog={summary?.noDialog}
              device={device}
              holder={holder}
              holderPath={holderPath}
              disabled={disabled || asks.requesting === id}
              first={!quiet && summary?.next === id}
              screenFollowUp={id === 'screen_recording' && asks.screenFollowUp}
              requestError={asks.error?.id === id ? asks.error : null}
              onOpen={(mode) => onOpen(id, mode)}
            />
          ))}
        </Group>
      ))}
    </>
  );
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
  /** null: the device has not reported yet, the user turns it on by hand. */
  state: PermissionState | null;
  /** macOS does not let anyone look it up on this Mac. */
  blind?: boolean;
  /** The one waited for was refused before: macOS shows no dialog again, only its switch is there. */
  noDialog?: boolean;
  device: string;
  /** Whose name it is kept under, as System Settings lists it. */
  holder: string;
  /** Full path of the holder app/binary, for '+' and ⇧⌘G instructions. */
  holderPath?: string;
  disabled?: boolean;
  /** It has the page's black button. */
  first?: boolean;
  /** Screen recording just became granted while waiting; show the bypass-picker reminder. */
  screenFollowUp?: boolean;
  /** Error from the last request on this row, if any. */
  requestError?: PermissionRequestError | null;
  onOpen: (mode?: DevicePermissionRequestMode) => void;
}

/** One permission. Its state becomes looks and words only here (setup-guide.md「一项授权的状态」). */
export function PermissionRow({
  id,
  state,
  blind,
  noDialog,
  device,
  holder,
  holderPath = '',
  disabled,
  first,
  screenFollowUp,
  requestError,
  onOpen,
}: RowProps) {
  const words = permissionWords(id, holder);
  const path = settingsPath(words.pane);
  const open = (text: string, mode?: DevicePermissionRequestMode) => (
    <Btn kind={first ? 'go' : ''} disabled={disabled} onClick={() => onOpen(mode)}>
      {text}
    </Btn>
  );
  const errorNote = requestError && (
    <Note icon="alert" red>
      {requestError.uncertain
        ? `没收到「${device}」的回复，系统授权窗口可能已经打开。先处理它，再点「重新检查」。`
        : `没能打开：${requestError.message}`}
    </Note>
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
      {state !== 'on' && state !== 'na' && errorNote}
    </div>
  );
  const dialog = noDialog ? undefined : words.asks;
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
      return row({
        mark: 'on',
        act: '已允许',
        tone: 'on',
        done: true,
        children: (
          <>
            <p className="wide">{words.granted}</p>
            {screenFollowUp && (
              <Note>「{device}」上可能弹出「绕过窗口选择器」的框，点「允许」（Allow）。</Note>
            )}
          </>
        ),
      });
    case 'wait':
      return row({
        mark: 'wait',
        act: `等你在「${device}」上${dialog ? '点「允许」' : '打开'}…`,
        tone: 'wait',
        children: (
          <Waiting
            id={id}
            words={words}
            device={device}
            holder={holder}
            holderPath={holderPath}
            path={path}
            dialog={dialog}
            onOpen={onOpen}
            disabled={disabled}
          />
        ),
      });
    case 'late':
      return row({
        mark: 'off',
        act: open('再去打开'),
        children: (
          <>
            <Facts words={words} />
            <Note icon="clock">
              等了 2 分钟，还没看到它打开。「{device}」上可能还开着系统授权窗口。先处理它，再点「重新检查」。也可以自己去{' '}
              {path}，打开 {holder}。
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
    case 'unavailable':
      return row({
        mark: blind ? 'unknown' : 'off',
        hint: blind ? '系统不让查开没开' : undefined,
        act: open(blind ? '去点一下' : '去打开'),
        children: (
          <>
            <Facts words={words} />
            <Note icon="alert">「{device}」现在没连局域网，连上后再点。</Note>
          </>
        ),
      });
    case 'denied':
      return row({
        mark: 'off',
        act: open('去设置里打开', 'settings'),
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
        act: words.addByPath ? (
          <LinkButton disabled={disabled} onClick={() => onOpen('settings')}>
            再打开一次
          </LinkButton>
        ) : (
          <>
            <LinkButton disabled={disabled} onClick={() => onOpen()}>
              再点一次
            </LinkButton>
            <LinkButton disabled={disabled} onClick={() => onOpen('settings')}>
              打开系统设置
            </LinkButton>
          </>
        ),
        done: true,
        children: (
          <>
            <p className="wide">{words.blind?.(device) ?? '点过了，系统不让查结果。'}</p>
            {words.addByPath && holderPath && <Cmd text={holderPath} />}
          </>
        ),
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
  holderPath,
  path,
  dialog,
  disabled,
  onOpen,
}: {
  id: PermissionId;
  words: PermissionWords;
  device: string;
  holder: string;
  holderPath: string;
  path: string;
  /** What the system's dialog asks; undefined when no dialog comes, only the switch in System Settings. */
  dialog?: string;
  disabled?: boolean;
  onOpen: (mode?: DevicePermissionRequestMode) => void;
}) {
  return (
    <div className="sg-wait wide">
      <div>
        {words.addByPath ? (
          <>
            <p>
              列表里通常没有 <b>{holder}</b>。点列表下面的「+」，按 ⇧⌘G 粘贴下面路径，选中 <b>{holder}</b>{' '}
              后打开开关；也可以把访达里已经选中的 <b>{holder}</b> 直接拖进列表。打开后这里几秒内会变成「已允许」。
            </p>
            {holderPath && <Cmd text={holderPath} />}
            <p>
              没看到？自己去 {path}。{' '}
              <LinkButton disabled={disabled} onClick={() => onOpen('settings')}>
                再打开一次
              </LinkButton>
            </p>
          </>
        ) : dialog ? (
          <>
            <p>
              {id === 'automation' ? (
                <>
                  「{device}」上会先后弹出两个框，控制访达和 System Events，都点<b>「允许」</b>。
                </>
              ) : (
                <>
                  「{device}」上弹出了一个框，点<b>「允许」</b>。点完这里几秒内会变成「已允许」。
                </>
              )}
            </p>
            <p>
              没看到框？
              <LinkButton disabled={disabled} onClick={() => onOpen('settings')}>
                打开系统设置
              </LinkButton>
              （{path}）
            </p>
          </>
        ) : (
          <>
            <p>
              在「{device}」的系统设置里，打开 <b>{holder}</b>{' '}
              {words.switches ? `下面${words.switches.join('和 ')} 的开关` : '旁边的开关'}
              。打开后这里几秒内会变成「已允许」。
            </p>
            {id === 'screen_recording' && (
              <p>
                接着 macOS 会再弹一个框，说 {holder} 要「绕过系统私有的窗口选择器」。它说的是同一件事，点「允许」。如果系统提示退出并重新打开，已有运行中的会话时先选「稍后」。
              </p>
            )}
            <p>
              {words.asks ? '没看到？' : '没看到框？'}
              <LinkButton disabled={disabled} onClick={() => onOpen('settings')}>
                打开系统设置
              </LinkButton>
              ，或自己去 {path}。
            </p>
          </>
        )}
      </div>
      <figure className="sg-fig">
        <figcaption>
          {dialog
            ? `示意图。真的框在「${device}」的屏幕上，这里点不了。`
            : `示意图。开关在「${device}」的系统设置里，这里点不了。`}
        </figcaption>
        {dialog ? (
          <Dialog text={dialog} letter={holder} />
        ) : (
          <SettingsWindow pane={words.pane} holder={holder} switches={words.switches} />
        )}
      </figure>
    </div>
  );
}

const letterOf = (name: string) => Array.from(name)[0]?.toUpperCase();

function SettingsWindow({
  pane,
  holder,
  switches,
}: {
  pane: string;
  holder: string;
  switches?: PermissionWords['switches'];
}) {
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
        {!switches && <span className="tgl" />}
      </div>
      <div className="line us">
        <span className="app">{letterOf(holder)}</span>
        {holder}
        {!switches && <span className="tgl" />}
      </div>
      {switches?.map((name) => (
        <div key={name} className="line us sub">
          {name}
          <span className="tgl" />
        </div>
      ))}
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
