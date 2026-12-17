// Where the issue page comes to rest, as scroll positions. The register (Register.tsx) rests the
// page there; the question card (QuestionForm.tsx) moves it there as its tabs change; opening an
// earlier session (EarlierSession.tsx) takes the page away from it.

/** A question claude waits on, to be answered on the page (QuestionForm). */
const WAITING_QUESTION = '[data-waiting-question]';

/** The end of the page, right above the controls. */
export function endTop(): number {
  return document.documentElement.scrollHeight - window.innerHeight;
}

/** The top of the question that waits, below the top bar; none when it fits above the end. */
function questionTop(): number | undefined {
  const question = document.querySelector(WAITING_QUESTION);
  if (!question) return undefined;
  const bar = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
  const top = question.getBoundingClientRect().top + window.scrollY - bar - 8;
  return top < endTop() ? Math.max(0, top) : undefined;
}

/**
 * Where the page comes to rest: at its end, right above the controls. A question that waits is
 * read from its top, so when it is longer than the screen the page rests at its top instead.
 */
export function restTop(): number {
  return questionTop() ?? endTop();
}
