/** Numeric input identifies one issue; other input searches its title. */
export function matchesIssue(issue: { number: number; title: string }, query: string): boolean {
  const text = query.trim();
  return /^#?\d+$/.test(text)
    ? issue.number === Number(text.replace(/^#/, ''))
    : issue.title.toLocaleLowerCase().includes(text.toLocaleLowerCase());
}
