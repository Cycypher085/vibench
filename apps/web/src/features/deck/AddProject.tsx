import { Dialog } from 'radix-ui';
import { useDevices } from '@/app/queries.ts';
import { AddProjectForm } from '@/pages/ProjectsPage.tsx';

export function AddProject({ close }: { close: () => void }) {
  const devices = useDevices();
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
          className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-full max-w-lg -translate-1/2 overflow-y-auto rounded-xl bg-card px-5 pt-4 text-card-foreground shadow-lg"
        >
          <Dialog.Title className="mb-3 font-semibold">添加 Project</Dialog.Title>
          <AddProjectForm
            canCancel
            onDone={close}
            devices={devices.data}
            devicesError={devices.error}
            readingDevices={devices.isFetching}
            onReadDevices={() => void devices.refetch()}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
