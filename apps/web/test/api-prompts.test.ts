import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from '../src/lib/api/client.ts';

// The prompt calls of the HTTP API (kb/docs/server-api.md「提示词」): listing, saving exactly as
// written, back to the default, and the preview of a draft, with sample values or an issue's.

function fakeFetch(respond: (url: string, method: string) => unknown, status = 200) {
  const requests: Array<[string, string, string | undefined]> = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    requests.push([method, String(input), typeof init?.body === 'string' ? init.body : undefined]);
    return new Response(JSON.stringify(respond(String(input), method)), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  });
  return { fetch, requests };
}

const PROMPT = { key: 'merge', title: '合并', content: 'mine', customized: true };

describe('提示词的接口', () => {
  it('列出：GET /api/prompts，回的是提示词的数组', async () => {
    const { fetch, requests } = fakeFetch(() => ({ prompts: [PROMPT] }));
    const api = createApiClient({ fetch });
    await expect(api.listPrompts()).resolves.toEqual([PROMPT]);
    expect(requests).toEqual([['GET', '/api/prompts', undefined]]);
  });

  it('保存：PUT 原样发送内容（首尾空白、换行都在），恢复默认：DELETE 不带请求体，都回这一项', async () => {
    const { fetch, requests } = fakeFetch(() => ({ prompt: PROMPT }));
    const api = createApiClient({ fetch });
    await expect(api.savePrompt('merge', '  Merge {{branch}}\n\n')).resolves.toEqual(PROMPT);
    await expect(api.resetPrompt('merge')).resolves.toEqual(PROMPT);
    expect(requests).toEqual([
      ['PUT', '/api/prompts/merge', '{"content":"  Merge {{branch}}\\n\\n"}'],
      ['DELETE', '/api/prompts/merge', undefined],
    ]);
  });

  it('预览：没选 Issue 时只发内容，选了就带上 issueId，回的是渲染后的全文', async () => {
    const { fetch, requests } = fakeFetch(() => ({ text: 'You are in the merge phase' }));
    const api = createApiClient({ fetch });
    await expect(api.promptPreview('merge', { content: '{{phase}} ' })).resolves.toBe('You are in the merge phase');
    await api.promptPreview('merge', { content: '{{phase}}', issueId: 'iss_1' });
    expect(requests).toEqual([
      ['POST', '/api/prompts/merge/preview', '{"content":"{{phase}} "}'],
      ['POST', '/api/prompts/merge/preview', '{"content":"{{phase}}","issueId":"iss_1"}'],
    ]);
  });

  it('key 放进地址前先编码', async () => {
    const { fetch, requests } = fakeFetch(() => ({ prompt: PROMPT }));
    const api = createApiClient({ fetch });
    await api.resetPrompt('a/b');
    expect(requests[0]![1]).toBe('/api/prompts/a%2Fb');
  });

  it('400 invalid_request 原样成为 ApiError，message 是 Server 点名的变量', async () => {
    const { fetch } = fakeFetch(
      () => ({ error: { code: 'invalid_request', message: '提示词里有不存在的变量：{{targetBranch}}' } }),
      400,
    );
    const api = createApiClient({ fetch });
    const error = await api.savePrompt('merge', '{{targetBranch}}').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'invalid_request',
      message: '提示词里有不存在的变量：{{targetBranch}}',
    });
  });
});

const TEMPLATE = { id: 'stp_1', builtin: false, title: '补测试', sessionName: 'tests', content: 'mine' };

describe('会话模板的接口', () => {
  it('列出：GET /api/session-templates，回的是模板的数组', async () => {
    const { fetch, requests } = fakeFetch(() => ({ templates: [TEMPLATE] }));
    const api = createApiClient({ fetch });
    await expect(api.listSessionTemplates()).resolves.toEqual([TEMPLATE]);
    expect(requests).toEqual([['GET', '/api/session-templates', undefined]]);
  });

  it('新建 POST、修改 PUT：三项原样发送（首尾空白、换行都在），回这个模板；删除 DELETE 不带请求体', async () => {
    const { fetch, requests } = fakeFetch((_url, method) => (method === 'DELETE' ? null : { template: TEMPLATE }));
    const api = createApiClient({ fetch });
    const input = { title: ' 补测试 ', sessionName: 'tests', content: '给 {{issueId}} 补测试。\n' };
    await expect(api.createSessionTemplate(input)).resolves.toEqual(TEMPLATE);
    await expect(api.updateSessionTemplate('stp_1', input)).resolves.toEqual(TEMPLATE);
    await api.deleteSessionTemplate('stp_1');
    const body = JSON.stringify(input);
    expect(requests).toEqual([
      ['POST', '/api/session-templates', body],
      ['PUT', '/api/session-templates/stp_1', body],
      ['DELETE', '/api/session-templates/stp_1', undefined],
    ]);
  });

  it('删除回 204、没有响应体：照样算成功', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    await expect(createApiClient({ fetch }).deleteSessionTemplate('stp_1')).resolves.toBeUndefined();
  });

  it('按 Issue 渲染：POST 空对象，回 name 和填好的正文', async () => {
    const { fetch, requests } = fakeFetch(() => ({ name: 'rework', text: 'The work so far…' }));
    const api = createApiClient({ fetch });
    await expect(api.renderSessionTemplate('iss_1', 'rework')).resolves.toEqual({
      name: 'rework',
      text: 'The work so far…',
    });
    expect(requests).toEqual([['POST', '/api/issues/iss_1/session-templates/rework/render', '{}']]);
  });

  it('id 放进地址前先编码', async () => {
    const { fetch, requests } = fakeFetch(() => ({ template: TEMPLATE }));
    const api = createApiClient({ fetch });
    await api.updateSessionTemplate('a/b', { title: 't', sessionName: 'n', content: 'c' });
    expect(requests[0]![1]).toBe('/api/session-templates/a%2Fb');
  });

  it('409 template_title_taken、template_builtin 原样成为 ApiError', async () => {
    const { fetch } = fakeFetch(() => ({ error: { code: 'template_title_taken', message: '已经有叫「返工」的模板了，换一个名字' } }), 409);
    await expect(
      createApiClient({ fetch }).createSessionTemplate({ title: '返工', sessionName: 'n', content: 'c' }),
    ).rejects.toMatchObject({ status: 409, code: 'template_title_taken', message: '已经有叫「返工」的模板了，换一个名字' });
  });
});

describe('新建会话的接口', () => {
  it('POST /api/issues/:id/sessions：请求体原样发出，回 StartResult', async () => {
    const result = { issue: { id: 'iss_1' }, startError: null };
    const { fetch, requests } = fakeFetch(() => result);
    const api = createApiClient({ fetch });
    const input = {
      name: 'rework',
      title: null,
      goal: '先读记录',
      templateId: 'rework',
      prompt: ' 先读记录。\n',
      agent: 'claude' as const,
      model: 'claude-opus-5-5',
      effort: 'high',
      planMode: false,
      interrupt: true,
    };
    await expect(api.createSession('iss_1', input)).resolves.toEqual(result);
    expect(requests).toEqual([['POST', '/api/issues/iss_1/sessions', JSON.stringify(input)]]);
  });

  it('422 invalid_session_name、409 issue_busy 原样成为 ApiError', async () => {
    const { fetch } = fakeFetch(() => ({ error: { code: 'invalid_session_name', message: '✖ name不能超过 24 个字符\n  → at name' } }), 422);
    await expect(
      createApiClient({ fetch }).createSession('iss_1', { name: 'n'.repeat(25), goal: 'g', templateId: 'blank', prompt: 'p', agent: 'claude', model: 'm' }),
    ).rejects.toMatchObject({ status: 422, code: 'invalid_session_name' });
  });
});

describe('Side Agent 的设置和设备的模型目录', () => {
  const SETTINGS = { agent: 'claude', model: 'claude-haiku-5-5', effort: null };

  it('读：GET /api/side-agent-settings，回的是 settings', async () => {
    const { fetch, requests } = fakeFetch(() => ({ settings: SETTINGS }));
    const api = createApiClient({ fetch });
    await expect(api.getSideAgentSettings()).resolves.toEqual(SETTINGS);
    expect(requests).toEqual([['GET', '/api/side-agent-settings', undefined]]);
  });

  it('存：PUT 原样发送选的 Agent、模型和 effort（null 也照发），回的是存下的', async () => {
    const { fetch, requests } = fakeFetch(() => ({ settings: { ...SETTINGS, model: 'claude-sonnet-5-5' } }));
    const api = createApiClient({ fetch });
    await expect(
      api.saveSideAgentSettings({ agent: 'claude', model: 'claude-sonnet-5-5', effort: null }),
    ).resolves.toEqual({ ...SETTINGS, model: 'claude-sonnet-5-5' });
    expect(requests).toEqual([
      ['PUT', '/api/side-agent-settings', '{"agent":"claude","model":"claude-sonnet-5-5","effort":null}'],
    ]);
  });

  it('设备的模型目录：给了项目就带上 projectId，不给（提示词页，不属于哪个项目）就不带', async () => {
    const { fetch, requests } = fakeFetch(() => ({ agents: [] }));
    const api = createApiClient({ fetch });
    await api.listAgents('dsp_1', 'prj_1', true);
    await api.listAgents('dsp_1', undefined, true);
    await api.listAgents('dsp_1', undefined);
    expect(requests.map(([, url]) => url)).toEqual([
      '/api/devices/dsp_1/agents?projectId=prj_1&refresh=1',
      '/api/devices/dsp_1/agents?refresh=1',
      '/api/devices/dsp_1/agents',
    ]);
    requests.length = 0;
    await api.listAgentVersions('dsp_1');
    await api.updateAgent('dsp_1', 'codex');
    expect(requests.map(([method, url]) => [method, url])).toEqual([
      ['GET', '/api/devices/dsp_1/agents/versions'],
      ['POST', '/api/devices/dsp_1/agents/codex/update'],
    ]);
  });
});
