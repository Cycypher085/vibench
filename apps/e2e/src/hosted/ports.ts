// The fixed ports of one hosted check file. The hosted Web bakes its own origin, the relay address and
// the page sandbox's origin into the build, so a file that builds once (harness.ts) keeps one set of
// ports for all its tests: the static site, the page sandbox and the recording proxy in front of the
// relay. The range is below macOS's ephemeral ports (49152 and up), so no outgoing connection takes
// one between two tests, and clear of Vibench's own 4610–4639. A slot whose ports are not all free
// (another checkout running the same checks) is skipped.
import { createServer } from 'node:net';

const HOSTED_PORTS = { first: 47100, slots: 100 } as const;

export interface HostedPorts {
  site: number;
  sandbox: number;
  proxy: number;
}

/** The ports of slot `index`. */
function slotPorts(index: number): HostedPorts {
  const base = HOSTED_PORTS.first + index * 3;
  return { site: base, sandbox: base + 1, proxy: base + 2 };
}

/** Whether nothing listens on 127.0.0.1:<port> (or on ::1, where `localhost` may go first). */
async function portFree(port: number): Promise<boolean> {
  for (const host of ['127.0.0.1', '::1']) {
    const free = await new Promise<boolean>((done) => {
      const server = createServer();
      server.once('error', (error: NodeJS.ErrnoException) => done(error.code === 'EADDRNOTAVAIL'));
      server.listen(port, host, () => server.close(() => done(true)));
    });
    if (!free) return false;
  }
  return true;
}

/** The first slot, from `from` on, whose three ports are free now. */
export async function freeSlot(from = 0): Promise<{ index: number; ports: HostedPorts }> {
  for (let index = from; index < HOSTED_PORTS.slots; index++) {
    const ports = slotPorts(index);
    if ((await portFree(ports.site)) && (await portFree(ports.sandbox)) && (await portFree(ports.proxy)))
      return { index, ports };
  }
  throw new Error(
    `no free slot of hosted check ports in ${HOSTED_PORTS.first}–${HOSTED_PORTS.first + HOSTED_PORTS.slots * 3 - 1}`,
  );
}
