import type { createMemoryRouter } from 'react-router';

// Where a page story is now: the memory router the story renders the app in (.storybook/preview.tsx
// keeps it here), so that a story can say which address a click went to, not only what it shows.

export const storyRouter: { current: ReturnType<typeof createMemoryRouter> | undefined } = { current: undefined };

