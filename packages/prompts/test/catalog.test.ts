import { describe, expect, it } from '@vibench/test-kit';
import { CATALOG, checkPrompt, renderPrompt } from '../src/index.ts';

// The prompts page lists the prompts in this order, and every default passes the check a saved text
// gets: main flows have verbatim snapshots in test/messages/.

describe('提示词目录', () => {
  it('按提示词页的顺序列出 10 段', () => {
    expect(Object.keys(CATALOG)).toEqual(['planning', 'design', 'execute', 'merge', 'rebase', 'session_note', 'rework', 'reporter', 'review', 'verification']);
  });

  it.each(Object.entries(CATALOG))('%s：默认内容通过保存时的检查，示例值填满它的每个变量', (_key, prompt) => {
    expect(checkPrompt(prompt.content, prompt.variables, prompt.required)).toBeNull();
    const names = prompt.variables.map((variable) => variable.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(Object.hasOwn(prompt.sample, name), name).toBe(true);
    expect(renderPrompt(prompt.content, prompt.sample)).not.toMatch(/\{\{\s*[A-Za-z_]\w*\s*\}\}/);
  });
});

describe('保存前的检查', () => {
  const variables = [{ name: 'issueDescription', description: '' }, { name: 'plan', description: '' }];

  it('返回给人看的说明，没有问题时是 null', () => {
    expect(checkPrompt(' \n\t', variables)).toBe('提示词不能为空或只有空白');
    expect(checkPrompt('{{plan}}', variables, ['issueDescription'])).toBe('提示词里必须有 {{issueDescription}}');
    expect(checkPrompt('{{ issueDescription }} {{zz}} {{yy}} {{zz}}', variables)).toBe('提示词里有不存在的变量：{{zz}}、{{yy}}');
    expect(checkPrompt('{{issueDescription}} {x} {{ 1a }}', variables, ['issueDescription'])).toBeNull();
  });
});
