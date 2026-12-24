import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { v1 } from '@/app/paths.ts';
import { world } from '@/storybook/fixtures.ts';
import { server } from '@/storybook/runtime.ts';
import { AgentsPage } from './AgentsPage.tsx';

const meta = {
  title: '页面/Agents',
  id: 'page-agents',
  component: AgentsPage,
  parameters: { url: v1.agents(), world: world() },
} satisfies Meta<typeof AgentsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ClaudeApiKey: Story = {
  name: 'Claude API：候选测试、更换和清除凭证',
  play: async ({ canvasElement }) => {
    const card = within(await within(canvasElement).findByRole('region', { name: 'Claude API 凭证' }));
    await userEvent.click(await card.findByRole('button', { name: '配置 API Key' }));
    const candidate = 'example-credential-only-1234';
    const input = card.getByLabelText('API Key');
    await expect(input).toHaveAttribute('type', 'password');
    await userEvent.type(input, candidate);
    await userEvent.click(card.getByRole('button', { name: '测试待保存的 Key' }));
    await expect(await card.findByText('API Key 可用。')).toBeVisible();
    await expect((await server.api.getClaudeApiCredentials()).configured).toBe(false);
    await userEvent.click(card.getByRole('button', { name: '保存' }));
    await expect(await card.findByText('example…1234')).toBeVisible();
    await expect(card.queryByLabelText('API Key')).toBeNull();
    await expect(canvasElement).not.toHaveTextContent(candidate);

    const replace = card.getByRole('button', { name: '更换' });
    await waitFor(() => expect(replace).toBeEnabled());
    await userEvent.click(replace);
    await userEvent.type(card.getByLabelText('API Key'), 'fixture-replacement-5678');
    await userEvent.click(card.getByRole('button', { name: '保存' }));
    await expect(await card.findByText('fixture…5678')).toBeVisible();
    const clearButton = card.getByRole('button', { name: '清除' });
    await waitFor(() => expect(clearButton).toBeEnabled());
    await userEvent.click(clearButton);
    const clear = within(await within(document.body).findByRole('dialog', { name: '清除 Claude API Key' }));
    await userEvent.click(clear.getByRole('button', { name: '清除 API Key' }));
    await expect(await card.findByText('未配置', { exact: true })).toBeVisible();
    await waitFor(() => expect(card.queryByText('fixture…5678')).toBeNull());
  },
};

export const ClaudeApiBalance: Story = {
  name: 'Claude API：脱敏凭证与余额提示',
  parameters: {
    world: world({
      claudeApiCredentials: {
        configured: true,
        keyPreview: 'example…1234',
        unreadable: false,
        updatedAt: '2026-12-04T01:00:00.000Z',
        balanceLowAt: '2026-12-04T02:00:00.000Z',
      },
    }),
  },
  play: async ({ canvasElement }) => {
    const card = within(await within(canvasElement).findByRole('region', { name: 'Claude API 凭证' }));
    await expect(await card.findByText(/最近一次 API 请求余额不足/)).toBeVisible();
    await expect(card.getByText('example…1234')).toBeVisible();
  },
};

export const HostedClaudeApiVerification: Story = {
  name: '托管入口：测试候选 Key 先验证通行密钥',
  parameters: {
    world: world({
      authMethods: {
        ingress: 'tunnel',
        password: false,
        passkey: true,
        webOrigin: 'https://app.vibench.dev',
        accountMissing: false,
      },
      loginPasskeyId: 'test-passkey',
      devicePasskey: 'test-passkey',
      verifiedAt: '2000-01-01T00:00:00.000Z',
    }),
  },
  play: async ({ canvasElement }) => {
    const card = within(await within(canvasElement).findByRole('region', { name: 'Claude API 凭证' }));
    await userEvent.click(await card.findByRole('button', { name: '配置 API Key' }));
    await userEvent.type(card.getByLabelText('API Key'), 'example-credential-only-1234');
    await userEvent.click(card.getByRole('button', { name: '测试待保存的 Key' }));
    const verify = within(await within(document.body).findByRole('dialog', { name: '用通行密钥确认' }));
    await userEvent.click(await verify.findByRole('button', { name: '用通行密钥验证' }));
    await expect(await card.findByText('API Key 可用。')).toBeVisible();
    await expect((await server.api.getClaudeApiCredentials()).configured).toBe(false);
    await expect(server.passkeyCalls.at(-1)).toMatchObject({ call: 'verify', id: 'test-passkey' });
  },
};
