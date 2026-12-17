import { describe, expect, it } from 'vitest';
import type { ClaudeRuntime } from '../src/lib/api/types.ts';
import {
  artifactLabel,
  claudeRuntimeSummary,
  diffOverride,
  listProblem,
  overrideItems,
  resolveRuntime,
  sameOverride,
  skillNameProblem,
} from '../src/lib/claude-runtime.ts';

// Claude 运行方式 on the web (kb/plans/2026-11-03-claude-runtime-settings.md PRD 2–4): the names the
// Agents page lets into its list, as the server checks them; an issue's override as the server keeps
// it (只记差异), so that 已改 N 项 on the form is what saving leaves; and the one-line summaries the
// form's row and a session's configuration share.

const LEAN: ClaudeRuntime = {
  artifact: 'off',
  claudeAiSkills: false,
  claudeAiPlugins: false,
  gitInstructions: false,
  manualOnlySkills: ['code-review', 'simplify', 'init'],
};

describe('skill 名字能不能加进清单（和 Server 的规则一样）', () => {
  it('字母或数字开头，字母、数字、点、下划线、短横线，可以带一个插件前缀', () => {
    for (const name of ['dataviz', 'plugin-authoring', 'a.b_c-d', '9lives', 'feature-dev:feature-dev', 'x:y'])
      expect(skillNameProblem(name, [])).toBeUndefined();
  });

  it('不合法的名字：空格、开头不是字母或数字、两个前缀、空的前缀，说出规则', () => {
    for (const name of [' dataviz', 'data viz', '-x', '.x', 'a:b:c', ':x', 'x:', 'skill/x', '名字'])
      expect(skillNameProblem(name, [])).toBe(
        '只能用字母、数字、点、下划线和短横线，以字母或数字开头；可以带一个插件前缀，例如 plugin:skill',
      );
  });

  it('超过 128 个字符', () => {
    expect(skillNameProblem('a'.repeat(128), [])).toBeUndefined();
    expect(skillNameProblem('a'.repeat(129), [])).toBe('名字不能超过 128 个字符');
  });

  it('清单里已经有（区分大小写，和 Server 一样）', () => {
    expect(skillNameProblem('init', LEAN.manualOnlySkills)).toBe('清单里已经有 init');
    expect(skillNameProblem('Init', LEAN.manualOnlySkills)).toBeUndefined();
  });

  it('清单满 100 个就不能再加', () => {
    const full = Array.from({ length: 100 }, (_, index) => `s${index}`);
    expect(skillNameProblem('dataviz', full)).toBe('清单最多 100 个');
    expect(skillNameProblem('dataviz', full.slice(1))).toBeUndefined();
  });

  it('输入框是空的：不算问题（只是还不能添加）', () => {
    expect(skillNameProblem('', [])).toBeUndefined();
  });
});

describe('整份清单能不能保存', () => {
  it('合法、不重复、不超过 100 个：可以', () => {
    expect(listProblem(LEAN.manualOnlySkills)).toBeUndefined();
    expect(listProblem([])).toBeUndefined();
  });

  it('有不合法的、重复的或超过 100 个：说是哪一个', () => {
    expect(listProblem(['dataviz', 'data viz'])).toBe(
      'data viz：只能用字母、数字、点、下划线和短横线，以字母或数字开头；可以带一个插件前缀，例如 plugin:skill',
    );
    expect(listProblem(['init', 'dataviz', 'init'])).toBe('init 重复了');
    expect(listProblem(Array.from({ length: 101 }, (_, index) => `s${index}`))).toBe('清单最多 100 个');
  });
});

describe('Issue 的覆盖：合成、只记差异', () => {
  it('合成：覆盖的项盖在账号默认上；清单覆盖为 [] 时不隐藏任何 skill', () => {
    expect(resolveRuntime(LEAN, null)).toEqual(LEAN);
    expect(resolveRuntime(LEAN, { artifact: 'on', gitInstructions: true })).toEqual({
      ...LEAN,
      artifact: 'on',
      gitInstructions: true,
    });
    expect(resolveRuntime(LEAN, { manualOnlySkills: [] })).toEqual({ ...LEAN, manualOnlySkills: [] });
  });

  it('只记差异：和账号默认相同的项去掉，什么都不剩就是 null', () => {
    expect(diffOverride(LEAN, { artifact: 'on', claudeAiSkills: false, gitInstructions: true })).toEqual({
      artifact: 'on',
      gitInstructions: true,
    });
    expect(diffOverride(LEAN, { artifact: 'off', claudeAiPlugins: false })).toBeNull();
    expect(diffOverride(LEAN, null)).toBeNull();
  });

  it('清单覆盖为 []：账号的清单不空时算一项，空的时候不算', () => {
    expect(diffOverride(LEAN, { manualOnlySkills: [] })).toEqual({ manualOnlySkills: [] });
    expect(diffOverride({ ...LEAN, manualOnlySkills: [] }, { manualOnlySkills: [] })).toBeNull();
  });

  it('键的顺序固定（Artifact、两项同步、git 指令、清单），和 Server 存下的一样', () => {
    const kept = diffOverride(LEAN, { manualOnlySkills: [], gitInstructions: true, artifact: 'design_skills' });
    expect(Object.keys(kept!)).toEqual(['artifact', 'gitInstructions', 'manualOnlySkills']);
  });

  it('两份覆盖是否相同：不看键的顺序，null 和空的一样', () => {
    expect(sameOverride({ artifact: 'on', gitInstructions: true }, { gitInstructions: true, artifact: 'on' })).toBe(
      true,
    );
    expect(sameOverride(null, null)).toBe(true);
    expect(sameOverride(null, {})).toBe(true);
    expect(sameOverride({ artifact: 'on' }, null)).toBe(false);
    expect(sameOverride({ artifact: 'on' }, { artifact: 'design_skills' })).toBe(false);
    expect(sameOverride({ manualOnlySkills: [] }, {})).toBe(false);
  });

  it('改了哪些项：只列和账号默认不同的，按固定的顺序写成「Artifact 全开、git 指令 开」', () => {
    expect(overrideItems(LEAN, null)).toEqual([]);
    expect(overrideItems(LEAN, { gitInstructions: true, artifact: 'on' })).toEqual(['Artifact 全开', 'git 指令 开']);
    expect(
      overrideItems(LEAN, {
        artifact: 'design_skills',
        claudeAiSkills: true,
        claudeAiPlugins: true,
        manualOnlySkills: [],
      }),
    ).toEqual(['Artifact 只要设计 skill', '同步的 skill 开', '同步的插件 开', '隐藏清单里的 skill 关']);
    // Saved before the account changed to the same: following it now, not a change.
    expect(overrideItems({ ...LEAN, artifact: 'on' }, { artifact: 'on' })).toEqual([]);
    expect(overrideItems({ ...LEAN, gitInstructions: true }, { gitInstructions: false })).toEqual(['git 指令 关']);
  });
});

describe('一行的摘要（表单的跟随行和会话的配置区共用）', () => {
  it('全部关闭：写全部关闭，再写几个 skill 只能手动调用', () => {
    expect(claudeRuntimeSummary(LEAN)).toBe('全部关闭，3 个 skill 只能手动调用');
  });

  it('先列开着的项，按固定的顺序', () => {
    expect(claudeRuntimeSummary({ ...LEAN, artifact: 'design_skills', gitInstructions: true })).toBe(
      '开着 Artifact（只要设计 skill）、git 指令，3 个 skill 只能手动调用',
    );
    expect(
      claudeRuntimeSummary({
        artifact: 'on',
        claudeAiSkills: true,
        claudeAiPlugins: true,
        gitInstructions: true,
        manualOnlySkills: [],
      }),
    ).toBe('开着 Artifact（全开）、同步的 skill、同步的插件、git 指令，不隐藏 skill');
  });

  it('Server 多出来的 Artifact 取值：原样写出来，不当成关', () => {
    expect(artifactLabel('preview')).toBe('preview');
    expect(claudeRuntimeSummary({ ...LEAN, artifact: 'preview' })).toBe(
      '开着 Artifact（preview），3 个 skill 只能手动调用',
    );
  });

  it('三档的名字', () => {
    expect([artifactLabel('off'), artifactLabel('design_skills'), artifactLabel('on')]).toEqual([
      '关',
      '只要设计 skill',
      '全开',
    ]);
  });
});
