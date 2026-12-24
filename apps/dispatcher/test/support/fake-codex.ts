import type { JsonObject } from '@vibench/protocol';
import type { RpcTransport, TransportHandlers } from '../../src/agents/codex/transport.ts';

export class FakeCodex implements RpcTransport {
  pid = 12345;
  calls: { method: string; params: JsonObject }[] = [];
  replies: { id: string | number; response: JsonObject }[] = [];
  closes = 0;
  handlers!: TransportHandlers;
  handle?: (method: string, params: JsonObject) => Promise<any>;
  /** The env the app-server process would have been spawned with. */
  env?: Record<string, string>;
  /** The extra `-c` arguments it would have been spawned with. */
  config?: string[];
  factory = (_path: string, handlers: TransportHandlers, env?: Record<string, string>, config?: string[]) => { this.handlers = handlers; this.env = env; this.config = config; return this; };
  notify(method: string, params: JsonObject) { this.handlers.message({ method, params }); }
  request(method: string, params: JsonObject): Promise<any> {
    this.calls.push({ method, params });
    if (this.handle) return this.handle(method, params);
    return Promise.resolve(this.result(method, params));
  }
  result(method: string, params: JsonObject): any {
    if (method === 'initialize') return { userAgent: 'vibench/0.161.0' };
    if (method === 'getAuthStatus') return { authMethod: 'chatgpt', authToken: null, requiresOpenaiAuth: true };
    if (method === 'accountSession/list') return { activeSessionId: null, sessions: [] };
    if (method === 'account/read') return { account: { type: 'chatgpt' }, requiresOpenaiAuth: true };
    if (method === 'collaborationMode/list') return { data: [{mode:'plan'},{mode:'default'}] };
    if (method === 'model/list') return { data: [{model:'gpt-6.1-sol',displayName:'Sol',isDefault:true,supportedReasoningEfforts:[{reasoningEffort:'low'}],defaultReasoningEffort:'low'}],nextCursor:null };
    if (method.startsWith('thread/')) return { thread: { id: params.threadId ?? 'thread-1', path: '/tmp/record' }, model: params.model ?? 'gpt-6.1-sol', modelProvider: 'openai', reasoningEffort: (params.config as any)?.model_reasoning_effort ?? 'low', cwd: params.cwd };
    if (method === 'turn/start') { this.notify('turn/started', {threadId:'thread-1',turn:{id:'turn-1'}}); return {turn:{id:'turn-1',status:'inProgress'}}; }
    if (method === 'turn/steer') return { turnId: params.expectedTurnId };
    if (method === 'turn/interrupt') this.notify('turn/completed',{threadId:'thread-1',turn:{id:params.turnId,status:'interrupted'}});
    return {};
  }
  notification(_method: string) {}
  respond(id: string | number, response: JsonObject) { this.replies.push({ id, response }); }
  async close() { this.closes++; this.handlers.exit({ code:0,signal:null }); }
}
