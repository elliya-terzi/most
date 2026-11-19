import {performance} from 'node:perf_hooks';
import {cpus,totalmem,platform,release} from 'node:os';
import {mkdirSync,writeFileSync} from 'node:fs';
const base=process.env.MOST_BENCH_URL||'http://127.0.0.1:3001',warmup=20,n=200;
const auth=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({login:'operator@most.test',password:'Most-demo-2026!'})});
if(!auth.ok)throw Error('Benchmark authentication failed');const cookie=auth.headers.get('set-cookie').split(';')[0],credentials=await auth.json();
const endpoint='/api/requests?page=1&pageSize=8&status=in_progress&sort=priority_due';
async function sample(){const start=performance.now();const r=await fetch(base+endpoint,{headers:{Cookie:cookie}});if(!r.ok)throw Error('API failed '+r.status);await r.json();return performance.now()-start;}
for(let i=0;i<warmup;i++)await sample();const values=[];for(let i=0;i<n;i++)values.push(await sample());const sorted=[...values].sort((a,b)=>a-b);
const result={timestamp:new Date().toISOString(),base,endpoint,method:'GET',samples:n,warmup,concurrency:1,transport:'HTTP loopback, sequential fetch, response JSON read included; authentication excluded',meanMs:Number((values.reduce((a,b)=>a+b,0)/n).toFixed(3)),p95Ms:Number(sorted[Math.ceil(n*.95)-1].toFixed(3)),minMs:Number(sorted[0].toFixed(3)),maxMs:Number(sorted.at(-1).toFixed(3)),environment:{node:process.version,platform:platform(),osRelease:release(),cpu:cpus()[0].model,logicalCpus:cpus().length,totalMemoryGiB:Number((totalmem()/1024**3).toFixed(1))},limitations:'Local synthetic dataset, warm cache, single client; not a load test or a production SLA.'};
await fetch(base+'/api/logout',{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie,'X-CSRF-Token':credentials.csrf},body:'{}'});
mkdirSync(new URL('./results/',import.meta.url),{recursive:true});writeFileSync(new URL('./results/benchmark.json',import.meta.url),JSON.stringify({...result,rawMs:values},null,2));console.log(JSON.stringify(result,null,2));
