import { expectTypeOf, it } from '@vibench/test-kit';
import type { CategoryType, IssueGlance, Open, Project, ProjectCategoryCount, ProjectSummary } from '../src/index.ts';

it('lists projects with a count per category, the latest activity and the latest issue creation', () => {
  expectTypeOf<CategoryType>().toEqualTypeOf<'backlog' | 'todo' | 'in_progress' | 'in_review' | 'to_merge' | 'done'>();
  expectTypeOf<ProjectCategoryCount>().toEqualTypeOf<{
    categoryId: string;
    type: Open<CategoryType>;
    name: string;
    position: number;
    count: number;
  }>();
  expectTypeOf<ProjectSummary>().toExtend<Project>();
  expectTypeOf<ProjectSummary['categoryCounts']>().toEqualTypeOf<ProjectCategoryCount[]>();
  expectTypeOf<ProjectSummary['lastActivityAt']>().toEqualTypeOf<string | null>();
  expectTypeOf<ProjectSummary['lastIssueCreatedAt']>().toEqualTypeOf<string | null>();
  expectTypeOf<IssueGlance['category']['type']>().toEqualTypeOf<Open<CategoryType>>();
});
