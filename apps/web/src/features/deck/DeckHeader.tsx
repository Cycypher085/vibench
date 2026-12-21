import { captureFeedback } from '@/app/FeedbackButton.tsx';
import { useFeedback } from '@/components/Feedback.tsx';
import { MessageSquare, ChevronDown, HardDrive, House, Laptop, Link2Off, LogOut, Menu } from 'lucide-react';
import '@/features/coordinator/coordinator.css';
import './deck.css';
import { DropdownMenu as Drop } from 'radix-ui';
import { useContext, useState } from 'react';
import { UpdateDialog, useUpdate } from './UpdateCard.tsx';
import { SetupMenuItem } from '../setup-guide/SetupCard.tsx';
import { Link } from 'react-router';
import { useConnectionLevel, useConnectionMenuLine } from '@/app/connection-signal-context.ts';
import { paths, v1 } from '@/app/paths.ts';
import { useDeckProjects, useMe } from '@/app/queries.ts';
import { hosted } from '@/app/runtime.ts';
import { useTheme } from '@/app/theme.tsx';
import { useLogout } from '@/app/use-logout.ts';
import { AccountMenuContext, logoutFault, THEMES } from '@/components/app-header.tsx';
import { ApiFault } from '@/components/panel.tsx';
import type { ThemeChoice } from '@/lib/theme.ts';

export function DeckHeader({ name, detail }: { name: string; detail?: string }) {
  return (
    <header className="dk-head">
      <h1 title={name}>{name}</h1>
      <span title={detail} className="dk-location">
        {detail}
      </span>
      <CoordinatorMenu />
    </header>
  );
}

export function CoordinatorMenu() {
  const release = useUpdate();
  const [show, setShow] = useState(false);
  const level = useConnectionLevel();
  const scope = useContext(AccountMenuContext);
  return (
    <div className="crd dk" style={{ display: 'contents' }}>
      <Drop.Root open={scope?.open} onOpenChange={scope?.setOpen}>
        <Drop.Trigger aria-label="导航与账号" title="菜单" className="dk-menu-button">
          <Menu size={16} />
          <ChevronDown size={12} />
          {level !== 'none' && <span className="dk-dot" data-slot="connection-dot" data-level={level} />}
        </Drop.Trigger>
        <Drop.Content align="end" sideOffset={5} collisionPadding={8} className="dk-menu">
          <MenuItems />
          {release && <Drop.Item onSelect={() => setShow(true)}>可以更新到 {release.version}</Drop.Item>}
        </Drop.Content>
      </Drop.Root>
      {show && release && <UpdateDialog release={release} close={() => setShow(false)} />}
    </div>
  );
}

function MenuItems() {
  const feedback = useFeedback();
  const username = useMe().data?.username;
  const waiting = useDeckProjects().data?.totals.issueWaitingCount ?? 0;
  const { choice, setChoice } = useTheme();
  const account = useContext(AccountMenuContext);
  const logout = useLogout();
  const line = useConnectionMenuLine();
  const host = hosted.connection;
  const connection = line && (
    <Drop.Item asChild>
      <Link to={paths.connection()} className="dk-connection" data-tone={line.tone}>
        <span aria-hidden />
        {line.label}
        <small>{line.detail}</small>
      </Link>
    </Drop.Item>
  );
  return (
    <>
      <Drop.Item asChild>
        <Link to={paths.account()}>
          <span className="dk-avatar" aria-hidden>
            {Array.from(username ?? '')[0]?.toUpperCase()}
          </span>
          <span className="dk-user">
            {username}
            <small>{host?.state.hostName ?? (host ? '已配对的主机' : '本机')}</small>
          </span>
        </Link>
      </Drop.Item>
      {connection}
      <SetupMenuItem />
      <Drop.Item
        onSelect={() => {
          feedback(captureFeedback);
        }}
      >
        <MessageSquare />
        反馈问题
      </Drop.Item>
      <Drop.Separator />
      <Drop.Item asChild>
        <Link to={paths.devices()}>
          <Laptop />
          设备
        </Link>
      </Drop.Item>
      <Drop.Item asChild>
        <Link to={paths.storage()}>
          <HardDrive />
          存储
        </Link>
      </Drop.Item>
      <Drop.Separator />
      <Drop.Label className="dk-theme-label">外观</Drop.Label>
      <Drop.RadioGroup
        aria-label="外观"
        className="dk-theme"
        value={choice}
        onValueChange={(value) => setChoice(value as ThemeChoice)}
      >
        {THEMES.map(({ value, label, Icon }) => (
          <Drop.RadioItem key={value} value={value} onSelect={(event) => event.preventDefault()}>
            <Icon size={13} />
            {label}
          </Drop.RadioItem>
        ))}
      </Drop.RadioGroup>
      <Drop.Separator />
      <Drop.Item asChild>
        <Link to={v1.home()}>
          <House />
          Signal Box
          <small>
            旧版
            {waiting > 0 && (
              <>
                {' · '}
                <span className="amber">{waiting} 件等你</span>
              </>
            )}
          </small>
        </Link>
      </Drop.Item>
      <Drop.Separator />
      <Drop.Item
        disabled={logout.isPending}
        onSelect={(event) => {
          event.preventDefault();
          logout.mutate();
        }}
      >
        <LogOut />
        {logout.isPending ? '退出中…' : '退出登录'}
      </Drop.Item>
      {host && account && (
        <Drop.Item onSelect={account.disconnect}>
          <Link2Off />
          断开这台主机
        </Drop.Item>
      )}
      {logout.error && <ApiFault error={logout.error} title={logoutFault(logout.error)} />}
    </>
  );
}
