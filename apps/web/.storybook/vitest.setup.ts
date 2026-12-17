import { setProjectAnnotations } from '@storybook/react-vite';
import { beforeAll } from 'vitest';
import preview from './preview.tsx';

// The story tests (test/stories.test.tsx) run every story with the same setup as Storybook.
const annotations = setProjectAnnotations([preview]);

beforeAll(annotations.beforeAll);
