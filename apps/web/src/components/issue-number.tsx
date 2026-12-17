/** A project-local issue number, quieter than its title. */
export function IssueNumber({ number }: { number: number }) {
  return <span className="font-normal tabular-nums text-muted-foreground">#{number}</span>;
}
