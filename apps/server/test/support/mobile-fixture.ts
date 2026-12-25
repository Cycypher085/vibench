// Deliberately no connection to any real assistant, model, project or home directory.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { chmodSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import type { CompanionAction, CompanionMessage, CompanionRun, CompanionTarget } from '@vibench/http';

export async function syntheticMobile(dir: string, target: CompanionTarget, name = '助手') {
  const path = join(dir, target + '.sock');
  const key = randomBytes(32).toString('hex');
  const runs: CompanionRun[] = [];
  const seen = new Set<string>();
  const confirmedActions: string[] = [];
  let owner = '';
  const server = createServer(async (req, res) => {
    const denied = () => {
      res.writeHead(409).end();
    };
    const respond = (v: unknown) => {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(v));
    };
    if (req.headers.authorization !== 'Bearer ' + key) return denied();
    let data = '';
    try {
      req.setEncoding('utf8');
      for await (const s of req) {
        data += s;
        if (data.length > 20000) return denied();
      }
      const { device, op, body } = JSON.parse(data) as {
        device: string;
        op: string;
        body: CompanionAction | CompanionMessage;
      };
      if (!device || (owner && device !== owner) || body.target !== target) return denied();
      owner = device;
      if (op === 'snapshot')
        return respond({
          target,
          threadId: 'test',
          generation: 'sample',
          revision: String(seen.size),
          observedAt: Date.now(),
          confirmedActions,
          label: target === 'assistant' ? name : 'Codex',
          runs,
          models: [
            {
              id: 'sample-' + target,
              availability: 'unknown',
              resident: null,
              source: target === 'assistant' ? 'local' : 'cloud',
              calls: [],
            },
          ],
          waiting: runs
            .filter((r) => r.state === 'awaiting')
            .map((r) => ({ id: r.id, title: '先选一个方向', options: ['向北', '向南'] })),
        });
      if (body.generation !== 'sample' || body.threadId !== 'test' || seen.has(body.requestId) || seen.size >= 40)
        return denied();
      let row: CompanionRun | undefined;
      if (op === 'messages' && 'text' in body) {
        row = {
          id: body.requestId,
          task: !!body.task,
          title: body.text,
          created: Date.now(),
          version: '1',
          state: body.task ? 'awaiting' : 'done',
          response: body.task ? '' : '已收到 · ' + (target === 'assistant' ? name : 'Codex'),
        };
        runs.push(row);
      } else if (op === 'actions' && 'kind' in body) {
        row = runs.find((r) => r.id === body.targetId && r.state === 'awaiting' && r.version === body.version);
        if (!row) return denied();
        row.state = body.kind === 'cancel' ? 'cancelled' : 'done';
        row.response = body.kind === 'answer' ? body.answer : undefined;
        row.version = '2';
        confirmedActions.push(body.requestId);
        if (confirmedActions.length > 32) confirmedActions.shift();
      }
      if (!row) return denied();
      seen.add(body.requestId);
      return respond({ messageId: row.id, requestId: body.requestId, state: row.state });
    } catch {
      denied();
    }
  });
  server.listen(path);
  await once(server, 'listening');
  chmodSync(path, 0o600);
  writeFileSync(join(dir, target + '.key'), key, { flag: 'wx', mode: 0o600 });
  return async () => {
    server.close();
    await once(server, 'close');
  };
}
