import { expectTypeOf, it } from '@vibench/test-kit';
import type { AgentReportManifest, AgentFileEntry, RequestBody, IssueItemVersion } from '../src/index.ts';

it('accepts an optional plan snapshot in a Reporter manifest', () => {
  expectTypeOf<AgentReportManifest['plan']>().toEqualTypeOf<AgentFileEntry | undefined>();
});

it('marks Reporter plans on requests and version views without requiring a source on old plans', () => {
  expectTypeOf<Extract<RequestBody, { kind: 'plan' }>['via']>().toEqualTypeOf<'reporter' | undefined>();
  expectTypeOf<IssueItemVersion['via']>().toEqualTypeOf<'reporter' | undefined>();
  expectTypeOf<{ kind: 'plan'; native: true }>().toExtend<RequestBody>();
});
