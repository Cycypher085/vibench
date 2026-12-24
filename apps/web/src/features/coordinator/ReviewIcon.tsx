import { CircleCheck, CircleSlash, MessageSquareText, Pause } from 'lucide-react';
import type { CoordinatorReview } from '@/lib/api/types.ts';
import './review.css';

const ICONS = { lgtm: CircleCheck, comments: MessageSquareText, shelved: Pause, withdrawn: CircleSlash };
const WORDS = { waiting: '等你审阅', lgtm: 'LGTM', comments: '提过意见', shelved: '已搁置', withdrawn: '不用看了' };

/**
 * Where a file the user was asked to review stands; `unsent`, filled: what was done with it in the viewer and is not
 * sent. `named`: the words are beside it already.
 */
export function ReviewIcon({
  state,
  unsent,
  named,
}: {
  state: CoordinatorReview['state'];
  unsent?: boolean;
  named?: boolean;
}) {
  const Icon = state === 'waiting' ? null : ICONS[state];
  return (
    <span
      className={`rv-ic ${state}${unsent ? ' on' : ''}`}
      {...(named ? { 'aria-hidden': true } : { role: 'img', 'aria-label': WORDS[state] })}
    >
      {Icon ? <Icon aria-hidden /> : null}
    </span>
  );
}
