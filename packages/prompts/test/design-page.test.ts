import { PAGE_SCRIPT_SOURCES, PAGE_STYLE_SOURCES } from '@vibench/connection/artifact-page';
import { describe, expect, it } from '@vibench/test-kit';
import { DESIGN_PAGE_FORMAT_SKILL, DESIGN_PAGE_FORMAT_SPEC, designPageFormat } from '../src/blocks/design-page.ts';
import { DESIGN_PROMPT_DEFAULT } from '../src/defaults/design.ts';
import { GOAL_SCOPE } from '../src/defaults/template.ts';

// 「设计」提示词的 {{pageFormat}}（kb/plans/2026-11-10-design-session-artifact-pages.md，phase B）：会话带设计
// skill 时点名 artifact-design，不带时是页面规范本身。哪种会话用哪份、首条消息怎么渲染，由 Server 的测试经接口核对。

describe('「设计」提示词的 {{pageFormat}}', () => {
  it('默认内容：设计会话出 2–3 版、不改代码，Goal 决定范围，页面怎么写，放在 tmp/，写完结束回合列出文件，后面是描述和额外要求', () => {
    expect(DESIGN_PROMPT_DEFAULT).toBe([
      'This is a design session. Produce 2–3 comparable design alternatives for this issue. Do not change project code or configuration.',
      GOAL_SCOPE,
      '{{pageFormat}}',
      'Save the files under tmp/ in the working directory. When the designs are ready, end your turn and list the files in your reply.',
      '', '{{issueDescription}}', '', '{{extraRequirements}}',
    ].join('\n'));
  });

  it('带设计 skill：只点名 artifact-design，不发布，不复述页面规范', () => {
    expect(DESIGN_PAGE_FORMAT_SKILL).toContain('artifact-design skill');
    expect(DESIGN_PAGE_FORMAT_SKILL).toContain('Do not publish');
    expect(DESIGN_PAGE_FORMAT_SKILL).not.toMatch(/cdnjs|<title>|prefers-color-scheme/);
  });

  it('不带 skill 或用 Codex：页面规范五条，不点名 skill', () => {
    expect(DESIGN_PAGE_FORMAT_SPEC).not.toContain('artifact-design');
    expect(DESIGN_PAGE_FORMAT_SPEC).toContain('self-contained .html file');
    expect(DESIGN_PAGE_FORMAT_SPEC).toContain('starting with <title> and <style>. No <!doctype>, <html>, <head> or <body>');
    expect(DESIGN_PAGE_FORMAT_SPEC).toContain('images as data: URIs');
    expect(DESIGN_PAGE_FORMAT_SPEC).toContain('cannot make network requests or load files next to it');
    expect(DESIGN_PAGE_FORMAT_SPEC).toContain('phone width (about 400px)');
    expect(DESIGN_PAGE_FORMAT_SPEC).toContain('prefers-color-scheme');
  });

  it('不带 skill 的取值包含查看器白名单的每一个来源', () => {
    for (const source of [...PAGE_SCRIPT_SOURCES, ...PAGE_STYLE_SOURCES])
      expect(DESIGN_PAGE_FORMAT_SPEC, source).toContain(source.replace(/^https:\/\//, '').replace(/\/$/, ''));
  });

  it('带设计 skill 的会话点名 skill，不带的写明格式（带不带由 Server 的 designSkillsOn 决定）', () => {
    expect(designPageFormat(true)).toBe(DESIGN_PAGE_FORMAT_SKILL);
    expect(designPageFormat(false)).toBe(DESIGN_PAGE_FORMAT_SPEC);
  });
});
