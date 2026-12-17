import { useMutation, useQuery } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { api, webauthn } from '@/app/runtime.ts';
import { ApiFault, CautionBox, FaultBox } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { ApiError } from '@/lib/api/client.ts';
import type { WebAuthnJSON } from '@/lib/api/types.ts';
import { queryKeys } from '@/lib/query-keys.ts';
import { verifyProblem } from '@/lib/passkey-verification.ts';

/** Read again before the host's five minutes run out, so a press always has options that still hold. */
const OPTIONS_FRESH_MS = 4 * 60_000;
let openings = 0;

/**
 * Asking the user for one passkey verification before a sensitive operation on the hosted page
 * (lib/passkey-verification.ts's withPasskeyVerification; kb/docs/server-api.md「敏感操作与补验」). `confirm` opens a
 * bottom sheet and resolves true once the host took the verification, false when the user closed it
 * (or the page went away meanwhile); the component renders `sheet` where it can stack, inside its own
 * sheet when the operation started from one. `action` names the operation in the sheet's sentence.
 */
export function usePasskeyVerification(action: string): { confirm: () => Promise<boolean>; sheet: ReactNode } {
  const [asking, setAsking] = useState<{ answer: (verified: boolean) => void }>();
  const confirm = useCallback(() => new Promise<boolean>((resolve) => setAsking({ answer: resolve })), []);
  // Left while asking: the operation ends as not done instead of waiting for ever.
  useEffect(() => () => asking?.answer(false), [asking]);
  const sheet = asking ? (
    <PasskeyVerifySheet
      action={action}
      onDone={(verified) => {
        asking.answer(verified);
        setAsking(undefined);
      }}
    />
  ) : null;
  return { confirm, sheet };
}

/**
 * The confirmation: what is about to happen and a button for the system's passkey sheet. The options
 * are read as it opens, so the press itself calls the sheet: iOS Safari may open it only inside a user
 * gesture, and the gesture of the press that started the operation is long gone once the host
 * answered 403 (a guess not yet tried on a device: private archive: 2026-11-03-hosted-relay-login-server.md
 * 「给 T23」). 取消 in the system's sheet leaves this one as it was; a refused or lost verification gets
 * new options.
 */
function PasskeyVerifySheet({ action, onDone }: { action: string; onDone: (verified: boolean) => void }) {
  const [opening] = useState(() => ++openings);
  const options = useQuery({
    queryKey: queryKeys.verifyOptions(opening),
    queryFn: () => api.passkeyVerifyOptions(),
    staleTime: Infinity,
    gcTime: 0,
    refetchInterval: OPTIONS_FRESH_MS,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const verify = useMutation({
    mutationFn: (response: Promise<WebAuthnJSON>) => response.then((answer) => api.passkeyVerify(answer)),
    retry: false,
    onSuccess: () => onDone(true),
    onError: (error) => {
      if ('newOptions' in verifyProblem(error)) void options.refetch();
    },
  });

  const press = () => {
    if (!options.data) return;
    const response = webauthn.authenticate(options.data);
    // Its failure is the mutation's to show.
    response.catch(() => undefined);
    verify.mutate(response);
  };

  const problem = verify.error ? verifyProblem(verify.error) : undefined;
  const preparing = !options.data || options.isFetching;
  return (
    <Sheet open onOpenChange={(open) => !open && onDone(false)}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>用通行密钥确认</SheetTitle>
        </SheetHeader>
        <div className="space-y-4 overflow-y-auto px-4 pb-4">
          <SheetDescription className="text-[0.9375rem] leading-relaxed text-muted-foreground">
            {action}之前，先用这台设备的通行密钥验证一次（iPhone 上是面容 ID），确认是你本人。验证后接着{action}，之后 5
            分钟内不用再验证。
          </SheetDescription>
          {options.error && !options.isFetching ? (
            <ApiFault error={options.error} title="没能准备通行密钥验证">
              <Button variant="secondary" onClick={() => void options.refetch()}>
                再试一次
              </Button>
            </ApiFault>
          ) : problem?.kind === 'refused' ? (
            <ApiFault error={verify.error} title="验证没有通过，再试一次" />
          ) : problem?.kind === 'lost' ? (
            <CautionBox>
              <p role="alert" className="font-semibold">
                连接断了，再试一次
              </p>
              <p>验证途中和 Mac 的连接断了，会自动重新连上。再按一次「用通行密钥验证」。</p>
            </CautionBox>
          ) : problem?.kind === 'unsupported' ? (
            <CautionBox>这个浏览器不支持通行密钥，不能在这里验证</CautionBox>
          ) : problem?.kind === 'fault' ? (
            problem.error instanceof ApiError ? (
              <ApiFault error={problem.error} title="没有完成通行密钥验证" />
            ) : (
              <FaultBox
                title="没有完成通行密钥验证"
                detail={problem.error instanceof Error ? problem.error.message : String(problem.error)}
              />
            )
          ) : null}
          <div className="grid grid-cols-[1fr_1.4fr] gap-2">
            <Button type="button" variant="secondary" size="lg" onClick={() => onDone(false)}>
              取消
            </Button>
            <Button type="button" size="lg" disabled={preparing || verify.isPending} onClick={press}>
              <KeyRound />
              {verify.isPending ? '验证中…' : preparing && !options.error ? '准备中…' : '用通行密钥验证'}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Under an operation the user did not verify for: it was not done, and pressing again asks again. */
export function NotVerified({ what }: { what: string }) {
  return (
    <p role="status" className="text-[0.8125rem] leading-relaxed text-muted-foreground">
      {what}：通行密钥验证没有完成，什么都没有改。再按一次会重新请你验证。
    </p>
  );
}
