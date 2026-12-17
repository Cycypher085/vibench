import { describe, it, expect } from '@vibench/test-kit';
import { x25519 } from '@noble/curves/ed25519.js';
import { createInitiator, createResponder } from '../src/index.ts';
const secret = new Uint8Array(32).fill(7);
function pair() {
 const i = createInitiator(x25519.getPublicKey(secret));
 const r = createResponder(secret);
 const first = i.start();
 const { reply, transport: b } = r.accept(first);
 return { i, r, a: i.finish(reply), b };
}
describe('NK production boundary', () => {
 it('48-byte empty handshakes and bidirectional binary transport; caller key survives destroy', () => {
  const pin = x25519.getPublicKey(secret), i = createInitiator(pin), r = createResponder(secret);
  const first = i.start(); expect(first.length).toBe(48);
  const reply = r.accept(first); expect(reply.reply.length).toBe(48);
  const a = i.finish(reply.reply), bytes = new Uint8Array([0,255,3]);
  expect(reply.transport.open(a.seal(bytes))).toEqual(bytes);
  expect(a.open(reply.transport.seal(bytes))).toEqual(bytes);
  i.destroy(); r.destroy(); expect(secret).toEqual(new Uint8Array(32).fill(7));
  expect(pin).toEqual(x25519.getPublicKey(secret)); expect(() => a.seal(bytes)).toThrow('CLOSED');
 });
 for (const size of [0,65519]) it(`plaintext ${size} roundtrip`, () => {
  const {a,b}=pair(); expect(b.open(a.seal(new Uint8Array(size))).length).toBe(size); a.close(); b.close();
 });
 for (const size of [15,65536]) it(`reject ciphertext ${size} and permanently close both directions`, () => {
  const {a,b}=pair(); expect(() => b.open(new Uint8Array(size))).toThrow('INVALID_LENGTH');
  expect(() => b.seal(new Uint8Array())).toThrow('CLOSED'); a.close();
 });
 it('oversize send fails closed', () => { const {a,b}=pair(); expect(()=>a.seal(new Uint8Array(65520))).toThrow('INVALID_LENGTH'); expect(()=>a.open(new Uint8Array(16))).toThrow('CLOSED'); b.close(); });
 for (const mode of ['tamper','replay','reorder','reflection']) it(`${mode} permanently closes transport`, () => {
  const {a,b}=pair(); const one=a.seal(new Uint8Array([1])); const two=a.seal(new Uint8Array([2]));
  if(mode==='tamper') one[0]=one[0]!^1;
  if(mode==='replay') b.open(one);
  const victim=mode==='reflection'?a:b;
  expect(()=>victim.open(mode==='reorder'?two:one)).toThrow('AUTHENTICATION_FAILED');
  expect(()=>victim.seal(new Uint8Array())).toThrow('CLOSED'); a.close();b.close();
 });
 for(const size of [47,49]) it(`reject handshake ${size} and destroy`,()=>{
  const r=createResponder(secret);expect(()=>r.accept(new Uint8Array(size))).toThrow('INVALID_LENGTH');expect(()=>r.accept(new Uint8Array(48))).toThrow('CLOSED');
 });
 it('wrong host and low-order points fail permanently',()=>{
  const i=createInitiator(x25519.getPublicKey(new Uint8Array(32).fill(8))),r=createResponder(secret);
  expect(()=>r.accept(i.start())).toThrow('HANDSHAKE_FAILED');expect(()=>r.accept(new Uint8Array(48))).toThrow('CLOSED'); i.destroy();
  const zero=createResponder(secret);expect(()=>zero.accept(new Uint8Array(48))).toThrow('HANDSHAKE_FAILED');
 });
 it('reject invalid call order and repeated calls; destroy is idempotent',()=>{
  const i=createInitiator(x25519.getPublicKey(secret));expect(()=>i.finish(new Uint8Array(48))).toThrow('INVALID_STATE');expect(()=>i.start()).toThrow('CLOSED');i.destroy();i.destroy();
  const j=createInitiator(x25519.getPublicKey(secret));j.start();expect(()=>j.start()).toThrow('INVALID_STATE');
 });
 it('copies keys at construction',()=>{
  const key=secret.slice(),pin=x25519.getPublicKey(key),i=createInitiator(pin),r=createResponder(key);key.fill(0);pin.fill(0);
  const {reply,transport}=r.accept(i.start());const a=i.finish(reply);expect(transport.open(a.seal(new Uint8Array())).length).toBe(0);i.destroy();r.destroy();
 });
 for(const size of [0,31,33]) it(`reject key length ${size}`,()=>{expect(()=>createInitiator(new Uint8Array(size))).toThrow('INVALID_LENGTH');expect(()=>createResponder(new Uint8Array(size))).toThrow('INVALID_LENGTH');});
});
it('first handshake replay does not authenticate old transport in a fresh session',()=>{
 const i=createInitiator(x25519.getPublicKey(secret)),r=createResponder(secret);const first=i.start();const reply=r.accept(first);const old=i.finish(reply.reply).seal(new Uint8Array([1]));
 const fresh=createResponder(secret);const next=fresh.accept(first);expect(()=>next.transport.open(old)).toThrow('AUTHENTICATION_FAILED');i.destroy();r.destroy();fresh.destroy();
});
it('aborted handshake cannot resume; malformed reply closes permanently',()=>{
 const i=createInitiator(x25519.getPublicKey(secret));i.start();i.destroy();expect(()=>i.finish(new Uint8Array(48))).toThrow('CLOSED');
 const j=createInitiator(x25519.getPublicKey(secret));j.start();expect(()=>j.finish(new Uint8Array(48))).toThrow('HANDSHAKE_FAILED');expect(()=>j.finish(new Uint8Array(48))).toThrow('CLOSED');
});
it('subclass slice views cannot share persistent key ownership',()=>{
 class ViewBytes extends Uint8Array {override slice(start?:number,end?:number){return this.subarray(start,end);}}
 const persistent=new ViewBytes(new Uint8Array(32).fill(7));const pin=new ViewBytes(x25519.getPublicKey(persistent));
 const i=createInitiator(pin),r=createResponder(persistent);const first=i.start();const reply=r.accept(first);i.finish(reply.reply);i.destroy();r.destroy();expect(persistent).toEqual(new ViewBytes(new Uint8Array(32).fill(7)));expect(pin).toEqual(new ViewBytes(x25519.getPublicKey(secret)));
});
it('tampered valid finish permanently destroys the initiator',()=>{
 const i=createInitiator(x25519.getPublicKey(secret)),r=createResponder(secret);const {reply}=r.accept(i.start());reply[47]=reply[47]!^1;expect(()=>i.finish(reply)).toThrow('HANDSHAKE_FAILED');expect(()=>i.start()).toThrow('CLOSED');r.destroy();
});
