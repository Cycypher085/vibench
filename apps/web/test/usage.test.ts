import { usagePages } from '@vibench/connection/usage';
import { expect, it } from 'vitest';
import { pageReport } from '../src/lib/usage.ts';

it('任意参数值和地址尾部都不会进入上报内容', () => {
  let seed = 20261217;
  const value = () => 'private-' + (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0);
  for (const template of usagePages) {
    for (let n = 0; n < 8; n++) {
      const path = template.replace(/:\w+/g, value);
      expect(pageReport(path + '?' + value() + '#' + value(), false)).toEqual({ page: template });
    }
  }
});

it('只发已知页面模板，走查只带布尔标记', () => {
  expect(pageReport('/welcome', false)).toEqual({ page: '/welcome' });
  expect(pageReport('/v1/issues/123?session=private', true)).toEqual({ page: '/v1/issues/:issueId', agentCheck: true });
  expect(pageReport('/coordinators/private', false)).toEqual({ page: '/coordinators/:coordinatorId' });
  expect(pageReport('/projects/private', false)).toEqual({ page: '/projects/:projectId' });
  expect(pageReport('/v1/prompts/templates/new', false)).toEqual({ page: '/v1/prompts/templates/new' });
  expect(pageReport('/unknown', false)).toBeUndefined();
});
