// The release workflow started by hand with the action `withdraw`, on the tag of the version (kb/docs/deployment.md
// 「撤回」): marks its public Release as a prerelease, which GitHub allows for an immutable one too. That is the half of
// `pnpm release withdraw` that needs no access to the app site; the same command does the other half afterwards.
import { runScript, summarize } from '../outputs.ts';
import { gh, isStable, releaseOf, releases, stableVersions } from '../published.ts';
import { withdraw as checked } from '../stable.ts';

function withdraw() {
  const { GITHUB_REF_TYPE: type, GITHUB_REF_NAME: tag = '' } = process.env;
  const version = tag.slice(1);
  if (type !== 'tag' || !tag.startsWith('v') || !isStable(version))
    throw Error('从要撤回的版本的标签运行，例如 gh workflow run release.yml --ref v1.3.0 -f action=withdraw');
  const all = releases();
  const release = releaseOf(tag, all);
  if (!release || release.draft) throw Error(tag + ' 没有公开，不用撤回');
  const withdrawn = !release.prerelease;
  if (withdrawn)
    checked(
      version,
      stableVersions(all),
      () => {},
      () => void gh('edit', tag, '--prerelease'),
    );
  const previous = stableVersions(all).find((other) => other !== version);
  summarize(
    [
      `## Vibench ${version} 已在 GitHub 上撤回`,
      `它现在是预发布版本，最新的稳定版是 ${previous}。`,
      '### 下一步',
      `在开发主机运行 \`pnpm release withdraw ${version} --yes\`，把 app 站切回 ${previous}。在那之前 \`vibench upgrade\` 和官网的安装命令仍会拿到 ${version}。`,
    ].join('\n\n') + '\n',
  );
  return { version, previous, withdrawn };
}

if (import.meta.main) await runScript(withdraw);
