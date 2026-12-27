import { expect, it, vi, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { ReactNode } from 'react';
let tree: Root, container: HTMLDivElement;
function render(content: ReactNode) {
  container = document.body.appendChild(document.createElement('div'));
  tree = createRoot(container);
  flushSync(() => tree.render(content));
}
function cleanup() {
  tree?.unmount();
  container?.remove();
}
function queryByText(match: RegExp | string) {
  return Array.from(container.querySelectorAll<HTMLElement>('*')).find((el) => {
    const text = Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
    return typeof match === 'string' ? text === match : match.test(text);
  }) ?? null;
}
function getByText(match: RegExp | string) {
  const el = queryByText(match);
  if (!el) throw Error('missing: ' + match + ' in ' + container.innerText.slice(0,120));
  return el;
}
const waitFor = vi.waitFor;
const screen = {
  getByText, queryByText,
  findByText: (match: RegExp | string) => vi.waitFor(() => getByText(match)),
  getByLabelText: (name: string) => container.querySelector<HTMLElement>('[aria-label="' + name + '"]')!,
};
function fireEvent(el: EventTarget, event: Event) { flushSync(() => el.dispatchEvent(event)); }
fireEvent.click = (el: HTMLElement) => flushSync(() => el.click());
fireEvent.change = (el: HTMLElement, { target }: {target: {value:string}}) => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(el, target.value);
  fireEvent(el,new Event('input',{bubbles:true}));
};
import { QueryClientProvider, QueryClient, onlineManager } from '@tanstack/react-query';
import Mobile from '../src/features/companion/Mobile.tsx';
import { clearConsole } from '../src/features/companion/state.ts';
const mock = vi.hoisted(() => ({ transit: false, journal: vi.fn(), send: vi.fn(), snapshot: vi.fn() }));
vi.mock('@/lib/web-build.ts', () => ({ WEB_BUILD: { appName: '助手' } }));
vi.mock('@/lib/local-id.ts', () => ({ localId: () => crypto.randomUUID().replaceAll('-', '') }));
vi.mock('@vibench/connection/version', () => ({ API_VERSION: 197 }));
vi.mock('../src/features/companion/Art.tsx', () => ({ Art: () => null, useAssets: () => ({ transit: mock.transit }) }));
let client: QueryClient;
afterEach(() => {
  cleanup();
  mock.transit=false;
  client.clear();
  clearConsole();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
});
async function mount() {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  mock.journal.mockResolvedValue({news:[], entries:[], generation:'g',editionAt:0});
  mock.snapshot.mockImplementation(async (target: string) => ({
    target,
    threadId: 't',
    generation: 'g',
    label: '助手',
    runs: [],
    waiting: [],
    models: [{ id: 'fixture-model', calls: [], source: 'local' }],
    observedAt: Date.now(),
  }));
  client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <Mobile service={mock as never} connection={{ state: {status:'connected'}, watch: () => () => {} } as never} />
    </QueryClientProvider>,
  );
  await screen.findByText('与 Mac 同步');
}
function write(text: string) {
  fireEvent.change(screen.getByLabelText('发给 助手'), { target: { value: text } });
  fireEvent.click(screen.getByLabelText('发送给 助手'));
}
it('queues offline, sends once on reconnect, checks lost receipt without replay', async () => {
  await mount();
  mock.send.mockRejectedValue(new Error('network'));
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fireEvent(window, new Event('offline'));
  write('测试消息');
  expect(screen.getByText('测试消息')).toBeTruthy();
  expect(screen.getByText(/仅存本机/)).toBeTruthy();
  expect(mock.send).not.toHaveBeenCalled();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await screen.findByText(/回执未知/);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fireEvent(window, new Event('offline'));
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await waitFor(() => expect(mock.snapshot.mock.calls.length).toBeGreaterThan(1));
  expect(mock.send).toHaveBeenCalledTimes(1);
});
it('keeps device inventory collapsed until requested', async () => {
  await mount();
  fireEvent.click(screen.getByText('星刊'));
  expect(screen.queryByText('fixture-model')).toBeNull();
  expect(screen.queryByText('模型与连接')).toBeNull();
  fireEvent.click(screen.getByLabelText('设置'));
  fireEvent.click(screen.getByText('模型与连接'));
  expect(screen.getByText('fixture-model').closest('details')?.open).toBe(false);
});
it('distinguishes a delivery receipt from a reply', async () => {
  await mount();
  mock.send.mockImplementation(async (x) => ({ ...x, messageId: x.requestId }));
  write('你好');
  await screen.findByText(/Mac 已收到/);
  expect(mock.send).toHaveBeenCalledTimes(1);
});
it('returns a local message to its original composer and never sends after withdrawal', async () => {
  await mount();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fireEvent(window, new Event('offline'));
  write('离线内容');
  fireEvent.click(screen.getByText('取回编辑'));
  expect((screen.getByLabelText('发给 助手') as HTMLTextAreaElement).value).toBe('离线内容');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await screen.findByText('与 Mac 同步');
  expect(mock.send).not.toHaveBeenCalled();
});
it('does not dispatch stale queued text into a replacement topic', async () => {
  await mount();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fireEvent(window, new Event('offline'));
  write('只发给原话题');
  mock.snapshot.mockImplementation(async () => ({
    target: 'assistant',
    threadId: 't',
    generation: 'new',
    runs: [],
    waiting: [],
    models: [],
  }));
  fireEvent.click(screen.getByLabelText('刷新连接'));
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  fireEvent(window, new Event('online'));
  await screen.findByText(/会话未确认/);
  expect(mock.send).not.toHaveBeenCalled();
});
it('caps multiline input and follows the visible keyboard area', async () => {
  const view = Object.assign(new EventTarget(), { height: 390, scale: 1, offsetTop: 37 });
  vi.stubGlobal('visualViewport', view);
  await mount();
  const box = screen.getByLabelText('发给 助手') as HTMLTextAreaElement;
  Object.defineProperty(box, 'scrollHeight', { value: 700 });
  fireEvent.change(box, { target: { value: '一行\n'.repeat(30) } });
  expect(box.style.height).toBe('88px');
  expect(box.closest('.composer-field')!.getBoundingClientRect().height).toBe(110);
  const root = box.closest<HTMLElement>('.mb-console')!;
  expect(root.style.top).toBe('37px');
  expect(root.style.getPropertyValue('--visible-height')).toBe('390px');
  expect(root.classList.contains('keyboard')).toBe(true);
});
it('keeps distinct identical texts in order, ignores double taps', async () => {
  await mount();
  mock.send.mockImplementation(async x => ({ ...x, messageId: x.requestId }));
  const network=vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fireEvent(window,new Event('offline'));
  write('同文');
  fireEvent.click(screen.getByLabelText('发送给 助手'));
  write('同文');
  expect(mock.send).not.toHaveBeenCalled();
  network.mockReturnValue(true);
  fireEvent(window,new Event('online'));
  await waitFor(()=>expect(mock.send).toHaveBeenCalledTimes(2));
  const ids=mock.send.mock.calls.map(([m])=>m.requestId);
  expect(new Set(ids).size).toBe(2);
  expect(ids.every(Boolean)).toBe(true);
});
it('coalesces repeated background notifications and resumes only the visible session', async()=>{
  await mount();
  const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(true);
  mock.snapshot.mockClear();
  for(let i=0;i<3;i++)fireEvent(document,new Event('visibilitychange'));
  expect(mock.snapshot).not.toHaveBeenCalled();
  hidden.mockReturnValue(false);
  fireEvent(document,new Event('visibilitychange'));
  await waitFor(()=>expect(mock.snapshot).toHaveBeenCalledTimes(1));
  expect(mock.snapshot.mock.calls[0]![0]).toBe('assistant');
});
it('retains the 41st draft, prevents stale delivery after remount, clears on unpair', async()=>{
  await mount();
  const network=vi.spyOn(navigator,'onLine','get').mockReturnValue(false);
  fireEvent(window,new Event('offline'));
  for(let i=0;i<41;i++)write('排队'+i);
  expect(screen.getByText(/已满/)).toBeTruthy();
  expect((screen.getByLabelText('发给 助手') as HTMLTextAreaElement).value).toBe('排队40');
  const key=Object.keys(sessionStorage).find(k=>k.endsWith('/outbox'))!;
  const rows=JSON.parse(sessionStorage.getItem(key)!);
  expect(rows).toHaveLength(40);
  cleanup();client.clear();
  sessionStorage.setItem(key,JSON.stringify([{...rows[0],at:Date.now()-1800001}]));
  network.mockReturnValue(true);
  onlineManager.setOnline(true);
  await mount();
  await screen.findByText(/已过发送时限/);
  expect(mock.send).not.toHaveBeenCalled();
  clearConsole();
  expect(sessionStorage.getItem(key)).toBeNull();
});
it('reconciles a lost receipt only by id in the original generation',async()=>{
  await mount();
  mock.send.mockRejectedValue(new Error('network'));
  write('未确认');
  await screen.findByText(/回执未知/);
  const id=mock.send.mock.calls[0]![0].requestId;
  let generation='other';
  mock.snapshot.mockImplementation(async()=>({target:'assistant',label:'助手',threadId:'t',generation,
    runs:[{id,title:'未确认',version:'1',task:false,state:'done',created:Date.now(),response:'已处理'}],waiting:[],models:[]}));
  fireEvent.click(screen.getByLabelText('刷新连接'));
  await screen.findByText('已处理');
  expect(screen.getByText(/回执未知/)).toBeTruthy();
  generation='g';fireEvent.click(screen.getByLabelText('刷新连接'));
  await waitFor(()=>expect(screen.queryByText(/回执未知/)).toBeNull());
  expect(mock.send).toHaveBeenCalledTimes(1);
});
import {page} from 'vitest/browser';
it.each([360,390,430])('keeps composition and multiline edits inside the viewport at %i',async width=>{
  await page.viewport(width,820);
  const viewport=Object.assign(new EventTarget(),{height:402,scale:1,offsetTop:24});
  vi.stubGlobal('visualViewport',viewport);
  await mount();
  const box=screen.getByLabelText('发给 助手') as HTMLTextAreaElement;
  box.focus();
  fireEvent(box,new CompositionEvent('compositionstart',{bubbles:true}));
  fireEvent.change(box,{target:{value:'pin'}});
  fireEvent(box.closest('form')!,new Event('submit',{cancelable:true,bubbles:true}));
  expect(mock.send).not.toHaveBeenCalled();
  fireEvent(box,new CompositionEvent('compositionend',{bubbles:true,data:'拼'}));
  for(const text of ['拼音和长文\n'.repeat(90),'改短']){
    fireEvent.change(box,{target:{value:text}});
    await waitFor(()=>{
      const r=box.getBoundingClientRect();
      expect(r.bottom).toBeLessThanOrEqual(427);
      expect(r.top).toBeGreaterThanOrEqual(24);
      expect(r.right).toBeLessThanOrEqual(width);
      expect(box.scrollHeight-box.scrollTop).toBeLessThanOrEqual(box.clientHeight+2);
    });
  }
  await page.viewport(820,width);
  viewport.height=width;viewport.offsetTop=0;
  fireEvent(viewport,new Event('resize'));
  await waitFor(()=>expect(box.getBoundingClientRect().bottom).toBeLessThanOrEqual(width+1));
  expect(box.value).toBe('改短');
});
it('defaults to the edition on return and treats disconnected inventory as unknown',async()=>{
  await page.viewport(390,844);await mount();
  fireEvent.click(screen.getByText('星刊'));
  expect(screen.queryByText('模型与连接')).toBeNull();
  fireEvent.click(screen.getByLabelText('设置'));
  fireEvent.click(screen.getByText('模型与连接'));
  expect(screen.getByText('驻留状态未知')).toBeTruthy();
  expect(screen.getByText('当前记录中没有调用')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('关闭'));
  fireEvent.click(container.querySelector<HTMLElement>('nav button')!);
  fireEvent.click(screen.getByText('星刊'));
  expect(screen.queryByText('模型与连接')).toBeNull();
  fireEvent.click(screen.getByLabelText('设置'));
  fireEvent.click(screen.getByText('模型与连接'));
  expect(screen.getByText('fixture-model').closest('details')?.open).toBe(false);
  vi.spyOn(navigator,'onLine','get').mockReturnValue(false);
  fireEvent(window,new Event('offline'));
  await screen.findByText('调用记录待核对');
  expect(screen.queryByText('当前记录中没有调用')).toBeNull();
});
it('only inserts explicitly selected diagnostic fields into a fresh independent draft',async()=>{
  await page.viewport(390,844);await mount();
  fireEvent.click(screen.getByText('星刊'));
  expect(screen.queryByText('模型与连接')).toBeNull();
  fireEvent.click(screen.getByLabelText('设置'));
  fireEvent.click(screen.getByText('模型与连接'));
  fireEvent.click(screen.getByText(/交给 Codex 排查/));
  const btn=screen.getByText('放入 Codex 草稿') as HTMLButtonElement;
  expect(btn.disabled).toBe(true);
  fireEvent.click(screen.getByText('接口版本').querySelector('input')!);
  await waitFor(()=>expect(btn.disabled).toBe(false));
  fireEvent.click(btn);
  const draft=(screen.getByLabelText('发给 Codex') as HTMLTextAreaElement).value;
  expect(draft).toBe('请只分析以下状态，给我排查建议。API 197');
  expect(mock.send).not.toHaveBeenCalled();
});

it('keeps the current reply visible when the keyboard shrinks both viewports and the draft overflows', async()=>{
  await page.viewport(390,844);
  const view=Object.assign(new EventTarget(),{height:844,scale:1,offsetTop:0});
  vi.stubGlobal('visualViewport',view);
  await mount();
  const box=screen.getByLabelText('发给 助手') as HTMLTextAreaElement;
  box.focus();
  vi.stubGlobal('innerHeight',295);
  view.height=295;
  fireEvent(view,new Event('resize'));
  fireEvent.change(box,{target:{value:'长文和候选词\n'.repeat(20)}});
  await waitFor(()=>{
    expect(box.closest('.mb-console')!.classList.contains('keyboard')).toBe(true);
    expect(container.querySelector('.thread')!.getBoundingClientRect().height).toBeGreaterThan(100);
    expect(box.closest('form')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(295);
    expect(box.clientHeight%22).toBe(0);
    expect(box.scrollTop+box.clientHeight).toBeGreaterThanOrEqual(box.scrollHeight-1);
  });
  view.height=179;
  fireEvent(view,new Event('resize'));
  await waitFor(()=>{
    expect(box.scrollTop+box.clientHeight).toBeGreaterThanOrEqual(box.scrollHeight-1);
    expect(box.closest('form')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(179);
  });
  fireEvent.change(box,{target:{value:'短句'}});
  expect(box.scrollTop).toBe(0);
  expect(box.getBoundingClientRect().height).toBe(22);
  expect(mock.send).not.toHaveBeenCalled();
});

it('keeps new text and queue entries when session storage allows reads but refuses writes', async () => {
  await mount();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fireEvent(window, new Event('offline'));
  write('第一条');
  const field = screen.getByLabelText('发给 助手') as HTMLTextAreaElement;
  fireEvent.change(field, { target: { value: '先前的草稿' } });
  const full = () => { throw new DOMException('full', 'QuotaExceededError'); };
  const put = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(full);
  const drop = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(full);
  try {
    fireEvent.change(field, { target: { value: '第二条' } });
    expect(field.value).toBe('第二条');
    fireEvent.click(screen.getByLabelText('发送给 助手'));
    expect(field.value).toBe('');
    expect(screen.getByText('第一条')).toBeTruthy();
    expect(screen.getByText('第二条')).toBeTruthy();
    expect(mock.send).not.toHaveBeenCalled();
  } finally {
    put.mockRestore();
    drop.mockRestore();
  }
  fireEvent.change(field, { target: { value: '恢复后继续写' } });
  expect(field.value).toBe('恢复后继续写');
});

it('tracks a panned standalone iPhone even when innerHeight already excludes the keyboard', async () => {
  await page.viewport(402,874);
  const view=Object.assign(new EventTarget(),{height:874,scale:1,offsetTop:0});
  vi.stubGlobal('visualViewport',view);
  await mount();
  const box=screen.getByLabelText('发给 助手') as HTMLTextAreaElement;
  box.focus();
  fireEvent.change(box,{target:{value:'正在整理攻略'}});
  vi.stubGlobal('innerHeight',486);
  view.height=486;
  view.offsetTop=388;
  fireEvent(view,new Event('resize'));
  const frame=box.closest<HTMLElement>('.mb-console')!;
  for(const shift of [388,320,12]){
    view.offsetTop=shift;
    fireEvent(view,new Event('scroll'));
    await waitFor(()=>{
      const r=box.getBoundingClientRect();
      expect(frame.getBoundingClientRect().top).toBe(shift);
      expect(r.bottom-shift).toBeGreaterThan(440);
      expect(r.bottom-shift).toBeLessThanOrEqual(486);
    });
  }
  box.blur();
  vi.stubGlobal('innerHeight',874);
  view.height=874;
  view.offsetTop=0;
  fireEvent(window,new Event('pageshow'));
  await waitFor(()=>expect(frame.getBoundingClientRect().top).toBe(0));
  expect(box.value).toBe('正在整理攻略');
  expect(mock.send).not.toHaveBeenCalled();
});

it('reads the magazine, opens a linked itinerary and prepares a draft without sending it',async()=>{
  await page.viewport(320,640);
  await mount();
  const id=crypto.randomUUID(), now=Date.now(), row={id,kind:'guide',created:now,state:'ready',title:'夜行手册'};
  mock.journal.mockImplementation(async (_g:string,entry:string)=>({
    generation:'g',editionAt:now,entries:entry==='index'?[row]:[],
    article:entry===id?{...row,body:'## 第 1 天\n09:00  去看庭院\n'+'14:00  逛公园\n'.repeat(9),places:[{name:'庭院',url:'https://example.org/',address:'北区',phone:'+81 234 567 890'}]}:undefined,
    news:[{section:'开发',source:'原文',title:'技术周报',url:'https://example.org/feed',published:now}],
  }));
  fireEvent.click(screen.getByText('星刊'));
  await screen.findByText('技术周报');
  expect(container.querySelector('.cutting')?.getAttribute('rel')).toContain('noreferrer');
  fireEvent.click(screen.getByText('夜行手册'));
  await screen.findByText('去看庭院');
  expect(container.querySelector('a[href^="tel"]')?.getAttribute('href')).toBe('tel:+81234567890');
  expect(container.querySelector('.folio-view')!.getBoundingClientRect().right).toBeLessThanOrEqual(320);
  const article=container.querySelector('.panels')!;
  article.scrollTop=48;
  const offset=article.scrollTop;
  expect(offset).toBeGreaterThan(0);
  fireEvent.click(screen.getByLabelText('设置'));
  fireEvent.click(screen.getByText('模型与连接'));
  fireEvent.click(screen.getByLabelText('关闭'));
  expect(screen.getByText('去看庭院')).toBeTruthy();
  expect(container.querySelector('.panels')!.scrollTop).toEqual(offset);
  fireEvent.click(screen.getByText('全部手记'));
  fireEvent.click(screen.getByText('旅行攻略'));
  const box=container.querySelector('textarea')!;
  expect(box.value).toContain('旅行攻略');
  fireEvent.change(box,{target:{value:'保留我的草稿'}});
  fireEvent.click(screen.getByText('星刊'));
  fireEvent.click(screen.getByText('整理笔记'));
  expect(container.querySelector('textarea')!.value).toBe('保留我的草稿');
  expect(mock.send).not.toHaveBeenCalled();
});

it('uses document coordinates once when standalone WebKit reports a stale keyboard pan',async()=>{
  await page.viewport(402,874);
  const view=Object.assign(new EventTarget(),{height:874,scale:1,offsetTop:0,pageTop:0});
  vi.stubGlobal('visualViewport',view);
  await mount();
  fireEvent.click(screen.getByText('Codex'));
  const field=screen.getByLabelText('发给 Codex') as HTMLTextAreaElement;
  field.focus();
  fireEvent.change(field,{target:{value:'想说的话'}});
  view.height=415;
  view.offsetTop=397;
  vi.stubGlobal('innerHeight',415);
  const shell=field.closest<HTMLElement>('.mb-console')!;
  for(const top of [0,43,397,397,0]){
    view.pageTop=top;
    fireEvent(view,new Event('resize'));
    fireEvent(window,new Event('scroll'));
    await waitFor(()=>{
      expect(shell.getBoundingClientRect().top+window.scrollY).toBe(top);
      expect(field.getBoundingClientRect().bottom+window.scrollY-top).toBeLessThanOrEqual(view.height);
      expect(field.getBoundingClientRect().bottom+window.scrollY-top).toBeGreaterThan(350);
    });
  }
  field.blur(); view.height=874; view.offsetTop=0;
  fireEvent(view,new Event('resize'));
  expect(field.value).toBe('想说的话');
});
it('separates consultation drafts from scoped reads and explicit copy edits',async()=>{
  await mount();
  mock.snapshot.mockImplementation(async(target:string)=>({
    target,threadId:'t',generation:'g',projectAccess:target==='codex',label:target==='codex'?'Codex':'助手',runs:[
      {id:'first',task:false,title:'测试咨询',response:'**重点**',state:'done',created:1},
      {id:'project',task:true,title:'副本消息',response:'独立副本',state:'done',created:2},
    ],models:[],waiting:[],observedAt:Date.now()
  }));
  mock.send.mockImplementation(async({requestId})=>({requestId,messageId:requestId,state:'running'}));
  fireEvent.click(screen.getByText('Codex'));
  expect((await screen.findByText('重点')).tagName).toBe('STRONG');
  const type=(value:string)=>fireEvent.change(screen.getByLabelText('发给 Codex'),{target:{value}});
  const choose=(s:string)=>{fireEvent.click(screen.getByLabelText('切换 Codex 范围'));fireEvent.click(Array.from(container.querySelectorAll<HTMLElement>('button.row')).find(x=>x.textContent===s)!)};
  type('私人草稿');
  choose('查看副本');
  expect(screen.queryByText('测试咨询')).toBeNull();
  expect(screen.getByText('副本消息')).toBeTruthy();
  expect((screen.getByLabelText('发给 Codex') as HTMLTextAreaElement).value).toBe('');
  type('修改副本：不会写入');
  fireEvent.click(screen.getByLabelText('发送给 Codex'));
  await waitFor(()=>expect(mock.send).toHaveBeenCalledWith(expect.objectContaining({threadId:'t',project:'review',text:'修改副本：不会写入'})));
  choose('修改副本');
  type('修改提示');
  fireEvent.click(screen.getByLabelText('发送给 Codex'));
  await waitFor(()=>expect(mock.send).toHaveBeenCalledWith(expect.objectContaining({threadId:'t',project:'edit',text:'修改提示'})));
  choose('独立咨询');
  expect((screen.getByLabelText('发给 Codex') as HTMLTextAreaElement).value).toBe('私人草稿');
});
it('builds a bounded daily graphic without changing the draft or task identity',async()=>{
  await mount();
  fireEvent.change(screen.getByLabelText('发给 助手'),{target:{value:'明天继续'}});
  for(const style of ['noir','atlas','bloom']){
    mock.snapshot.mockResolvedValue({target:'assistant',generation:'g',threadId:'t',label:'助手',runs:[],waiting:[],models:[],edition:{style,seed:731},observedAt:Date.now()});
    await client.refetchQueries();
    await waitFor(()=>expect(container.querySelector('[data-edition="'+style+'"] svg.edition path')).toBeTruthy());
    expect((screen.getByLabelText('发给 助手') as HTMLTextAreaElement).value).toBe('明天继续');
  }
});

it('keeps the orbit index separate from conversation and opens the notebook on demand', async () => {
  mock.transit=true;
  await mount();
  const carousel = screen.getByLabelText('切换近况与手记');
  expect(carousel).toBeTruthy();
  expect(mock.journal).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('切换到手记'));
  await waitFor(()=>expect(mock.journal).toHaveBeenCalled());
  fireEvent.click(screen.getByLabelText('切换到近况'));
  fireEvent.click(screen.getByLabelText('继续对话'));
  expect(queryByText('近况')).toBeNull();
  fireEvent.change(screen.getByLabelText('发给 助手'),{target:{value:'保留草稿'}});
  fireEvent.click(await screen.findByText('回到星图'));
  expect((screen.getByLabelText('发给 助手') as HTMLTextAreaElement).value).toBe('保留草稿');
  fireEvent.click(screen.getByText('Codex'));
  expect(queryByText('近况')).toBeNull();
  expect((screen.getByLabelText('发给 Codex') as HTMLTextAreaElement).value).toBe('');
});
