import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {makeApp} from '../server.mjs';
let app,base,op,op2,manager;
async function call(path,{method='GET',body,actor,csrf=true,origin,headers={}}={}){
 if(body!==undefined)headers['Content-Type']='application/json';
 if(actor){headers.Cookie=actor.cookie;if(csrf)headers['X-CSRF-Token']=actor.csrf;}
 if(origin)headers.Origin=origin;
 const r=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
 const data=r.headers.get('content-type')?.includes('json')&&r.status!==204?await r.json():null;
 return {status:r.status,data,headers:r.headers};
}
async function login(name){const x=await call('/api/login',{method:'POST',body:{login:name,password:'Most-demo-2026!'}});assert.equal(x.status,200);assert.match(x.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);return {cookie:x.headers.get('set-cookie').split(';')[0],csrf:x.data.csrf};}
before(async()=>{app=makeApp({dbFile:':memory:'});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+app.server.address().port;op=await login('operator@most.test');op2=await login('operator2@most.test');manager=await login('manager@most.test');});
after(()=>new Promise(r=>app.server.close(r)));
const valid={title:'Учебный вопрос интерфейса',description:'Полностью вымышленная проверка формы учебного стенда.',clientId:1,categoryId:1,priority:'normal',channel:'web',reason:'Первичная регистрация учебного обращения.'};
test('health, direct app routes and strict static allowlist',async()=>{assert.equal((await call('/api/health')).data.app,'most');for(const path of ['/login','/queue','/requests/new','/requests/1','/overview'])assert.equal((await call(path)).status,200);for(const path of ['/server.mjs','/data/most.sqlite','/unknown','/db/001.sql'])assert.equal((await call(path)).status,404);});
test('authentication, invalid credentials and cookie flags',async()=>{assert.equal((await call('/api/requests')).status,401);assert.equal((await call('/api/login',{method:'POST',body:{login:'operator@most.test',password:'wrong'}})).status,401);assert.equal((await call('/api/me',{actor:op})).data.user.role,'operator');assert.ok(op.csrf);});
test('CSRF token and origin are enforced server-side',async()=>{assert.equal((await call('/api/requests',{method:'POST',body:valid,actor:op,csrf:false})).status,403);assert.equal((await call('/api/requests',{method:'POST',body:valid,actor:op,origin:'https://outside.test'})).status,403);});
test('role-protected endpoints reject operator and permit manager',async()=>{for(const path of ['/api/overview','/api/audit','/api/requests?status=archived']){assert.equal((await call(path,{actor:op})).status,403);assert.equal((await call(path,{actor:manager})).status,200);}});
test('queue has stable pagination, Unicode search, filters and safe search input',async()=>{const a=(await call('/api/requests?page=1',{actor:op})).data,b=(await call('/api/requests?page=2',{actor:op})).data;assert.equal(a.items.length,8);assert.ok(a.total>=36);assert.equal(new Set([...a.items,...b.items].map(r=>r.id)).size,16);assert.ok((await call('/api/requests?q='+encodeURIComponent('НЕ ОТКРЫВАЕТСЯ'),{actor:op})).data.total>0);assert.equal((await call('/api/requests?q='+encodeURIComponent("' OR 1=1 --"),{actor:op})).data.total,0);assert.equal((await call('/api/requests?status=waiting',{actor:op})).data.items.every(x=>x.status==='waiting'),true);assert.equal((await call('/api/requests?page=-1',{actor:op})).status,400);});
test('validation failure does not write a request or event',async()=>{const before=app.store.get('SELECT COUNT(*) n FROM requests').n;assert.equal((await call('/api/requests',{method:'POST',body:{...valid,title:'a'},actor:op})).status,422);assert.equal(app.store.get('SELECT COUNT(*) n FROM requests').n,before);});
test('CRUD, ownership, audit, optimistic concurrency and lifecycle',async()=>{
 let r=(await call('/api/requests',{method:'POST',body:valid,actor:op})).data;assert.equal(r.assignee_id,1);assert.equal(r.status,'new');
 const id=r.id,url='/api/requests/'+id;
 assert.equal((await call(url,{method:'PUT',actor:op2,body:{...valid,version:r.version}})).status,403);
 r=(await call(url,{method:'PUT',actor:op,body:{...valid,title:'Уточнённый учебный вопрос',version:r.version,reason:'Уточнена формулировка учебного вопроса.'}})).data;assert.equal(r.version,2);
 assert.equal((await call(url,{method:'PUT',actor:op,body:{...valid,version:1}})).status,409);
 assert.equal((await call(url+'/status',{method:'POST',actor:op,body:{status:'resolved',version:r.version,reason:'Попытка недопустимого перехода.'}})).status,409);
 r=(await call(url+'/status',{method:'POST',actor:op,body:{status:'in_progress',version:r.version,reason:'Начата проверка учебного сценария.'}})).data;
 r=(await call(url+'/status',{method:'POST',actor:op,body:{status:'waiting',version:r.version,reason:'Ожидается уточнение учебного описания.'}})).data;
 const savedVersion=r.version;assert.equal((await call(url+'/status',{method:'POST',actor:op,body:{status:'resolved',version:r.version,reason:'Попытка решения без результата.'}})).status,422);assert.equal((await call(url,{actor:op})).data.version,savedVersion);
 r=(await call(url+'/status',{method:'POST',actor:op,body:{status:'resolved',resolution:'Учебный интерфейс проверен, сценарий успешно завершён.',version:r.version,reason:'Проверка завершена положительным результатом.'}})).data;
 assert.equal((await call(url,{method:'PUT',actor:op,body:{...valid,version:r.version}})).status,403);
 assert.equal((await call(url+'/status',{method:'POST',actor:op,body:{status:'in_progress',version:r.version,reason:'Попытка повторного открытия оператором.'}})).status,409);
 r=(await call(url+'/status',{method:'POST',actor:manager,body:{status:'in_progress',version:r.version,reason:'Требуется повторная проверка учебного сценария.'}})).data;
 assert.equal((await call(url,{method:'DELETE',actor:manager,body:{version:r.version,reason:'Нельзя скрыть активную работу.'}})).status,409);
 r=(await call(url+'/assign',{method:'POST',actor:manager,body:{assigneeId:2,version:r.version,reason:'Передача проверки второму оператору.'}})).data;
 assert.equal((await call(url+'/notes',{method:'POST',actor:op,body:{version:r.version,reason:'Попытка изменения чужого обращения.'}})).status,403);
 r=(await call(url+'/notes',{method:'POST',actor:op2,body:{version:r.version,reason:'Дополнительная проверка выполнена на стенде.'}})).data;
 r=(await call(url+'/status',{method:'POST',actor:op2,body:{status:'resolved',resolution:'Повторная учебная проверка завершилась успешно.',version:r.version,reason:'Все демонстрационные замечания устранены.'}})).data;
 assert.equal((await call(url,{method:'DELETE',actor:op2,body:{version:r.version,reason:'Попытка архивирования оператором.'}})).status,403);
 r=(await call(url,{method:'DELETE',actor:manager,body:{version:r.version,reason:'Обращение завершено и архивируется для истории.'}})).data;assert.equal(r.status,'archived');
 assert.equal((await call(url,{actor:op})).status,403);assert.equal((await call('/api/requests?q='+id,{actor:manager})).data.total,0);assert.equal((await call('/api/requests?status=archived&q='+id,{actor:manager})).data.total,1);
 r=(await call(url+'/restore',{method:'POST',actor:manager,body:{version:r.version,reason:'Восстановление завершённого обращения для проверки.'}})).data;assert.equal(r.status,'resolved');
 const detail=(await call(url,{actor:manager})).data;assert.ok(detail.events.length>=10);assert.ok(detail.events.some(x=>x.action==='archived'));assert.ok(detail.events.some(x=>x.action==='restored'));assert.equal((await call('/api/events/1',{method:'PUT',actor:manager,body:{reason:'Попытка изменить журнал.'}})).status,404);
});
test('claim is atomic and limited to unassigned new requests',async()=>{const created=(await call('/api/requests',{method:'POST',actor:manager,body:valid})).data;const p='/api/requests/'+created.id+'/claim';const a=await call(p,{method:'POST',actor:op,body:{version:created.version,reason:'Беру учебное обращение в работу.'}});assert.equal(a.status,200);assert.equal(a.data.status,'in_progress');assert.equal((await call(p,{method:'POST',actor:op2,body:{version:created.version,reason:'Одновременная попытка назначения.'}})).status,409);});
test('foreign keys, uniqueness and status constraints protect integrity',()=>{assert.throws(()=>app.store.run("INSERT INTO clients(code,label) VALUES('REAL-1','Invalid')"));assert.throws(()=>app.store.run("INSERT INTO clients(code,label) VALUES('DEMO-0001','Duplicate')"));assert.throws(()=>app.store.run("UPDATE requests SET client_id=99999 WHERE id=1"));assert.throws(()=>app.store.run("UPDATE requests SET status='paid' WHERE id=1"));assert.equal(app.store.get('PRAGMA integrity_check').integrity_check,'ok');});
test('logout invalidates the server session',async()=>{const actor=await login('operator2@most.test');assert.equal((await call('/api/logout',{method:'POST',actor,body:{}})).status,204);assert.equal((await call('/api/requests',{actor})).status,401);});
test('sort allowlist, stable priority/deadline order and page clamping',async()=>{
 const ranks={high:0,normal:1,low:2},x=(await call('/api/requests?pageSize=32&sort=priority_due',{actor:op})).data;
 for(let i=1;i<x.items.length;i++){const a=x.items[i-1],b=x.items[i];assert.ok(ranks[a.priority]<=ranks[b.priority]);if(a.priority===b.priority)assert.ok(a.due_at<=b.due_at);}
 const ids=(await call('/api/requests?sort=id_asc&pageSize=32',{actor:op})).data.items.map(r=>r.id);assert.deepEqual(ids,[...ids].sort((a,b)=>a-b));
 assert.equal((await call('/api/requests?sort='+encodeURIComponent('id DESC; DROP TABLE users'),{actor:op})).status,400);
 for(const path of ['/api/requests?page=9999','/api/requests?status=archived&page=9999']){const r=(await call(path,{actor:manager})).data;assert.equal(r.page,r.pages);assert.ok(r.items.length>0);}
 const a=(await call('/api/audit?page=9999',{actor:manager})).data;assert.equal(a.page,a.pages);assert.ok(a.items.length>0);
});
