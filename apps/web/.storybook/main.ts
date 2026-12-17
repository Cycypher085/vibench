import type { StorybookConfig } from '@storybook/react-vite';
import { fakeRuntime } from './fake-runtime.ts';

// Picks up vite.config.ts (React, Tailwind, the @ alias) and adds the pretend server.
const config: StorybookConfig = {
  stories: ['../src/**/*.stories.tsx'],
  framework: '@storybook/react-vite',
  core: { disableTelemetry: true, disableWhatsNewNotifications: true },
  viteFinal: (vite) => ({ ...vite, plugins: [...(vite.plugins ?? []), fakeRuntime()] }),
};

export default config;
