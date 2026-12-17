import {it,expect} from '@vibench/test-kit';
import {x25519} from '@noble/curves/ed25519.js';
import {createNoiseInitiator,createNoiseResponder,CipherState} from '../src/internal/index.ts';
import vectors from '../fixtures/vectors.json';
const empty=new Uint8Array();
const unhex=(s:string)=>new Uint8Array(s.match(/../g)!.map(v=>parseInt(v,16)));
const hex=(b:Uint8Array)=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
const key=(s:string)=>{const secretKey=unhex(s);return {secretKey,publicKey:x25519.getPublicKey(secretKey)};};
for(const v of vectors) it(`upstream ${v.source}`,()=>{
 const i=createNoiseInitiator({remoteStatic:unhex(v.init_remote_static),prologue:unhex(v.init_prologue),ephemeral:key(v.init_ephemeral)});
 const r=createNoiseResponder({localStatic:key(v.resp_static),prologue:unhex(v.resp_prologue),ephemeral:key(v.resp_ephemeral)});
 for(let n=0;n<2;n++){const m=v.messages[n]!,sender=n===0?i:r,receiver=n===0?r:i;const c=sender.writeMessage(unhex(m.payload));expect(hex(c)).toBe(m.ciphertext);expect(hex(receiver.readMessage(c))).toBe(m.payload);}
 expect(i.handshakeHash()).toEqual(r.handshakeHash());if(v.handshake_hash)expect(hex(i.handshakeHash())).toBe(v.handshake_hash);
 const a=i.split(),b=r.split();v.messages.slice(2).forEach((m,n)=>{const s=n%2?b:a,d=n%2?a:b;const c=s.send.encryptWithAd(empty,unhex(m.payload));expect(hex(c)).toBe(m.ciphertext);expect(hex(d.receive.decryptWithAd(empty,c))).toBe(m.payload);});
 i.destroy();r.destroy();a.send.clear();a.receive.clear();b.send.clear();b.receive.clear();
});
for(const n of [0n,1n<<32n,1n<<53n,(1n<<64n)-2n]) it(`64-bit nonce ${n}`,()=>{
 const a=new CipherState(),b=new CipherState(),base=new CipherState(),k=new Uint8Array(32).fill(1);a.initializeKey(k,n);b.initializeKey(k,n);base.initializeKey(k,0n);
 const c=a.encryptWithAd(empty,empty);expect(b.decryptWithAd(empty,c)).toEqual(empty);expect(a.nonce()).toBe(n+1n);if(n)expect(c).not.toEqual(base.encryptWithAd(empty,empty));
});
for(const n of [-1n,(1n<<64n)-1n,1n<<64n]) it(`reject nonce ${n}`,()=>{const c=new CipherState();c.initializeKey(new Uint8Array(32),n);expect(()=>c.encryptWithAd(empty,empty)).toThrow('NONCE_EXHAUSTED');expect(()=>c.decryptWithAd(empty,new Uint8Array(16))).toThrow('NONCE_EXHAUSTED');});
it('cleared core cannot pass plaintext through or revive',()=>{const c=new CipherState();c.clear();expect(()=>c.encryptWithAd(empty,empty)).toThrow('CLOSED');expect(()=>c.decryptWithAd(empty,empty)).toThrow('CLOSED');expect(()=>c.initializeKey(new Uint8Array(32))).toThrow('CLOSED');});
it('different prologue cannot authenticate even with correct host key',()=>{
 const staticKey=key(vectors[0]!.resp_static);
 const i=createNoiseInitiator({remoteStatic:staticKey.publicKey,prologue:new Uint8Array([1])});
 const r=createNoiseResponder({localStatic:staticKey,prologue:new Uint8Array([2])});expect(()=>r.readMessage(i.writeMessage(empty))).toThrow();i.destroy();r.destroy();
});
it('last valid nonce succeeds once, then both directions refuse without wrapping',()=>{
 const a=new CipherState(),b=new CipherState();const last=(1n<<64n)-2n;a.initializeKey(new Uint8Array(32),last);b.initializeKey(new Uint8Array(32),last);const c=a.encryptWithAd(empty,empty);expect(b.decryptWithAd(empty,c)).toEqual(empty);expect(()=>a.encryptWithAd(empty,empty)).toThrow('NONCE_EXHAUSTED');expect(()=>b.decryptWithAd(empty,c)).toThrow('NONCE_EXHAUSTED');a.clear();b.clear();expect(()=>a.encryptWithAd(empty,empty)).toThrow('CLOSED');
});
