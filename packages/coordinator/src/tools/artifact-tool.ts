import { artifactParam, artifactRefusalText, artifactSubmitted, submitArtifactText } from '@vibench/prompts';
import { z } from 'zod';
import type { Ctx } from '../context.ts';
import { baseName, resolvePath } from '../files/paths.ts';
import { artifactId, latestAtPath } from '../components/artifacts.ts';
import { insertArtifact, nextArtifact } from '../store.ts';
import type { Prepared, ToolDef } from './table.ts';

// submit_artifact (kb/plans/coordinator/artifacts.md, D266–D276): a Worker's file as a snapshot. The
// file is read from the device before the transaction (prepare, at most artifactReadMs); the bytes, the
// Artifact and the call are written in one. Every Worker has it, whatever its Task switch; the Router
// does not (B2 of kb/reviews/2026-12-08-rl-att-rev.md).

interface Snapshot {
  path: string;
  name: string;
  bytes: Uint8Array;
  size: number;
  sha256: string;
}

const args = z.object({
  path: z.string().min(1).describe(artifactParam.path),
  title: z.string().trim().min(1).describe(artifactParam.title),
});

/** Submissions of one session one after another: one file's bytes in memory at a time per session. */
const queues = new WeakMap<Ctx, Map<string, Promise<unknown>>>();
function inTurn<T>(ctx: Ctx, sessionId: string, run: () => Promise<T>): Promise<T> {
  const bySession = queues.get(ctx) ?? new Map<string, Promise<unknown>>();
  queues.set(ctx, bySession);
  const next = (bySession.get(sessionId) ?? Promise.resolve()).then(run, run);
  const settled = next.then(
    () => {},
    () => {},
  );
  bySession.set(sessionId, settled);
  void settled.then(() => {
    if (bySession.get(sessionId) === settled) bySession.delete(sessionId);
  });
  return next;
}

export function artifactTool(ctx: Ctx): ToolDef {
  const refuse = (refusal: Parameters<typeof artifactRefusalText>[0]): Prepared<Snapshot> => ({
    ok: false,
    reason: artifactRefusalText(refusal),
  });
  const def: ToolDef<z.infer<typeof args>> = {
    name: 'submit_artifact',
    description: submitArtifactText,
    args,
    sideEffect: true,
    prepare: ({ caller, worker, coordinator }, a) => {
      // The time is the caller's from when the call came, also while it waits behind another (rl-att-mcp 5).
      const deadline = Date.parse(ctx.now()) + ctx.limits.artifactReadMs;
      return inTurn(ctx, caller.sessionId, async (): Promise<Prepared<Snapshot>> => {
        if (!ctx.host.files || !worker) return refuse({ kind: 'unavailable' });
        const home = ctx.host.deviceHome?.(coordinator.deviceId);
        if ((a.path === '~' || a.path.startsWith('~/')) && home === undefined) return refuse({ kind: 'home_unknown' });
        const path = resolvePath(a.path, { cwd: worker.cwd, ...(home === undefined ? {} : { home }) });
        if (!path) return refuse({ kind: 'not_a_file' });
        const left = deadline - Date.parse(ctx.now());
        if (left <= 0) return refuse({ kind: 'timeout' });
        const read = await ctx.files.readFile(coordinator.deviceId, path, {
          maxBytes: ctx.limits.artifactMaxBytes,
          deadlineMs: left,
        });
        if (!read.ok) {
          const code = read.error.code;
          if (code === 'too_large') return refuse({ kind: 'too_large', maxBytes: ctx.limits.artifactMaxBytes });
          return refuse({
            kind:
              code === 'path_not_found' ||
              code === 'not_a_file' ||
              code === 'changed' ||
              code === 'timeout' ||
              code === 'unreachable'
                ? code
                : 'unreadable',
          });
        }
        const { bytes, size, sha256 } = read.value;
        return { ok: true, value: { path, name: baseName(path), bytes, size, sha256 } };
      });
    },
    handler(tx, { caller, worker, seq, turn }, a, prepared) {
      const snapshot = prepared as Snapshot;
      const id = caller.coordinatorId;
      // The same file submitted again in the same turn (a retry after the reply was lost to a timeout or
      // an interrupt: the model calls again with the same arguments, rl-att-mcp「对设计的结论」3): the
      // Artifact it already made. Only in the same turn, so the turn_end's list stays right.
      const last = latestAtPath(tx, id, snapshot.path);
      const same =
        last &&
        last.sessionId === caller.sessionId &&
        last.turn === turn &&
        last.sha256 === snapshot.sha256 &&
        last.title === a.title &&
        !last.clearedAt;
      const n = last?.n ?? nextArtifact(tx, id);
      const version = last ? (last.version ?? 1) + (same ? 0 : 1) : 1;
      const key = artifactId(n, version);
      const result = {
        text: artifactSubmitted(key, version > 1 ? artifactId(n, version - 1) : undefined),
        links: [key],
      };
      if (same) return result;
      const file = ctx.host.files!.put(tx, id, { name: snapshot.name, bytes: snapshot.bytes, sha256: snapshot.sha256 });
      insertArtifact(tx, {
        coordinatorId: id,
        n,
        version,
        clearedAt: null,
        worker: worker!.name,
        sessionId: caller.sessionId,
        turn,
        entry: seq,
        title: a.title,
        path: snapshot.path,
        name: snapshot.name,
        mime: file.mime,
        size: snapshot.size,
        sha256: snapshot.sha256,
        fileId: file.id,
        createdAt: ctx.now(),
      });
      ctx.changed(id);
      return result;
    },
  };
  return def as ToolDef;
}
