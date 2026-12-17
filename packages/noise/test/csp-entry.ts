import {createInitiator,createResponder} from '../src/index.ts';
import {x25519} from '@noble/curves/ed25519.js';
const key=x25519.utils.randomSecretKey();
const i=createInitiator(x25519.getPublicKey(key)),r=createResponder(key);
const reply=r.accept(i.start()),a=i.finish(reply.reply);
for(const length of [0,65519]) {
 const plain=crypto.getRandomValues(new Uint8Array(length));
 const result=reply.transport.open(a.seal(plain));
 if(result.some((value,index)=>value!==plain[index]))throw Error('roundtrip failed');
}
i.destroy();r.destroy();
document.body.textContent='PASS';
