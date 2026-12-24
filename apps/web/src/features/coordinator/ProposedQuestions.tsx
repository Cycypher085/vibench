import { useContext } from 'react';
import type { CoordinatorQuestion } from '../../lib/api/types.ts';
import { cancelWords, proposalOf, proposedState } from '../../lib/coordinator-question.ts';
import { useEntryState } from '../../app/entry-memory.ts';
import { GoAsked, Ic } from './parts.tsx';
import { OptionWords } from './QuestionCard.tsx';

// Questions a Worker proposed (kb/docs/coordinator/ui/02-work.md「Worker 提的题」): a tag under the reply of
// the turn that proposed them, and the read-only words of each. Until the Coordinator sends them nothing here
// answers; once all are sent the tag opens their group on the answer panel.

/** Under a Worker's reply: what the turn proposed and where it stands. Nothing while the page has none of them. */
export function ProposalTag({
  seq,
  ids,
  questions,
}: {
  seq: number;
  ids: readonly string[] | undefined;
  questions: readonly CoordinatorQuestion[];
}) {
  const goAsked = useContext(GoAsked);
  const [open, setOpen] = useEntryState(`proposal:${seq}`, false);
  const proposal = proposalOf(ids, questions);
  if (!proposal) return null;
  const go = proposal.go;
  const reads = go === null || !goAsked;
  return (
    <div className="th-files th-prop">
      <button
        type="button"
        className={`achip prop${go === null ? ' held' : ''}`}
        aria-expanded={reads ? open : undefined}
        onClick={() => (reads ? setOpen(!open) : goAsked(go))}
      >
        <Ic name="ask" />
        <span className="at">{proposal.words}</span>
      </button>
      {reads && open ? (
        <ul className="prop-list" aria-label="Worker 提的题">
          {proposal.questions.map((question) => (
            <ProposedQuestion key={question.n} question={question} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** One proposed Question as the Worker wrote it, read only. */
function ProposedQuestion({ question }: { question: CoordinatorQuestion }) {
  const why = cancelWords(question);
  return (
    <li className="prop-q" data-question={question.n}>
      <p className="prop-head">
        <span className="id">Q{question.n}</span>
        <span className="g-q">{question.question}</span>
        <span className="prop-state">{proposedState(question)}</span>
      </p>
      {why ? <p className="g-why">{why}</p> : null}
      {question.impact ? <p className="prop-impact">{question.impact}</p> : null}
      <ul className="prop-opts" aria-label="选项">
        {question.options.map((option, index) => (
          <li key={option.name} className="opt">
            <OptionWords question={question} index={index} />
          </li>
        ))}
      </ul>
    </li>
  );
}
