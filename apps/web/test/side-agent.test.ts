import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { SideAgentSettings } from '../src/lib/api/types.ts';
import { queryKeys } from '../src/lib/query-keys.ts';
import { directoryDevice, REPORTER_DEFAULT, sideAgentEdited, sideAgentRequest } from '../src/lib/side-agent.ts';
import { ServerSync } from '../src/lib/sync.ts';
import { device } from '../src/storybook/fixtures.ts';

// The side agent's model under the 找总结 prompt (M2 PRD「辅助 Agent 用什么模型」, kb/docs/server-api.md
// 「会话的总结」): picked from a device's model directory, since the prompts page belongs to no
// project; saved as chosen, no effort as null; changed only when it differs from what is saved.

const SAVED: SideAgentSettings = { agent: 'claude', model: 'claude-haiku-5-5', effort: null };

const mini = device({ id: 'dsp_mini', name: 'Mac mini', masterOf: ['prj_1'], online: true });
const laptop = device({ id: 'dsp_laptop', name: 'MacBook Pro', masterOf: [], online: true });
const studio = device({ id: 'dsp_studio', name: 'Mac Studio', masterOf: ['prj_2'], online: false });

describe('按哪台设备的模型目录选', () => {
  it('选过的设备还在列表里就用它', () => {
    expect(directoryDevice([mini, laptop], 'dsp_laptop')).toBe('dsp_laptop');
  });

  it('没选过：在线的、是某个项目主设备的那台优先，其次任何在线的，再其次离线的主设备，最后第一台', () => {
    expect(directoryDevice([laptop, studio, mini])).toBe('dsp_mini');
    expect(directoryDevice([laptop, studio])).toBe('dsp_laptop');
    expect(directoryDevice([{ ...laptop, online: false }, studio])).toBe('dsp_studio');
    expect(directoryDevice([{ ...laptop, online: false }])).toBe('dsp_laptop');
  });

  it('选过的设备不在了（移除了）：回到默认；还没读到设备或没有设备：没有', () => {
    expect(directoryDevice([mini, laptop], 'dsp_gone')).toBe('dsp_mini');
    expect(directoryDevice([mini, { ...laptop, removed: true }], 'dsp_laptop')).toBe('dsp_mini');
    expect(directoryDevice(undefined, 'dsp_mini')).toBeUndefined();
    expect(directoryDevice([])).toBeUndefined();
  });
});

describe('改过没有、发什么', () => {
  it('Agent、模型、effort 有一项和保存的不同就是改过', () => {
    expect(sideAgentEdited(SAVED, { agent: 'claude', model: 'claude-haiku-5-5', effort: null })).toBe(false);
    expect(sideAgentEdited(SAVED, { agent: 'claude', model: 'claude-sonnet-5-5', effort: null })).toBe(true);
    expect(sideAgentEdited(SAVED, { agent: 'claude', model: 'claude-haiku-5-5', effort: 'low' })).toBe(true);
  });

  it('请求是选的样子，没有 effort 就是 null（不带 effort，用模型自己的默认值）', () => {
    expect(sideAgentRequest({ agent: 'claude', model: 'claude-sonnet-5-5', effort: 'medium' })).toEqual({
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      effort: 'medium',
    });
    expect(sideAgentRequest({ agent: 'claude', model: 'claude-sonnet-5-5', effort: null })).toEqual({
      agent: 'claude',
      model: 'claude-sonnet-5-5',
      effort: null,
    });
  });
});

describe('跟随最新的 Sonnet：Reporter 的默认，也能选回来', () => {
  it('存的是不带版本号的名字，effort 用模型自己的', () => {
    expect(sideAgentRequest(REPORTER_DEFAULT)).toEqual({ agent: 'claude', model: 'sonnet', effort: null });
  });

  it('选过别的模型以后选回它：算改过；已经在跟随的再选一次：没有改', () => {
    expect(sideAgentEdited(SAVED, REPORTER_DEFAULT)).toBe(true);
    expect(sideAgentEdited({ ...REPORTER_DEFAULT, provider: 'subscription' }, REPORTER_DEFAULT)).toBe(false);
  });
});

describe('缓存 sync.storeSideAgentSettings', () => {
  it('存下的设置写进缓存，读者马上看到', () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const sync = new ServerSync(queryClient, { listItems: vi.fn() });
    const next: SideAgentSettings = { agent: 'claude', model: 'claude-sonnet-5-5', effort: 'low' };
    queryClient.setQueryData(queryKeys.sideAgentSettings, SAVED);
    sync.storeSideAgentSettings(next);
    expect(queryClient.getQueryData(queryKeys.sideAgentSettings)).toEqual(next);
  });
});
