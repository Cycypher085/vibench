import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { ArtifactItem, LatchItem, RuntimeItems, SwitchItem } from '@/features/agents/ClaudeRuntimeForm.tsx';
import type { ClaudeRuntime, ClaudeRuntimeOverride } from '@/lib/api/types.ts';
import { diffOverride, HIDE_LIST_TITLE, resolveRuntime, SWITCHES } from '@/lib/claude-runtime.ts';

/** The panel's values: the runtime's items, the list only as whether it is hidden. */
type Choice = Omit<ClaudeRuntime, 'manualOnlySkills'> & { hideList: boolean };

function choiceOf(account: ClaudeRuntime, override: ClaudeRuntimeOverride | null): Choice {
  const { manualOnlySkills: _, ...items } = resolveRuntime(account, override);
  return { ...items, hideList: override?.manualOnlySkills === undefined };
}

/**
 * 调整 of the issue's Claude runtime (plan PRD 3): each item with the Agents page's control, starting
 * from what the issue's Claude sessions run with now; an item that differs from the account's is
 * marked 已改 with the account's value beside it. The list itself is the Agents page's: here only
 * whether it is hidden, the way there in a new tab so the form stays. 全部跟随默认 takes every item back to the account's; 确定 closes with the
 * items that differ (`diffOverride`, as the server keeps them), null when none does; 取消 changes
 * nothing. Nothing is saved here: the override goes with the issue's other settings.
 */
export function ClaudeRuntimeOverrideDialog({
  account,
  override,
  onClose,
  onPick,
}: {
  account: ClaudeRuntime;
  override: ClaudeRuntimeOverride | null;
  onClose: () => void;
  onPick: (override: ClaudeRuntimeOverride | null) => void;
}) {
  const [choice, setChoice] = useState(() => choiceOf(account, override));
  const listed = account.manualOnlySkills.length;
  const picked = (): ClaudeRuntimeOverride | null => {
    const { hideList, ...items } = choice;
    return diffOverride(account, { ...items, ...(hideList ? {} : { manualOnlySkills: [] }) });
  };
  const following = picked() === null;

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>调整：Claude 运行方式</SheetTitle>
        </SheetHeader>
        <SheetDescription className="px-4">
          这个 Issue 之后新开的 Claude 会话按这里运行，Codex 会话不受影响。和 Agents 页相同的项跟着 Agents 页变；随
          Issue 的其他设置一起保存。
        </SheetDescription>
        <div className="min-h-0 space-y-3 overflow-y-auto p-4">
          <RuntimeItems>
            <ArtifactItem
              value={choice.artifact}
              standard={account.artifact}
              onChange={(artifact) => setChoice({ ...choice, artifact })}
            />
            {SWITCHES.map((key) => (
              <SwitchItem
                key={key}
                item={key}
                on={choice[key]}
                standard={account[key]}
                onChange={(on) => setChoice({ ...choice, [key]: on })}
              />
            ))}
            <LatchItem
              title={HIDE_LIST_TITLE}
              on={choice.hideList}
              changed={listed > 0 && !choice.hideList}
              standard="开"
              disabled={listed === 0}
              onChange={(hideList) => setChoice({ ...choice, hideList })}
              note={
                listed === 0
                  ? 'Agents 页的清单是空的，没有要隐藏的 skill。'
                  : choice.hideList
                    ? `隐藏 Agents 页清单里的 ${listed} 个 skill，Agent 不会自己选用。`
                    : '这个 Issue 的会话不隐藏任何 skill。'
              }
            />
          </RuntimeItems>
          <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
            清单本身在{' '}
            <Link
              to={v1.agents()}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-foreground underline underline-offset-2"
            >
              Agents 页
              <ExternalLink aria-hidden className="ml-0.5 inline size-3 align-[-0.0625rem]" />
              <span className="sr-only">（在新标签页打开）</span>
            </Link>{' '}
            修改。
          </p>
        </div>
        <div className="flex shrink-0 gap-2 border-t border-panel-edge px-4 pt-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="min-h-11 flex-1 whitespace-normal"
            disabled={following}
            onClick={() => setChoice(choiceOf(account, null))}
          >
            全部跟随默认
          </Button>
          <Button type="button" className="min-h-11 flex-[1.4] whitespace-normal" onClick={() => onPick(picked())}>
            确定
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
