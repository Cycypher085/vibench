import { it as test, expect } from '@vibench/test-kit';
import { permitted, message, action, asset, journal, journalView } from '../src/http/companion.ts';
test('isolated profile blocks all command paths including aliases', () => {
  for (const path of [
    '/api/stream',
    '/api/herdr/terminal/stream',
    '/api/projects',
    '/api/companion/../../api/issues',
    '/api/relay/join',
    '/api/auth/login',
    '/api/coordinators',
  ])
    expect(permitted('POST', path)).toBe(false);
  expect(permitted('GET', '/api/companion/snapshot')).toBe(true);
});
test('only a paired reader can select an opaque journal entry, never a path or external image', () => {
  const entry = {generation:'g',entry:'index'};
  expect(permitted('GET','/api/companion/journal')).toBe(true);
  expect(permitted('POST','/api/companion/journal')).toBe(false);
  expect(journal.safeParse(entry).success).toBe(true);
  expect(journal.safeParse({...entry,entry:'../notes'}).success).toBe(false);
  expect(journal.safeParse({...entry,target:'codex'}).success).toBe(false);
  const example = {generation:'g',editionAt:0,news:[],entries:[]};
  expect(journalView.safeParse(example).success).toBe(true);
  const place={name:'Hotel',url:'https://example.org/'};
  const article={id:crypto.randomUUID(),kind:'guide',title:'Trip',state:'ready',created:1,body:'Day one'};
  for (const fields of [{url:'javascript:example'}, {photo:'https://example.org/'},{phone:'911;#1'}])
    expect(journalView.safeParse({...example,article:{...article,places:[{...place,...fields}]}}).success).toBe(false);
});
test('strict target, version, asset and answer contracts', () => {
  const x = { threadId: 'current', requestId: crypto.randomUUID(), target: 'assistant', generation: 'g', text: 'hi' };
  expect(message.safeParse({...x,target:'codex',project:'review'}).success).toBe(true);
  expect(message.safeParse({...x,target:'codex',project:'merge'}).success).toBe(false);
  expect(message.safeParse({...x,project:'edit'}).success).toBe(false);
  expect(message.safeParse(x).success).toBe(true);
  for (const extra of [
    { op: 'clear' },
    { url: 'https://external' },
    { target: 'other' },
    { text: '  ' },
    { task: 'draft', target: 'codex' },
  ])
    expect(message.safeParse({ ...x, ...extra }).success).toBe(false);
  expect(action.safeParse({ ...x, kind: 'answer' }).success).toBe(false);
  expect(asset.safeParse({ slot: '../key', offset: '0' }).success).toBe(false);
});

import { hostedServer, registerDevice } from './support/passkeys.ts';
import { TunnelClient } from './support/tunnel-client.ts';

test('requires a bound passkey, projects only the desk and denies terminal and full issue routes', async () => {
  const before = process.env.VIBENCH_MOBILE_DIR;
  process.env.VIBENCH_MOBILE_DIR = '/missing';
  try {
    const server = await hostedServer();
    const guest = new TunnelClient(server);
    expect((await guest.request('GET', '/api/companion/desk')).status).toBe(401);
    expect((await guest.request('GET', '/api/companion/journal?generation=g&entry=index')).status).toBe(401);
    expect((await server.api.get('/api/companion/journal?generation=g&entry=index')).status).toBe(403);
    const { device } = await registerDevice(server);
    expect((await device.request('GET', '/api/companion/journal?entry=private')).status).toBe(400);
    expect((await device.request('GET', '/api/companion/desk')).status).toBe(200);
    const denied = await device.request('GET', '/api/projects');
    expect(denied.status).toBe(403);
    expect(denied.headers.get('x-vibench-api-version')).toBeTruthy();
    expect((await device.request('POST', '/api/coordinators', {})).status).toBe(403);
    expect((await device.request('GET', '/api/companion/snapshot?target=assistant')).status).toBe(503);
    expect((await device.request('POST', '/api/companion/messages', { op: 'anything' })).status).toBe(400);
    expect((await server.api.get('/api/companion/desk')).status).toBe(403);
  } finally {
    if (before === undefined) delete process.env.VIBENCH_MOBILE_DIR;
    else process.env.VIBENCH_MOBILE_DIR = before;
  }
});

import { mobileAgent, mobileTransport } from '../src/relay/mobile-agent.ts';
test('relay proxy is explicit, TLS only and confined to loopback on a mobile host', () => {
  const url = 'wss://relay.example/ws';
  const env = { VIBENCH_MOBILE_RELAY_PROXY: 'http://127.0.0.1:3456' };
  expect(mobileAgent(url, env)).toEqual({});
  const on = { ...env, VIBENCH_MOBILE_DIR: '/tmp/test' };
  expect(mobileAgent('ws://localhost:15987/ws', on)).toEqual({});
  expect(mobileAgent(url, on).agent).toBeTruthy();
  for (const proxy of ['http://user@127.0.0.1:5', 'https://elsewhere:3', 'http://127.0.0.1:99999']) {
    expect(() => mobileAgent(url, { ...on, VIBENCH_MOBILE_RELAY_PROXY: proxy })).toThrow();
  }
});

test('only the paired synthetic origin may carry host traffic', () => {
  const url = 'wss://vb-relay-abc1234567.lab.workers.dev/ws';
  const env = {
    VIBENCH_PAGE_RELAY: '1', VIBENCH_SYNTHETIC_EDGE: 'abc1234567', VIBENCH_EDGE_LAB: 'lab',
    VIBENCH_MOBILE_DIR: 'demo', VIBENCH_WEB_ORIGIN: 'https://vb-mobile-abc1234567.pages.dev', VIBENCH_RELAY_URL: url,
  };
  expect(mobileTransport(url, env)).toBe('wss://vb-mobile-abc1234567.pages.dev/host-ws');
  expect(mobileTransport(url, { ...env, VIBENCH_PAGE_RELAY: '0' })).toBe(url);
  expect(mobileTransport(url, { ...env, VIBENCH_EDGE_LAB: '' })).toBe(url);
  expect(() => mobileTransport(url + '?x', env)).toThrow();
  expect(() => mobileTransport(url, { ...env, VIBENCH_WEB_ORIGIN: 'https://other.example' })).toThrow();
  expect(() => mobileTransport(url, { ...env, VIBENCH_SYNTHETIC_EDGE: 'abc1234568' })).toThrow();
});

test('the supervised host needs its own isolated state and cannot mix real and fixture switches', () => {
  const url = 'wss://vb-relay-abc1234567.lab.workers.dev/ws';
  const env = {
    VIBENCH_PAGE_RELAY: '1',
    VIBENCH_COMPANION_EDGE: 'abc1234567',
    VIBENCH_RELAY_STATE_DIR: 'state',
    VIBENCH_MOBILE_DIR: 'adapters',
    VIBENCH_WEB_ORIGIN: 'https://vb-mobile-abc1234567.pages.dev',
    VIBENCH_RELAY_URL: url,
  };
  expect(mobileTransport(url, env)).toBe('wss://vb-mobile-abc1234567.pages.dev/host-ws');
  expect(mobileTransport(url, { ...env, VIBENCH_RELAY_STATE_DIR: '' })).toBe(url);
  expect(() => mobileTransport(url, { ...env, VIBENCH_SYNTHETIC_EDGE: 'abc1234567' })).toThrow();
  expect(() => mobileTransport(url, { ...env, VIBENCH_COMPANION_EDGE: 'abc1234568' })).toThrow();
});
import {projectGrants} from '../src/http/companion.ts';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
test('desk filters by Mac grant, device and expiry and fails closed on paths or thread overrides',()=>{
  const dir=mkdtempSync(join(tmpdir(),'desk-grants-'));
  try{
    const file=join(dir,'projects.json');
    const row={device:createHash('sha256').update('mobile-v1\0fixture').digest('hex'),project:'project-a',alias:'Example',until:200};
    const put=(value:object)=>writeFileSync(file,JSON.stringify([value]),{mode:0o600});
    expect(projectGrants(dir,'fixture',100).size).toBe(0);
    put(row);
    expect(projectGrants(dir,'fixture',100).get('project-a')).toBe('Example');
    expect(projectGrants(dir,'other',100).size).toBe(0);
    expect(projectGrants(dir,'fixture',200).size).toBe(0);
    for(const bad of [{thread:'override'},{project:'../secret'},{path:'/home'}]){
      put({...row,...bad});expect(projectGrants(dir,'fixture',100).size).toBe(0);
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
});
import {createIssue,createProject} from './support/harness.ts';
test('paired project projection works without assistant and drops unlisted data on revocation',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'desk-scope-'));
  const before=process.env.VIBENCH_MOBILE_DIR;
  process.env.VIBENCH_MOBILE_DIR=dir;
  try{
    const server=await hostedServer();
    const {device}=await registerDevice(server);
    await server.connectDispatcher();
    const project=await createProject(server,join(dir,'private-path'));
    await createIssue(server,project.id,{title:'private-title',description:'private-content'});
    const passkey=server.runtime.db.$client.prepare('SELECT passkeyId FROM logins WHERE passkeyId IS NOT NULL').get()?.passkeyId;
    const desk=async()=> (await device.json('GET','/api/companion/desk')).body;
    expect((await desk()).projects).toHaveLength(0);
    const grant={device:createHash('sha256').update('mobile-v1\0'+String(passkey)).digest('hex'),project:project.id,alias:'Example',until:Date.now()+60000};
    const file=join(dir,'projects.json');
    writeFileSync(file,JSON.stringify([grant]),{mode:0o600});
    const value=await desk();
    expect(value.projects).toEqual([{id:project.id,title:'Example'}]);
    expect(value.issues).toHaveLength(1);
    expect(JSON.stringify(value)).not.toContain('private-');
    rmSync(file);
    expect((await desk()).issues).toHaveLength(0);
  }finally{
    if(before===undefined)delete process.env.VIBENCH_MOBILE_DIR;else process.env.VIBENCH_MOBILE_DIR=before;
    rmSync(dir,{recursive:true,force:true});
  }
});
