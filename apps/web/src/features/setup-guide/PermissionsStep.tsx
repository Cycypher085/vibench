import { useSetupDecision } from '@/app/queries.ts';
import { PermissionPanel, type PermissionPanelProps } from '@/features/devices/PermissionRows.tsx';
import { NO_ASKS, permissionSummary, permissionWords, settingsPath } from '@/lib/permissions.ts';
import { stepStatus } from '@/lib/setup-guide.ts';
import { Btn, Group, StepPage, useDeviceWords, useGuide, useOffline } from './parts.tsx';
import { useGuideAgents } from './use-guide-agents.ts';

type Permissions = Pick<PermissionPanelProps, 'report' | 'asks' | 'onOpen' | 'onCheck'>;

/**
 * The device is not asked about its permissions yet: that comes with
 * kb/plans/2026-12-17-onboarding/permissions.md, which gives a hook of this shape. Until then the rows say what
 * each one is for and where the user turns it on.
 */
const UNASKED: Permissions = { report: null, asks: NO_ASKS, onOpen: () => undefined, onCheck: () => undefined };

/** 第 1 步. Nothing here holds the user back: going on with some of them off is remembered as skipped. */
export function PermissionsStep({ permissions = UNASKED }: { permissions?: Permissions }) {
  const { guide, go } = useGuide();
  const device = useDeviceWords();
  const offline = useOffline();
  const decide = useSetupDecision();
  const { rows } = useGuideAgents();
  const { report, asks } = permissions;
  const summary = report && permissionSummary(report, asks);
  const stuck = rows.filter(({ state }) => state === 'privacy');
  const settled = summary?.all || stepStatus(guide, 'permissions') !== 'todo';
  const next = () => {
    if (settled) return go('agents');
    decide.mutate({ action: 'skip', step: 'permissions' }, { onSuccess: () => go('agents') });
  };
  return (
    <StepPage
      title="先定好 Agent 在这台 Mac 上能做什么"
      lede="Agent 能读哪些文件、能不能截屏，取决于你给 Vibench 的权限，和你平时给终端的一样。不同的是，Vibench 里的 Agent 不会每一步都停下来问你。开关只能由你打开，也随时能在系统设置里关掉。"
      offline={offline}
      foot={{
        red: decide.isError,
        why: decide.isError
          ? `没有记下来：${decide.error.message}`
          : summary?.all
            ? ''
            : report
              ? '没打开的，以后在设备页的「系统授权」里补。'
              : '没打开的，以后随时能去系统设置里打开。',
        acts: (
          <Btn kind={summary?.all ? 'go' : ''} disabled={decide.isPending} onClick={next}>
            {settled || summary?.any ? '继续' : '先跳过'}
          </Btn>
        ),
      }}
    >
      {stuck.length > 0 && (
        <Group name="先处理这个">
          {stuck.map(({ agent, name }) => (
            <div key={agent} className="sg-row">
              <span className="mark bad">
                <span className="si si-error" />
              </span>
              <div className="name">{name} 的配置文件</div>
              <div className="act">
                {report && (
                  <Btn kind="go" disabled={offline} onClick={() => permissions.onOpen('full_disk_access')}>
                    去允许
                  </Btn>
                )}
              </div>
              <p className="wide">
                它在 iCloud 云盘这样的位置，Vibench 还读不了。{name} 的会话一开就会卡住。
                {report
                  ? '打开「完全磁盘访问」就好，或者在弹框里单独允许。'
                  : `在 ${settingsPath(permissionWords('full_disk_access', 'Vibench').pane)} 里打开 Vibench 就好。`}
              </p>
            </div>
          ))}
        </Group>
      )}
      <PermissionPanel device={device} disabled={offline} quiet={stuck.length > 0} {...permissions} />
      <p className="sg-tail">麦克风、摄像头、日历等现在不用给。用到时 macOS 会单独问你。</p>
    </StepPage>
  );
}
