import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname } from 'node:path';
import { vibenchPaths } from '@vibench/home';
import { isDefaultVibenchHome, legacyConfigPath, toDispatcherUrl } from './config.ts';
import { VERSION } from './version.ts';

/** What pairing gives a device; `pair --replace` changes only these keys of an existing config. */
type DeviceValues = Record<'server_url' | 'token' | 'dispatcher_id' | 'dispatcher_name', string>;

/**
 * `content` with the device keys set to `values`: the line of each one replaced in place, missing ones added at
 * the end, every other line as it was (comments too). Throws unless the result reads as `content` with exactly
 * those values changed: a quoted key, a value over several lines or a table leave no line of their own to replace.
 */
function replaceDeviceKeys(content: string, values: DeviceValues): string {
  const pending = new Map(Object.entries(values));
  const line = (key: string, value: string) => `${key} = ${JSON.stringify(value)}`;
  const lines = content.split('\n').map((text) => {
    const key = /^\s*([A-Za-z0-9_-]+)\s*=/.exec(text)?.[1];
    if (key === undefined || !pending.has(key)) return text;
    const value = pending.get(key)!;
    pending.delete(key);
    return line(key, value);
  });
  let result = lines.join('\n');
  if (pending.size) result += (result === '' || result.endsWith('\n') ? '' : '\n') + [...pending].map(([key, value]) => line(key, value)).join('\n') + '\n';
  const expected = { ...(Bun.TOML.parse(content) as object), ...values };
  if (!Bun.deepEquals(Bun.TOML.parse(result), expected)) throw new Error('改写后的配置与原来的不只差设备凭据');
  return result;
}

/**
 * Pairing is a CLI operation: it never inherits another dispatcher's config or credentials. Writes
 * <Vibench home>/dispatcher.toml. A device paired before the Vibench home (config at the old location,
 * default home only) counts as paired: rerunning the install command must not redeem a new code.
 * With `replace` (pair --replace) an existing config, wherever it is, keeps everything but the device keys,
 * which the redeemed code replaces; the main device's Dispatcher is paired this way while keeping its
 * state_dir, worktree_root and claude_proxy (spec A3, P3b).
 */
export async function pair(input: {server:string;code:string;name?:string;home:string;vibenchHome:string;replace?:boolean}): Promise<void> {
  const server = new URL(input.server);
  if (!['http:', 'https:'].includes(server.protocol) || server.username || server.password || server.search || server.hash)
    throw new Error('--server must be an HTTP(S) URL without credentials, query or fragment');
  const path=vibenchPaths(input.vibenchHome).dispatcherToml;
  const legacy=isDefaultVibenchHome(input.vibenchHome,input.home)?legacyConfigPath(input.home):undefined;
  const found=[path,legacy].find((candidate):candidate is string=>candidate!==undefined && existsSync(candidate));
  const replacing=input.replace && found ? readFileSync(found,'utf8') : undefined;
  if(replacing!==undefined) {
    // Before the code is redeemed: a code is good once.
    try { replaceDeviceKeys(replacing,{server_url:'http://127.0.0.1',token:'-',dispatcher_id:'-',dispatcher_name:'-'}); }
    catch(error) { throw new Error(`没法只替换 ${found} 里的设备凭据（${error instanceof Error ? error.message : String(error)}），未覆盖原文件`); }
  }
  else if(found) {
    const existing=Bun.TOML.parse(readFileSync(found,'utf8')) as Record<string, unknown>;
    if(typeof existing.server_url==='string' && toDispatcherUrl(existing.server_url)===toDispatcherUrl(input.server)
      && typeof existing.token==='string' && existing.token && typeof existing.dispatcher_id==='string' && existing.dispatcher_id) {
      chmodSync(found,0o600); return;
    }
    throw new Error('已有其他 Server 的配置或不完整的配置；请先检查 dispatcher.toml，未覆盖原文件');
  }
  const url = input.server.replace(/\/$/,'')+'/dispatcher/pair';
  const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code:input.code,name:input.name??hostname().replace(/\.local$/,''),version:VERSION,os:process.platform,arch:process.arch}),signal:AbortSignal.timeout(15_000)});
  const body=await response.json() as {deviceId?:string;token?:string;serverUrl?:string;name?:string;error?:{message?:string}};
  if(!response.ok) throw new Error(body.error?.message ?? `配对失败：HTTP ${response.status}`);
  if(!body.deviceId || !body.token || !body.serverUrl) throw new Error('配对响应缺少设备凭据');
  if(toDispatcherUrl(body.serverUrl)!==toDispatcherUrl(input.server)) throw new Error('配对响应的 Server 地址与请求不一致');
  const values={server_url:body.serverUrl,token:body.token,dispatcher_id:body.deviceId,dispatcher_name:body.name??input.name??hostname()};
  const target=replacing!==undefined ? found! : path;
  const content=replacing!==undefined ? replaceDeviceKeys(replacing,values)
    : Object.entries(values).map(([key,value])=>`${key} = ${JSON.stringify(value)}`).join('\n')+'\nauto_update = true\n';
  mkdirSync(dirname(target),{recursive:true,mode:0o700});
  const temporary=`${target}.${process.pid}.tmp`;
  writeFileSync(temporary,content,{mode:0o600,flag:'wx'});renameSync(temporary,target);
}
