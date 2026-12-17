import { useId, useRef, useState } from 'react';
import { useClaudeApiCredentials } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import { ApiFault, CautionBox, FaultBox, Plate } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { NotVerified, usePasskeyVerification } from '@/features/account/PasskeyVerifySheet.tsx';
import { ApiError, OutcomeUnknownError } from '@/lib/api/client.ts';
import { formatFull } from '@/lib/format.ts';
import { PasskeyVerificationDeclined, withPasskeyVerification } from '@/lib/passkey-verification.ts';

type Operation = 'save' | 'clear' | 'test';
type Feedback = { kind: 'ok' | 'error' | 'declined'; text: string };

const ACTION = { save: '保存 API Key', clear: '清除 API Key', test: '测试 API Key' };
const CANCELLED = { save: '没有保存 API Key', clear: '没有清除 API Key', test: '没有测试 API Key' };
const TEST_ERRORS: Record<string, string> = {
  invalid_key: 'API Key 无效或已撤销。',
  balance_low: 'Claude API 余额不足。',
  network: '主机连不上 Anthropic，请检查网络或代理。',
  upstream: 'Anthropic 暂时无法完成测试，请稍后再试。',
};

export function ClaudeApiCredentialsCard() {
  const id = useId();
  const credentials = useClaudeApiCredentials();
  const stored = credentials.data;
  const input = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [entered, setEntered] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [running, setRunning] = useState<Operation>();
  const [feedback, setFeedback] = useState<Feedback>();
  const verification = usePasskeyVerification(running ? ACTION[running] : '确认 Claude API 凭证操作');

  const closeEditor = () => {
    if (input.current) input.current.value = '';
    setEntered(false);
    setEditing(false);
  };

  async function operate(action: Operation, candidate = false) {
    if (running) return;
    // The candidate lives in the password field and this operation, including a user-confirmed retry.
    const apiKey = action === 'save' || candidate ? (input.current?.value ?? '') : undefined;
    if (apiKey !== undefined && !/^[!-~]{1,1024}$/.test(apiKey)) {
      setFeedback({ kind: 'error', text: '请输入 1 到 1024 个可见 ASCII 字符，不能含空格或换行。' });
      return;
    }
    setRunning(action);
    setFeedback(undefined);
    try {
      if (action === 'save' && apiKey !== undefined) {
        await withPasskeyVerification(() => api.saveClaudeApiCredentials({ apiKey }), verification.confirm);
        closeEditor();
        await sync.refreshClaudeApiCredentials();
        setFeedback({ kind: 'ok', text: 'API Key 已保存。' });
      } else if (action === 'clear') {
        await withPasskeyVerification(api.clearClaudeApiCredentials, verification.confirm);
        await sync.refreshClaudeApiCredentials();
        setFeedback({ kind: 'ok', text: 'API Key 已清除。' });
      } else {
        const result =
          apiKey === undefined
            ? await api.testClaudeApiCredentials()
            : await withPasskeyVerification(() => api.testClaudeApiCredentials({ apiKey }), verification.confirm);
        if (apiKey === undefined && result.ok) await sync.refreshClaudeApiCredentials();
        setFeedback(
          result.ok
            ? { kind: 'ok', text: 'API Key 可用。' }
            : { kind: 'error', text: TEST_ERRORS[result.error?.code ?? 'upstream'] ?? TEST_ERRORS.upstream! },
        );
      }
    } catch (error) {
      if (error instanceof PasskeyVerificationDeclined) {
        setFeedback({ kind: 'declined', text: CANCELLED[action] });
      } else {
        if (error instanceof OutcomeUnknownError && action !== 'test') await sync.refreshClaudeApiCredentials();
        setFeedback({ kind: 'error', text: credentialError(error, action) });
      }
    } finally {
      setRunning(undefined);
      if (action === 'clear') setClearing(false);
    }
  }

  return (
    <section aria-labelledby={id} className="space-y-3 rounded-lg border border-panel-edge bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={id} className="mr-auto font-bold">
          Claude API 凭证
        </h2>
        {stored && (
          <Plate tone={stored.unreadable ? 'amber' : stored.configured ? 'ink' : 'faint'}>
            {stored.unreadable ? '需要重新配置' : stored.configured ? '已配置' : '未配置'}
          </Plate>
        )}
      </div>
      {!stored &&
        (credentials.error ? (
          <ApiFault error={credentials.error} title="读不到 Claude API 凭证" />
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            正在读取凭证…
          </p>
        ))}
      {stored?.configured && (
        <p className="flex flex-wrap items-baseline gap-x-3 text-sm">
          <code>{stored.keyPreview ?? '…'}</code>
          {stored.updatedAt && (
            <time className="text-xs text-muted-foreground" dateTime={stored.updatedAt}>
              更新于 {formatFull(stored.updatedAt)}
            </time>
          )}
        </p>
      )}
      {stored?.unreadable && <CautionBox>主机无法读取已保存的 Key，请重新录入。</CautionBox>}
      {stored?.balanceLowAt && <CautionBox>最近一次 API 请求余额不足（{formatFull(stored.balanceLowAt)}）</CautionBox>}
      {stored &&
        (editing ? (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void operate('save');
            }}
          >
            <Label htmlFor={`${id}-key`}>API Key</Label>
            <Input
              id={`${id}-key`}
              ref={input}
              type="password"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={1024}
              disabled={Boolean(running)}
              onChange={(event) => {
                setEntered(event.target.value.length > 0);
                setFeedback(undefined);
              }}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={Boolean(running) || !entered}
                onClick={() => void operate('test', true)}
              >
                测试待保存的 Key
              </Button>
              <Button type="submit" disabled={Boolean(running) || !entered}>
                保存
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={Boolean(running)}
                onClick={() => {
                  closeEditor();
                  setFeedback(undefined);
                }}
              >
                取消
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={Boolean(running)}
              onClick={() => {
                setEditing(true);
                setFeedback(undefined);
              }}
            >
              {stored.configured ? '更换' : '配置 API Key'}
            </Button>
            {stored.configured && (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={Boolean(running) || stored.unreadable}
                  onClick={() => void operate('test')}
                >
                  测试已保存的 Key
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={Boolean(running)}
                  onClick={() => {
                    setFeedback(undefined);
                    setClearing(true);
                  }}
                >
                  清除
                </Button>
              </>
            )}
          </div>
        ))}
      {running && (
        <p role="status" className="text-sm text-muted-foreground">
          正在{ACTION[running]}…
        </p>
      )}
      {feedback?.kind === 'declined' && <NotVerified what={feedback.text} />}
      {feedback?.kind === 'error' && <FaultBox title={feedback.text} />}
      {feedback?.kind === 'ok' && (
        <p role="status" className="text-sm">
          {feedback.text}
        </p>
      )}
      {clearing && (
        <Sheet
          open
          onOpenChange={(open) => {
            if (!open && !running) setClearing(false);
          }}
        >
          <SheetContent>
            <SheetHeader>
              <SheetTitle>清除 Claude API Key</SheetTitle>
            </SheetHeader>
            <SheetDescription className="px-4">
              清除后，Claude API 会话无法启动、重试或恢复，直到重新配置 Key。已保存的 Provider 选择仍会保留。
            </SheetDescription>
            <div className="grid grid-cols-[1fr_1.4fr] gap-2 p-4">
              <Button type="button" variant="secondary" disabled={Boolean(running)} onClick={() => setClearing(false)}>
                取消
              </Button>
              <Button type="button" disabled={Boolean(running)} onClick={() => void operate('clear')}>
                清除 API Key
              </Button>
            </div>
          </SheetContent>
        </Sheet>
      )}
      {verification.sheet}
    </section>
  );
}

function credentialError(error: unknown, action: Operation): string {
  if (error instanceof OutcomeUnknownError) return `${ACTION[action]}的结果未确认，请查看当前凭证状态。`;
  if (error instanceof ApiError) {
    if (error.code === 'claude_api_key_missing') return '没有可用的 API Key，请重新配置。';
    if (error.code === 'network_error') return '连不上主机，请检查连接后再试。';
  }
  return `${ACTION[action]}失败，请稍后再试。`;
}
