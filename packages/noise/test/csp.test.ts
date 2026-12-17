import {it,expect} from '@vibench/test-kit';
import {build} from 'vite';
import {chromium,webkit} from 'playwright';
import {createServer} from 'node:http';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
it('production bundle runs under strict CSP in Chromium and WebKit without Node shims or wasm',async()=>{
 const outDir=mkdtempSync(join(tmpdir(),'noise-csp-'));
 await build({configFile:false,build:{outDir,emptyOutDir:true,lib:{entry:fileURLToPath(new URL('./csp-entry.ts',import.meta.url)),formats:['es'],fileName:()=> 'suite.js'}}});
 expect(readFileSync(join(outDir,'suite.js'),'utf8')).not.toMatch(/WebAssembly|\brequire\(|from ['"]node:|wasm-unsafe-eval/);
 const server=createServer((req,res)=>{
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'");
  if(req.url==='/suite.js'){res.setHeader('Content-Type','text/javascript');res.end(readFileSync(outDir+'/suite.js'));}
  else {res.setHeader('Content-Type','text/html');res.end('<html><body><script src="/suite.js" type="module"></script></body></html>');}
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 try {
 for(const engine of [chromium,webkit]) {
  const browser=await engine.launch({headless:true});
  try {const page=await browser.newPage();const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(`http://127.0.0.1:${(server.address() as {port:number}).port}`);await page.waitForFunction(()=>document.body.textContent==='PASS');expect(errors).toEqual([]);}finally{await browser.close();}
 }
 }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));rmSync(outDir,{recursive:true,force:true});}
},30000);
