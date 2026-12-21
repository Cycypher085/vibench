import { featureOn } from '../features.ts';
import { and, eq } from 'drizzle-orm';
import { workerAppend, workerMessage, workerFirst, workerRecovery } from '@vibench/prompts';
import type { CoordinatorsHost, Tx } from '../host.ts';
import { crdCoordinators, crdWorkers } from '../schema.ts';
import { assignedWorkerTasks } from '../components/tasks.ts';
import { ROUTER_MCP, withBackground } from './launch.ts';
type WorkerFields = Pick<
  typeof crdWorkers.$inferSelect,
  'name' | 'role' | 'canWriteTasks' | 'readOnly' | 'independentCheck' | 'fullContext'
>;

/** Who the Worker is and the other active Workers: how its first input begins, and its brief (D282). */
export function workerIdentity<W extends WorkerFields>(
  tx: Tx,
  id: string,
  host: Pick<CoordinatorsHost, 'planDir'>,
  worker: W,
) {
  const others = tx
    .select()
    .from(crdWorkers)
    .where(and(eq(crdWorkers.coordinatorId, id), eq(crdWorkers.status, 'active')))
    .orderBy(crdWorkers.name)
    .all()
    .filter((w) => w.name !== worker.name)
    .map((w) => ({ ...w, tasks: assignedWorkerTasks(tx, id, w.name).map((t) => t.n) }));
  const coordinator = tx
    .select({ deviceId: crdCoordinators.deviceId, features: crdCoordinators.features })
    .from(crdCoordinators)
    .where(eq(crdCoordinators.id, id))
    .get()!;
  const { deviceId } = coordinator;
  const notifyRouter = featureOn(coordinator, 'notify_router');
  const planDir = worker.readOnly && deviceId ? host.planDir?.(deviceId, id) : undefined;
  return {
    identity: {
      ...worker,
      notifyRouter,
      workerMessages: featureOn(coordinator, 'worker_messages'),
      ...(planDir ? { planDir } : {}),
    },
    others,
    planDir,
  };
}

export function workerComposer(tx: Tx, id: string, host: Pick<CoordinatorsHost, 'planDir' | 'background'>) {
  const composer = {
    message: workerMessage,
    open({
      worker,
      message,
      task,
    }: {
      worker: typeof crdWorkers.$inferSelect;
      message: string;
      task?: { n: number; title: string; content: string };
    }) {
      const { identity, others } = workerIdentity(tx, id, host, worker);
      return { text: workerFirst(identity, others, message, task), ...composer.launch(worker) };
    },
    /** How its sessions start, the first one and any that replaces it (10a): the same for every session. */
    launch(worker: typeof crdWorkers.$inferSelect) {
      const { identity, planDir } = workerIdentity(tx, id, host, worker);
      const restricted = worker.readOnly && worker.agent === 'claude';
      const background = host.background?.(
        tx.select().from(crdCoordinators).where(eq(crdCoordinators.id, id)).get()!,
        'worker',
      );
      const query = new URLSearchParams({ name: worker.name });
      if (worker.role) query.set('role', worker.role);
      return {
        autoInput: workerRecovery,
        launch: {
          systemAppend: withBackground(workerAppend(identity), background),
          builtinTools: restricted
            ? planDir
              ? ('read_bash_write' as const)
              : ('read_bash' as const)
            : ('all' as const),
          loadSettings: true,
          interactive: false,
          ...(worker.agent === 'claude' ? { mcpStrict: restricted } : {}),
          mcpServers: [
            { name: ROUTER_MCP, path: '/mcp/' + encodeURIComponent(id) + '/worker?' + query, required: restricted },
          ],
        },
      };
    },
  };
  return composer;
}
