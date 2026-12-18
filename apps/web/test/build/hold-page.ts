import { browserShellWorker } from '../../src/hosted/shell-worker.ts';
import { createReloadDrafts } from '../../src/lib/connection/reload-drafts.ts';
import { VersionControl } from '../../src/lib/connection/version-control.ts';
import { VersionGate } from '../../src/lib/connection/version-gate.ts';
import { CLIENT_VERSIONS } from '../../src/lib/connection/versions.ts';
import { ShellUpdates } from '../../src/lib/shell-update.ts';
import { PairingStore } from '../../src/lib/tunnel/store.ts';
import { WEB_BUILD } from '../../src/lib/web-build.ts';

// Only the tunnel and editor are stand-ins. The gate, IndexedDB, reload and worker are the page's.
async function start() {
  const store = new PairingStore(indexedDB);
  const pairing =
    (await store.paired()) ??
    (await store.pair({
      hostId: 'rh_' + 'a'.repeat(43),
      relayUrl: WEB_BUILD.relayUrl!,
      hostName: null,
      pinnedKey: 'A'.repeat(43),
    }));
  const shell = new ShellUpdates(browserShellWorker(), WEB_BUILD.build);
  shell.listen();
  const gate = new VersionGate({
    fetch: async () =>
      Response.json({
        ...CLIENT_VERSIONS,
        apiVersion: Number(localStorage.host),
        dispatcherProtocolVersion: 1,
        build: 'host',
      }),
  });
  const drafts = createReloadDrafts(sessionStorage);
  const input = document.querySelector('input')!;
  input.value = drafts.peek('text', (value) => (typeof value === 'string' ? value : undefined)) ?? '';
  drafts.keep('text', () => input.value);
  const control = new VersionControl(gate, {
    mode: { kind: 'hosted', trusted: true, hostId: pairing.hostId, relayOrigin: pairing.relayOrigin },
    shell,
    reloader: { marks: sessionStorage, flushDrafts: drafts.flush, reload: () => location.reload() },
  });
  gate.remember = store.versionWriter(pairing);
  await gate.check();
  await gate.saved;
  await shell.register();
  await navigator.serviceWorker.ready;
  document.querySelector('button')!.onclick = control.recheck;
  document.body.dataset.build = WEB_BUILD.build;
}
void start().catch((error) => {
  document.body.dataset.build = String(error);
});
