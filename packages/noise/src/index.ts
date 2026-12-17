import { x25519 } from '@noble/curves/ed25519.js';
import { createNoiseInitiator, createNoiseResponder, type NoiseHandshake, type CipherState } from './internal/index.ts';
export type NoiseErrorCode = 'INVALID_STATE' | 'INVALID_LENGTH' | 'HANDSHAKE_FAILED' | 'AUTHENTICATION_FAILED' | 'NONCE_EXHAUSTED' | 'CLOSED';
export class NoiseError extends Error {
 readonly code: NoiseErrorCode;
 constructor(code: NoiseErrorCode) { super(code); this.name = 'NoiseError'; this.code = code; }
}
export interface SecureTransport { seal(plaintext: Uint8Array): Uint8Array; open(ciphertext: Uint8Array): Uint8Array; close(): void; }
export interface NkInitiator { start(): Uint8Array; finish(reply: Uint8Array): SecureTransport; destroy(): void; }
export interface NkResponder { accept(first: Uint8Array): { reply: Uint8Array; transport: SecureTransport }; destroy(): void; }
const prologue = new TextEncoder().encode('vibench-tunnel-bootstrap-v1');
const empty = new Uint8Array();
function requireKey(key: Uint8Array) { if (key.length !== 32) throw new NoiseError('INVALID_LENGTH'); }
/** Public lifecycle boundary. Every failure permanently destroys both directions. */
class Channel {
 private state: 'new'|'waiting'|'transport'|'closed' = 'new';
 private handshake: NoiseHandshake;
 private keys?: {send: CipherState; receive: CipherState};
 constructor(handshake: NoiseHandshake) { this.handshake = handshake; }
 destroy = (): void => { this.state='closed'; this.handshake.destroy(); this.keys?.send.clear(); this.keys?.receive.clear(); };
 private run<T>(expected: typeof this.state, fallback: NoiseErrorCode, operation: ()=>T): T {
  if(this.state==='closed') throw new NoiseError('CLOSED');
  try {
   if(this.state!==expected) throw new NoiseError('INVALID_STATE');
   return operation();
  } catch(error) {
   this.destroy();
   throw new NoiseError(error instanceof NoiseError ? error.code : error instanceof Error && error.message==='NONCE_EXHAUSTED' ? 'NONCE_EXHAUSTED' : fallback);
  }
 }
 start = (): Uint8Array => this.run('new','HANDSHAKE_FAILED',()=> { const first=this.handshake.writeMessage(empty);this.state='waiting';return first; });
 finish = (reply: Uint8Array): SecureTransport => this.run('waiting','HANDSHAKE_FAILED',()=> {
  this.readHandshake(reply);return this.transport();
 });
 accept = (first: Uint8Array): {reply:Uint8Array;transport:SecureTransport} => this.run('new','HANDSHAKE_FAILED',()=> {
  this.readHandshake(first);const reply=this.handshake.writeMessage(empty);return {reply,transport:this.transport()};
 });
 private readHandshake(message:Uint8Array) { if(message.length!==48) throw new NoiseError('INVALID_LENGTH');this.handshake.readMessage(message); }
 private transport(): SecureTransport {
  this.keys=this.handshake.split();this.handshake.destroy();this.state='transport';
  return {
   seal:(plaintext)=>this.run('transport','AUTHENTICATION_FAILED',()=>{if(plaintext.length>65519) throw new NoiseError('INVALID_LENGTH');return this.keys!.send.encryptWithAd(empty,plaintext);}),
   open:(ciphertext)=>this.run('transport','AUTHENTICATION_FAILED',()=>{if(ciphertext.length<16||ciphertext.length>65535) throw new NoiseError('INVALID_LENGTH');return this.keys!.receive.decryptWithAd(empty,ciphertext);}),
   close:this.destroy,
  };
 }
}
export function createInitiator(pinnedPublicKey:Uint8Array): NkInitiator {
 requireKey(pinnedPublicKey);const channel=new Channel(createNoiseInitiator({remoteStatic:pinnedPublicKey,prologue}));
 return {start:channel.start,finish:channel.finish,destroy:channel.destroy};
}
export function createResponder(staticPrivateKey:Uint8Array): NkResponder {
 requireKey(staticPrivateKey);const channel=new Channel(createNoiseResponder({localStatic:{secretKey:staticPrivateKey,publicKey:x25519.getPublicKey(staticPrivateKey)},prologue}));
 return {accept:channel.accept,destroy:channel.destroy};
}
