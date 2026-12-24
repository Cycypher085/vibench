import { cn } from 'cn';
import { ChevronDown } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useDevices, useIssue, useProjects } from '@/app/queries.ts';
import { CautionBox } from '@/components/panel.tsx';
import { latestName } from '@/lib/agent-picker.ts';
import type { Session } from '@/lib/api/types.ts';
import { claudeRuntimeSummary } from '@/lib/claude-runtime.ts';
import { providerLabel } from '@/lib/claude-provider.ts';
import { shortDeviceId } from '@/lib/devices.ts';
import { agentLabel } from './AgentSelector.tsx';
import { ClaudeAuthObservation } from './ClaudeAuthObservation.tsx';

/**
 * What the session was started with: the agent, model and effort as configured and as observed, a
 * Claude session's runtime (运行方式, the snapshot it keeps; 运行方式未记录 for one from before), and
 * where it runs and the original system instructions.
 * agent on its line: when the session began, at the top of the Workbench's session pane.
 */
export function SessionConfiguration({ session, lead }: { session: Session; lead?: ReactNode }) {
  // Opened as opus, with the device's models not known: the version it runs is no change.
  const named = session.model && latestName({ agent: session.agent, model: session.model });
  const different = session.model && session.observedModel && session.model !== session.observedModel && !named;
  return (
    <div className="space-y-2 py-2 text-[0.8125rem] wrap-anywhere" aria-label="会话配置">
      <p>
        {lead}
        <strong>{session.agent === 'claude' ? providerLabel(session.provider) : agentLabel(session.agent)}</strong> ·{' '}
        {named || (session.model ?? '模型未知')} · Effort {session.effort ?? '未知'}
      </p>
      {different ? (
        <CautionBox>
          模型已变化：请求 {session.model}，实际观测 {session.observedModel}。会话仍在继续。
        </CautionBox>
      ) : (
        <p className="text-muted-foreground">实际观测：{session.observedModel ?? '尚未报告模型'}</p>
      )}
      {session.agent === 'claude' && (
        <ClaudeAuthObservation authSource={session.authSource} authMismatch={session.authMismatch} />
      )}
      {session.agent === 'claude' && (
        <p data-claude-runtime>
          {session.claudeRuntime ? (
            <>
              <span className="text-muted-foreground">运行方式：</span>
              {claudeRuntimeSummary(session.claudeRuntime)}
            </>
          ) : (
            <span className="text-muted-foreground">运行方式未记录</span>
          )}
        </p>
      )}
      <SessionDevice session={session} />
      {session.sessionNote && (
        <div>
          <SystemAppend name="会话说明" text={session.sessionNote} />
        </div>
      )}
    </div>
  );
}

function SessionDevice({ session }: { session: Session }) {
  const devices = useDevices().data;
  // The pages showing a session have read its issue already.
  const issue = useIssue(session.issueId).data;
  const masterId = useProjects().data?.find((project) => project.id === issue?.projectId)?.deviceId;
  const { deviceId, systemAppend } = session;
  const legacy = masterId && deviceId !== masterId;
  const named = legacy || (devices?.length ?? 0) > 1;
  if (!named && !systemAppend) return null;
  const device = devices?.find((held) => held.id === deviceId);
  return (
    <div>
      {named && (
        <p>
          <span className="text-muted-foreground">运行在 </span>
          {device ? (
            <strong>{device.name}</strong>
          ) : (
            <span className="font-mono text-xs">#{shortDeviceId(deviceId)}</span>
          )}
          {legacy && <span className="text-muted-foreground">（旧会话，仅供查看）</span>}
          {!device && devices && <span className="text-muted-foreground"> · 已不在设备列表里</span>}
        </p>
      )}
      {systemAppend && issue && <SystemAppend name={legacy ? '原会话说明' : 'worktree 说明'} text={systemAppend} />}
    </div>
  );
}

/** The note the server appended to the agent's system instructions, by its name, opened on request. */
function SystemAppend({ name, text }: { name: string; text: string }) {
  const [open, setOpen] = useState(false);
  // A space before a Latin word, as everywhere in the UI: 收起原会话说明, 收起 worktree 说明.
  const fold = `收起${/^[A-Za-z]/.test(name) ? ' ' : ''}${name}`;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="-mx-1.5 mt-0.5 flex h-9 items-center gap-1 rounded-sm px-1.5 font-semibold text-muted-foreground transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
      >
        {open ? fold : name}
        <ChevronDown aria-hidden className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="mt-1 space-y-1.5">
          <p className="text-muted-foreground">Vibench 追加在 Agent 系统说明里的原文，不是发给它的消息：</p>
          <pre
            aria-label={`${name}原文`}
            className="max-h-80 overflow-auto rounded-sm border border-input bg-secondary p-2.5 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap"
          >
            {text}
          </pre>
        </div>
      )}
    </>
  );
}
