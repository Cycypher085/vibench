import { RefreshCw } from 'lucide-react';
import type { StorageDevice } from '@/lib/api/types.ts';
import { failureWords, resultWhen, storageMode, tabSize } from '@/lib/storage.ts';

/** The devices with what each takes, when the one shown was measured, and measuring it again. */
export function DeviceBar({
  devices,
  device,
  now,
  busy,
  refused,
  onPick,
  onMeasure,
}: {
  devices: StorageDevice[];
  device: StorageDevice;
  now: Date;
  busy: boolean;
  /** Why asking to measure it was turned down. */
  refused: Error | null;
  onPick: (deviceId: string) => void;
  onMeasure: () => void;
}) {
  const when = device.result && resultWhen(device.result.at, now);
  const notice = noticeOf(device, when, refused);
  return (
    <>
      <div className="stg-top">
        <div className="stg-devices" role="group" aria-label="设备">
          {devices.map((each) => (
            <button
              key={each.deviceId}
              type="button"
              aria-pressed={each === device}
              onClick={() => onPick(each.deviceId)}
            >
              {each.name}
              <small>{tabSize(each)}</small>
            </button>
          ))}
        </div>
        {device.online && (
          <div className="stg-when">
            <span>{when === null ? '第一次计算' : busy ? `下面是${when}${gap(when)}的结果` : `${when}${gap(when)}算的`}</span>
            <button type="button" className="stg-button" disabled={busy} onClick={onMeasure}>
              <RefreshCw size={14} className={busy ? 'stg-spin' : undefined} />
              {busy ? (when === null ? '正在计算' : '正在重新计算') : '重新计算'}
            </button>
          </div>
        )}
      </div>
      {notice && (
        <div className="stg-notice" role="status">
          <i />
          <span>{notice}</span>
        </div>
      )}
    </>
  );
}

/** A space after a time that ends in a digit, none after 刚刚. */
const gap = (when: string) => (/\d$/.test(when) ? ' ' : '');

function noticeOf(device: StorageDevice, when: string | null, refused: Error | null): string | null {
  const result = when && `${when}${gap(when)}的结果`;
  switch (storageMode(device)) {
    case 'offline':
      return `${device.name} 离线，下面是${result}。连上以后才能重新计算。`;
    case 'failed':
      return `刚才没有重新算成：${failureWords(device)}。下面还是${result}。`;
    case 'firstFailed':
      return `刚才没有算成：${failureWords(device)}。`;
    case 'never':
    case 'measuring':
      return null;
    default:
      return refused && `没有开始计算：${refused.message}`;
  }
}
