// Explicit runtime smoke check; migrations must have been applied locally.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';

const probe=createServer().listen(0,'127.0.0.1');
await once(probe,'listening');
const {port}=probe.address();
await new Promise(resolve=>probe.close(resolve));
const child=spawn(process.execPath,['node_modules/wrangler/bin/wrangler.js','dev','--local','--config','backend/wrangler.jsonc','--ip','127.0.0.1','--port',String(port),'--inspector-port','0'],
  {stdio:['ignore','pipe','pipe'],env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
let output='';
for(const stream of [child.stdout,child.stderr]) stream.on('data',chunk=>{output=(output+chunk).slice(-12000)});
try {
  let ready=false;
  for(let i=0;i<150;i++) {
    if(child.exitCode!==null)throw Error('Worker local encerrou antes da validação.\n'+output);
    try {ready=(await fetch(`http://127.0.0.1:${port}/health`)).status===200} catch {}
    if(ready)break;
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  assert.ok(ready,'Runtime não confirmou schema isolado.\n'+output);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/brands`)).status,401);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/opening`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,401);
  console.log('Workers runtime: health/schema 200; leitura e gravação sem autenticação 401.');
} finally {
  child.kill('SIGTERM');
  await Promise.race([once(child,'exit'),new Promise(resolve=>setTimeout(resolve,3000))]);
  if(child.exitCode===null)child.kill('SIGKILL');
}
