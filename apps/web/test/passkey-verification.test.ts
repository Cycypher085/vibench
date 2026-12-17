import { describe, expect, it, vi } from 'vitest';
import { ApiError, OutcomeUnknownError } from '../src/lib/api/client.ts';
import { needsPasskeyVerification, PasskeyVerificationDeclined, verifyProblem, withPasskeyVerification } from '../src/lib/passkey-verification.ts';

// A sensitive operation of a passkey login on the hosted page (kb/docs/server-api.md「敏感操作与补验」):
// the host answers 403 passkey_verification_required when the login has not proved its user in five
// minutes. The page asks the user for one passkey verification and sends the operation again, once
// per confirmation; never by itself in a loop.

const required = () => new ApiError(403, 'passkey_verification_required', '这项操作要先用通行密钥验证一次');

describe('敏感操作要先补验', () => {
  it('没被要求：直接得到结果，不请用户确认', async () => {
    const confirm = vi.fn(async () => true);
    await expect(withPasskeyVerification(async () => 'link', confirm)).resolves.toBe('link');
    expect(confirm).not.toHaveBeenCalled();
  });

  it('403 passkey_verification_required：请用户确认一次，补验成功后把原操作再发一次', async () => {
    const operation = vi.fn<() => Promise<string>>().mockRejectedValueOnce(required()).mockResolvedValueOnce('link');
    const confirm = vi.fn(async () => true);
    await expect(withPasskeyVerification(operation, confirm)).resolves.toBe('link');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it('重发又是 passkey_verification_required（确认层开得太久）：再请用户确认一次，不自己循环', async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(required())
      .mockRejectedValueOnce(required())
      .mockResolvedValueOnce('link');
    const answers = [true, true];
    const confirm = vi.fn(async () => answers.shift()!);
    await expect(withPasskeyVerification(operation, confirm)).resolves.toBe('link');
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it('用户没有完成验证（关掉了确认层）：操作没做，是 PasskeyVerificationDeclined，不再发', async () => {
    const operation = vi.fn<() => Promise<string>>().mockRejectedValue(required());
    const error = await withPasskeyVerification(operation, async () => false).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PasskeyVerificationDeclined);
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('别的失败原样交出，不请用户确认：登录没了、主机拒绝、网络', async () => {
    for (const failure of [
      new ApiError(401, 'unauthorized', '请先登录'),
      new ApiError(409, 'relay_unjoined', '主机没有加入中转'),
      new ApiError(0, 'network_error', '连不上主机', 'Atlas 现在不在线'),
      new OutcomeUnknownError(),
    ]) {
      const confirm = vi.fn(async () => true);
      await expect(withPasskeyVerification(() => Promise.reject(failure), confirm)).rejects.toBe(failure);
      expect(confirm).not.toHaveBeenCalled();
    }
  });

  it('只认 403 passkey_verification_required', () => {
    expect(needsPasskeyVerification(required())).toBe(true);
    expect(needsPasskeyVerification(new ApiError(401, 'passkey_failed', '验证没有通过'))).toBe(false);
    expect(needsPasskeyVerification(new ApiError(403, 'tunnel_required', '只能经设备隧道'))).toBe(false);
    expect(needsPasskeyVerification(new Error('passkey_verification_required'))).toBe(false);
  });
});

describe('补验没成时怎么办', () => {
  it('系统面板里取消：什么都不说，留在确认层，选项还能用', () => {
    const cancelled = Object.assign(new Error('The operation either timed out or was not allowed.'), {
      name: 'NotAllowedError',
    });
    expect(verifyProblem(cancelled)).toEqual({ kind: 'cancelled' });
  });

  it('主机说验证没通过（passkey_failed：选项过期、挑战用过、没有 UV）：要新的选项再试', () => {
    expect(verifyProblem(new ApiError(401, 'passkey_failed', '通行密钥验证没有通过，请再试一次'))).toEqual({
      kind: 'refused',
      newOptions: true,
    });
  });

  it('回答丢了：说连接断了、再试一次，挑战可能已经用掉，要新的选项', () => {
    expect(verifyProblem(new OutcomeUnknownError())).toEqual({ kind: 'lost', newOptions: true });
  });

  it('浏览器不支持通行密钥：说不支持', () => {
    expect(verifyProblem(new Error('WebAuthn is not supported in this browser'))).toEqual({ kind: 'unsupported' });
    expect(verifyProblem(new DOMException('no authenticator', 'NotSupportedError'))).toEqual({ kind: 'unsupported' });
  });

  it('其余（passkey_busy、网络、别的）原样显示，选项照用', () => {
    const busy = new ApiError(503, 'passkey_busy', '稍后再试');
    expect(verifyProblem(busy)).toEqual({ kind: 'fault', error: busy });
    const odd = new Error('something else');
    expect(verifyProblem(odd)).toEqual({ kind: 'fault', error: odd });
  });
});
