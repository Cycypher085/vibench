import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from '../src/lib/api/client.ts';

interface Recorded {
  method: string;
  url: string;
  body: string | undefined;
  headers: Headers;
}

/** A fetch stand-in that answers every request with the given response and records what was asked. */
function fakeFetch(respond: (request: Recorded) => Response | Promise<Response>) {
  const requests: Recorded[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request: Recorded = {
      method: init?.method ?? 'GET',
      url: String(input),
      body: typeof init?.body === 'string' ? init.body : undefined,
      headers: new Headers(init?.headers),
    };
    requests.push(request);
    return respond(request);
  });
  return { fetch, requests };
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function errorBody(code: string, message: string, detail?: string) {
  return { error: { code, message, ...(detail === undefined ? {} : { detail }) } };
}

describe('接口封装', () => {
  it('Workbench 与活动读取沿服务端顺序，生命周期返回 Issue 且确认标志不丢', async () => {
    const { fetch, requests } = fakeFetch((r) =>
      json(
        200,
        r.url === '/api/workbench'
          ? { projects: [], cards: [] }
          : r.url.endsWith('/activities')
            ? { activities: [{ id: 'z' }, { id: 'a' }] }
            : { issue: { id: 'iss_1' } },
      ),
    );
    const api = createApiClient({ fetch });
    await expect(api.getWorkbench()).resolves.toEqual({ projects: [], cards: [] });
    await expect(api.listActivities('iss_1')).resolves.toEqual([{ id: 'z' }, { id: 'a' }]);
    await expect(api.acceptIssue('iss_1', { interrupt: true })).resolves.toEqual({ id: 'iss_1' });
    await api.cancelIssue('iss_1');
    await api.cancelIssue('iss_1', { comment: '为什么\n' });
    await api.reopenIssue('iss_1');
    await api.shelveIssue('iss_1');
    await api.shelveIssue('iss_1', { comment: '先放着' });
    expect(requests.map((r) => [r.method, r.url, r.body])).toEqual([
      ['GET', '/api/workbench', undefined],
      ['GET', '/api/issues/iss_1/activities', undefined],
      ['POST', '/api/issues/iss_1/accept', '{"interrupt":true}'],
      ['POST', '/api/issues/iss_1/cancel', '{}'],
      ['POST', '/api/issues/iss_1/cancel', '{"comment":"为什么\\n"}'],
      ['POST', '/api/issues/iss_1/reopen', '{}'],
      ['POST', '/api/issues/iss_1/shelve', '{}'],
      ['POST', '/api/issues/iss_1/shelve', '{"comment":"先放着"}'],
    ]);
  });
  it('生命周期冲突保留 issue_lifecycle_busy 错误码和原始详情', async () => {
    const { fetch } = fakeFetch(() => json(409, errorBody('issue_lifecycle_busy', '稍后再试', '原始原因')));
    await expect(createApiClient({ fetch }).acceptIssue('iss_1')).rejects.toMatchObject({
      code: 'issue_lifecycle_busy',
      status: 409,
      detail: '原始原因',
    });
  });
  it('添加项目时显式发送目标设备 ID、路径与名称原文', async () => {
    const project = { id: 'prj_b', deviceId: 'dsp_b' };
    const { fetch, requests } = fakeFetch(() => json(201, { project, dir: '/repo/src' }));
    const api = createApiClient({ fetch });
    const input = { deviceId: 'dsp_b', path: '/Users/me/Code/demo/ ', name: ' 项目 B ' };
    await expect(api.addProject(input)).resolves.toEqual({ ...project, dir: '/repo/src' });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ method: 'POST', url: '/api/projects' });
    expect(JSON.parse(requests[0]!.body!)).toEqual(input);
  });
  it('按需让设备重新检查项目目录', async () => {
    const { fetch, requests } = fakeFetch(() => json(200, { project: { id: 'p' } }));
    await createApiClient({ fetch }).getProject('p', { refreshGit: true });
    expect(requests[0]?.url).toBe('/api/projects/p?refreshGit=1');
  });
  it('读取接口返回解析后的 JSON', async () => {
    const { fetch, requests } = fakeFetch(() => json(200, { projects: [{ id: 'prj_1' }] }));
    const api = createApiClient({ fetch });

    const projects = await api.listProjects();

    expect(projects).toEqual([{ id: 'prj_1' }]);
    expect(requests[0]).toMatchObject({ method: 'GET', url: '/api/projects' });
  });

  it('用户写的文字原样放进请求，不裁剪首尾空白', async () => {
    const { fetch, requests } = fakeFetch(() => json(201, { item: { id: 1 } }));
    const api = createApiClient({ fetch });

    await api.sendMessage('ses_1', '  先别动测试\n\n');

    expect(requests[0]).toMatchObject({ method: 'POST', url: '/api/sessions/ses_1/messages' });
    expect(JSON.parse(requests[0]!.body!)).toEqual({ text: '  先别动测试\n\n' });
    expect(requests[0]!.headers.get('content-type')).toBe('application/json');
  });

  it('对 Coordinator 说话：文字原样，有附件时带上上传 ID，没有就不带这个字段', async () => {
    const { fetch, requests } = fakeFetch(() => json(201, { rev: 1, entry: { seq: 1 } }));
    const api = createApiClient({ fetch });

    await api.sendCoordinatorMessage('crd_1', '  看图\n', ['upl_1', 'upl_2']);
    await api.sendCoordinatorMessage('crd_1', '接着做');
    await api.sendCoordinatorMessage('crd_1', '接着做', []);

    expect(requests[0]).toMatchObject({ method: 'POST', url: '/api/coordinators/crd_1/messages' });
    expect(requests.map((request) => JSON.parse(request.body!))).toEqual([
      { text: '  看图\n', attachments: ['upl_1', 'upl_2'] },
      { text: '接着做' },
      { text: '接着做' },
    ]);
  });

  it('对 Coordinator 说的话带上指向；按版本读已发的批注', async () => {
    const { fetch, requests } = fakeFetch(() => json(201, { annotations: [] }));
    const api = createApiClient({ fetch });
    const refs = [{ to: 'A3-2', quote: '第三节', text: ' 太长 ' }];

    await api.sendCoordinatorMessage('crd_1', '', [], { refs });
    await api.listCoordinatorAnnotations('crd_1', 'A3-2');

    expect(JSON.parse(requests[0]!.body!)).toEqual({ text: '', refs });
    expect(requests[1]).toMatchObject({ method: 'GET', url: '/api/coordinators/crd_1/artifacts/A3-2/annotations' });
    await api.getCoordinatorPage('crd_1', 'A9-2');
    expect(requests[2]).toMatchObject({ method: 'GET', url: '/api/coordinators/crd_1/artifacts/A9-2/page' });
  });

  it('对 Worker 说话带上 to、via、reactivate；打断和交回各自的地址', async () => {
    const { fetch, requests } = fakeFetch(() => json(201, { rev: 1, entry: { seq: 1 } }));
    const api = createApiClient({ fetch });

    await api.sendCoordinatorMessage('crd_1', '  看看\n', [], {
      to: 'build er',
      via: 'session',
      takenOver: false,
      reactivate: true,
    });
    await api.sendCoordinatorMessage('crd_1', '@builder 停', [], {});
    await api.interruptCoordinatorWorker('crd_1', 'build er');
    await api.archiveCoordinatorWorker('crd_1', 'build er');
    await api.takeOverCoordinatorWorker('crd_1', 'builder');
    await api.handBackCoordinatorWorker('crd_1', 'builder');

    expect(requests.map((request) => [request.method, request.url])).toEqual([
      ['POST', '/api/coordinators/crd_1/messages'],
      ['POST', '/api/coordinators/crd_1/messages'],
      ['POST', '/api/coordinators/crd_1/workers/build%20er/interrupt'],
      ['POST', '/api/coordinators/crd_1/workers/build%20er/archive'],
      ['POST', '/api/coordinators/crd_1/workers/builder/take-over'],
      ['POST', '/api/coordinators/crd_1/workers/builder/hand-back'],
    ]);
    expect(JSON.parse(requests.at(-1)!.body!)).toEqual({ summary: true });
    await api.handBackCoordinatorWorker('crd_1', 'builder', false);
    expect(JSON.parse(requests.at(-1)!.body!)).toEqual({ summary: false });
    await api.cancelCoordinatorMessage('crd_1', 7);
    expect(requests.at(-1)).toMatchObject({ method: 'POST', url: '/api/coordinators/crd_1/messages/7/cancel' });
    expect(JSON.parse(requests.at(-1)!.body!)).toEqual({});
    expect(requests.slice(0, 2).map((request) => JSON.parse(request.body!))).toEqual([
      { text: '  看看\n', to: 'build er', via: 'session', takenOver: false, reactivate: true },
      { text: '@builder 停' },
    ]);
  });

  it('Coordinator 的文件地址：和 Issue 的文件一样带版本，HTML 另有 view=page', () => {
    const api = createApiClient({ fetch: fakeFetch(() => json(200, {})).fetch });
    expect(api.coordinatorFileUrl('crd_1', 'fil_1')).toMatch(/^\/api\/coordinators\/crd_1\/files\/fil_1(\?|$)/);
    expect(api.coordinatorPageUrl('crd_1', 'fil_1')).toMatch(/^\/api\/coordinators\/crd_1\/files\/fil_1\?view=page/);
  });

  it('创建 Issue 时带上 start，其余字段原样发送', async () => {
    const issue = { id: 'iss_1' };
    const { fetch, requests } = fakeFetch(() => json(201, { issue, startError: null }));
    const api = createApiClient({ fetch });
    const input = {
      title: '登录',
      description: ' 加登录接口 \n',
      workspace: 'main' as const,
      planMode: true,
      extraRequirements: '  ',
      dependsOn: ['iss_0'],
    };

    const result = await api.createIssue('prj_1', input, { start: true });

    expect(result).toEqual({ issue, startError: null });
    expect(requests[0]!.url).toBe('/api/projects/prj_1/issues');
    expect(JSON.parse(requests[0]!.body!)).toEqual({ ...input, start: true });
  });

  it('回答提问：选了什么、写了什么原样放进请求，自己输入的答案和整体想法不裁剪', async () => {
    const item = { id: 7, kind: 'request', state: 'answered' };
    const { fetch, requests } = fakeFetch(() => json(200, { item }));
    const api = createApiClient({ fetch });
    const answer = {
      answers: [
        { question: '0', labels: ['先只做映射（推荐）'] },
        { question: '2', labels: [], custom: '  只要 4 列\n' },
      ],
      comment: '\n先把 PRD 读完  ',
    };

    const result = await api.answerRequest('ses_1', 'req_7', answer);

    expect(result).toEqual(item);
    expect(requests[0]).toMatchObject({ method: 'POST', url: '/api/sessions/ses_1/requests/req_7/answer' });
    expect(JSON.parse(requests[0]!.body!)).toEqual(answer);
  });

  it('Issue 的 items：读列表', async () => {
    const items = [{ id: 'ii_1', issueId: 'iss_1', type: 'plan', versions: [{ id: 'iiv_1', version: 1 }] }];
    const { fetch, requests } = fakeFetch(() => json(200, { items }));
    const api = createApiClient({ fetch });

    await expect(api.listIssueItems('iss_1')).resolves.toEqual(items);

    expect(requests[0]).toMatchObject({ method: 'GET', url: '/api/issues/iss_1/items' });
  });

  it('Plan 审阅：读一版的全文、保存草稿、发给 claude、执行，对象是 Issue 的 item 的第几版，批注和整体意见原样发送', async () => {
    const version = { id: 'iiv_2', issueItemId: 'ii_1', version: 2, state: 'pending', annotations: [] };
    const { fetch, requests } = fakeFetch((request) => {
      if (request.url.endsWith('/execute')) return json(200, { issue: { id: 'iss_1' }, startError: null, version });
      if (request.method === 'GET') return json(200, { version: { ...version, content: '# plan\n' } });
      return json(200, { version });
    });
    const api = createApiClient({ fetch });
    const review = {
      annotations: [
        {
          id: 'ann_1',
          quote: '第一项\n第二项',
          start: 3,
          end: 10,
          comment: '  两行的\n评论 \n',
          createdAt: '2026-09-30T10:00:00.000Z',
          updatedAt: '2026-09-30T10:00:00.000Z',
        },
      ],
      comment: '\n整体 ',
    };

    await expect(api.getItemVersion('iss_1', 'ii_1', 2)).resolves.toEqual({ ...version, content: '# plan\n' });
    await expect(api.saveReview('iss_1', 'ii_1', 2, review)).resolves.toEqual(version);
    await expect(api.revisePlan('iss_1', 'ii_1', 2, review)).resolves.toEqual(version);
    await expect(api.executePlan('iss_1', 'ii_1', 2)).resolves.toEqual({
      issue: { id: 'iss_1' },
      startError: null,
      version,
    });

    expect(requests.map(({ method, url }) => `${method} ${url}`)).toEqual([
      'GET /api/issues/iss_1/items/ii_1/versions/2',
      'PUT /api/issues/iss_1/items/ii_1/versions/2/review',
      'POST /api/issues/iss_1/items/ii_1/versions/2/revise',
      'POST /api/issues/iss_1/items/ii_1/versions/2/execute',
    ]);
    expect(JSON.parse(requests[1]!.body!)).toEqual(review);
    expect(JSON.parse(requests[2]!.body!)).toEqual(review);
    expect(requests[3]!.body).toBe('{}');
  });

  it('命令行客户端：批准页按验证码读、批准（带权限）或拒绝；账号页读列表、改名字或权限、撤销', async () => {
    const authorization = {
      name: 'claude 终端',
      userCode: 'ABCD-EFGH',
      requestedAt: '2026-11-18T12:00:00.000Z',
      status: 'pending',
    };
    const client = {
      id: 'cli_1',
      name: '改过的 ',
      permission: 'write',
      approvedAt: '2026-11-18T12:01:00.000Z',
      lastUsedAt: null,
    };
    const { fetch, requests } = fakeFetch((r) =>
      r.method === 'DELETE'
        ? new Response(null, { status: 204 })
        : json(
            200,
            r.url === '/api/cli/clients'
              ? { clients: [client] }
              : r.url.startsWith('/api/cli/clients/')
                ? client
                : authorization,
          ),
    );
    const api = createApiClient({ fetch });
    await expect(api.cliAuthorization('ABCD-EFGH')).resolves.toEqual(authorization);
    await expect(api.approveCliAuthorization('ABCD-EFGH', 'start')).resolves.toEqual(authorization);
    await expect(api.denyCliAuthorization('ABCD-EFGH')).resolves.toEqual(authorization);
    await expect(api.listCliClients()).resolves.toEqual([client]);
    await expect(api.updateCliClient('cli_1', { name: '改过的 ' })).resolves.toEqual(client);
    await api.updateCliClient('cli_1', { permission: 'write' });
    await api.revokeCliClient('cli_1');
    expect(requests.map((r) => [r.method, r.url, r.body])).toEqual([
      ['GET', '/api/cli/authorizations/ABCD-EFGH', undefined],
      ['POST', '/api/cli/authorizations/ABCD-EFGH/approve', '{"permission":"start"}'],
      ['POST', '/api/cli/authorizations/ABCD-EFGH/deny', '{}'],
      ['GET', '/api/cli/clients', undefined],
      ['PATCH', '/api/cli/clients/cli_1', '{"name":"改过的 "}'],
      ['PATCH', '/api/cli/clients/cli_1', '{"permission":"write"}'],
      ['DELETE', '/api/cli/clients/cli_1', undefined],
    ]);
  });

  it('配对码：生成时带回 id，用这个 id 读配对状态', async () => {
    const code = { id: 'pair_1', code: 'ABCD-EFGH', expiresAt: '2026-10-21T10:15:00.000Z', installCommand: 'curl …' };
    const status = { id: 'pair_1', expiresAt: code.expiresAt, usedAt: null, deviceId: null };
    const { fetch, requests } = fakeFetch((request) =>
      request.method === 'POST' ? json(201, code) : json(200, status),
    );
    const api = createApiClient({ fetch });

    await expect(api.createPairing('书房')).resolves.toEqual(code);
    await expect(api.getPairing('pair_1')).resolves.toEqual(status);
    expect(requests.map((request) => [request.method, request.url, request.body])).toEqual([
      ['POST', '/api/devices/pairings', '{"name":"书房"}'],
      ['GET', '/api/devices/pairings/pair_1', undefined],
    ]);
  });

  it('执行 plan 的准备失败是非 2xx：issue_device_locked 的 409 带着原因抛出', async () => {
    const { fetch } = fakeFetch(() =>
      json(409, errorBody('issue_device_locked', 'Issue 只能在项目主设备上执行')),
    );
    await expect(
      createApiClient({ fetch }).executePlan('iss_1', 'ii_1', 1, { deviceId: 'dsp_b' }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'issue_device_locked',
    });
  });

  it('读取一个会话', async () => {
    const { fetch, requests } = fakeFetch(() => json(200, { session: { id: 'ses_1', issueId: 'iss_1' } }));
    const api = createApiClient({ fetch });

    await expect(api.getSession('ses_1')).resolves.toEqual({ id: 'ses_1', issueId: 'iss_1' });
    expect(requests[0]).toMatchObject({ method: 'GET', url: '/api/sessions/ses_1' });
  });

  it('改会话的 title：PATCH 这条会话，原样发出，清空发 null，返回改好的会话', async () => {
    const { fetch, requests } = fakeFetch(() => json(200, { session: { id: 'ses_1', title: ' 修正计数 ' } }));
    const api = createApiClient({ fetch });

    await expect(api.updateSessionTitle('ses_1', ' 修正计数 ')).resolves.toEqual({ id: 'ses_1', title: ' 修正计数 ' });
    await api.updateSessionTitle('ses_1', null);

    expect(requests.map(({ method, url, body }) => `${method} ${url} ${body}`)).toEqual([
      'PATCH /api/sessions/ses_1 {"title":" 修正计数 "}',
      'PATCH /api/sessions/ses_1 {"title":null}',
    ]);
  });

  it('重新回报：POST …/report，返回响应里的会话', async () => {
    const { fetch, requests } = fakeFetch(() =>
      json(200, { session: { id: 'ses_1', report: { status: 'reporting' } } }),
    );
    const api = createApiClient({ fetch });

    await expect(api.reportSession('ses_1')).resolves.toEqual({
      id: 'ses_1',
      report: { status: 'reporting' },
    });
    await api.reportSession('ses_1');

    expect(requests.map(({ method, url, body }) => `${method} ${url} ${body}`)).toEqual([
      'POST /api/sessions/ses_1/report {}',
      'POST /api/sessions/ses_1/report {}',
    ]);
  });

  it('提交：一次 GET …/submissions 读三种（验证、Code Review、成批的产物），返回里面的列表，原样（旧的在前）', async () => {
    const submissions = [
      { kind: 'verification', number: 1 },
      { kind: 'artifacts', number: 1 },
      { kind: 'review', number: 1 },
    ];
    const { fetch, requests } = fakeFetch(() => json(200, { submissions }));
    const api = createApiClient({ fetch });

    await expect(api.listSubmissions('iss_1')).resolves.toEqual(submissions);

    expect(requests.map(({ method, url, body }) => `${method} ${url} ${body}`)).toEqual([
      'GET /api/issues/iss_1/submissions undefined',
    ]);
  });

  it('提示词页的接力默认配置：读一份，按环节保存；null 是与执行相同', async () => {
    const settings = { review: { agent: 'codex', model: 'gpt-6', effort: 'high' }, verification: null };
    const { fetch, requests } = fakeFetch(() => json(200, { settings }));
    const api = createApiClient({ fetch });

    await expect(api.getFollowUpAgentSettings()).resolves.toEqual(settings);
    await expect(api.saveFollowUpAgentSettings({ kind: 'verification', selection: null })).resolves.toEqual(settings);

    expect(requests.map(({ method, url, body }) => `${method} ${url} ${body}`)).toEqual([
      'GET /api/follow-up-agent-settings undefined',
      'PUT /api/follow-up-agent-settings {"kind":"verification","selection":null}',
    ]);
  });

  it('文件：地址按文件的 id，…/files/:fileId，带两个版本的 query；页面上的图片、下载、新标签页都用它，不经过接口封装', () => {
    const api = createApiClient({ fetch: vi.fn() });
    expect(api.fileUrl('iss_1', 'fil_login')).toBe(
      `/api/issues/iss_1/files/fil_login?apiVersion=${API_VERSION}&tunnelVersion=${TUNNEL_VERSION}`,
    );
  });

  it('HTML 当页面看（框里、新标签页）：同一个地址加 view=page，Server 给片段补外壳；版本仍在 query 里', () => {
    const api = createApiClient({ fetch: vi.fn() });
    expect(api.pageUrl('iss_1', 'fil_design')).toBe(
      `/api/issues/iss_1/files/fil_design?view=page&apiVersion=${API_VERSION}&tunnelVersion=${TUNNEL_VERSION}`,
    );
  });

  it('HTML 内嵌在 plan 里预览：同一个地址加 view=embed，Server 拼好量尺寸的文档；版本仍在 query 里', () => {
    const api = createApiClient({ fetch: vi.fn() });
    expect(api.embedUrl('iss_1', 'fil_design')).toBe(
      `/api/issues/iss_1/files/fil_design?view=embed&apiVersion=${API_VERSION}&tunnelVersion=${TUNNEL_VERSION}`,
    );
  });

  it('读文本文件的开头：只读到上限为止，剩下的不再读，截断处的半个字符不要；没超过就是全文', async () => {
    const encoder = new TextEncoder();
    // Five chunks («日» is three bytes), and how many of them were pulled.
    let pulled = 0;
    const chunks = ['ab日', '日日', 'ab日', 'cd日', 'ef日'].map((text) => encoder.encode(text));
    const body = () =>
      new ReadableStream<Uint8Array>({
        pull(controller) {
          const chunk = chunks[pulled];
          pulled += 1;
          if (chunk) controller.enqueue(chunk);
          else controller.close();
        },
      });
    const { fetch, requests } = fakeFetch(
      () => new Response(body(), { headers: { 'content-type': 'text/plain; charset=utf-8' } }),
    );
    const api = createApiClient({ fetch });

    await expect(api.readFileText('iss_1', 'fil_log', 8)).resolves.toEqual({ text: 'ab日日', cut: true });
    // The stream pulls one chunk ahead of what is read: two read, the third ready, the rest never pulled.
    expect(pulled).toBeLessThanOrEqual(3);
    expect(requests.map(({ method, url }) => `${method} ${url}`)).toEqual(['GET /api/issues/iss_1/files/fil_log']);

    pulled = 0;
    await expect(api.readFileText('iss_1', 'fil_log', 1000)).resolves.toEqual({
      text: 'ab日日日ab日cd日ef日',
      cut: false,
    });
  });

  it('读文本文件只要开头：带 Range 要上限再多一个字节（多出来的那个说明后面还有），设备上的大日志不用整个读过来', async () => {
    const { fetch, requests } = fakeFetch(() => new Response('abc', { status: 206 }));
    const api = createApiClient({ fetch });
    await expect(api.readFileText('iss_1', 'fil_log', 1024)).resolves.toEqual({ text: 'abc', cut: false });
    expect(requests[0]!.headers.get('range')).toBe('bytes=0-1024');
  });

  it('用已有快照地址的 HEAD 核对附件名、类型和大小，不传设备路径', async () => {
    const { fetch, requests } = fakeFetch(
      () =>
        new Response(null, {
          headers: {
            'content-type': 'text/plain; charset=utf-8',
            'content-disposition': 'inline; filename="_ 1@2x.txt"; filename*=UTF-8\'\'%E5%9B%BE%201%402x.txt',
            'content-length': '312',
          },
        }),
    );
    await expect(createApiClient({ fetch }).coordinatorFileInfo('crd_1', 'cfl_2')).resolves.toEqual({
      name: '图 1@2x.txt',
      mime: 'text/plain',
      size: 312,
    });
    expect(requests[0]).toMatchObject({ method: 'HEAD', url: '/api/coordinators/crd_1/files/cfl_2' });
    const ascii = fakeFetch(
      () =>
        new Response(null, {
          headers: {
            'content-type': 'image/png',
            'content-disposition': 'inline; filename="CleanShot 1@2x.png"',
            'content-length': '52',
          },
        }),
    );
    await expect(createApiClient({ fetch: ascii.fetch }).coordinatorFileInfo('crd_1', 'cfl_2')).resolves.toEqual({
      name: 'CleanShot 1@2x.png',
      mime: 'image/png',
      size: 52,
    });
  });

  it('Coordinator 的文本文件（Artifact、附件）和 Issue 的一样读开头：自己的地址，带 Range，空文件是空的', async () => {
    const { fetch, requests } = fakeFetch(() => new Response('abcd', { status: 206 }));
    const api = createApiClient({ fetch });
    await expect(api.readCoordinatorFileText('crd_1', 'cfl_a/1', 3)).resolves.toEqual({ text: 'abc', cut: true });
    expect(requests.map(({ method, url }) => `${method} ${url}`)).toEqual([
      'GET /api/coordinators/crd_1/files/cfl_a%2F1',
    ]);
    expect(requests[0]!.headers.get('range')).toBe('bytes=0-3');
    const empty = fakeFetch(() => new Response(null, { status: 416 }));
    await expect(createApiClient({ fetch: empty.fetch }).readCoordinatorFileText('crd_1', 'cfl_e', 8)).resolves.toEqual(
      { text: '', cut: false },
    );
  });

  it('空文件：Range 读不出（416）就是空的，不是读不到', async () => {
    const { fetch } = fakeFetch(() => new Response(null, { status: 416, headers: { 'content-range': 'bytes */0' } }));
    const api = createApiClient({ fetch });
    await expect(api.readFileText('iss_1', 'fil_empty', 1024)).resolves.toEqual({ text: '', cut: false });
  });

  it('文件现在的情况：GET …/files/:fileId/state，原样返回；设备读不到时也是 200 加状态，只有请求本身失败才是 ApiError', async () => {
    const state = { state: 'gone', size: null, modifiedAt: null, message: 'ENOENT' };
    const { fetch, requests } = fakeFetch((r) =>
      r.url.includes('fil_x') ? json(404, errorBody('not_found', '没有这个文件')) : json(200, state),
    );
    const api = createApiClient({ fetch });
    await expect(api.fileState('iss_1', 'fil_big')).resolves.toEqual(state);
    await expect(api.fileState('iss_1', 'fil_x')).rejects.toMatchObject({ status: 404, code: 'not_found' });
    expect(requests.map(({ method, url }) => `${method} ${url}`)).toEqual([
      'GET /api/issues/iss_1/files/fil_big/state',
      'GET /api/issues/iss_1/files/fil_x/state',
    ]);
  });

  it('第一条消息的预览：描述原样发出，回答原样交回', async () => {
    const { fetch, requests } = fakeFetch(() => json(200, { text: ' 描述 ' }));
    const api = createApiClient({ fetch });
    await expect(api.previewPrompt({ description: ' 描述 ' })).resolves.toEqual({ text: ' 描述 ' });
    expect(requests.map(({ method, url, body }) => `${method} ${url} ${body}`)).toEqual([
      'POST /api/issues/preview {"description":" 描述 "}',
    ]);
  });

  it('第一条消息的预览带上初始会话：按设计提示词生成时 Server 标 origin', async () => {
    const { fetch, requests } = fakeFetch(() => json(200, { text: 'Design…', origin: 'design' }));
    const api = createApiClient({ fetch });
    const input = {
      description: '描述',
      initialKind: 'design' as const,
      designSkills: false,
      agent: 'claude' as const,
      title: '登录页',
      extraRequirements: null,
      issueId: 'iss_1',
    };
    await expect(api.previewPrompt(input)).resolves.toEqual({ text: 'Design…', origin: 'design' });
    expect(JSON.parse(requests[0]!.body!)).toEqual(input);
  });

  it('读文本文件失败：照样是 ApiError，带上 Server 的 code', async () => {
    const onUnauthorized = vi.fn();
    const { fetch } = fakeFetch((r) =>
      r.url.includes('fil_gone')
        ? json(410, errorBody('file_gone', '文件已经不在原来的位置'))
        : json(401, errorBody('unauthorized', '请先登录')),
    );
    const api = createApiClient({ fetch, onUnauthorized });
    await expect(api.readFileText('iss_1', 'fil_gone', 100)).rejects.toMatchObject({
      status: 410,
      code: 'file_gone',
    });
    await expect(api.readFileText('iss_1', 'fil_log', 100)).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('恢复会话时不带消息就不发 text', async () => {
    const { fetch, requests } = fakeFetch(() => json(200, { issue: {}, startError: null }));
    const api = createApiClient({ fetch });

    await api.resumeSession('ses_1');
    await api.resumeSession('ses_1', ' 继续 ');

    expect(requests[0]!.body).toBe('{}');
    expect(JSON.parse(requests[1]!.body!)).toEqual({ text: ' 继续 ' });
  });

  it('额度继续和取消自动继续：空请求体，继续返回启动的结果，取消返回 Issue', async () => {
    const issue = { id: 'iss_1', status: 'usage_limited' };
    const { fetch, requests } = fakeFetch(({ url }) =>
      url.endsWith('/continue') ? json(200, { issue, startError: null }) : json(200, { issue }),
    );
    const api = createApiClient({ fetch });

    await expect(api.continueSession('ses_1')).resolves.toEqual({ issue, startError: null });
    await expect(api.cancelAutoContinue('ses_1')).resolves.toEqual(issue);
    expect(requests.map(({ method, url, body }) => `${method} ${url} ${body}`)).toEqual([
      'POST /api/sessions/ses_1/continue {}',
      'POST /api/sessions/ses_1/auto-continue/cancel {}',
    ]);
  });

  it('读取草稿启动时会发送的内容', async () => {
    const { fetch, requests } = fakeFetch(() => json(200, { text: ' 原样 \n' }));
    const api = createApiClient({ fetch });

    await expect(api.issuePreview('iss_1')).resolves.toEqual({ text: ' 原样 \n' });
    expect(requests[0]).toMatchObject({ method: 'GET', url: '/api/issues/iss_1/preview' });
  });

  it('时间线的分页参数放进查询字符串', async () => {
    const { fetch, requests } = fakeFetch(() => json(200, { items: [], hasMore: false }));
    const api = createApiClient({ fetch });

    await api.listItems('ses_1');
    await api.listItems('ses_1', { before: 40, limit: 20 });
    await api.listItems('ses_1', { after: 7 });

    expect(requests.map((request) => request.url)).toEqual([
      '/api/sessions/ses_1/items',
      '/api/sessions/ses_1/items?before=40&limit=20',
      '/api/sessions/ses_1/items?after=7',
    ]);
  });

  it('204 没有响应内容', async () => {
    const { fetch } = fakeFetch(() => new Response(null, { status: 204 }));
    const api = createApiClient({ fetch });

    await expect(api.logout()).resolves.toBeUndefined();
  });

  it('出错时抛出 ApiError，带上状态码、code、message 和原始错误文本', async () => {
    const { fetch } = fakeFetch(() =>
      json(422, errorBody('not_a_git_repo', 'not a git repository', 'fatal: not a git repository')),
    );
    const api = createApiClient({ fetch });

    const error = await api.addProject({ path: '/tmp/x' }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 422,
      code: 'not_a_git_repo',
      message: 'not a git repository',
      detail: 'fatal: not a git repository',
    });
  });

  it('不认识的 code 也照样抛出，不做特殊处理', async () => {
    const { fetch } = fakeFetch(() => json(422, errorBody('something_new', '新的错误')));
    const api = createApiClient({ fetch });

    await expect(api.addProject({ path: '/a' })).rejects.toMatchObject({ code: 'something_new', message: '新的错误' });
  });

  it('响应不是 JSON 时（例如代理返回的网页）也得到 ApiError', async () => {
    const { fetch } = fakeFetch(
      () => new Response('<html>Bad Gateway</html>', { status: 502, statusText: 'Bad Gateway' }),
    );
    const api = createApiClient({ fetch });

    await expect(api.listProjects()).rejects.toMatchObject({ status: 502, code: 'http_502' });
  });

  it('连不上 Server 时得到 network_error', async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const api = createApiClient({ fetch });

    await expect(api.listProjects()).rejects.toMatchObject({ status: 0, code: 'network_error' });
  });

  it('登录被锁定时读出 Retry-After 的秒数', async () => {
    const { fetch } = fakeFetch(() =>
      json(429, errorBody('login_locked', '登录失败次数过多'), { 'retry-after': '540' }),
    );
    const api = createApiClient({ fetch });

    await expect(api.login('admin', 'wrong')).rejects.toMatchObject({
      status: 429,
      code: 'login_locked',
      retryAfterSeconds: 540,
    });
  });
});

describe('401 的处理', () => {
  it('任何接口返回 unauthorized 时通知登录失效', async () => {
    const onUnauthorized = vi.fn();
    const { fetch } = fakeFetch(() => json(401, errorBody('unauthorized', '请先登录')));
    const api = createApiClient({ fetch, onUnauthorized });

    await expect(api.getIssue('iss_1')).rejects.toMatchObject({ status: 401, code: 'unauthorized' });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('用户名或密码不正确不算登录失效', async () => {
    const onUnauthorized = vi.fn();
    const { fetch } = fakeFetch(() => json(401, errorBody('invalid_credentials', '用户名或密码不正确')));
    const api = createApiClient({ fetch, onUnauthorized });

    await expect(api.login('admin', 'wrong')).rejects.toMatchObject({ code: 'invalid_credentials' });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('查询当前用户时的 401 也通知，由调用方决定跳转', async () => {
    const onUnauthorized = vi.fn();
    const { fetch } = fakeFetch(() => json(401, errorBody('unauthorized', '请先登录')));
    const api = createApiClient({ fetch, onUnauthorized });

    await expect(api.me()).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});

describe('通行密钥的接口', () => {
  const HOST = { id: `rh_${'a'.repeat(43)}`, name: 'Atlas', publicKey: 'q83vEjRWeJq83vEjRWeJq83vEjRWeJq83vEjRWeJq80' };

  it('登录方式、登录、配对链接、注册：路径、方法和请求体照 Server', async () => {
    const user = { id: 'usr_1', username: 'me' };
    const { fetch, requests } = fakeFetch((r) => {
      if (r.url === '/api/auth/methods')
        return json(200, {
          ingress: 'tunnel',
          password: false,
          passkey: true,
          webOrigin: 'https://app.vibench.dev',
          accountMissing: false,
        });
      if (r.url.endsWith('/options')) return json(200, { challenge: 'c1', rpId: 'app.vibench.dev' });
      if (r.url === '/api/auth/passkey/link') return json(200, { expiresAt: '2026-10-28T12:15:00.000Z', host: HOST });
      return json(200, { user });
    });
    const api = createApiClient({ fetch });
    await expect(api.authMethods()).resolves.toMatchObject({ ingress: 'tunnel', passkey: true });
    await expect(api.passkeyLoginOptions()).resolves.toEqual({ challenge: 'c1', rpId: 'app.vibench.dev' });
    await expect(api.passkeyLogin({ id: 'cred', type: 'public-key' })).resolves.toEqual(user);
    await expect(api.passkeyLinkState('tok')).resolves.toEqual({ expiresAt: '2026-10-28T12:15:00.000Z', host: HOST });
    await expect(api.passkeyRegisterOptions('tok')).resolves.toMatchObject({ challenge: 'c1' });
    await expect(api.passkeyRegister('tok', ' iPhone ', { id: 'cred' })).resolves.toEqual(user);
    expect(requests.map((r) => [r.method, r.url, r.body])).toEqual([
      ['GET', '/api/auth/methods', undefined],
      ['POST', '/api/auth/passkey/login/options', '{}'],
      // The browser's response is the whole body, not wrapped.
      ['POST', '/api/auth/passkey/login', '{"id":"cred","type":"public-key"}'],
      // The token goes in a POST body, never the address: it stays out of the access logs.
      ['POST', '/api/auth/passkey/link', '{"token":"tok"}'],
      ['POST', '/api/auth/passkey/register/options', '{"token":"tok"}'],
      // The name exactly as written.
      ['POST', '/api/auth/passkey/register', '{"token":"tok","name":" iPhone ","response":{"id":"cred"}}'],
    ]);
  });

  it('补验：取选项、交回应，路径和请求体照 Server', async () => {
    const { fetch, requests } = fakeFetch((r) =>
      r.url.endsWith('/options')
        ? json(200, {
            challenge: 'c2',
            allowCredentials: [{ id: 'cred', type: 'public-key' }],
            userVerification: 'required',
          })
        : json(200, { verifiedUntil: '2026-11-03T12:05:00.000Z' }),
    );
    const api = createApiClient({ fetch });
    await expect(api.passkeyVerifyOptions()).resolves.toMatchObject({ challenge: 'c2', userVerification: 'required' });
    await expect(api.passkeyVerify({ id: 'cred', type: 'public-key' })).resolves.toEqual({
      verifiedUntil: '2026-11-03T12:05:00.000Z',
    });
    expect(requests.map((r) => [r.method, r.url, r.body])).toEqual([
      ['POST', '/api/auth/passkey/verify/options', '{}'],
      // The browser's response is the whole body, as for logging in.
      ['POST', '/api/auth/passkey/verify', '{"id":"cred","type":"public-key"}'],
    ]);
  });

  it('403 passkey_verification_required 不是登录没了：不调 onUnauthorized，交出 ApiError', async () => {
    const onUnauthorized = vi.fn();
    const { fetch } = fakeFetch(() =>
      json(403, errorBody('passkey_verification_required', '这项操作要先用通行密钥验证一次')),
    );
    const api = createApiClient({ fetch, onUnauthorized });
    await expect(api.createPasskeyLink()).rejects.toMatchObject({ status: 403, code: 'passkey_verification_required' });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('管理通行密钥、主机的中转状态和生成配对链接', async () => {
    const passkey = {
      id: 'pk_1',
      name: 'iPhone',
      createdAt: '2026-10-28T10:00:00.000Z',
      lastUsedAt: null,
      usable: true,
    };
    const status = {
      host: { id: HOST.id, name: 'Atlas' },
      direct: null,
      membership: 'joined',
      enabled: true,
      connection: 'connected',
      pairing: { available: true, reason: null },
    };
    const { fetch, requests } = fakeFetch((r) => {
      if (r.method === 'DELETE') return new Response(null, { status: 204 });
      if (r.method === 'PATCH') return json(200, { passkey: { ...passkey, name: 'iPhone 16' } });
      if (r.url === '/api/passkey-links')
        return json(200, { url: 'https://app.vibench.dev/#offer=e30', expiresAt: 'x' });
      if (r.url === '/api/relay/status' || r.url === '/api/relay/join') return json(200, status);
      return json(200, { passkeys: [passkey] });
    });
    const api = createApiClient({ fetch });
    await expect(api.listPasskeys()).resolves.toEqual([passkey]);
    await expect(api.renamePasskey('pk_1', 'iPhone 16')).resolves.toMatchObject({ name: 'iPhone 16' });
    await expect(api.deletePasskey('pk_1')).resolves.toBeUndefined();
    await expect(api.relayStatus()).resolves.toEqual(status);
    await expect(api.relayJoin({ code: 'sample' })).resolves.toEqual(status);
    await expect(api.createPasskeyLink()).resolves.toEqual({
      url: 'https://app.vibench.dev/#offer=e30',
      expiresAt: 'x',
    });
    expect(requests.map((r) => [r.method, r.url, r.body])).toEqual([
      ['GET', '/api/passkeys', undefined],
      ['PATCH', '/api/passkeys/pk_1', '{"name":"iPhone 16"}'],
      ['DELETE', '/api/passkeys/pk_1', undefined],
      ['GET', '/api/relay/status', undefined],
      ['POST', '/api/relay/join', '{"code":"sample"}'],
      ['POST', '/api/passkey-links', '{}'],
    ]);
  });

  it('接收通知的设备：读、开启（原样的名字和 keys）、改名、移除、测试', async () => {
    const subscription = {
      id: 'psub_1',
      name: ' iPhone · 主屏幕 App ',
      endpoint: 'https://web.push.apple.com/abc',
      createdAt: '2026-10-28T10:00:00.000Z',
      lastSuccessAt: null,
      lastFailureAt: null,
      lastFailure: null,
    };
    const { fetch, requests } = fakeFetch((r) => {
      if (r.method === 'DELETE') return new Response(null, { status: 204 });
      if (r.method === 'GET') return json(200, { publicKey: 'BKey', subscriptions: [subscription] });
      return json(200, { subscription });
    });
    const api = createApiClient({ fetch });
    await expect(api.pushSettings()).resolves.toEqual({ publicKey: 'BKey', subscriptions: [subscription] });
    const input = { endpoint: subscription.endpoint, keys: { p256dh: 'p', auth: 'a' }, name: subscription.name };
    await expect(api.subscribePush(input)).resolves.toEqual(subscription);
    await expect(api.renamePushSubscription('psub_1', 'iPhone')).resolves.toEqual(subscription);
    await expect(api.removePushSubscription('psub_1')).resolves.toBeUndefined();
    await expect(api.testPushSubscription('psub_1')).resolves.toEqual(subscription);
    expect(requests.map((r) => [r.method, r.url, r.body])).toEqual([
      ['GET', '/api/push', undefined],
      [
        'POST',
        '/api/push/subscriptions',
        '{"endpoint":"https://web.push.apple.com/abc","keys":{"p256dh":"p","auth":"a"},"name":" iPhone · 主屏幕 App "}',
      ],
      ['PATCH', '/api/push/subscriptions/psub_1', '{"name":"iPhone"}'],
      ['DELETE', '/api/push/subscriptions/psub_1', undefined],
      ['POST', '/api/push/subscriptions/psub_1/test', '{}'],
    ]);
  });

  it('测试通知失败带着 Server 的码：订阅失效 410 push_gone，其他 502 push_failed', async () => {
    const { fetch } = fakeFetch((r) =>
      r.url.endsWith('/psub_gone/test')
        ? json(410, errorBody('push_gone', '推送服务说这台设备的订阅已经失效'))
        : json(502, errorBody('push_failed', 'HTTP 403')),
    );
    const api = createApiClient({ fetch });
    await expect(api.testPushSubscription('psub_gone')).rejects.toMatchObject({ status: 410, code: 'push_gone' });
    await expect(api.testPushSubscription('psub_1')).rejects.toMatchObject({
      status: 502,
      code: 'push_failed',
      message: 'HTTP 403',
    });
  });

  it('通行密钥登录、注册的 401 留在页面上，不算登录失效', async () => {
    const onUnauthorized = vi.fn();
    const { fetch } = fakeFetch((r) =>
      r.url === '/api/auth/passkey/login'
        ? json(401, errorBody('passkey_unknown', '这台设备上没有能用的通行密钥。在 Mac 上生成配对链接，重新添加。'))
        : json(401, errorBody('passkey_failed', '通行密钥验证没有通过，请再试一次')),
    );
    const api = createApiClient({ fetch, onUnauthorized });
    await expect(api.passkeyLogin({ id: 'gone' })).rejects.toMatchObject({ status: 401, code: 'passkey_unknown' });
    await expect(api.passkeyRegister('tok', 'iPhone', {})).rejects.toMatchObject({ code: 'passkey_failed' });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('passkey_unknown 带出钥匙所属的 userId（页面拿它核对 handle）；别的错误没有', async () => {
    const { fetch } = fakeFetch((r) =>
      r.url === '/api/auth/passkey/login'
        ? json(401, { error: { code: 'passkey_unknown', message: '没有能用的通行密钥', userId: 'usr_1' } })
        : json(401, errorBody('passkey_other_host', '这把通行密钥不是这台主机现在的')),
    );
    const api = createApiClient({ fetch });
    await expect(api.passkeyLogin({ id: 'gone' })).rejects.toMatchObject({ code: 'passkey_unknown', userId: 'usr_1' });
    const other = await api.passkeyRegister('tok', 'iPhone', {}).catch((error: unknown) => error);
    expect(other).toMatchObject({ status: 401, code: 'passkey_other_host', userId: undefined });
  });
});

it('排队的三个接口：释放主分支、取消排队、立即开始', async () => {
  const { fetch, requests } = fakeFetch((r) =>
    r.url.endsWith('/now')
      ? json(200, { issue: { id: 'iss_a' }, startError: null })
      : json(200, { issue: { id: 'iss_a' } }),
  );
  const api = createApiClient({ fetch });
  await expect(api.releaseMainBranch('iss_a')).resolves.toEqual({ id: 'iss_a' });
  await expect(api.cancelQueue('iss_a')).resolves.toEqual({ id: 'iss_a' });
  await expect(api.runQueuedNow('iss_a')).resolves.toEqual({ issue: { id: 'iss_a' }, startError: null });
  expect(requests.map((r) => `${r.method} ${new URL(r.url, 'http://x').pathname}`)).toEqual([
    'POST /api/issues/iss_a/main-branch/release',
    'DELETE /api/issues/iss_a/queue',
    'POST /api/issues/iss_a/queue/now',
  ]);
});

it('保留占用的 Issue 列表，切换请求带确认字段', async () => {
  const blockers = [
    { id: 'iss_b', number: 12, title: '登录', status: 'running', queued: false },
    { id: 'iss_c', number: 15, title: '注册', status: 'waiting', queued: true },
  ];
  const { fetch, requests } = fakeFetch((r) =>
    r.url.endsWith('/worktree')
      ? json(200, { issue: { id: 'iss_a' } })
      : json(409, { error: { code: 'main_branch_busy', message: '占用', issues: blockers } }),
  );
  const api = createApiClient({ fetch });
  await expect(api.executePlan('iss_a', 'ii_a', 1)).rejects.toMatchObject({ issues: blockers });
  await expect(api.switchToWorktree('iss_a', { acknowledgeDirty: true })).resolves.toEqual({ id: 'iss_a' });
  expect(requests.at(-1)?.body).toBe('{"acknowledgeDirty":true}');
});
