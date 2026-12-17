import { describe, expectTypeOf, it } from '@vibench/test-kit';
import type { AttachmentUpload, Issue, IssueAttachment, IssueEditChange, IssueInput } from '../src/index.ts';

describe('issue attachments', () => {
  it('the issue view carries its attachments, each an item with its file in version 1', () => {
    expectTypeOf<Issue['attachments']>().toEqualTypeOf<IssueAttachment[]>();
    expectTypeOf<IssueAttachment>().toEqualTypeOf<{
      id: string;
      fileId: string;
      name: string;
      mime: string;
      size: number;
      width: number | null;
      height: number | null;
      createdAt: string;
    }>();
  });

  it('an upload is held under its own id until an issue is saved with it', () => {
    expectTypeOf<AttachmentUpload>().toEqualTypeOf<{
      id: string;
      name: string;
      mime: string;
      size: number;
      width: number | null;
      height: number | null;
    }>();
  });

  it('saving gives the complete list of ids, or leaves it out to keep it as it is', () => {
    expectTypeOf<IssueInput['attachments']>().toEqualTypeOf<string[] | undefined>();
  });

  it('an edit records the attachment names before and after', () => {
    expectTypeOf<Extract<IssueEditChange, { field: 'attachments' }>>().toEqualTypeOf<{
      field: 'attachments';
      before: string[];
      after: string[];
    }>();
  });
});
