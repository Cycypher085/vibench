import type { AgentIssueTree, AgentTreeArtifactFile, AgentTreeCheck, AgentTreeFiles, AgentTreeType } from '@vibench/http';

// The issue's materials as a tree (kb/plans/2026-11-21-session-goals-and-issue-materials.md「会话说明和
// CLI 中的 Issue 材料树」): the session note's {{issueMaterials}} and `vibench tree` print this text for
// the same metadata, so the two can be compared word for word. Kinds in a fixed order, only the ones
// with something in them; each lists oldest first; without full the last level is folded into a count.
// A plan's version is one line in both: its text is read with `vibench plan show --version N`, and the
// file the agent wrote it in is not listed (it has later versions in it). Titles and file names are as
// given, but for control characters, escaped so that every entry stays one line.

interface Node {
  label: string;
  children: Node[];
}

/** What a kind is called when the issue has none of it. */
const NONE: Record<AgentTreeType, string> = {
  attachment: 'attachments',
  plan: 'plan',
  artifact: 'artifacts',
  verification: 'verifications',
  review: 'Code Reviews',
};

/** The tree of the issue's materials; one line when it has none of the kinds asked for. */
export function renderIssueTree(tree: AgentIssueTree): string {
  const groups = groupsOf(tree);
  if (!groups.length) return emptyTree(tree.number, tree.type);
  return [`Issue #${tree.number}`, ...branches(groups, '')].join('\n');
}

/** The line for an issue without materials, or without the one kind asked for; number is null only for an issue not saved yet. */
export function emptyTree(number: number | null, type: AgentTreeType | null): string {
  const issue = number === null ? 'This issue' : `Issue #${number}`;
  if (type !== null) return `${issue} has no ${NONE[type]}.`;
  return `${issue} has no materials yet: no attachments, plan, artifacts, verifications or Code Reviews.`;
}

function groupsOf(tree: AgentIssueTree): Node[] {
  const groups: Node[] = [];
  const { attachments, plan, artifacts, verifications, reviews } = tree;
  if (attachments?.length) groups.push(node(`Attachments (${attachments.length})`, attachments.map((name) => node(oneLine(name)))));
  if (plan?.length)
    groups.push(node(`Plan (${counted(plan.length, 'version')})`, plan.map(({ version, state }) => node(`v${version} (${state})`))));
  if (artifacts && (artifacts.submissions.length || artifacts.unsubmitted.count)) {
    const batches = artifacts.submissions.map(({ number, title, files }) =>
      folder(`#${number}${title ? ` ${oneLine(title)}` : ''}`, files, artifactLine),
    );
    if (artifacts.unsubmitted.count) batches.push(folder('without a submission', artifacts.unsubmitted, artifactLine));
    groups.push(node(`Artifacts (${counted(artifacts.submissions.length, 'submission')})`, batches));
  }
  if (verifications?.length) groups.push(node(`Verifications (${verifications.length})`, verifications.map(checkNode)));
  if (reviews?.length) groups.push(node(`Code Reviews (${reviews.length})`, reviews.map(checkNode)));
  return groups;
}

/** A verification or a Code Review: its verdict and whether it was invalidated, then its verification plan, report and evidence. */
function checkNode(check: AgentTreeCheck): Node {
  const marks = [check.verdict, check.invalidated ? 'invalidated' : null].filter((mark) => mark !== null);
  const children = [
    ...single('verification plan', check.verificationPlan),
    ...(check.report.count ? single('report', check.report) : [node('no report')]),
    ...(check.evidence.count ? [folder('evidence', check.evidence, oneLine)] : []),
  ];
  return node(`#${check.number}${marks.length ? ` (${marks.join(', ')})` : ''}`, children);
}

/** A file in a role of its own: the role, with its name when the files are listed. */
function single(role: string, files: AgentTreeFiles): Node[] {
  if (!files.count) return [];
  return files.listed ? files.listed.map((name) => node(`${role}: ${oneLine(name)}`)) : [node(role)];
}

/** A group of files as a folder: how many, and each of them when they are listed. */
function folder<Entry>(name: string, files: AgentTreeFiles<Entry>, line: (entry: Entry) => string): Node {
  return node(`${name}/ (${counted(files.count, 'file')})`, (files.listed ?? []).map((entry) => node(line(entry))));
}

/**
 * The file's name as submitted, and which version of which artifact it is. A migration may have
 * renamed the artifact since: then the line also says the name to read it by.
 */
function artifactLine({ name, artifact }: AgentTreeArtifactFile): string {
  if (artifact === null) return oneLine(name);
  if (artifact.name === name) return `${oneLine(name)} (v${artifact.version})`;
  return `${oneLine(name)} (v${artifact.version}, read as ${oneLine(artifact.name)})`;
}

function node(label: string, children: Node[] = []): Node {
  return { label, children };
}

function counted(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function branches(nodes: Node[], prefix: string): string[] {
  return nodes.flatMap((each, index) => {
    const last = index === nodes.length - 1;
    return [`${prefix}${last ? '└── ' : '├── '}${each.label}`, ...branches(each.children, prefix + (last ? '    ' : '│   '))];
  });
}

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const ESCAPES: Record<string, string> = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };

/** Text kept as it is but for control characters and line separators, written as escapes. */
function oneLine(text: string): string {
  return text.replace(CONTROL, (char) => ESCAPES[char] ?? `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
}
