import { Dialog } from 'radix-ui';
import { useState } from 'react';
import type { UpdateOffer } from '@/lib/agent-versions.ts';
import { Marked } from './Marked.tsx';

/** Asked before an agent's own update command is run on its device: which, from what to what, and who is working. */
export function ConfirmUpdate({
  offer,
  onRun,
  onClose,
}: {
  offer: UpdateOffer;
  /** Why it was not started, null once it runs. */
  onRun: () => Promise<string | null>;
  onClose: () => void;
}) {
  const [starting, setStarting] = useState(false);
  const [fault, setFault] = useState<string | null>(null);
  const run = async () => {
    setStarting(true);
    setFault(null);
    const why = await onRun();
    setStarting(false);
    if (why === null) onClose();
    else setFault(why);
  };
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="mdl-shade">
          <Dialog.Content className="crd dk mdl-ask">
            <Dialog.Title>{offer.title}</Dialog.Title>
            <Dialog.Description asChild>
              <div>
                <p>
                  <Marked text={offer.text} />
                </p>
                <p>
                  <Marked text={offer.sessions} />
                </p>
                <p className="mdl-ask-note">{offer.note}</p>
              </div>
            </Dialog.Description>
            {fault && (
              <p className="mdl-ask-fault" role="alert">
                没有开始更新：{fault}。
              </p>
            )}
            <footer>
              <Dialog.Close>取消</Dialog.Close>
              <button type="button" data-primary disabled={starting} onClick={() => void run()}>
                {starting ? '正在开始…' : offer.action}
              </button>
            </footer>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
