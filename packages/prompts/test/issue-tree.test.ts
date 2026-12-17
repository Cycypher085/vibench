import type { AgentIssueTree, AgentTreeArtifactFile, AgentTreeCheck, AgentTreeFiles } from '@vibench/http';
import { describe, expect, it } from '@vibench/test-kit';
import { renderIssueTree } from '../src/index.ts';

// The issue's materials as a tree (kb/plans/2026-11-21-session-goals-and-issue-materials.md「会话说明和 CLI
// 中的 Issue 材料树」「材料目录的取数与拼装」): the session note's {{issueMaterials}} and `vibench tree`
// print this text for the same metadata.

const files = <Entry = string>(count: number, listed: Entry[] | null = null): AgentTreeFiles<Entry> => ({ count, listed });
const none = files(0);
const noArtifacts = files<AgentTreeArtifactFile>(0);

function check(number: number, changes: Partial<AgentTreeCheck> = {}): AgentTreeCheck {
  return { number, verdict: null, invalidated: false, report: files(1), verificationPlan: none, evidence: none, ...changes };
}

/** An issue with two rounds of design: the plan's example tree, collapsed. */
const TWO_ROUNDS: AgentIssueTree = {
  number: 42,
  full: false,
  type: null,
  attachments: ['mobile-reference.png'],
  plan: [{ version: 1, state: 'revised' }, { version: 2, state: 'pending' }],
  artifacts: {
    submissions: [
      { number: 1, title: '第一轮布局', files: files(3) },
      { number: 2, title: '手机筛选细化', files: files(2) },
    ],
    unsubmitted: noArtifacts,
  },
  verifications: [check(1, { verdict: 'fail', evidence: files(4) })],
  reviews: [check(1, { evidence: files(1) })],
};

/** The same issue expanded: the second round brought layout-a.html again, as its second version. */
const TWO_ROUNDS_FULL: AgentIssueTree = {
  ...TWO_ROUNDS,
  full: true,
  artifacts: {
    submissions: [
      { number: 1, title: '第一轮布局', files: files(3, [{ name: 'layout-a.html', artifact: { name: 'layout-a.html', version: 1 } }, { name: 'layout-b.html', artifact: { name: 'layout-b.html', version: 1 } }, { name: 'notes.md', artifact: { name: 'notes.md', version: 1 } }]) },
      { number: 2, title: '手机筛选细化', files: files(2, [{ name: 'layout-a.html', artifact: { name: 'layout-a.html', version: 2 } }, { name: 'filter.png', artifact: { name: 'filter.png', version: 1 } }]) },
    ],
    unsubmitted: files(0, []),
  },
  verifications: [check(1, { verdict: 'fail', report: files(1, ['verification-report.md']), verificationPlan: files(0, []), evidence: files(4, ['1.png', '2.png', '3.png', 'log.txt']) })],
  reviews: [check(1, { report: files(1, ['review-report.md']), verificationPlan: files(0, []), evidence: files(1, ['diff.txt']) })],
};

const EMPTY: AgentIssueTree = {
  number: 7,
  full: false,
  type: null,
  attachments: [],
  plan: [],
  artifacts: { submissions: [], unsubmitted: noArtifacts },
  verifications: [],
  reviews: [],
};

/** Only one kind asked for: the others are null. */
function only(tree: AgentIssueTree, type: NonNullable<AgentIssueTree['type']>): AgentIssueTree {
  return {
    ...tree,
    type,
    attachments: type === 'attachment' ? tree.attachments : null,
    plan: type === 'plan' ? tree.plan : null,
    artifacts: type === 'artifact' ? tree.artifacts : null,
    verifications: type === 'verification' ? tree.verifications : null,
    reviews: type === 'review' ? tree.reviews : null,
  };
}

describe('Issue 材料树', () => {
  it('有过两轮设计的 Issue：按类型分组、各组计数，末层折叠，和 plan 里的样例逐字相同', () => {
    expect(renderIssueTree(TWO_ROUNDS)).toBe([
      'Issue #42',
      '├── Attachments (1)',
      '│   └── mobile-reference.png',
      '├── Plan (2 versions)',
      '│   ├── v1 (revised)',
      '│   └── v2 (pending)',
      '├── Artifacts (2 submissions)',
      '│   ├── #1 第一轮布局/ (3 files)',
      '│   └── #2 手机筛选细化/ (2 files)',
      '├── Verifications (1)',
      '│   └── #1 (fail)',
      '│       ├── report',
      '│       └── evidence/ (4 files)',
      '└── Code Reviews (1)',
      '    └── #1',
      '        ├── report',
      '        └── evidence/ (1 file)',
    ].join('\n'));
  });

  it('展开到具体文件：同名文件在两批里各自保留，带它自己的版本号；报告和证据列出文件名', () => {
    expect(renderIssueTree(TWO_ROUNDS_FULL)).toBe([
      'Issue #42',
      '├── Attachments (1)',
      '│   └── mobile-reference.png',
      '├── Plan (2 versions)',
      '│   ├── v1 (revised)',
      '│   └── v2 (pending)',
      '├── Artifacts (2 submissions)',
      '│   ├── #1 第一轮布局/ (3 files)',
      '│   │   ├── layout-a.html (v1)',
      '│   │   ├── layout-b.html (v1)',
      '│   │   └── notes.md (v1)',
      '│   └── #2 手机筛选细化/ (2 files)',
      '│       ├── layout-a.html (v2)',
      '│       └── filter.png (v1)',
      '├── Verifications (1)',
      '│   └── #1 (fail)',
      '│       ├── report: verification-report.md',
      '│       └── evidence/ (4 files)',
      '│           ├── 1.png',
      '│           ├── 2.png',
      '│           ├── 3.png',
      '│           └── log.txt',
      '└── Code Reviews (1)',
      '    └── #1',
      '        ├── report: review-report.md',
      '        └── evidence/ (1 file)',
      '            └── diff.txt',
    ].join('\n'));
  });

  it('plan 的每一版在折叠和展开时都只是一行，不出现文件路径', () => {
    const plan = (tree: AgentIssueTree) => renderIssueTree(only(tree, 'plan')).split('\n');
    expect(plan(TWO_ROUNDS)).toEqual(['Issue #42', '└── Plan (2 versions)', '    ├── v1 (revised)', '    └── v2 (pending)']);
    expect(plan(TWO_ROUNDS_FULL)).toEqual(plan(TWO_ROUNDS));
    const one = renderIssueTree({ ...only(TWO_ROUNDS, 'plan'), plan: [{ version: 1, state: 'executed' }] });
    expect(one).toBe('Issue #42\n└── Plan (1 version)\n    └── v1 (executed)');
  });

  it('旧的验证：带验证方案时多列一项，多份证据计数；缺报告的如实写出；已失效的加 invalidated', () => {
    const tree = only({
      ...TWO_ROUNDS,
      verifications: [
        check(1, { verdict: 'pass', verificationPlan: files(1), evidence: files(3) }),
        check(2, { verdict: 'needs_user', report: none }),
        check(3, { verdict: 'pass', invalidated: true, evidence: files(1) }),
      ],
    }, 'verification');
    expect(renderIssueTree(tree)).toBe([
      'Issue #42',
      '└── Verifications (3)',
      '    ├── #1 (pass)',
      '    │   ├── verification plan',
      '    │   ├── report',
      '    │   └── evidence/ (3 files)',
      '    ├── #2 (needs_user)',
      '    │   └── no report',
      '    └── #3 (pass, invalidated)',
      '        ├── report',
      '        └── evidence/ (1 file)',
    ].join('\n'));
    const full = { ...tree, full: true, verifications: [check(1, { verdict: 'pass', report: files(1, ['verification-report.md']), verificationPlan: files(1, ['verification-list.md']), evidence: files(2, ['a.png', 'b.png']) })] };
    expect(renderIssueTree(full).split('\n').slice(2)).toEqual([
      '    └── #1 (pass)',
      '        ├── verification plan: verification-list.md',
      '        ├── report: verification-report.md',
      '        └── evidence/ (2 files)',
      '            ├── a.png',
      '            └── b.png',
    ]);
  });

  it('没有提交带来的产物版本单列在各批之后，保留它们真实的版本号', () => {
    const tree = only({ ...TWO_ROUNDS, artifacts: { submissions: [{ number: 1, title: 'r', files: files(1) }], unsubmitted: files(2) } }, 'artifact');
    expect(renderIssueTree(tree)).toBe('Issue #42\n└── Artifacts (1 submission)\n    ├── #1 r/ (1 file)\n    └── without a submission/ (2 files)');
    const full = { ...tree, full: true, artifacts: { submissions: [], unsubmitted: files(2, [{ name: 'old.png', artifact: { name: 'old.png', version: 1 } }, { name: 'old.png', artifact: { name: 'old.png', version: 2 } }]) } };
    expect(renderIssueTree(full)).toBe([
      'Issue #42',
      '└── Artifacts (0 submissions)',
      '    └── without a submission/ (2 files)',
      '        ├── old.png (v1)',
      '        └── old.png (v2)',
    ].join('\n'));
  });

  it('只看一种材料：保留 Issue 根节点，其他分组消失；展开也只展开这一种', () => {
    expect(renderIssueTree(only(TWO_ROUNDS, 'artifact'))).toBe('Issue #42\n└── Artifacts (2 submissions)\n    ├── #1 第一轮布局/ (3 files)\n    └── #2 手机筛选细化/ (2 files)');
    const lines = renderIssueTree(only(TWO_ROUNDS_FULL, 'artifact')).split('\n');
    expect(lines[1]).toBe('└── Artifacts (2 submissions)');
    expect(lines).toContain('    │   ├── layout-a.html (v1)');
    expect(lines).toContain('        ├── layout-a.html (v2)');
    expect(lines.join('\n')).not.toMatch(/Plan|Verifications|Attachments|Code Reviews/);
    expect(renderIssueTree(only(TWO_ROUNDS, 'attachment'))).toBe('Issue #42\n└── Attachments (1)\n    └── mobile-reference.png');
    expect(renderIssueTree(only(TWO_ROUNDS, 'review')).split('\n')[1]).toBe('└── Code Reviews (1)');
  });

  it('默认只列有材料的类型，顺序固定', () => {
    const tree = { ...EMPTY, reviews: [check(1)], attachments: ['a.png'] };
    expect(renderIssueTree(tree)).toBe('Issue #7\n├── Attachments (1)\n│   └── a.png\n└── Code Reviews (1)\n    └── #1\n        └── report');
  });

  it('整个 Issue 还没有材料时是一行说明；只看的那一种没有材料时只说这一种', () => {
    expect(renderIssueTree(EMPTY)).toBe('Issue #7 has no materials yet: no attachments, plan, artifacts, verifications or Code Reviews.');
    expect(renderIssueTree({ ...EMPTY, full: true })).toBe(renderIssueTree(EMPTY));
    expect(renderIssueTree(only(EMPTY, 'attachment'))).toBe('Issue #7 has no attachments.');
    expect(renderIssueTree(only(EMPTY, 'plan'))).toBe('Issue #7 has no plan.');
    expect(renderIssueTree(only(EMPTY, 'artifact'))).toBe('Issue #7 has no artifacts.');
    expect(renderIssueTree(only(EMPTY, 'verification'))).toBe('Issue #7 has no verifications.');
    expect(renderIssueTree(only(EMPTY, 'review'))).toBe('Issue #7 has no Code Reviews.');
    expect(renderIssueTree(only(TWO_ROUNDS, 'plan'))).not.toContain('has no');
  });

  it('标题和文件名原样，只有控制字符转义成一行', () => {
    const tree: AgentIssueTree = {
      ...EMPTY,
      full: true,
      attachments: ['a\nb.png', ' 空格 .png'],
      artifacts: { submissions: [{ number: 1, title: '两行\r\n标题\t{{x}}', files: files(1, [{ name: 'x\u0007y.txt', artifact: { name: 'x\u0007y.txt', version: 1 } }]) }], unsubmitted: files(0, []) },
    };
    expect(renderIssueTree(tree).split('\n')).toEqual([
      'Issue #7',
      '├── Attachments (2)',
      '│   ├── a\\nb.png',
      '│   └──  空格 .png',
      '└── Artifacts (1 submission)',
      '    └── #1 两行\\r\\n标题\\t{{x}}/ (1 file)',
      '        └── x\\u0007y.txt (v1)',
    ]);
  });

  it('迁移改过产物名的旧文件：写提交时的文件名，再写读它用的产物名；两个名字都只转义控制字符', () => {
    const renamed = (name: string, artifact: string, version: number) => ({ name, artifact: { name: artifact, version } });
    const tree = {
      ...EMPTY,
      full: true,
      artifacts: {
        submissions: [{ number: 1, title: '验证清单', files: files(2, [renamed('verification-list.md', 'verification-list（自建）.md', 1), renamed('a\tb.md', 'a\tb（自建）.md', 2)]) }],
        unsubmitted: files(1, [renamed('old.md', 'old（自建）.md', 1)]),
      },
    };
    expect(renderIssueTree(tree).split('\n')).toEqual([
      'Issue #7',
      '└── Artifacts (1 submission)',
      '    ├── #1 验证清单/ (2 files)',
      '    │   ├── verification-list.md (v1, read as verification-list（自建）.md)',
      '    │   └── a\\tb.md (v2, read as a\\tb（自建）.md)',
      '    └── without a submission/ (1 file)',
      '        └── old.md (v1, read as old（自建）.md)',
    ]);
  });

  it('没有标题的一批只写序号；不是某个产物版本的文件不带版本号', () => {
    const tree = { ...EMPTY, full: true, artifacts: { submissions: [{ number: 1, title: '', files: files(1, [{ name: 'x.txt', artifact: null }]) }], unsubmitted: files(0, []) } };
    expect(renderIssueTree(tree)).toBe('Issue #7\n└── Artifacts (1 submission)\n    └── #1/ (1 file)\n        └── x.txt');
  });
});
