import { Fragment, type ReactNode } from 'react';
import { CLIENT_VERSIONS } from '@/lib/connection/versions.ts';
import { shortBuild, WEB_BUILD } from '@/lib/web-build.ts';

// The pieces the hosted shell's pages share. Like the rest of src/hosted/, nothing here reads the
// local app's runtime: the shell talks to no server.

/** A section of a page under its heading, as on the devices and account pages. */
export function ShellSection({ title, children }: { title: string; children: ReactNode }) {
  const id = `section-${title}`;
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="text-sm font-bold text-muted-foreground">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Label and value pairs on a card. `mono` values are what a machine printed: ids, addresses. */
export function Facts({ rows, mono = [] }: { rows: Array<[string, string]>; mono?: string[] }) {
  return (
    <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4 rounded-lg border border-panel-edge bg-card px-4 py-1 text-[0.9375rem]">
      {rows.map(([label, value]) => (
        <Fragment key={label}>
          <dt className="border-b border-rule py-2.5 text-xs font-bold text-muted-foreground last-of-type:border-b-0">
            {label}
          </dt>
          <dd
            className={
              mono.includes(label)
                ? 'min-w-0 border-b border-rule py-2 font-mono text-[0.8125rem] wrap-anywhere last-of-type:border-b-0'
                : 'min-w-0 border-b border-rule py-2 last-of-type:border-b-0'
            }
          >
            {value}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}

/** Which web this is: its build id and the API and tunnel versions it speaks. */
export function BuildLine({ className }: { className?: string }) {
  if (WEB_BUILD.appName) return null;
  return (
    <p className={className ?? 'font-mono text-xs text-muted-foreground'}>
      网页 构建 {shortBuild(WEB_BUILD.build)} · API {CLIENT_VERSIONS.apiVersion} · 隧道 {CLIENT_VERSIONS.tunnelVersion}
    </p>
  );
}
