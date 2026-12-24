import { ChevronDown, Copy, ExternalLink, FileText, Info, Mail, RefreshCw, X } from 'lucide-react';
import { createContext, type ReactNode, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react';
import { copyText } from '@/lib/copy-text.ts';
import { incidents, privateSummary, type Snapshot } from '@/lib/diagnostics.ts';
import './feedback.css';

const address = 'vibench-support@intake.llc';
const issues = 'https://github.com/reorx/vibench/issues';
const policy = 'https://github.com/reorx/vibench/security/policy';
const external = { target: '_blank', rel: 'noreferrer noopener', referrerPolicy: 'no-referrer' } as const;
const defaults = { base: true, work: false, events: false };
type Read = () => Snapshot;
type Open = (read: Read) => () => void;
const Feedback = createContext<Open>(() => () => {});
export const useFeedback = () => useContext(Feedback);

// Above the router and connection gates, so automatic recovery doesn't discard the preview.
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [current, set] = useState<{ initial: Snapshot; read: Read; token: symbol }>();
  const close = useCallback(() => set(undefined), []);
  useLayoutEffect(() => incidents.onReset(close), [close]);
  const open = useCallback((read: Read) => {
    const token = Symbol();
    set({ initial: read(), read, token });
    return () => set((active) => (active?.token === token ? undefined : active));
  }, []);
  return (
    <Feedback value={open}>
      {children}
      {current && <Preview {...current} close={close} />}
    </Feedback>
  );
}

export function FeedbackLink({ read, className = '' }: { read: Read; className?: string }) {
  const open = useFeedback();
  return (
    <button
      type="button"
      className={'min-h-9 text-sm underline underline-offset-4 ' + className}
      onClick={() => open(read)}
    >
      反馈问题
    </button>
  );
}

function select(node: HTMLElement | null) {
  if (!node) return;
  node.scrollIntoView({ block: 'nearest' });
  const range = document.createRange();
  range.selectNodeContents(node);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

// Remember the risk across dismissals, never the text or the contents of the clipboard.
let privateCopy = false;

function Preview({ initial, read, close }: { initial: Snapshot; read: Read; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const payload = useRef<HTMLPreElement>(null);
  const recipient = useRef<HTMLElement>(null);
  const [snapshot, freeze] = useState(initial);
  const [mail, setMail] = useState(false);
  const [special, show] = useState<'security' | 'relay'>();
  const [selected, choose] = useState(defaults);
  const [message, say] = useState('');
  const [copying, busy] = useState(false);
  const text = mail ? privateSummary(snapshot, selected) : snapshot.issue;
  const options = (key: keyof typeof defaults, label: string, hint: string, disabled = false) => (
    <label>
      <input
        type="checkbox"
        disabled={disabled || copying}
        checked={!disabled && selected[key]}
        onChange={(event) => {
          choose({ ...selected, [key]: event.target.checked });
          say(privateCopy ? '预览已变化。请重新复制，粘贴后再核对。' : '');
        }}
      />
      <span>
        {label}
        <small>{hint}</small>
      </span>
    </label>
  );

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  useLayoutEffect(() => {
    body.current!.scrollTop = 0;
    dialog.current!.focus({ preventScroll: true });
    say('');
  }, [mail, special]);

  async function copy(to: 'address' | 'text') {
    const dest = to === 'address' ? recipient.current : payload.current;
    busy(true);
    if (mail && to === 'text') privateCopy = true;
    try {
      await copyText(to === 'address' ? address : text);
      privateCopy = mail && to === 'text';
      say(to === 'address' ? '已复制邮箱地址。要粘贴摘要，请重新复制摘要。' : '已复制，还没有发送');
    } catch {
      if (dest?.isConnected) select(dest);
      say('无法自动复制。请手动复制选中的内容。');
    } finally {
      busy(false);
    }
  }

  const count = snapshot.events.length;
  const warning = !special && !mail && privateCopy;
  const hint = warning
    ? '剪贴板里可能还有私下摘要。请先复制公开模板，粘贴后再检查。'
    : mail || special
      ? '请核对收件人和粘贴内容，邮件不保证保密。'
      : '只有你在 GitHub 提交后，内容才会公开。';
  const to = (
    <div className="fb-row fb-to">
      收件人 <strong ref={recipient}>{address}</strong>
      <button disabled={copying} onClick={() => void copy('address')}>
        <Copy />
        复制地址
      </button>
    </div>
  );
  const blank = (
    <a {...external} href={'mailto:' + address}>
      <ExternalLink />
      打开空白邮件
    </a>
  );
  const title = special === 'security' ? '报告安全漏洞' : special === 'relay' ? '核对中转资格' : '反馈问题';
  return (
    <dialog
      className="fb"
      ref={dialog}
      aria-label={title}
      tabIndex={-1}
      onCancel={close}
      onClick={(event) => {
        if (event.target === dialog.current) close();
      }}
    >
      <div className="fb-panel">
        <header>
          <div className="fb-row">
            <h2>{title}</h2>
            {!special && mail && (
              <button
                disabled={copying}
                onClick={() => {
                  const next = read();
                  freeze(next);
                  if (!next.events.length) choose({ ...selected, events: false });
                  say('已重新生成。请核对预览后再复制。');
                }}
              >
                <RefreshCw />
                重新生成
              </button>
            )}
            <button aria-label="关闭反馈" onClick={close}>
              <X size={19} />
            </button>
          </div>
          {!special && (
            <div className="fb-tabs">
              <button
                disabled={copying}
                aria-pressed={!mail}
                onClick={() => {
                  setMail(false);
                  choose(defaults);
                }}
              >
                <FileText />
                GitHub 公开反馈
              </button>
              <button disabled={copying} aria-pressed={mail} onClick={() => setMail(true)}>
                <Mail />
                邮件私下排查
              </button>
            </div>
          )}
        </header>
        <div className="fb-body" ref={body}>
          {special ? (
            <>
              <button disabled={copying} onClick={() => show(undefined)}>
                ‹ 返回反馈问题
              </button>
              {to}
              {special === 'security' ? (
                <>
                  <h3>请勿公开提交漏洞</h3>
                  <p>请通过邮件说明漏洞、可能的影响、复现步骤及受影响的版本。请给维护者时间核实和修复。</p>
                  <a {...external} href={policy}>
                    查看安全政策 <ExternalLink />
                  </a>
                </>
              ) : (
                <>
                  <h3>请用申请时的邮箱联系维护者</h3>
                  <p>
                    如果加入结果未确认，先回到 Mac 的加入页面点「检查本机状态」。仍不确定就写信说明情况，不要重复提交。
                  </p>
                </>
              )}
              <p className="fb-warn">请勿附上准入码、配对链接、二维码、验证码或其他凭据。</p>
            </>
          ) : (
            <>
              {mail ? (
                <>
                  {to}
                  <small>只复制下方预览。关闭后丢弃，不含对话、代码或原始日志。</small>
                  <div className="fb-options">
                    {options(
                      'base',
                      '版本和连接',
                      snapshot.signed ? '当前网页 · 连接方式、断线与请求结果' : '仅限本页已有信息，不会再联系主机',
                    )}
                    {options(
                      'events',
                      '最近异常' + (count ? ' · ' + count + ' 条' : ''),
                      !snapshot.signed
                        ? '尚未登录，未记录异常'
                        : count
                          ? '本标签页近 10 分钟，最多 20 条，刷新清空'
                          : '本标签页近 10 分钟未记录到异常',
                      !count,
                    )}
                    {snapshot.work &&
                      options(
                        'work',
                        '这个 Coordinator 的工作状态',
                        (snapshot.prior ? '断线前最后看到 · ' : '') + '运行状态、Worker 计数和 Agent 种类',
                      )}
                  </div>
                </>
              ) : (
                <p>复制模板，到 GitHub 新建 Issue，粘贴后补上复现步骤。不方便公开，或要提供诊断信息，请选邮件。</p>
              )}
              <div className="fb-sheet">
                <div className="fb-row">
                  {mail ? <Mail /> : <FileText />}
                  <span>{mail ? '私下摘要' : '公开模板'} · 复制全文</span>
                  <button onClick={() => payload.current?.scrollIntoView({ block: 'end' })}>
                    共 {text.split('\n').length} 行<ChevronDown />
                  </button>
                  <button onClick={() => select(payload.current)}>全选</button>
                </div>
                <pre
                  tabIndex={0}
                  ref={payload}
                  aria-label="复制范围"
                  onCopy={() => {
                    if (mail) privateCopy = true;
                  }}
                >
                  {text}
                </pre>
              </div>
              {mail ? (
                <>
                  <small>请另写发生时间、时区和当时的操作，可附公开 Issue 链接。也可以只写现象。</small>
                  <details>
                    <summary>需要 Mac 上的诊断信息？</summary>
                    <small>
                      在 Mac 终端运行 <code>vibench diagnostics</code>。需要最近的主机事件时，加上 <code>--events</code>
                      。检查后只复制两条标记之间的内容，和网页摘要贴在同一封邮件里。
                    </small>
                  </details>
                </>
              ) : (
                <p className="fb-warn">请隐去项目名和真实消息，不要贴诊断摘要、终端输出或未遮挡的截图。</p>
              )}
              <div className="fb-row">
                <button disabled={copying} onClick={() => show('security')}>
                  报告安全漏洞
                </button>
                <button disabled={copying} onClick={() => show('relay')}>
                  中转资格问题
                </button>
              </div>
            </>
          )}
        </div>
        <footer>
          <small role="status" className={warning ? 'fb-risk' : ''}>
            <Info />
            {message || hint}
          </small>
          <div className="fb-actions">
            {special ? (
              <>
                <button onClick={close}>返回原页面</button>
                {blank}
              </>
            ) : (
              <>
                {mail ? (
                  blank
                ) : (
                  <a {...external} href={issues}>
                    <ExternalLink />
                    打开 GitHub Issues
                  </a>
                )}
                <button disabled={copying} onClick={() => void copy('text')}>
                  <Copy />
                  {mail ? '复制诊断摘要' : '复制公开模板'}
                </button>
              </>
            )}
          </div>
        </footer>
      </div>
    </dialog>
  );
}
