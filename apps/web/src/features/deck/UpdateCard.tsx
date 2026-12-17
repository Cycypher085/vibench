import type { UpdateStatus } from '@vibench/http';
import { useQuery } from '@tanstack/react-query';
import { Dialog } from 'radix-ui';
import { useState } from 'react';
import { api, hosted } from '@/app/runtime.ts';
import { CopyUpgrade } from '@/hosted/CopyUpgrade.tsx';
import { UPGRADE_COMMAND } from '@/lib/connection/version-notice.ts';
import { queryKeys } from '@/lib/query-keys.ts';

type Release = NonNullable<UpdateStatus['latest']>;

export function useUpdate() {
  return useQuery({
    queryKey: queryKeys.update,
    queryFn: api.getUpdate,
    retry: false,
    staleTime: 30000,
    refetchInterval: 60000,
  }).data?.latest;
}

function Instructions({ release }: { release: Release }) {
  const name = hosted.connection?.state.hostName;
  return (
    <>
      {release.notes && <p className="my-2 whitespace-pre-wrap break-words">{release.notes}</p>}
      <p className="my-2">在{name ? '「' + name + '」' : '这台 Mac'}的终端运行</p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="select-all rounded bg-muted px-2 py-1">{UPGRADE_COMMAND}</code>
        <CopyUpgrade />
      </div>
      <p className="mt-2 text-sm text-muted-foreground">会打断正在工作的会话，升级后自动接着做。</p>
    </>
  );
}

export function UpdateCard() {
  const release = useUpdate();
  return release ? <Offer key={release.version} release={release} /> : null;
}

function Offer({ release }: { release: Release }) {
  const key = 'vibench.dismiss-update.' + release.version;
  const [hidden, hide] = useState(() => {
    try {
      return localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  });
  if (hidden) return null;
  function dismiss() {
    hide(true);
    try {
      localStorage.setItem(key, '1');
    } catch {
      /* Private browsing can limit dismissal to this view. */
    }
  }
  return (
    <section aria-label="更新提示" className="mb-4 rounded-xl border bg-card p-4 text-sm text-card-foreground">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>Vibench {release.version} 可以更新</strong>
        <button type="button" className="text-muted-foreground underline" onClick={dismiss}>
          以后再说
        </button>
      </div>
      <Instructions release={release} />
    </section>
  );
}

export function UpdateDialog({ release, close }: { release: Release; close: () => void }) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/30" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[92vw] max-w-md -translate-1/2 overflow-y-auto rounded-xl bg-card p-5 text-sm text-card-foreground shadow-lg"
        >
          <Dialog.Title className="font-semibold">Vibench {release.version} 可以更新</Dialog.Title>
          <Instructions release={release} />
          <Dialog.Close className="mt-4 underline">关闭</Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
